"""Step 4: estimate a height for every building footprint from Google Open Buildings 2.5D Temporal (2023).
usage: python 4_heights.py buildings.parquet heights.npy manifest.json [manifest.json ...]"""
import sys, json, os, time
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif", GDAL_HTTP_MULTIPLEX="YES", GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="1", VSI_CACHE="TRUE")
import numpy as np, shapely, rasterio, pyarrow.parquet as pq
from rasterio.features import rasterize
from rasterio.enums import Resampling
from concurrent.futures import ThreadPoolExecutor
from pyproj import Transformer
src, out, mans = sys.argv[1], sys.argv[2], sys.argv[3:]
g = shapely.from_wkb(pq.read_table(src, columns=["geometry"])["geometry"].to_numpy(zero_copy_only=False))
tf = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
g = shapely.transform(g, lambda c: np.c_[tf.transform(c[:, 0], c[:, 1])])
b = shapely.bounds(g); cx, cy = (b[:, 0] + b[:, 2]) / 2, (b[:, 1] + b[:, 3]) / 2; H = np.full(len(g), np.nan, "f4"); jobs = []
for m in mans:
    M = json.load(open(m)); base = M["uriPrefix"].replace("gs://", "/vsicurl/https://storage.googleapis.com/")
    for ts in M["tilesets"]:
        for s in ts["sources"]:
            a, d = s["affineTransform"], s["dimensions"]; x, y = a["translateX"], a["translateY"]; w, h = d["width"] * a["scaleX"], d["height"] * -a["scaleY"]
            i = np.flatnonzero((cx >= x) & (cx < x + w) & (cy <= y) & (cy > y - h))
            if len(i): jobs.append((base + s["uris"][0], i))
S = 4                                                   # read at 2 m; the data's true resolution is about 4 m
def run(j):
    url, i = j; t = time.time()
    with rasterio.open(url) as r:
        k = 1 + next(n for n, d in enumerate(r.descriptions) if d and "height" in d) if any(r.descriptions) else 2
        A = r.read(k, out_shape=(r.height // S, r.width // S), resampling=Resampling.average); T = r.transform * rasterio.Affine.scale(S); ov = r.overviews(k), r.descriptions
    lab = rasterize(((p, n + 1) for n, p in enumerate(g[i])), out_shape=A.shape, transform=T, dtype="int32", all_touched=True).ravel(); q = np.flatnonzero(lab); l, v = lab[q] - 1, A.ravel()[q]
    o = np.lexsort((v, l)); l, v = l[o], v[o]; st = np.searchsorted(l, np.arange(len(i))); en = np.searchsorted(l, np.arange(len(i)), "right"); ok = en > st
    H[i[ok]] = v[(st + ((en - st) * .75).astype(int)).clip(max=len(v) - 1)][ok]       # 75th percentile inside the footprint
    return url[-20:], len(i), ov, round(time.time() - t, 1)
if __name__ == "__main__":
    lim = int(os.environ.get("LIMIT", 0)); jobs.sort(key=lambda j: -len(j[1])); print("rasters", len(jobs), "buildings", len(g), flush=True)
    with ThreadPoolExecutor(6) as ex:
        for n, r in enumerate(ex.map(run, jobs[:lim] if lim else jobs)): print(n, *r, flush=True) if n < 2 or n % 15 == 0 else None
    np.save(out, H); print("with height", np.isfinite(H).sum(), "percentiles", np.nanpercentile(H, [5, 25, 50, 75, 95, 99, 99.9]))
