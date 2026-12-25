"""Step 2: turn parsed OSM data into a connected, elevated, tiled road network.
usage: python 2_build.py work.pkl outdir"""
import sys, pickle, json, math, os, heapq, shutil
from collections import defaultdict, Counter
import numpy as np
from pyproj import Transformer
from shapely import STRtree, prepare, contains_xy, linestrings
from shapely.geometry import LineString, Polygon, box, MultiPolygon
from shapely.ops import unary_union, transform as shp_transform, polygonize
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

SRC, OUT = sys.argv[1:3]
SNAPSHOT = "2026-12-21"
LON0, LAT0 = 72.95, 19.05                      # game origin (x=0, z=0)
PROJ = f"+proj=tmerc +lat_0={LAT0} +lon_0={LON0} +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m"
TILE = 4000                                    # metres
CLEAR, GRADE, LEVEL = 6.5, 0.06, 7.0           # metres of clearance, ramp slope, height per OSM layer
MMR = {"Mumbai City", "Mumbai Suburban", "Thane", "Kalyan", "Bhiwandi", "Ulhasnagar", "Ambarnath",
       "Vasai", "Palghar", "Uran", "Panvel", "Karjat", "Khalapur", "Pen", "Alibag"}

CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
           "living_street", "service", "track"]
#            two-way lanes, one-way lanes, lane width m, km/h
DEF = {"motorway": (6, 3, 3.6, 80), "trunk": (4, 2, 3.5, 60), "primary": (2, 2, 3.4, 50),
       "secondary": (2, 2, 3.2, 45), "tertiary": (2, 1, 3.1, 40), "unclassified": (2, 1, 2.9, 30),
       "residential": (2, 1, 2.75, 25), "living_street": (1, 1, 3.6, 15), "service": (1, 1, 3.5, 15), "track": (1, 1, 3.0, 15)}
F = dict(oneway=1, bridge=2, tunnel=4, link=8, roundabout=16, private=32, toll=64, unpaved=128,
         lanesTagged=256, speedTagged=512, lit=1024, main=2048, widthTagged=4096)

W = pickle.load(open(SRC, "rb"))
tf = Transformer.from_crs("EPSG:4326", PROJ, always_xy=True)
proj = lambda lon, lat: tf.transform(lon, lat)

# ---- boundary -------------------------------------------------------------------------------
def norm(n):
    n = (n or "").replace(" District", "").replace(" Taluka", "").replace(" Subdistrict", "").replace(" taluka", "").strip()
    return {"Ambernath": "Ambarnath", "Alibaug": "Alibag", "Mumbai": "Mumbai City", "Bombay Suburban": "Mumbai Suburban"}.get(n, n)
parts = {}
for i, (n, lv, comp, poly) in W["admin"].items():
    k = norm(n)
    if poly is None or poly.is_empty or not comp or k not in MMR: continue
    if lv == ("5" if k.startswith("Mumbai") else "6"): parts[k] = shp_transform(proj, poly)
print("boundary parts:", {k: round(v.area / 1e6) for k, v in parts.items()}, "missing:", MMR - set(parts))
if MMR - set(parts): sys.exit("boundary incomplete")
region = unary_union([p.buffer(1) for p in parts.values()])
print("area km2", round(sum(p.area for p in parts.values()) / 1e6))
prepare(region)

# ---- sea ------------------------------------------------------------------------------------
# water: sea from coastline (OSM keeps land on the left), plus lakes, creeks and rivers
bx = region.buffer(3000).envelope
cl = []
for gline in W["coast"]:
    x, y = proj(np.array([p[1] for p in gline]), np.array([p[2] for p in gline])); cl.append(LineString(np.c_[x, y]))
