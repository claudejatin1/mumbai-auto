"""Step 7: read the written building tiles back and check them. usage: python 7_check_buildings.py datadir"""
import sys, json, gzip, random, numpy as np, shapely
D = sys.argv[1]; m = json.load(open(D + "/manifest.json")); B, S = m["buildings"], m["tileSize"]; T = B["tileSize"]; n = 0; hs = []; bad = 0; polys = []; rnd = random.Random(2); pick = set(map(tuple, (t[:2] for t in rnd.sample(B["tiles"], 60)))) | {tuple(t[:2]) for t in sorted(B["tiles"], key=lambda t: -t[2])[:10]}
for tx, tz, cnt, size in B["tiles"]:
    z = open(f"{D}/buildings/{tx}_{tz}.bin.gz", "rb").read(); assert len(z) == size; b = gzip.decompress(z); N, V, L = np.frombuffer(b, "<u4", 3); o = 12
    def take(t, k):
        global o; a = np.frombuffer(b, t, k, o); o += a.nbytes; return a
    c, ty, h, ba, a0, d = take("u1", N), take("u1", N), take("<u2", N), take("u1", N), take("<u2", N * 2).reshape(-1, 2), take("<i2", (V - N) * 2).reshape(-1, 2)
    assert N == cnt and c.sum() == V and c.min() >= 3 and o + L == len(b) and ty.max() < len(B["types"]); json.loads(b[o:]); n += N; hs.append(h / 10)
    if (tx, tz) in pick:
        e = np.r_[0, np.cumsum(c.astype(int) - 1)]
        for i in range(N): p = np.vstack([[0, 0], np.cumsum(d[e[i]:e[i + 1]], 0)]) + a0[i]; polys.append((shapely.Polygon(p / 10 + [tx * T, tz * T]), h[i] / 10))
assert n == B["count"]; h = np.concatenate(hs); print("buildings", n, "in", len(B["tiles"]), "tiles; height percentiles 5/50/95/99/max", np.percentile(h, [5, 50, 95, 99, 100]))
g = np.array([p for p, _ in polys]); top = np.array([q for _, q in polys]); print("sample", len(g), "invalid outlines", int((~shapely.is_valid(g)).sum())); tr = shapely.STRtree(g); roads = {}
for tx, tz in {(int(np.floor(a * T / S)), int(np.floor(b * T / S))) for a, b in pick}:
    try: E = json.load(open(f"{D}/tiles/{tx}_{tz}.json"))["edges"]
    except FileNotFoundError: continue
    for e in E:
        if len(e) == 14 and not e[4] & 6: roads[e[0]] = np.cumsum(np.array(e[13]).reshape(-1, 2), 0) / 100 + [tx * S, tz * S]
L = shapely.linestrings(np.concatenate(list(roads.values())), indices=np.repeat(np.arange(len(roads)), [len(r) for r in roads.values()])); q = tr.query(L, predicate="intersects"); print("ground roads", len(L), "whose centre line hits a building:", len(set(q[0])))
