"""Step 8: land cover, railways and street-side objects, cut into the same 4 km tiles as the roads.
usage: python 8_scenery.py input.osm.pbf ESA_WorldCover_10m_2021_v200_N18E072_Map.tif datadir   (the .tif can be a /vsicurl/ address)
land/X_Z.bin.gz: 400 x 400 bytes, one per 10 m square, rows from north (low z) to south; values index manifest.scenery.land
objects/X_Z.json: rails [[kind, [x,y,z steps]]], platforms, walls, bus stops, trees, pylons, wires. 0.1 m units from the tile corner."""
import sys, json, os, gzip, math, shutil, heapq
import numpy as np, osmium, rasterio, shapely
from collections import defaultdict, Counter
from pyproj import Transformer
from rasterio.features import rasterize
from shapely.geometry import Polygon
SRC, TIF, D = sys.argv[1:4]; m = json.load(open(D + "/manifest.json")); S = m["tileSize"]; O = m["origin"]
fw = Transformer.from_crs("EPSG:4326", m["projection"], always_xy=True); inv = Transformer.from_crs(m["projection"], "EPSG:4326", always_xy=True)
LAND = ["none", "tree", "shrub", "grass", "crop", "built", "bare", "water", "marsh", "mangrove", "park", "pitch", "yard"]
ESA = np.zeros(256, "u1"); ESA[[10, 20, 30, 40, 50, 60, 80, 90, 95]] = [1, 2, 3, 4, 5, 6, 7, 8, 9]
def P(g): x, y = fw.transform([p[0] for p in g], [p[1] for p in g]); return np.c_[x, -np.array(y)]
polys, rails, plats, walls, pts, wires = [], [], [], [], defaultdict(list), []; adj, isb, pos = defaultdict(list), {}, {}
for o in osmium.FileProcessor(SRC, osmium.osm.NODE | osmium.osm.WAY).with_locations():
    t = o.tags
    if o.is_node():
        k = "bus" if t.get("highway") == "bus_stop" else "tree" if t.get("natural") == "tree" else "pylon" if t.get("power") == "tower" else None
        if k: pts[k].append((o.id, o.location.lon, o.location.lat))
        continue
    l, n, le, rw = t.get("landuse"), t.get("natural"), t.get("leisure"), t.get("railway")
    c = 10 if le in ("park", "garden", "golf_course") or l in ("grass", "recreation_ground", "village_green") else 11 if le in ("pitch", "playground", "track", "stadium") else 12 if l in ("industrial", "railway", "construction") or t.get("amenity") == "parking" else 1 if n == "wood" or l == "forest" else None
    rail = rw in ("rail", "subway", "light_rail", "monorail", "narrow_gauge") and t.get("tunnel", "no") == "no"; wl = t.get("barrier") in ("wall", "city_wall", "retaining_wall"); pf = rw == "platform" or t.get("public_transport") == "platform" and t.get("train") == "yes"; pf = pf and t.get("layer", "0") in ("0", "-0") and t.get("level", "0") == "0" and t.get("subway") != "yes"; wi = t.get("power") == "line"
    if not (c or rail or wl or pf or wi): continue
    g = [(q.ref, q.location.lon, q.location.lat) for q in o.nodes if q.location.valid()]
    if len(g) < 2: continue
    q = P([a[1:] for a in g]); closed = g[0][0] == g[-1][0] and len(g) > 3
    if rail:
        br = t.get("bridge", "no") != "no"
        try: ly = int(t.get("layer", "1" if br else "0"))
        except ValueError: ly = 1 if br else 0
        if ly < 0: continue
        ids = [a[0] for a in g]; rails.append((1 if rw in ("subway", "light_rail", "monorail") else 0, max(1, ly) if br else 0, ids, q))
    elif pf: plats.append((q, closed))
    elif wl: walls.append(q)
    elif wi: wires.append(([a[0] for a in g], q))
    elif c and closed: polys.append((c, Polygon(q)))
# heights: viaducts climb at 3.5 % from where they leave the ground, to 7 m a level (the height the road step assumed)
for i, (k, ly, ids, q) in enumerate(rails):
    if not ly: 
        for n in ids: isb[n] = 0
        continue
    n = [ids[0]]; pq_ = [q[0]]
    for a, b, na in zip(q, q[1:], ids[1:]):
        L = np.hypot(*(b - a)); s = max(1, math.ceil(L / 25))
        for j in range(1, s): n.append((i, len(n))); pq_.append(a + (b - a) * j / s)
        n.append(na); pq_.append(b)
    rails[i] = (k, ly, n, np.array(pq_))
    for a, b, x, y in zip(n, n[1:], pq_, pq_[1:]): L = float(np.hypot(*(y - x))); adj[a].append((b, L)); adj[b].append((a, L))
dist = {n: 0.0 for n in isb if n in adj}; h = [(0.0, i, n) for i, n in enumerate(dist)]; c = len(h)
while h:
    d, _, n = heapq.heappop(h)
    if d > dist[n]: continue
    for b, L in adj[n]:
        if d + L < dist.get(b, 1e9): dist[b] = d + L; c += 1; heapq.heappush(h, (d + L, c, b))
for n in ("land", "objects"): shutil.rmtree(f"{D}/{n}", ignore_errors=True); os.makedirs(f"{D}/{n}")
obj = defaultdict(lambda: dict(rails=[], platforms=[], walls=[], bus=[], trees=[], pylons=[], wires=[])); key = lambda x, z: (math.floor(x / S), math.floor(z / S))
def cut(q):                                             # split a line where it passes from tile to tile (pieces share the border vertex)
    s = 0
    for i in range(1, len(q)):
        a, b = key(*q[i - 1][:2]), key(*q[i][:2])
        if a != b or i == len(q) - 1: yield key(*q[s][:2]), q[s:i + 1]; s = i