cu = unary_union(cl).intersection(bx); faces = list(polygonize(unary_union([cu, bx.boundary]))); sea = []
ct = STRtree(cl)
for f_ in faces:
    vote = 0
    for li in ct.query(f_, predicate="intersects"):
        cs = np.array(cl[li].coords)
        mid = (cs[1:] + cs[:-1]) / 2; dv = cs[1:] - cs[:-1]; L = np.hypot(*dv.T); ok = L > 1; mid, dv, L = mid[ok], dv[ok], L[ok]
        nrm = np.c_[-dv[:, 1], dv[:, 0]] / L[:, None]
        vote += int(contains_xy(f_, *(mid - nrm * .5).T).sum()) - int(contains_xy(f_, *(mid + nrm * .5).T).sum())
    if vote > 0: sea.append(f_)
# boundaries stop at the shore, so offshore bridges (Bandra-Worli Sea Link, Coastal Road) need the sea added
sea_all = unary_union(sea); cover = unary_union([region, sea_all.intersection(region.buffer(6000))]); prepare(cover)

# ---- roads -> edges -------------------------------------------------------------------------
def num(s, d=None):
    try: return float(str(s).split(";")[0].split("|")[0].replace("m", "").strip())
    except ValueError: return d

def attrs(t):
    hw = t["highway"]; link = hw.endswith("_link"); c = hw.replace("_link", "")
    if c == "road": c = "unclassified"
    if t.get("motor_vehicle") == "no" or t.get("motorcar") == "no" and t.get("motorcycle") == "no" or t.get("vehicle") == "no": return None
    two, one, lw, sp = DEF[c]
    ow = t.get("oneway"); rnd = t.get("junction") in ("roundabout", "circular")
    d = -1 if ow == "-1" else 1 if ow in ("yes", "1", "true") or (ow is None and (rnd or c == "motorway")) else 0
    f = 0; n = num(t.get("lanes"))
    if n and 1 <= n <= 16: n = int(n); f |= F["lanesTagged"]
    else: n = (1 if link else one) if d else two
    if d: lf, lb = n, 0
    else:
        a, b = num(t.get("lanes:forward")), num(t.get("lanes:backward"))
        if a and b: lf, lb = int(a), int(b)
        elif n == 1: lf, lb = 1, 0                     # single shared lane, still two-way
        else: lf, lb = (n + 1) // 2, n // 2
    if link: sp = min(sp, 40)
    ms = t.get("maxspeed", ""); m = num(ms.replace("km/h", "").replace("kmph", "").replace("mph", ""))
    if m and 5 <= m <= 140: sp = round(m * 1.609) if "mph" in ms else round(m); f |= F["speedTagged"]
    w = num(t.get("width"))
    if w and 2 <= w <= 60: f |= F["widthTagged"]
    else: w = round((lf + lb) * lw + (0 if c in ("service", "living_street", "track") else 1.0), 1)
    br = t.get("bridge", "no") != "no"; tu = t.get("tunnel", "no") not in ("no", "building_passage")
    ly = num(t.get("layer")); ly = int(ly) if ly is not None and abs(ly) <= 5 else (1 if br else -1 if tu else 0)
    if br and ly == 0: ly = 1                          # a bridge still has to clear what is under it
    if tu and ly >= 0: ly = -1
    if not br and not tu and ly < 0: ly = 0 if not t.get("tunnel") else ly
    for k, v in (("oneway", d), ("bridge", br), ("tunnel", tu), ("link", link), ("roundabout", rnd),
                 ("private", t.get("access") in ("private", "no", "military")), ("toll", t.get("toll") == "yes"),
                 ("unpaved", c == "track" or t.get("surface") in ("unpaved", "gravel", "dirt", "ground", "earth", "sand", "mud", "compacted", "fine_gravel", "grass")),
                 ("lit", t.get("lit") == "yes")):
        if v: f |= F[k]
    return dict(c=CLASSES.index(c), f=f, d=d, lf=lf, lb=lb, w=w, s=sp, l=ly, n=t.get("name:en") or t.get("name") or "", r=t.get("ref") or "")

P = {}                                                  # osm node -> (x, z)
def pts(g):
    x, y = proj(np.array([p[1] for p in g]), np.array([p[2] for p in g]))
    for p, a, b in zip(g, x, y): P[p[0]] = (float(a), float(-b))
