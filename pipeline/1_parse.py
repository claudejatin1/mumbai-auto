"""Step 1: read an OSM file (.osm.pbf), pull out roads, rail, water, places and the MMR boundary.
usage: python 1_parse.py input.osm.pbf work.pkl"""
import sys, pickle, osmium
from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union

ROADS = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary",
         "secondary_link", "tertiary", "tertiary_link", "unclassified", "residential", "living_street",
         "service", "road", "track"}
RAIL = {"rail", "subway", "light_rail", "monorail", "narrow_gauge"}
POINTS = {"traffic_signals", "crossing", "toll_booth", "stop", "give_way", "speed_camera", "bus_stop"}

src, out = sys.argv[1:3]
roads, rails, coast, waterways, water, points, places, restr, rels = [], [], [], [], [], {}, [], [], {}
allways = {}
need = set()
for o in osmium.FileProcessor(src, osmium.osm.RELATION):
    t = dict(o.tags)
    ty = t.get("type")
    if ty == "boundary" and t.get("admin_level") in "4 5 6 7 8".split():
        rels[o.id] = (t, [(m.ref, m.role) for m in o.members if m.type == "w"], "admin")
    elif ty == "multipolygon" and (t.get("natural") == "water" or t.get("waterway") == "riverbank"):
        rels[o.id] = (t, [(m.ref, m.role) for m in o.members if m.type == "w"], "water")
    elif ty in ("restriction", "restriction:motorcar") and ("restriction" in t or "restriction:motorcar" in t):
        restr.append((t.get("restriction") or t.get("restriction:motorcar"), [(m.type, m.ref, m.role) for m in o.members], t.get("except", "")))
for t, m, k in rels.values():
    need.update(r for r, _ in m)

for o in osmium.FileProcessor(src, osmium.osm.NODE | osmium.osm.WAY).with_locations():
    t = o.tags
    if o.is_node():
        if not len(t): continue
        h = t.get("highway")
        k = h if h in POINTS else "toll_booth" if t.get("barrier") == "toll_booth" else \
            "level_crossing" if t.get("railway") == "level_crossing" else \
            "speed_bump" if t.get("traffic_calming") else None
        if k: points[o.id] = (k, o.location.lon, o.location.lat, t.get("name"))
        if t.get("place") in ("city", "town", "suburb", "village", "neighbourhood", "quarter", "island") and t.get("name"):
            places.append((t.get("place"), t.get("name:en") or t["name"], o.location.lon, o.location.lat))
        continue
    hw, rw = t.get("highway"), t.get("railway")
    isroad = hw in ROADS and t.get("area") != "yes"
    want = isroad or rw in RAIL or t.get("natural") in ("coastline", "water") or t.get("waterway") == "riverbank" or o.id in need
    if not want: continue
    g = [(n.ref, n.location.lon, n.location.lat) for n in o.nodes if n.location.valid()]
    if len(g) < 2: continue
    if isroad: roads.append((o.id, dict(t), g))
    elif rw in RAIL: rails.append((o.id, dict(t), g))
    if t.get("natural") == "coastline": coast.append(g)
    if (t.get("natural") == "water" or t.get("waterway") == "riverbank") and g[0][0] == g[-1][0]:
        water.append((dict(t), g))
    if o.id in need: allways[o.id] = g

def assemble(members, role=None):
    ls = [LineString([p[1:] for p in allways[r]]) for r, ro in members if r in allways and (role is None or (ro == "inner") == (role == "inner"))]
    return unary_union(list(polygonize(unary_union(ls)))) if ls else None

admin = {}
for i, (t, m, k) in rels.items():
    if k == "admin":
        complete = all(r in allways for r, _ in m)
        admin[i] = (t.get("name:en") or t.get("name"), t.get("admin_level"), complete, assemble(m, "outer"))
wpoly = []
for i, (t, m, k) in rels.items():
    if k == "water":
        a, b = assemble(m, "outer"), assemble(m, "inner")
        if a is not None and not a.is_empty: wpoly.append(a.difference(b) if b is not None else a)
wpoly += [Polygon([p[1:] for p in g]).buffer(0) for t, g in water if len(g) > 3]
pickle.dump(dict(roads=roads, rails=rails, coast=coast, water=wpoly, points=points, places=places, restr=restr, admin=admin), open(out, "wb"))
print("roads", len(roads), "rails", len(rails), "coast", len(coast), "water", len(wpoly), "points", len(points), "places", len(places), "restrictions", len(restr))
for i, a in sorted(admin.items(), key=lambda x: (x[1][1], str(x[1][0]))):
    if a[1] in "56": print(i, a[0], a[1], "complete" if a[2] else "PARTIAL", "ok" if a[3] is not None and not a[3].is_empty else "no polygon")
