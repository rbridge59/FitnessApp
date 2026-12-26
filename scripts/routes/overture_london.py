"""Downloads the open map data for central London that thames_london.py uses, from Overture Maps (built on
OpenStreetMap, © OpenStreetMap contributors, ODbL). About 15 MB, a few seconds.

    pip install pyarrow shapely
    python3 scripts/routes/overture_london.py FOLDER [RELEASE]
"""
import os, pathlib, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor
import pyarrow as pa, pyarrow.compute as pc, pyarrow.fs as fs, pyarrow.parquet as pq

W, S, E, N = -0.135, 51.485, -0.055, 51.520
OUT, RELEASE = pathlib.Path(sys.argv[1]), (sys.argv[2:] or ["2026-12-16.0"])[0]
WANT = [("base", "water"), ("base", "infrastructure"), ("base", "land"), ("base", "land_use"), ("buildings", "building"), ("buildings", "building_part")]

extra = {}
if os.environ.get("HTTPS_PROXY"):
    p = urllib.parse.urlparse(os.environ["HTTPS_PROXY"])
    extra["proxy_options"] = {"scheme": p.scheme, "host": p.hostname, "port": p.port, **({"username": p.username, "password": p.password} if p.username else {})}
if os.environ.get("SSL_CERT_FILE"):
    extra["tls_ca_file_path"] = os.environ["SSL_CERT_FILE"]
s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", **extra)


def part(path):
    """The rows of one file that touch the box, reading only the row groups that can hold any."""
    f = pq.ParquetFile(s3.open_input_file(path))
    md, first = f.metadata, f.metadata.row_group(0)
    cols = {first.column(i).path_in_schema: i for i in range(md.num_columns)}
    groups = []
    for r in range(md.num_row_groups):
        lo = {k: md.row_group(r).column(cols[f"bbox.{k}"]).statistics for k in ("xmin", "xmax", "ymin", "ymax")}
        if any(v is None for v in lo.values()) or (lo["xmin"].min <= E and lo["xmax"].max >= W and lo["ymin"].min <= N and lo["ymax"].max >= S):
            groups.append(r)
    if not groups:
        return None
    t = f.read_row_groups(groups)
    b = t["bbox"].combine_chunks()
    return t.filter(pc.and_(pc.and_(pc.less_equal(b.field("xmin"), E), pc.greater_equal(b.field("xmax"), W)), pc.and_(pc.less_equal(b.field("ymin"), N), pc.greater_equal(b.field("ymax"), S))))


OUT.mkdir(parents=True, exist_ok=True)
for theme, kind in WANT:
    folder = f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={kind}"
    files = [f.path for f in s3.get_file_info(fs.FileSelector(folder)) if f.path.endswith("parquet")]
    with ThreadPoolExecutor(16) as pool:
        found = [t for t in pool.map(part, files) if t is not None and t.num_rows]
    table = pa.concat_tables(found, promote_options="permissive")
    pq.write_table(table, OUT / f"{kind}.parquet")
    print(kind, table.num_rows)