use = Counter(); kept = []
for oid, t, g in W["roads"]:
    a = attrs(t)
    if not a: continue
    ids = [g[0][0]] + [q[0] for p, q in zip(g, g[1:]) if p[0] != q[0]]
    if len(ids) < 2: continue
    pts(g)
    if a["d"] == -1: ids.reverse()
    kept.append((oid, a, ids)); use.update(ids); use[ids[0]] += 1; use[ids[-1]] += 1
allp = list(P); xy = np.array([P[i] for i in allp]); inside = dict(zip(allp, contains_xy(cover, xy[:, 0], -xy[:, 1])))
E = []
for oid, a, ids in kept:
    s = 0
    for i in range(1, len(ids)):
        if use[ids[i]] > 1 or i == len(ids) - 1:
            seg = ids[s:i + 1]; s = i
            cuts = [seg]
            if seg[0] == seg[-1]:                       # closed loop: cut so no edge starts and ends on one node
                m = len(seg) // 2
                if len(seg) < 4: continue
                cuts = [seg[:m + 1], seg[m:]]
            for q in cuts:
                if any(inside[k] for k in q): E.append(dict(a, o=oid, ids=q))
print("edges", len(E))

# ---- connectivity ---------------------------------------------------------------------------
def index(E):
    nid = {}
    for e in E:
        for k in (e["ids"][0], e["ids"][-1]): nid.setdefault(k, len(nid))
    return nid
nid = index(E)
def comps(E, strong):
    r, c = [], []
    for e in E:
        a, b = nid[e["ids"][0]], nid[e["ids"][-1]]; r.append(a); c.append(b)
        if not e["d"]: r.append(b); c.append(a)
    return connected_components(coo_matrix((np.ones(len(r)), (r, c)), shape=(len(nid),) * 2), directed=True, connection="strong" if strong else "weak")[1]
lab = comps(E, False); big = np.bincount(lab).argmax()
island = sum(lab[nid[e["ids"][0]]] != big for e in E)
sl = comps(E, True); sb = np.bincount(sl).argmax()
for e in E:
    if sl[nid[e["ids"][0]]] == sb and sl[nid[e["ids"][-1]]] == sb: e["f"] |= F["main"]
print("edges off the main network", island, "| in fully drivable core", sum(bool(e["f"] & F["main"]) for e in E))

# ---- grade separation -----------------------------------------------------------------------
# Every vertex gets a key; junction vertices are shared between edges, so heights stay continuous.
for e in E: e["v"] = [(k, *P[k]) for k in e["ids"]]
elev = [i for i, e in enumerate(E) if e["l"] != 0]
segs, own = [], []
def addseg(pts_, o):
    for j in range(len(pts_) - 1): segs.append((pts_[j], pts_[j + 1])); own.append((o, j))
for i, e in enumerate(E): addseg([v[1:] for v in e["v"]], ("e", i))
R = []
for oid, t, g in W["rails"]:
    x, y = proj(np.array([p[1] for p in g]), np.array([p[2] for p in g]))
    br = t.get("bridge", "no") != "no"; tu = t.get("tunnel", "no") != "no"; ly = num(t.get("layer"))
    ly = int(ly) if ly is not None else 1 if br else -1 if tu else 0
    if br and ly <= 0: ly = 1
    R.append((ly, set(p[0] for p in g))); addseg(list(zip(x.tolist(), (-y).tolist())), ("r", len(R) - 1))
SG = linestrings(np.array(segs)); tree = STRtree(SG)
qi = [k for k, (o, j) in enumerate(own) if o[0] == "e" and E[o[1]]["l"] != 0]
a, b = tree.query(SG[qi], predicate="intersects")
lay = lambda o: E[o[1]]["l"] if o[0] == "e" else R[o[1]][0]
cross, seen, same = [], set(), 0
ins = defaultdict(list)
for i, k2 in zip(a, b):
    k1 = qi[i]
    if (k2, k1) in seen or k1 == k2: continue
    seen.add((k1, k2))
    (o1, j1), (o2, j2) = own[k1], own[k2]
    if o1 == o2: continue
    s1, s2 = E[o1[1]]["v"][j1:j1 + 2], None
    if o2[0] == "e":
        s2 = E[o2[1]]["v"][j2:j2 + 2]
        if {v[0] for v in s1} & {v[0] for v in s2}: continue
    elif {v[0] for v in s1} & R[o2[1]][1]: continue
    if lay(o1) == lay(o2): same += 1; continue
    p = SG[k1].intersection(SG[k2])
    if p.geom_type != "Point": continue
    n = len(cross); u = (o1, o2) if lay(o1) > lay(o2) else (o2, o1); cross.append(u)
    for o, j in ((o1, j1), (o2, j2)):
        if o[0] == "e": ins[(o[1], j)].append((("x", n, o[1]), p.x, p.y))
