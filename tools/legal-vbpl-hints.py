"""Build ID hints only. Source: Vietnamese Legal Documents, Thịnh Ngô (CC BY 4.0).
https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents/tree/8977887f17be2defae4c5171d55562e1cde7d695
https://creativecommons.org/licenses/by/4.0/
Run with uv run --with duckdb python tools/legal-vbpl-hints.py legacy/metadata.parquet data/metadata.parquet
"""
import gzip
import hashlib
import json
import sys
from pathlib import Path

import duckdb


def metadata(path, digest):
    if hashlib.sha256(Path(path).read_bytes()).hexdigest() != digest:
        raise ValueError("Unexpected metadata version")
    return duckdb.read_parquet(path)


m = metadata(sys.argv[1], "ca43df8977e66e029b8106163e00f3567376ee5cd4ad19ad0e6e048de48c95f5")
v = metadata(sys.argv[2], "d7278e8b911a3a37bde871e24f4061f5beed651bb5f4ee177e2504f0633903fa")
pairs = duckdb.sql("""
    SELECT m.id, min(v.id)
    FROM m JOIN v
      ON upper(replace(m.document_number, ' ', '')) = upper(replace(v.so_ky_hieu, ' ', ''))
     AND try_cast(m.issuance_date AS DATE) = try_strptime(v.ngay_ban_hanh, '%d/%m/%Y')
     AND upper(replace(m.issuing_authority, ' ', '')) = upper(replace(v.co_quan_ban_hanh, ' ', ''))
    GROUP BY m.id HAVING count(DISTINCT v.id) = 1
    ORDER BY m.id
""")
hints = {"legacy:" + str(k): str(vb) for k, vb in pairs.fetchall()}
Path("server/assets/legal/vbpl-hints-20260723.json.gz").write_bytes(
    gzip.compress(json.dumps(hints, separators=(",", ":")).encode(), mtime=0)
)
