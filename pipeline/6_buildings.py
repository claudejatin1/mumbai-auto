"""Step 6: tiled buildings with heights, trimmed so none stands on a road.
usage: python 6_buildings.py buildings.parquet heights.npy datadir
Tile file (gzip, 2 km tiles): uint32 count N, uint32 total vertices V, uint32 byte length of names JSON, then
corner count u8[N], type u8[N], height u16[N] (dm), base u8[N] (m), first corner x,z u16[N*2] (dm from tile corner),
remaining corners as steps i16[(V-N)*2] (dm), names JSON [[index, name], ...]"""
import sys, json, os, gzip, math, shutil, time
import numpy as np, shapely, pyarrow.parquet as pq, pyarrow.compute as pc
from collections import Counter
from multiprocessing import Pool
from pyproj import Transformer
BP, HP, D = sys.argv[1:4]; T = 2000
TYPES = ["generic", "house", "apartments", "commercial", "industrial", "civic", "religious", "roof", "hut"]
KEY = {**dict.fromkeys("house detached bungalow terrace semidetached_house residential farm cabin".split(), 1), **dict.fromkeys("apartments dormitory hotel".split(), 2),
       **dict.fromkeys("commercial office retail supermarket kiosk".split(), 3), **dict.fromkeys("industrial warehouse factory storage_tank hangar manufacture silo".split(), 4),
       **dict.fromkeys("school college university hospital government public civic train_station transportation library stadium".split(), 5),
       **dict.fromkeys("temple mosque church religious shrine cathedral chapel".split(), 6), **dict.fromkeys("roof carport".split(), 7), **dict.fromkeys("hut shed garage garages".split(), 8)}
