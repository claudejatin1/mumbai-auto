"""Download the building footprints used by steps 4 and 6 from Overture Maps (public bucket, no account needed).
usage: python get_buildings.py buildings.parquet [release]"""
import sys, pyarrow.fs as fs, pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.parquet as pq
rel = sys.argv[2] if len(sys.argv) > 2 else "2026-12-16.0"; f = lambda a: pc.field("bbox", a)
s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
d = ds.dataset(f"overturemaps-us-west-2/release/{rel}/theme=buildings/type=building/", filesystem=s3)
t = d.to_table(columns=["names", "sources", "height", "min_height", "is_underground", "num_floors", "subtype", "class", "geometry"], filter=(f("xmin") < 73.55) & (f("xmax") > 72.6) & (f("ymin") < 20.0) & (f("ymax") > 18.4), fragment_readahead=64)
pq.write_table(t, sys.argv[1]); print(t.num_rows, "buildings")