print("grade-separated crossings", len(cross), "| same-layer overlaps ignored", same)

def subdivide(e, i, step):
    out = [e["v"][0]]
    for j in range(len(e["v"]) - 1):
        p, q = e["v"][j], e["v"][j + 1]
        mid = sorted(ins.get((i, j), []), key=lambda m: math.hypot(m[1] - p[1], m[2] - p[2]))
        chain = [p] + mid + [q]
        for a_, b_ in zip(chain, chain[1:]):
            L = math.hypot(b_[1] - a_[1], b_[2] - a_[2]); n = max(1, math.ceil(L / step))
            for m in range(1, n): out.append((("d", i, j, a_[0], m), a_[1] + (b_[1] - a_[1]) * m / n, a_[2] + (b_[2] - a_[2]) * m / n))
            out.append(b_)
    return out

def reach(src, adj, grade):                             # upper envelope of ramps falling away from each source
    h = {}; q = [(-v, k) for k, v in src.items() if v > 0]; heapq.heapify(q)
    while q:
        v, k = heapq.heappop(q); v = -v
        if h.get(k, 0) >= v: continue
        h[k] = v
        for m, L in adj.get(k, ()):
            w = v - grade * L
            if w > 0.05 and h.get(m, 0) < w: heapq.heappush(q, (-w, m))
    return h

# edges that may leave the ground: anything on a layer, plus everything within ramp distance of it
lifted = set(elev) | {i for i, j in ins}
near = set(lifted); front = {k for i in lifted for k in (E[i]["ids"][0], E[i]["ids"][-1])}; dist = {k: 0 for k in front}
at = defaultdict(list)
for i, e in enumerate(E):
    e["len"] = sum(math.hypot(q[1] - p[1], q[2] - p[2]) for p, q in zip(e["v"], e["v"][1:]))
    at[e["ids"][0]].append(i); at[e["ids"][-1]].append(i)
q = [(0, k) for k in front]
while q:
    d, k = heapq.heappop(q)
    if d > dist.get(k, 1e9): continue
    for i in at[k]:
        near.add(i); e = E[i]; m = e["ids"][-1] if e["ids"][0] == k else e["ids"][0]
        if d + e["len"] < min(700, dist.get(m, 1e9)): dist[m] = d + e["len"]; heapq.heappush(q, (dist[m], m))
adj, adjB = defaultdict(list), defaultdict(list)
for i in near:
    e = E[i]; e["v"] = subdivide(e, i, 20)
    for p, q_ in zip(e["v"], e["v"][1:]):
        L = math.hypot(p[1] - q_[1], p[2] - q_[2])
        for A in ((adj, adjB) if e["l"] != 0 else (adj,)): A[p[0]].append((q_[0], L)); A[q_[0]].append((p[0], L))
# base height of bridges / depth of tunnels: climbs from each end towards the layer height
edge_nodes = [k for i in elev for k in (E[i]["ids"][0], E[i]["ids"][-1]) if any(E[j]["l"] == 0 for j in at[k])]
D = {k: 0.0 for k in edge_nodes}; q = [(0.0, i, k) for i, k in enumerate(D)]; cnt = len(q)
while q:
    d, _, k = heapq.heappop(q)
    if d > D[k]: continue
    for m, L in adjB[k]:
        if d + L < D.get(m, 1e9): D[m] = d + L; cnt += 1; heapq.heappush(q, (d + L, cnt, m))