def rel(q, t): q = np.array(q, float).copy(); q[:, 0] -= t[0] * S; q[:, 1] -= t[1] * S; r = np.round(q * 10).astype(int); return np.vstack([r[:1], np.diff(r, axis=0)]).ravel().tolist()
km = Counter()
for k, ly, ids, q in rails:
    y = np.array([min(7.0 * ly, .035 * dist.get(n, 1e9)) if ly else 0 for n in ids])
    for t, s in cut(np.c_[q, y]): obj[t]["rails"].append([k, rel(s, t)]); km[k, bool(ly)] += np.hypot(*np.diff(s[:, :2], axis=0).T).sum() / 1000
# ground roads: nothing solid may stand on them
rl, rw_ = {}, {}
for tx, tz, *_ in m["tiles"]:
    for e in json.load(open(f"{D}/tiles/{tx}_{tz}.json"))["edges"]:
        if e[0] not in rl and not e[4] & 4: rl[e[0]] = np.cumsum(np.array(e[13]).reshape(-1, 2), 0) / 100 + [tx * S, tz * S]; rw_[e[0]] = e[7] / 20 + 1
lin = shapely.linestrings(np.concatenate(list(rl.values())), indices=np.repeat(np.arange(len(rl)), [len(v) for v in rl.values()])); rad = np.array(list(rw_.values())); rt = shapely.STRtree(lin)
plats = [(q, c) for q, c in plats if not (c and len(rt.query(Polygon(q), predicate="intersects")))]
cutw = []
for q in walls:
    g = shapely.LineString(q); h = rt.query(g, predicate="dwithin", distance=1); g = g.difference(shapely.union_all(shapely.buffer(lin[h], rad[h]))) if len(h) else g
    cutw += [np.array(p.coords) for p in shapely.get_parts(g) if p.geom_type == "LineString" and p.length > 2]
walls = cutw
for q, c in plats:
    t = key(*q[0])
    if c and Polygon(q).area > 20: obj[t]["platforms"].append(rel(q[:-1], t))
for q in walls:
    for t, s in cut(q): obj[t]["walls"].append(rel(s, t))
ang = {}
for ids, q in wires:
    for i, n in enumerate(ids): d = q[min(i + 1, len(q) - 1)] - q[max(i - 1, 0)]; ang[n] = math.atan2(d[0], d[1])
    for t, s in cut(q): obj[t]["wires"].append(rel(s, t))
for k, f in (("bus", "bus"), ("tree", "trees"), ("pylon", "pylons")):
    q = P([p[1:] for p in pts[k]])
    for (i, *_), (x, z) in zip(pts[k], q): t = key(x, z); r = [round((x - t[0] * S) * 10), round((z - t[1] * S) * 10)]; obj[t][f].append(r + [round(ang.get(i, 0) * 100)] if k == "pylon" else r)
tiles = sorted({(t[0], t[1]) for t in m["tiles"]}); size = [0, 0]; tr = shapely.STRtree([p for _, p in polys]); hist = Counter(); prio = {1: 0, 12: 1, 10: 2, 11: 3}
with rasterio.open(TIF) as r:
    for tx, tz in tiles:
        c = (np.arange(400) + .5) * 10; X, Z = np.meshgrid(tx * S + c, tz * S + c); lon, lat = inv.transform(X, -Z); w = rasterio.windows.from_bounds(lon.min() - .001, lat.min() - .001, lon.max() + .001, lat.max() + .001, r.transform).round_offsets().round_lengths()
        a = r.read(1, window=w); T = r.window_transform(w); G = ESA[a[((lat - T.f) / T.e).astype(int).clip(0, a.shape[0] - 1), ((lon - T.c) / T.a).astype(int).clip(0, a.shape[1] - 1)]]
        box = shapely.box(tx * S, tz * S, tx * S + S, tz * S + S); hit = sorted(((prio[polys[i][0]], polys[i][1], polys[i][0]) for i in tr.query(box, predicate="intersects")), key=lambda q: q[0])
        if hit:
            M = rasterize(((p, c_) for _, p, c_ in hit), out_shape=(400, 400), transform=rasterio.Affine(10, 0, tx * S, 0, 10, tz * S), dtype="uint8")
            G = np.where((M == 11) | ((M == 10) & ~np.isin(G, [1, 7])) | ((M == 12) & np.isin(G, [5, 6, 3, 2])) | ((M == 1) & np.isin(G, [2, 3, 4])), M, G)
        hist.update(dict(enumerate(np.bincount(G.ravel(), minlength=13).tolist()))); b = gzip.compress(G.astype("u1").tobytes(), 9, mtime=0); size[0] += len(b); open(f"{D}/land/{tx}_{tz}.bin.gz", "wb").write(b)
n = Counter()
for t in tiles:
    o = {k: v for k, v in obj[t].items() if v}; [n.update({k: len(v)}) for k, v in o.items()]
    if o: s = json.dumps(o, separators=(",", ":")); size[1] += len(s); open(f"{D}/objects/{t[0]}_{t[1]}.json", "w").write(s)
m["scenery"] = dict(land=LAND, landFolder="land", objectFolder="objects", objects=[list(t) for t in tiles if any(obj[t].values())], counts=dict(n)); json.dump(m, open(D + "/manifest.json", "w"), separators=(",", ":"), ensure_ascii=False)
print("land MB", round(size[0] / 1e6, 1), "objects MB", round(size[1] / 1e6, 1), dict(n)); print("rail km", {f"{'metro' if a else 'rail'}{' raised' if b else ''}": round(v) for (a, b), v in km.items()}); tot = sum(hist.values()); print({LAND[k]: f"{v / tot:.1%}" for k, v in hist.items()})
