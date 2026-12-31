"""Build VBPL lookup hints from the supplemental RAG rows actually imported.
Source: Vietnamese Legal Documents, Thịnh Ngô (CC BY 4.0), filtered and joined.
https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents/tree/8977887f17be2defae4c5171d55562e1cde7d695
https://creativecommons.org/licenses/by/4.0/
Run: uv run --with duckdb python tools/legal-vbpl-hints.py Igen-Legal-RAG-20260723.zip data/metadata.parquet
"""
import gzip
import hashlib
import json
import re
import sys
import unicodedata
import zipfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path

import duckdb


def key(value):
    return "".join(unicodedata.normalize("NFC", value or "").upper().split())


def symbol(value):
    return key(value).replace("Ð", "Đ").replace("–", "-").replace("‑", "-")


def build(archive, metadata):
    digest = hashlib.sha256(Path(metadata).read_bytes()).hexdigest()
    if digest != "d7278e8b911a3a37bde871e24f4061f5beed651bb5f4ee177e2504f0633903fa":
        raise ValueError("Unexpected VBPL metadata version")
    lookup = defaultdict(set)
    for doc, number, issued, agency in duckdb.read_parquet(metadata).project(
        "id, so_ky_hieu, ngay_ban_hanh, co_quan_ban_hanh"
    ).fetchall():
        if not all((doc, number, issued, agency)):
            continue
        try:
            day = datetime.strptime(issued, "%d/%m/%Y").date().isoformat()
        except ValueError:
            continue
        lookup[symbol(number), day, key(agency)].add(str(doc))

    hints, seen = {}, set()
    with zipfile.ZipFile(archive) as z:
        for page in range(171, 763):
            with z.open(f"rag/{page:03d}.jsonl.gz") as raw, gzip.GzipFile(fileobj=raw) as lines:
                for line in lines:
                    # Skip the large chunk/embedding array. The ZIP format puts it last.
                    prefix, marker, _ = line.partition(b',"chunks":')
                    row = json.loads(prefix + b'}' if marker else line)
                    source = row["id"]
                    if not re.fullmatch(r"legacy:\d+", source) or source in seen:
                        raise ValueError("Unexpected or duplicate supplemental ID")
                    seen.add(source)
                    identity = (symbol(row["symbol"]), row["issueDate"], key(row.get("issuingAuthority")))
                    matches = lookup.get(identity, set())
                    if len(matches) == 1:
                        hints[source] = next(iter(matches))
    if not hints or len(seen) != 295808:
        raise ValueError(f"Check ZIP identity and coverage: {len(hints)}/{len(seen)}")
    print(f"{len(hints)} unique VBPL hints for {len(seen)} supplemental rows")
    return hints


if __name__ == "__main__":
    mappings = build(*sys.argv[1:])
    Path("server/assets/legal/vbpl-hints-20260723.json.gz").write_bytes(
        gzip.compress(json.dumps(mappings, sort_keys=True, separators=(",", ":")).encode(), mtime=0)
    )
