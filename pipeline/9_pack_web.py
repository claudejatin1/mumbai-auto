"""Bundle tiles into fewer, larger files for hosts that limit the number of files (the claude.ai demo).
usage: python 9_pack_web.py datadir outdir     Copies nothing else: index.html, js/ and vendor/ are used as they are."""
import sys, json, os, base64, collections, shutil
D, W = sys.argv[1:3]; os.makedirs(W, exist_ok=True); m = json.load(open(D + "/manifest.json"))
def pack(folder, tiles, n, ext, out=None):
    out = out or folder; shutil.rmtree(f"{W}/{out}", ignore_errors=True); os.makedirs(f"{W}/{out}"); P = collections.defaultdict(list)
    for t in tiles:
        b = open(f"{D}/{folder}/{t[0]}_{t[1]}{ext}", "rb").read(); P[t[0] // n, t[1] // n].append(f'"{t[0]}_{t[1]}":' + (json.dumps(base64.b64encode(b).decode()) if ext.endswith("gz") else b.decode()))
    for k, v in P.items(): open(f"{W}/{out}/{k[0]}_{k[1]}.json", "w").write("{" + ",\n".join(v) + "}")
    s = [os.path.getsize(f"{W}/{out}/{f}") for f in os.listdir(f"{W}/{out}")]; print(out, len(s), "files, largest MB", round(max(s) / 1e6, 1), "total", round(sum(s) / 1e6, 1))
pack("tiles", m["tiles"], 3, ".json", "packs"); m["packSize"] = 3
for k, n, e in (("buildings", 6, ".bin.gz"), ("water", 6, ".json")): pack(k, m[k]["tiles"], n, e); m[k]["packSize"] = n
if "scenery" in m: pack("land", m["tiles"], 6, ".bin.gz"); pack("objects", m["scenery"]["objects"], 6, ".json"); m["scenery"]["packSize"] = 6
for f in ("overview.json", "places.json", "ride-places.json", "food-places.json", "water.json"): shutil.copy(f"{D}/{f}", W)
json.dump([base64.b64encode(open(D + "/graph.bin", "rb").read()).decode()], open(W + "/graph.json", "w")); m["graph"]["file"] = "graph.json"
json.dump(m, open(W + "/manifest.json", "w"), separators=(",", ":"), ensure_ascii=False)
