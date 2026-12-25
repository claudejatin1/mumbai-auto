"""Step 10: named places that passengers travel between (stations, hospitals, malls, colleges, ...) and places that sell food, each with the kerb where an auto or a delivery bike stops.
usage: python 10_ride_places.py input.osm.pbf datadir   -> datadir/ride-places.json and datadir/food-places.json
One record per place: [name, kind, area, edge id, metres along the edge, x, z]. x, z is the stop on the road's centre line, in metres.
In food-places.json the kind is what the place is known for, from its cuisine tag: pizza, burger, sweet, bakery, cafe, chinese, seafood, biryani, south, or meal when the map does not say."""
import sys, json, glob, math, re
from collections import defaultdict, Counter
import numpy as np, osmium
from pyproj import Transformer
SRC, D = sys.argv[1:3]; m = json.load(open(D + "/manifest.json")); S = m["tileSize"]
fw = Transformer.from_crs("EPSG:4326", m["projection"], always_xy=True)
AM = dict(hospital="hospital", college="college", university="college", cinema="cinema", theatre="cinema", marketplace="market", place_of_worship="temple", bus_station="bus")
def kind(t):
    if t.get("railway") in ("station", "halt") or t.get("public_transport") == "station" and t.get("train") == "yes":
        return "metro" if t.get("station") in ("subway", "monorail", "light_rail") or t.get("subway") == "yes" or t.get("monorail") == "yes" else "station"
    if t.get("aeroway") == "terminal": return "airport"
    if t.get("shop") == "mall": return "mall"
    if t.get("tourism") in ("attraction", "museum", "zoo", "theme_park"): return "sight"
    if t.get("tourism") == "hotel": return "hotel"
    if t.get("natural") == "beach": return "beach"
    if t.get("leisure") in ("park", "garden", "stadium"): return "park"
    return AM.get(t.get("amenity"))
SKIP = re.compile("khan house|mannat|jalsa|antilia|^(shopping malls?|open ground|main theatre|bus agencies|garden|park|market|temple|hospital|hotel|ground)$", re.I)    # homes of real people, and names that say nothing
FOOD = dict(restaurant="meal", fast_food="meal", cafe="cafe", ice_cream="sweet", bakery="bakery", pastry="bakery", confectionery="sweet")
CUISINE = [("pizza", "pizza"), ("burger", "burger"), ("chinese|asian|noodle|thai|momo|japanese|korean|sushi", "chinese"), ("seafood|fish|malvani", "seafood"), ("biryani|mughlai|kebab|lebanese", "biryani"), ("south_indian|udupi|dosa", "south"), ("ice_cream|dessert|frozen_yogurt", "sweet"), ("cake|donut|pastry", "bakery"), ("coffee|tea", "cafe")]
def food(t):
    k = FOOD.get(t.get("amenity")) or FOOD.get(t.get("shop"))
    return k and next((n for q, n in CUISINE if re.search(q, t.get("cuisine") or "")), k)
found, eats = [], []
for o in osmium.FileProcessor(SRC, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.KeyFilter("railway", "public_transport", "aeroway", "shop", "tourism", "natural", "leisure", "amenity")):
    t = o.tags; k = kind(t); e = food(t); name = (t.get("name:en") or t.get("name") or "").strip()
    if not (k or e) or not 4 <= len(name) <= 34 or not name.isascii() or not re.search("[a-z]", name) or t.get("disused") == "yes" or t.get("access") == "private" or SKIP.search(name): continue
    if name.islower(): name = name.title()
    if o.is_node(): lon, lat, size = o.location.lon, o.location.lat, 0
    else:
        g = [(q.lon, q.lat) for q in o.nodes if q.location.valid()]
        if not g: continue
        a = np.array(g); lon, lat = (a.min(0) + a.max(0)) / 2; size = float(np.prod(np.ptp(a, 0)) * 111000 * 105000)
    if k == "park" and size < 6000 or k == "temple" and not (size > 1500 or t.get("wikidata")): continue      # the small ones are everywhere
    x, y = fw.transform(lon, lat); (found if k else eats).append((name, k or e, x, -y, math.sqrt(size) / 2))
# roads an auto can stop on, cut into points every 8 m
MAIN, BAD = 2048, 2 | 4 | 8 | 16 | 32; pts, seen = defaultdict(list), set()
for f in glob.glob(D + "/tiles/*.json"):
    i, j = map(int, f.rsplit("/", 1)[1][:-5].split("_"))
    for r in json.load(open(f))["edges"]:
        if r[0] in seen: continue
        seen.add(r[0])
        if not r[4] & MAIN or r[4] & BAD or not 2 <= r[3] <= 7 or len(r) > 14 and r[14]: continue
        g = np.cumsum(np.array(r[13]).reshape(-1, 2), 0) / 100 + [i * S, j * S]; L = np.r_[0, np.cumsum(np.hypot(*np.diff(g, axis=0).T))]
        if L[-1] < 24: continue
        for s in np.arange(10, L[-1] - 9.9, 8): x, z = np.interp(s, L, g[:, 0]), np.interp(s, L, g[:, 1]); pts[int(x // 100), int(z // 100)].append((x, z, r[0], s, r[3]))
places = [p for p in json.load(open(D + "/places.json")) if p[1] in ("suburb", "neighbourhood", "quarter", "town", "village")]
px = np.array([[p[2], p[3]] for p in places]); wt = np.array([{"suburb": 1, "town": .6, "village": 1, "quarter": 1}.get(p[1], 1.3) for p in places])
def stops(found):                                                                # the nearest kerb for each place, and one record for places mapped twice
    out, kept = [], defaultdict(list)
    for name, k, x, z, r in found:
        key = re.sub("[^a-z]", "", name.lower()); lim = 90 + r; best = None
        if any(math.hypot(x - a, z - b) < 900 for a, b in kept[key]): continue
        n = int(lim // 100) + 1; cx, cz = int(x // 100), int(z // 100)
        for a in range(cx - n, cx + n + 1):
            for b in range(cz - n, cz + n + 1):
                for q in pts.get((a, b), ()):
                    d = math.hypot(q[0] - x, q[1] - z); c = d + (q[4] == 7) * 25                                  # rather not a narrow lane
                    if d < lim and (best is None or c < best[0]): best = (c, q)
        if not best: continue
        kept[key].append((x, z)); q = best[1]; near = places[int(np.argmin(np.hypot(*(px - [x, z]).T) * wt))][0]
        if k in ("station", "metro") and not re.search("station|terminus|metro|monorail", name, re.I): name += " Metro" if k == "metro" else " Station"
        out.append([name, k, near, q[2], round(float(q[3]), 1), round(float(q[0]), 1), round(float(q[1]), 1)])
    return out
ORDER = ["airport", "station", "metro", "hospital", "mall", "college", "bus", "beach", "sight", "market", "cinema", "park", "temple", "hotel"]
out = stops(sorted(found, key=lambda q: (ORDER.index(q[1]), -q[4]))); meals = stops(sorted(eats, key=lambda q: (q[0], q[2], q[3])))
for f, rows in ("ride-places", out), ("food-places", meals): open(f"{D}/{f}.json", "w").write("[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n")
print(len(found), "named,", len(out), "kept", Counter(r[1] for r in out)); print(len(eats), "food places,", len(meals), "kept", Counter(r[1] for r in meals))