up0, dn0 = {}, {}
for i in elev:
    e = E[i]
    for v in e["v"]:
        h = min(LEVEL * abs(e["l"]), 0.045 * D.get(v[0], 1e9)); T = up0 if e["l"] > 0 else dn0
        T[v[0]] = max(T.get(v[0], 0), h)
ids = {}; key = lambda k: ids.setdefault(k, len(ids))
A2 = {key(k): [(key(m), L) for m, L in v] for k, v in adj.items()}
su = {key(k): v for k, v in up0.items()}; sd = {key(k): v for k, v in dn0.items()}
hyp = lambda o, n: (LEVEL * R[o[1]][0]) if o[0] == "r" else H(ids[("x", n, o[1])])
up, dn = reach(su, A2, GRADE), reach(sd, A2, GRADE)
H = lambda k: up.get(k, 0) - dn.get(k, 0)
for it in range(10):
    bad = 0
    for n, (hi, lo) in enumerate(cross):
        gap = hyp(hi, n) - hyp(lo, n)
        if gap >= CLEAR - 0.3: continue
        bad += 1
        if lay(lo) < 0 and lo[0] == "e": k = ids[("x", n, lo[1])]; sd[k] = min(CLEAR + LEVEL * (-1 - lay(lo)) + 4, dn.get(k, 0) + CLEAR - gap)
        elif hi[0] == "e": k = ids[("x", n, hi[1])]; su[k] = min(CLEAR + LEVEL * max(0, lay(lo)) + 4, up.get(k, 0) + CLEAR - gap)
    if not bad: break
    up, dn = reach(su, A2, GRADE), reach(sd, A2, GRADE)
worst = sorted(((abs(hyp(o, n)), o, n) for n, c_ in enumerate(cross) for o in c_ if o[0] == "e"), key=lambda q: -q[0])[:400]
ex = {}
for h, o, n in worst: ex.setdefault(o[1], (round(h, 1), E[o[1]]["l"], E[o[1]]["n"], E[o[1]]["o"], round(D.get(E[o[1]]["ids"][0], -1))))
print("extremes", list(ex.values())[:14])
print("unresolved", [[(o[0], lay(o), round(hyp(o, n), 1), (E[o[1]]["n"], E[o[1]]["o"]) if o[0] == "e" else "") for o in c_] for n, c_ in enumerate(cross) if hyp(c_[0], n) - hyp(c_[1], n) < 5 and not (c_[0][0] == "r" and lay(c_[1]) == 0)][:8])
gaps = np.array([hyp(hi, n) - hyp(lo, n) for n, (hi, lo) in enumerate(cross) if not (hi[0] == "r" and lay(lo) == 0)])
print("clearance >=5 m at", int((gaps >= 5).sum()), "of", len(gaps), "crossings; rounds", it + 1)
for i in near:
    e = E[i]; y = [H(ids[v[0]]) for v in e["v"]]
    if any(y): e["y"] = y
    else:                                               # flat after all: drop helper points, keep OSM geometry
        o = set(e["ids"]); e["v"] = [v for v in e["v"] if v[0] in o]
print("edges with height", sum("y" in e for e in E))
def ny(e, end): return e["y"][end] if "y" in e else 0.0

# ---- final geometry, lengths, nodes ---------------------------------------------------------
E.sort(key=lambda e: (math.floor(e["v"][0][1] / TILE), math.floor(e["v"][0][2] / TILE), e["c"]))
nid = index(E); N = len(nid); node = np.zeros((N, 3)); deg = np.zeros(N, int); nodeflag = np.zeros(N, int)
for i, e in enumerate(E):
    e["id"] = i; e["a"], e["b"] = nid[e["ids"][0]], nid[e["ids"][-1]]
    e["len"] = sum(math.hypot(q[1] - p[1], q[2] - p[2]) for p, q in zip(e["v"], e["v"][1:]))
    for k, end in ((e["a"], 0), (e["b"], -1)): node[k] = (e["v"][end][1], ny(e, end), e["v"][end][2]); deg[k] += 1

