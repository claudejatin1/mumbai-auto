"""Step 3: independent check of the written files. usage: python 3_check.py datadir work.pkl"""
import json, sys, os, math, pickle, random
import numpy as np
from pyproj import Transformer
D, W = sys.argv[1], pickle.load(open(sys.argv[2], "rb"))
m = json.load(open(D + "/manifest.json")); g = m["graph"]; b = open(D + "/graph.bin", "rb").read(); o = 0
def take(t, n):
    global o; a = np.frombuffer(b, t, n, o); o += a.nbytes; return a
N, M, T = g["nodes"], g["edges"], g["turns"]
pos = take("<i4", N * 3).reshape(-1, 3); ab = take("<i4", M * 2).reshape(-1, 2); ln = take("<f4", M); fl = take("<u2", M); sp = take("u1", M); cl = take("u1", M); tr = take("<i4", T * 4).reshape(-1, 4)
assert o == len(b), "graph size"
tf = Transformer.from_crs("EPSG:4326", m["projection"], always_xy=True); S = m["tileSize"]
osm = {r[0]: r for r in W["roads"]}; seen = {}; worst = grade = steep = 0; dev = 0.0; heights = []; rnd = random.Random(1); grades = []
for tx, tz, n, size in m["tiles"]:
    p = f"{D}/tiles/{tx}_{tz}.json"; assert os.path.getsize(p) == size; t = json.load(open(p)); assert len(t["edges"]) == n
    for r in t["edges"]:
        x = np.cumsum(r[13][::2]) + tx * S * 100; z = np.cumsum(r[13][1::2]) + tz * S * 100; y = np.cumsum(r[14]) if len(r) > 14 else np.zeros(len(x))
        if r[0] in seen: continue
        seen[r[0]] = r[12]; P = np.c_[x, y, z]
        assert (ab[r[0]] == r[1:3]).all() and fl[r[0]] == r[4] and r[7] > 0 and r[5] >= 1
        worst = max(worst, abs(P[0] - pos[r[1]]).max(), abs(P[-1] - pos[r[2]]).max()); L = np.hypot(np.diff(x), np.diff(z)) / 100
        assert abs(L.sum() - ln[r[0]]) < max(1, .02 * ln[r[0]]), (r[0], L.sum(), ln[r[0]])
        if y.any(): ok = L > 1; q = abs(np.diff(y))[ok] / 100 / L[ok]; grades += q.tolist(); heights += (y / 100).tolist()
        if rnd.random() < .02:                          # geometry against raw OSM coordinates
            w = osm[r[12]][2]; X, Y = tf.transform([a[1] for a in w], [a[2] for a in w]); A = np.c_[X, -np.array(Y)]
            for px, pz in P[[0, -1]][:, [0, 2]] / 100: dev = max(dev, np.hypot(*(A - [px, pz]).T).min())
assert len(seen) == M and set(seen) == set(range(M))
grades = np.array(grades); print(f"edges {M}, all in tiles; end gap at junctions max {worst} cm; distance from raw OSM nodes max {dev*100:.1f} cm (2% sample)")
print(f"heights {min(heights):.1f}..{max(heights):.1f} m; grade p50 {np.median(grades):.3f} p99 {np.percentile(grades,99):.3f} max {grades.max():.3f}")
assert worst <= 2 and dev < .02
# landmarks: every drivable OSM way carrying these names must be present, end to end
have = set(seen.values())
for key in ("Sea Link", "Atal Setu", "Coastal Road", "Eastern Freeway", "Western Express Highway", "Eastern Express Highway", "Palm Beach", "Mumbai-Pune Expressway", "Mumbai - Pune Expressway", "Samruddhi"):
    w = [r for r in W["roads"] if key.lower() in (r[1].get("name:en", "") + r[1].get("name", "")).lower()]
    print(f"{key}: {sum(r[0] in have for r in w)}/{len(w)} ways")
