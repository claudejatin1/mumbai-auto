"""Step 5: detailed water and shore surfaces, cut into the same 4 km tiles as the roads.
usage: python 5_water.py input.osm.pbf datadir    (writes datadir/water/X_Z.json and replaces water.json, the simplified copy for the map screen)"""
import sys, json, os, shutil, math
import numpy as np, osmium, shapely
from collections import defaultdict, Counter
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Polygon, box
from shapely.ops import polygonize, unary_union
SRC, D = sys.argv[1:3]; m = json.load(open(D + "/manifest.json")); S = m["tileSize"]
tf = Transformer.from_crs("EPSG:4326", m["projection"], always_xy=True)
def P(g): x, y = tf.transform([p[0] for p in g], [p[1] for p in g]); return np.c_[x, -np.array(y)]      # game x, z
KINDS = ["water", "wetland", "sand"]                    # drawn in reverse order, water on top
WIDTH = dict(river=24, canal=8, stream=3.5, drain=3, ditch=1.5)
def kind(t):
    n, l = t.get("natural"), t.get("landuse")
    if n in ("water", "bay") and n != "bay" or t.get("waterway") == "riverbank" or l in ("reservoir", "basin", "salt_pond"): return 0
    if n in ("wetland", "mud"): return 1
    if n in ("beach", "sand", "shoal"): return 2
rel, need = [], set()
for o in osmium.FileProcessor(SRC, osmium.osm.RELATION):
    k = kind(o.tags)
    if k is not None and o.tags.get("type") == "multipolygon":
        w = [(x.ref, x.role) for x in o.members if x.type == "w"]; rel.append((k, w)); need.update(r for r, _ in w)
ways, area, lines, coast = {}, [[], [], []], [], []
for o in osmium.FileProcessor(SRC, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
    t = o.tags; k = kind(t); wl = t.get("waterway"); c = t.get("natural") == "coastline"
    if not (o.id in need or k is not None or wl in WIDTH or c): continue
    g = [(n.location.lon, n.location.lat) for n in o.nodes if n.location.valid()]
    if len(g) < 2: continue
    q = P(g)
    if o.id in need: ways[o.id] = q
    if c: coast.append(q)
    if k is not None and len(g) > 3 and g[0] == g[-1]: area[k].append(shapely.make_valid(Polygon(q)))
    elif wl in WIDTH and t.get("tunnel", "no") == "no":
        try: w = min(300, max(1.5, float(t.get("width", "").split()[0])))
        except (ValueError, IndexError): w = WIDTH[wl]
        lines.append((LineString(q), w))
broken = 0
for k, mem in rel:
    f = lambda inner: unary_union(list(polygonize(unary_union([LineString(ways[r]) for r, ro in mem if r in ways and (ro == "inner") == inner])))) if any(r in ways and (ro == "inner") == inner for r, ro in mem) else Polygon()
    a = f(False).difference(f(True)); broken += a.is_empty; area[k].append(a)
B = m["bounds"]; bx = box(B[0] - 3000, B[1] - 3000, B[2] + 3000, B[3] + 3000)
# sea: split the map by the coastline; OSM keeps water on the right of the line's direction
cl = [LineString(q) for q in coast]; faces = list(polygonize(unary_union([unary_union(cl).intersection(bx), bx.boundary]))); sea = []
ct = STRtree(cl)
for f_ in faces:
    v = 0; shapely.prepare(f_)
    for li in ct.query(f_, predicate="intersects"):
        cs = coast[li]; d = cs[1:] - cs[:-1]; L = np.hypot(*d.T); ok = L > 1; mid = ((cs[1:] + cs[:-1]) / 2)[ok]; r = np.c_[-d[ok][:, 1], d[ok][:, 0]] / L[ok][:, None]     # right-hand side in x/z axes
        v += int(shapely.contains_xy(f_, *(mid + r * .5).T).sum()) - int(shapely.contains_xy(f_, *(mid - r * .5).T).sum())
    if v > 0: sea.append(f_)
water = unary_union([a for a in area[0] if not a.is_empty] + sea).intersection(bx); shapely.prepare(water)
cut = [l.buffer(w / 2, cap_style="round", quad_segs=2) for l, w in lines]
print("areas", [len(a) for a in area], "water lines", len(lines), "incomplete outlines", broken, "sea km2", round(sum(s.area for s in sea) / 1e6), flush=True)
layers = [unary_union([water] + cut).intersection(bx)]
for k in (1, 2): layers.append(unary_union([a for a in area[k] if not a.is_empty]).intersection(bx))
polys = lambda g: [p for p in shapely.get_parts(g) if p.geom_type == "Polygon"] if g.geom_type != "GeometryCollection" else [q for p in g.geoms for q in polys(p)]
shutil.rmtree(D + "/water", ignore_errors=True); os.makedirs(D + "/water"); T = defaultdict(lambda: [[], [], []]); km = Counter()
for k, g in enumerate(layers):
    ps = [q for p in polys(g) for q in polys(shapely.make_valid(p.simplify(.6)))]; tr = STRtree(ps); km[k] = sum(p.area for p in ps)
    for tx in range(math.floor(bx.bounds[0] / S), math.ceil(bx.bounds[2] / S)):
        for tz in range(math.floor(bx.bounds[1] / S), math.ceil(bx.bounds[3] / S)):
            c = box(tx * S, tz * S, tx * S + S, tz * S + S)
            for i in tr.query(c, predicate="intersects"):
                for p in polys(shapely.make_valid(ps[i].intersection(c))):
                    if p.area < 4: continue
                    r = [[round(v) for x, z in q.coords[:-1] for v in ((x - tx * S) * 10, (z - tz * S) * 10)] for q in [p.exterior, *p.interiors] if Polygon(q).area > 3]
                    if len(r[0]) >= 6: T[(tx, tz)][k].append(r)
size = 0
for (tx, tz), v in T.items(): s = json.dumps(v, separators=(",", ":")); size += len(s); open(f"{D}/water/{tx}_{tz}.json", "w").write(s)
ov = []
for p in polys(water.simplify(10)):
    if p.area > 15000: ov.append([[round(c) for q in r.coords[:-1] for c in q] for r in [p.exterior, *p.interiors] if Polygon(r).area > 8000])
json.dump(ov, open(D + "/water.json", "w"), separators=(",", ":"))
m["water"] = dict(folder="water", kinds=KINDS, tiles=sorted([list(t) for t in T]), km2={KINDS[k]: round(v / 1e6) for k, v in km.items()}, waterLines=len(lines), polygons=[len(polys(g)) for g in layers]); json.dump(m, open(D + "/manifest.json", "w"), separators=(",", ":"), ensure_ascii=False)
open(D + "/../water.wkb", "wb").write(shapely.to_wkb(layers[0]))           # used by step 6 to drop false buildings on water
print("tiles", len(T), "MB", round(size / 1e6, 1), m["water"]["km2"], m["water"]["polygons"])