# ---- turn restrictions ----------------------------------------------------------------------
byway = defaultdict(list)
for e in E: byway[e["o"]].append(e)
turns, skipped = [], 0
for kind, mem, exc in W["restr"]:
    if "motorcar" in exc: continue
    via = [r for t, r, ro in mem if ro == "via" and t == "n"]
    if len(via) != 1 or via[0] not in nid: skipped += 1; continue
    v = nid[via[0]]
    fr = [e["id"] for t, r, ro in mem if ro == "from" for e in byway.get(r, []) if (e["b"] == v or (e["a"] == v and not e["d"]))]
    to = [e["id"] for t, r, ro in mem if ro == "to" for e in byway.get(r, []) if (e["a"] == v or (e["b"] == v and not e["d"]))]
    if not fr or not to: skipped += 1; continue
    turns += [[x, v, y, 1 if kind.startswith("only") else 0] for x in fr for y in to]
print("turn rules", len(turns), "skipped", skipped)

# ---- write ----------------------------------------------------------------------------------
shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT + "/tiles")
def dump(p, o):
    s = json.dumps(o, separators=(",", ":"), ensure_ascii=False); open(f"{OUT}/{p}", "w", encoding="utf8").write(s); return len(s.encode())
tiles, tp = defaultdict(set), defaultdict(list)
for i, e in enumerate(E):
    xs = [v[1] for v in e["v"]]; zs = [v[2] for v in e["v"]]
    a, b = [(math.floor(min(q) / TILE), math.floor(max(q) / TILE)) for q in (xs, zs)]
    if a[0] == a[1] and b[0] == b[1]: tiles[(a[0], b[0])].add(i)
    else:
        for p, q in zip(e["v"], e["v"][1:]):
            n = max(1, int(math.hypot(q[1] - p[1], q[2] - p[2]) // 200))
            for m in range(n + 1): tiles[(math.floor((p[1] + (q[1] - p[1]) * m / n) / TILE), math.floor((p[2] + (q[2] - p[2]) * m / n) / TILE))].add(i)
PK = ["traffic_signals", "crossing", "toll_booth", "stop", "give_way", "speed_camera", "bus_stop", "level_crossing", "speed_bump"]
eat = {}
for i, e in enumerate(E):
    for k in e["ids"]: eat.setdefault(k, i)
np_ = 0
for oid, (k, lon, lat, nm) in W["points"].items():
    if oid not in eat: continue
    e = E[eat[oid]]; j = next(j for j, v in enumerate(e["v"]) if v[0] == oid); x, z = e["v"][j][1:]
    y = e["y"][j] if "y" in e else 0; np_ += 1
    if oid in nid and k == "traffic_signals": nodeflag[nid[oid]] |= 1
    tp[(math.floor(x / TILE), math.floor(z / TILE))].append([PK.index(k), round(x * 10), round(y * 10), round(z * 10), e["id"]])
def delta(v, o):
    r = []; p = o
    for a in v: r.append(a - p); p = a
    return r
index_ = []
for (tx, tz), s in sorted(tiles.items()):
    names, recs = {"": 0}, []
    for i in sorted(s):
        e = E[i]; X = delta([round(v[1] * 100) for v in e["v"]], tx * TILE * 100); Z = delta([round(v[2] * 100) for v in e["v"]], tz * TILE * 100)
        r = [e["id"], e["a"], e["b"], e["c"], e["f"], e["lf"], e["lb"], round(e["w"] * 10), e["s"], e["l"],
             names.setdefault(e["n"], len(names)), names.setdefault(e["r"], len(names)), e["o"], [c for q in zip(X, Z) for c in q]]
        if "y" in e: r.append(delta([round(h * 100) for h in e["y"]], 0))
        recs.append(r)
    b = dump(f"tiles/{tx}_{tz}.json", dict(names=list(names), edges=recs, points=tp.get((tx, tz), [])))
    index_.append([tx, tz, len(recs), b])
# whole-region routing graph, little-endian typed arrays
g = np.array([[e["a"], e["b"]] for e in E], "<i4")
blob = b"".join([(node * 100).round().astype("<i4").tobytes(), g.tobytes(), np.array([e["len"] for e in E], "<f4").tobytes(),
                 np.array([e["f"] for e in E], "<u2").tobytes(), np.array([e["s"] for e in E], "u1").tobytes(), np.array([e["c"] for e in E], "u1").tobytes(),
                 np.array(turns, "<i4").reshape(-1, 4).tobytes()])
open(OUT + "/graph.bin", "wb").write(blob)
# overview map: main roads, simplified to 12 m
ov = []
for e in E:
    if e["c"] <= 3 and not e["f"] & F["link"]:
        q = LineString([v[1:] for v in e["v"]]).simplify(12).coords; ov.append([e["c"], [round(c) for p in q for c in p]])
dump("overview.json", ov)
# water: sea plus lakes, creeks and rivers
wat = [shp_transform(proj, w).buffer(0) for w in W["water"] if w is not None and not w.is_empty]
wat = unary_union(sea + [w for w in wat if w.area > 15000 and w.intersects(bx)]).intersection(bx)
polys = []
for p in getattr(wat, "geoms", [wat]):
    if p.geom_type != "Polygon": continue
    p = p.simplify(10)
    if p.is_empty or p.geom_type != "Polygon" or p.area < 15000: continue
    polys.append([[round(c) for x, y in r.coords[:-1] for c in (x, -y)] for r in [p.exterior] + [h for h in p.interiors if Polygon(h).area > 8000]])
dump("water.json", polys)
print("water polygons", len(polys), "sea km2", round(sum(s.area for s in sea) / 1e6))
rank = ["city", "town", "suburb", "quarter", "neighbourhood", "island", "village"]; pl = []
for k, n, lon, lat in W["places"]:
    x, y = proj(lon, lat)
    if contains_xy(region, x, y): pl.append([n, k, round(x), round(-y)])
pl.sort(key=lambda p: (rank.index(p[1]), p[0])); dump("places.json", pl)
bd = region.simplify(60); bd = [[round(c) for x, y in p.exterior.coords for c in (x, -y)] for p in getattr(bd, "geoms", [bd]) if p.area > 1e6]
km = Counter()
for e in E: km[CLASSES[e["c"]]] += e["len"] / 1000
bb = [math.floor(node[:, 0].min()), math.floor(node[:, 2].min()), math.ceil(node[:, 0].max()), math.ceil(node[:, 2].max())]
stats = dict(edges=len(E), nodes=N, vertices=sum(len(e["v"]) for e in E), km=round(sum(km.values())), kmByClass={k: round(v) for k, v in km.items()},
             bridges=sum(bool(e["f"] & 2) for e in E), tunnels=sum(bool(e["f"] & 4) for e in E), oneway=sum(bool(e["f"] & 1) for e in E),
             lanesTagged=sum(bool(e["f"] & 256) for e in E), speedTagged=sum(bool(e["f"] & 512) for e in E), mainEdges=sum(bool(e["f"] & 2048) for e in E),
             points=np_, turnRules=len(turns), crossings=len(gaps), crossingsClear=int((gaps >= 5).sum()))
dump("manifest.json", dict(version=1, name="Mumbai Metropolitan Region roads", snapshot=SNAPSHOT, attribution="© OpenStreetMap contributors",
     licence="ODbL 1.0", licenceUrl="https://www.openstreetmap.org/copyright", origin=dict(lon=LON0, lat=LAT0), projection=PROJ,
     axes="x = east, y = up, z = south; metres", tileSize=TILE, driveOn="left", classes=CLASSES, flags=F, pointKinds=PK, bounds=bb,
     graph=dict(file="graph.bin", nodes=N, edges=len(E), turns=len(turns)),
     edgeFields="id,fromNode,toNode,class,flags,lanesForward,lanesBackward,width_dm,speed_kmh,layer,nameIndex,refIndex,osmWayId,xz_cm_delta,y_cm_delta?".split(","),
     tiles=index_, boundary=bd, stats=stats))
print(json.dumps(stats)); sz = [t[3] for t in index_]
print("tiles", len(sz), "max kB", max(sz) // 1000, "total MB", sum(sz) / 1e6, "graph MB", len(blob) / 1e6)