m = json.load(open(D + "/manifest.json")); S = m["tileSize"]
def load():
    global geo, H, base, typ, name, osmsrc, corr, cy_, ctree, top
    t0 = time.time(); t = pq.read_table(BP, columns=["geometry", "height", "num_floors", "min_height", "class", "subtype", "is_underground", "sources", "names"])
    geo = shapely.from_wkb(t["geometry"].to_numpy()); tf = Transformer.from_crs("EPSG:4326", m["projection"], always_xy=True)
    def f(c): x, y = tf.transform(c[:, 0], c[:, 1]); return np.c_[x, -y]
    geo = shapely.transform(geo, f)
    hs = np.load(HP); hs[hs < 0] = np.nan; ho = t["height"].to_numpy().astype("f8"); fl = t["num_floors"].to_numpy().astype("f8")
    cls, sub = t["class"].to_pylist(), t["subtype"].to_pylist(); typ = np.array([KEY.get(c) or {"residential": 1, "commercial": 3, "industrial": 4, "education": 5, "medical": 5, "civic": 5, "religious": 6, "transportation": 5, "outbuilding": 8, "entertainment": 3}.get(s, 0) for c, s in zip(cls, sub)], "u1")
    osmsrc = np.array([s[0]["dataset"] == "OpenStreetMap" for s in t["sources"].to_pylist()])
    both = np.isfinite(ho) & np.isfinite(hs) & (ho > 3); q = np.abs(hs - ho)
    print("height check on", both.sum(), "mapped buildings: median error", round(float(np.median(q[both])), 1), "m, correlation", round(float(np.corrcoef(hs[both], ho[both])[0, 1]), 2))
    for a, b in ((3, 10), (10, 20), (20, 40), (40, 80), (80, 400)): k = both & (ho >= a) & (ho < b); print(f"  mapped {a}-{b} m: n={k.sum()} mapped median {np.median(ho[k]):.0f}, satellite median {np.median(hs[k]):.0f}")
    area = shapely.area(geo); guess = np.where(typ == 2, 15, np.where(area < 60, 3.2, 6.0))
    # mapping mistakes: heights that make no sense for the number of floors (Palais Royale really is 320 m)
    pal = np.array([(n or {}).get("primary") == "Palais Royale" for n in t["names"].to_pylist()]); wrong = (ho > 330) | ((fl > 0) & (ho > fl * 6 + 12) & ~pal); print("implausible mapped heights ignored", int(wrong.sum())); ho[wrong] = np.nan
    # small footprints beside towers pick up the tower's height, so satellite heights are capped by footprint size
    H = np.where(np.isfinite(ho) & (ho > 1), ho, np.where(fl > 0, fl * 3.1 + 1, np.where(np.isfinite(hs) & (hs > 1.2), np.clip(hs, 2.8, 3 + 3.2 * np.sqrt(area)), guess))).clip(2.4, 320)
    src = np.where(np.isfinite(ho) & (ho > 1), 0, np.where(fl > 0, 1, np.where(np.isfinite(hs) & (hs > 1.2), 2, 3))); base = np.nan_to_num(t["min_height"].to_numpy().astype("f8")).clip(0, 200); base = np.where(base < H - 1, base, 0)
    name = [(n or {}).get("primary") if n else None for n in t["names"].to_pylist()]
    keep = np.array([not u for u in t["is_underground"].to_pylist()]) & (area > 8)
    c = shapely.centroid(geo); x, z = shapely.get_x(c), shapely.get_y(c)
    # keep the road region: tiles that have roads, and inside or near the boundary
    reg = shapely.union_all([shapely.Polygon(np.array(b).reshape(-1, 2)).buffer(0) for b in m["boundary"]]).buffer(80); shapely.prepare(reg); wide = reg.buffer(1500); shapely.prepare(wide); keep &= shapely.contains_xy(reg, x, z) | osmsrc & shapely.contains_xy(wide, x, z)
    w = shapely.from_wkb(open(D + "/../water.wkb", "rb").read()); tr = shapely.STRtree(shapely.points(x, z)); pp = shapely.get_parts(w); shapely.prepare(pp); hit = tr.query(pp, predicate="contains")[1]
    wet = np.zeros(len(geo), bool); wet[hit] = True; print("false footprints on water dropped", int((wet & keep & ~osmsrc).sum())); keep &= ~(wet & ~osmsrc)
    # road corridors (sunken tunnels ignored; under flyovers only what is tall enough to touch the deck)
    lines, rad, ys, seen = [], [], [], set()
    for tx, tz, *_ in m["tiles"]:
        for e in json.load(open(f"{D}/tiles/{tx}_{tz}.json"))["edges"]:
            if e[0] in seen: continue
            seen.add(e[0]); g = np.cumsum(np.array(e[13]).reshape(-1, 2), 0) / 100 + [tx * S, tz * S]; y = np.cumsum(e[14]) / 100 if len(e) > 14 else np.zeros(len(g))
            if e[4] & 4 and y.min() < -4: continue
            for i in range(0, len(g) - 1, 8): lines.append(g[i:i + 9]); rad.append(e[7] / 20 + .4); ys.append(y[i:i + 9].min())
    corr = shapely.buffer(shapely.linestrings(np.concatenate(lines), indices=np.repeat(np.arange(len(lines)), [len(l) for l in lines])), np.array(rad), quad_segs=2, cap_style="round"); cy_ = np.array(ys); ctree = shapely.STRtree(corr)
    print("kept", keep.sum(), "of", len(geo), "height source mapped/floors/satellite/guess", [int((src[keep] == i).sum()) for i in range(4)], round(time.time() - t0), "s", flush=True)
    return keep, x, z, dict(mapped=int((src[keep] == 0).sum()), floors=int((src[keep] == 1).sum()), satellite=int((src[keep] == 2).sum()), guess=int((src[keep] == 3).sum()))
def nohole(p, d=0):                                     # split courtyard buildings into plain rings
    if not p.interiors or d > 6: return [shapely.Polygon(p.exterior)]
    big = [i for i in p.interiors if shapely.Polygon(i).area > 40]
    if not big: return [shapely.Polygon(p.exterior)]
    a, b, c, e = p.bounds; o = shapely.Polygon(big[0]).centroid; cut = (shapely.box(a, b, o.x, e), shapely.box(o.x, b, c, e)) if c - a > e - b else (shapely.box(a, b, c, o.y), shapely.box(a, o.y, c, e))
    return [r for h in cut for q in shapely.get_parts(shapely.Polygon(p.exterior, big).intersection(h)) if q.geom_type == "Polygon" for r in nohole(q, d + 1)]
def tile(job):
    (tx, tz), idx = job; ox, oz = tx * T, tz * T; g = shapely.make_valid(shapely.simplify(geo[idx], .35)); h = H[idx].copy(); b = base[idx]
    bi, ci = ctree.query(g, predicate="intersects"); ok = (cy_[ci] < 1.5) | (cy_[ci] < h[bi] + 1.5); under = ok & (cy_[ci] > 5); np.minimum.at(h, bi[under], cy_[ci][under] - 1.8); bi, ci = bi[ok & ~under], ci[ok & ~under]
    hits = {}; [hits.setdefault(i, []).append(c) for i, c in zip(bi, ci)]; drop = trim = 0; out = []
    for i in range(len(g)):
        p = g[i]
        if i in hits:
            a0 = p.area; p = p.difference(shapely.union_all(corr[hits[i]])); trim += 1
            if p.area < .4 * a0: drop += 1; continue
            p = shapely.make_valid(p.simplify(.35))
        for q in shapely.get_parts(p):
            if q.geom_type != "Polygon": continue
            for r in nohole(q):
                if r.area < 8 or (r.area / max(r.length, .1)) < .55: continue
                c = np.round((np.array(r.exterior.coords[:-1]) - [ox, oz]) * 10).astype(int); c = c[np.any(c != np.roll(c, 1, 0), 1)]
                if len(c) < 3: continue
                if len(c) > 250: c = c[np.linspace(0, len(c) - 1, 250).astype(int)]
                s = np.sum(c[:, 0] * np.roll(c[:, 1], -1) - np.roll(c[:, 0], -1) * c[:, 1])
                if s < 0: c = c[::-1]
                if c[0].min() < 0 or c[0].max() > 65535: k = np.flatnonzero((c >= 0).all(1) & (c <= 65535).all(1)); 
                if c[0].min() < 0 or c[0].max() > 65535:
                    if not len(k): continue
                    c = np.roll(c, -k[0], 0)
                d = np.diff(c, axis=0)
                if np.abs(d).max() > 32000: continue
                out.append((int(c[0][1] // 500), int(c[0][0] // 100), c, d, idx[i], h[i], b[i]))
    if not out: return tx, tz, 0, 0, drop, trim, 0
    out.sort(key=lambda o: o[:2]); n = len(out); used = set(); nm = []
    for k, o in enumerate(out):
        s = name[o[4]]
        if s and o[4] not in used: used.add(o[4]); nm.append([k, s])
    js = json.dumps(nm, ensure_ascii=False, separators=(",", ":")).encode() if nm else b"[]"
    blob = b"".join([np.array([n, sum(len(o[2]) for o in out), len(js)], "<u4").tobytes(), np.array([len(o[2]) for o in out], "u1").tobytes(), typ[[o[4] for o in out]].tobytes(), np.round(np.array([max(2.2, o[5]) for o in out]) * 10).astype("<u2").tobytes(),
                     np.array([o[6] for o in out]).astype("u1").tobytes(), np.array([o[2][0] for o in out], "<u2").tobytes(), np.concatenate([o[3] for o in out]).astype("<i2").tobytes(), js])
    z = gzip.compress(blob, 9, mtime=0); open(f"{D}/buildings/{tx}_{tz}.bin.gz", "wb").write(z); return tx, tz, n, len(z), drop, trim, sum(len(o[2]) for o in out)
if __name__ == "__main__":
    keep, x, z, srcs = load(); shutil.rmtree(D + "/buildings", ignore_errors=True); os.makedirs(D + "/buildings"); ix = np.flatnonzero(keep); tx, tz = np.floor(x[ix] / T).astype(int), np.floor(z[ix] / T).astype(int)
    o = np.lexsort((tz, tx)); ix, tx, tz = ix[o], tx[o], tz[o]; br = np.flatnonzero(np.r_[True, (np.diff(tx) != 0) | (np.diff(tz) != 0)]); jobs = [((int(tx[a]), int(tz[a])), q) for a, q in zip(br, np.split(ix, br[1:]))]; jobs.sort(key=lambda j: -len(j[1]))
    lim = int(os.environ.get("LIMIT", 0)); jobs = jobs[:lim] if lim else jobs; t0 = time.time()
    with Pool(4) as p: R = p.map(tile, jobs, chunksize=1)
    R = [r for r in R if r[2]]; n = sum(r[2] for r in R)
    m["buildings"] = dict(folder="buildings", tileSize=T, types=TYPES, tiles=sorted([list(r[:4]) for r in R]), count=n, heightSource=srcs); json.dump(m, open(D + "/manifest.json", "w"), separators=(",", ":"), ensure_ascii=False)
    print("tiles", len(R), "buildings", n, "corners", sum(r[6] for r in R), "MB", round(sum(r[3] for r in R) / 1e6, 1), "largest kB", max(r[3] for r in R) // 1000, max(r[2] for r in R), "| touched road", sum(r[5] for r in R), "removed", sum(r[4] for r in R), round(time.time() - t0), "s")
