"""Verified local E5 shards, optionally indexed by a loopback-only Qdrant instance."""
import argparse
from bisect import bisect_right
import hashlib
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import re
import threading
import time

import numpy as np

from legal_chunks import checked, identity

PAGES = 171
TOTAL = 1_886_096
DOCS = 53_204
DIM = 384
RECALL = 120
STRIDE = 1 << 32
DOC_ID = re.compile(r"(?:[0-9]{1,16}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})")


class Shard:
    """Each JSON file is atomically published after its NPY. Never consume a partial file."""
    def __init__(self, folder, page):
        self.page = page
        self.name = f"{page:03d}"
        info = json.loads((folder / (self.name + ".json")).read_text(encoding="utf8"))
        self.sha = info["sha"]
        self.docs = info["docs"]
        if not isinstance(self.docs, dict) or any(
            not isinstance(row, list) or len(row) != 3
            or type(row[1]) is not int or type(row[2]) is not int
            for row in self.docs.values()
        ):
            raise ValueError("Invalid E5 document metadata")
        key = hashlib.sha256(json.dumps(info, sort_keys=True).encode()).hexdigest()
        self.tag = self.name + "-" + key
        self.path = folder / (self.name + ".npy")
        self.stamp = self.fingerprint()
        checked(self.path, self.sha)
        array = self.vectors()
        if array.dtype != np.float16 or array.ndim != 2 or array.shape[1] != DIM:
            raise ValueError("Invalid E5 shard layout")
        self.size = len(array)
        self.starts, self.ids = [], []
        cursor = 0
        for doc, (name, start, end) in sorted(self.docs.items(), key=lambda x: x[1][1]):
            if name != self.name or not DOC_ID.fullmatch(doc) or start != cursor or end <= start:
                raise ValueError("Invalid E5 document offsets")
            self.starts.append(start)
            self.ids.append(doc)
            cursor = end
        if cursor != self.size or cursor > TOTAL:
            raise ValueError("Invalid E5 shard length")
        for pos in range(0, self.size, 512):
            norms = np.linalg.norm(array[pos:pos + 512].astype(np.float32), axis=1)
            if not np.allclose(norms, 1, atol=0.002):
                raise ValueError("Invalid E5 vector")

    def fingerprint(self):
        return tuple((s.st_size, s.st_mtime_ns) for s in (self.path.stat(), self.path.with_suffix(".json").stat()))

    def vectors(self):
        if self.fingerprint() != self.stamp:
            raise ValueError("E5 shard changed since validation")
        return np.load(self.path, mmap_mode="r", allow_pickle=False)

    def locate(self, offset):
        if not 0 <= offset < self.size:
            raise ValueError("Invalid vector offset")
        idx = bisect_right(self.starts, offset) - 1
        return self.ids[idx], offset - self.starts[idx]


class Qdrant:
    def __init__(self, signature, port):
        if not re.fullmatch("[a-f0-9]{64}", signature):
            raise ValueError("Invalid E5 signature")
        self.route = "/collections/igen_legal_" + signature[:24]
        self.port = port

    def request(self, method, path, payload=None, timeout=30, missing=False):
        # Deliberately avoid HTTP proxies and redirects. Never send question text.
        conn = HTTPConnection("127.0.0.1", self.port, timeout=timeout)
        try:
            body = None if payload is None else json.dumps(payload, allow_nan=False, separators=(",", ":"))
            conn.request(method, self.route + path, body, {"Content-Type": "application/json"})
            response = conn.getresponse()
            if missing and response.status == 404:
                return None
            if response.status != 200:
                raise RuntimeError(f"Qdrant {path} returned {response.status}")
            return json.loads(response.read())["result"]
        finally:
            conn.close()

    def ensure(self):
        config = self.request("GET", "", missing=True)
        if config is None:
            self.request("PUT", "", {
                "vectors": {"size": DIM, "distance": "Cosine", "datatype": "float16", "on_disk": True},
                "hnsw_config": {"m": 12, "on_disk": True, "max_indexing_threads": 1},
                "optimizers_config": {"default_segment_number": 2, "max_optimization_threads": 1},
            })
        else:
            params = config["config"]["params"]["vectors"]
            if params["size"] != DIM or params["distance"] != "Cosine":
                raise ValueError("Qdrant collection does not match E5 model")
        if not config or "shard" not in config["payload_schema"]:
            self.request("PUT", "/index?wait=true", {"field_name": "shard", "field_schema": "keyword"})

    def count(self, shard):
        result = self.request("POST", "/points/count", {
            "filter": {"must": [{"key": "shard", "match": {"value": shard.tag}}]}, "exact": True,
        })
        return result["count"]

    def upload(self, shard):
        count = self.count(shard)
        if count == shard.size:
            return False
        # Replaying a partial shard is safe. IDs are stable across retries.
        vectors = shard.vectors()
        for start in range(0, shard.size, 256):
            batch = vectors[start:start + 256].astype(np.float32)
            first = shard.page * STRIDE + start
            result = self.request("PUT", "/points?wait=true", {"batch": {
                "ids": list(range(first, first + len(batch))),
                "vectors": batch.tolist(),
                "payloads": [{"shard": shard.tag}] * len(batch),
            }}, timeout=120)
            if result["status"] != "completed":
                raise RuntimeError("Qdrant did not confirm point persistence")
        if self.count(shard) != shard.size:
            raise RuntimeError("Incomplete Qdrant upload")
        return True

    def recall(self, query, shards):
        result = self.request("POST", "/points/query", {
            "query": query.tolist(), "limit": RECALL, "with_payload": ["shard"], "with_vector": False,
            "params": {"hnsw_ef": 192},
            "filter": {"must": [{"key": "shard", "match": {"any": [s.tag for s in shards.values()]}}]},
        }, timeout=1)
        offsets = {}
        for item in result["points"][:RECALL]:
            if type(item.get("id")) is not int:
                continue
            page, offset = divmod(item["id"], STRIDE)
            shard = shards.get(page)
            if shard and offset < shard.size and item["payload"]["shard"] == shard.tag:
                offsets.setdefault(page, set()).add(offset)
        return offsets


class Snapshot:
    def __init__(self, pages, qdrant, complete, allow_partial):
        self.pages = pages
        self.qdrant = qdrant
        self.docs = {doc: (page, start, end) for page in pages.values()
                     for doc, (_, start, end) in page.docs.items()}
        self.indexed = sum(p.size for p in pages.values())
        self.complete = complete
        self.available = self.indexed > 0 and (complete or allow_partial)

    def status(self):
        return {"backend": "qdrant" if self.qdrant else "numpy", "indexed": self.indexed,
                "total": TOTAL, "complete": self.complete, "available": self.available}

    def rank(self, doc, query):
        if not self.available or doc not in self.docs:
            return []
        page, start, end = self.docs[doc]
        scores = page.vectors()[start:end].astype(np.float32) @ query
        return [[int(i), float(scores[i])] for i in np.argsort(-scores)[:40]]

    def search(self, query):
        if not self.available:
            return []
        deadline = time.monotonic() + 1.5
        offsets = self.qdrant.recall(query, self.pages) if self.qdrant else None
        result = []
        # Recompute exact cosine scores locally; Qdrant supplies only candidate IDs.
        for number, page in self.pages.items():
            if not page.size or (offsets is not None and number not in offsets):
                continue
            # Keep the single HTTP worker available for heading lookups on slow disks.
            if time.monotonic() > deadline:
                return []
            vectors = page.vectors()
            if offsets is None:
                scores = vectors.astype(np.float32) @ query
                indices = np.argpartition(-scores, min(RECALL, len(scores)) - 1)[:RECALL]
            else:
                indices = np.asarray(sorted(offsets[number]))
                scores = vectors[indices].astype(np.float32) @ query
            for pos, offset in enumerate(indices):
                doc, idx = page.locate(int(offset))
                score = scores[offset if offsets is None else pos]
                result.append([doc, idx, float(score)])
        result.sort(key=lambda x: (-x[2], x[0], x[1]))
        return result[:RECALL]


def scan(folder, signature, previous=None, max_pages=PAGES):
    pages, docs = {}, {}
    for page in range(max_pages):
        name = f"{page:03d}"
        if not (folder / (name + ".json")).is_file():
            continue
        shard = previous.get(page) if previous else None
        if not shard or shard.stamp != shard.fingerprint():
            shard = Shard(folder, page)
        if docs.keys() & shard.docs.keys():
            raise ValueError("Duplicate document across E5 shards")
        docs.update(shard.docs)
        pages[page] = shard
    complete = False
    size = sum(p.size for p in pages.values())
    if len(docs) > DOCS or size > TOTAL:
        raise ValueError("Oversized snapshot")
    if len(pages) == PAGES and (folder / "index.json").is_file():
        index = json.loads((folder / "index.json").read_text(encoding="utf8"))
        if (index["signature"] != signature or index["sample"] != 0 or index["docs"] != docs
                or index["sha"] != {page.name: page.sha for page in pages.values()}
                or len(docs) != DOCS or size != TOTAL):
            raise ValueError("Invalid snapshot manifest")
        complete = True
    return pages, complete


class VectorService:
    """Load a new immutable snapshot in the background, as shards are published."""
    def __init__(self, folder, signature, qdrant, allow_partial):
        self.folder, self.signature = folder, signature
        self.qdrant, self.allow_partial = qdrant, allow_partial
        self.current = Snapshot({}, qdrant, False, False)
        self.cache = {}

    def refresh(self):
        try:
            pages, complete = scan(self.folder, self.signature, self.cache)
            self.cache = pages
            if self.qdrant:
                pages = {i: page for i, page in pages.items() if self.qdrant.count(page) == page.size}
            self.current = Snapshot(pages, self.qdrant, complete and len(pages) == PAGES, self.allow_partial)
        except (OSError, EOFError, ValueError, TypeError, KeyError, RuntimeError, HTTPException) as error:
            self.current = Snapshot({}, self.qdrant, False, False)
            print("Vector search unavailable:", type(error).__name__, flush=True)

    def follow(self):
        while True:
            self.refresh()
            time.sleep(60)

    def start(self):
        threading.Thread(target=self.follow, daemon=True).start()


def configured(model, tokenizer):
    output = os.environ.get("IGEN_E5_CHUNKS")
    if not output:
        return None
    signature = identity(model, tokenizer)
    qdrant = None
    if os.environ.get("IGEN_E5_QDRANT") == "true":
        qdrant = Qdrant(signature, int(os.environ.get("IGEN_E5_QDRANT_PORT", "6333")))
    return VectorService(Path(output) / signature / "full", signature, qdrant,
                         os.environ.get("IGEN_E5_ALLOW_PARTIAL") == "true")


def main():
    parser = argparse.ArgumentParser(description="Upload verified E5 shards to local Qdrant")
    parser.add_argument("output", type=Path)
    parser.add_argument("--max-pages", type=int, default=PAGES)
    parser.add_argument("--watch", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.max_pages <= PAGES:
        parser.error("Invalid page limit")
    root = Path(os.environ["IGEN_E5_MODEL"])
    signature = identity(root / "model_quantized.onnx", root / "tokenizer.json")
    folder = args.output / signature / "full"
    qdrant = Qdrant(signature, int(os.environ.get("IGEN_E5_QDRANT_PORT", "6333")))
    pages = {}
    while True:
        pages, complete = scan(folder, signature, pages, args.max_pages)
        if not pages and not args.watch:
            raise ValueError("No verified full-index pages in output directory")
        qdrant.ensure()
        for number, page in pages.items():
            if qdrant.upload(page):
                print("Indexed", number, page.size, flush=True)
        print("Verified", len(pages), "pages", sum(page.size for page in pages.values()),
              "chunks, full index:", complete, flush=True)
        if not args.watch or complete:
            break
        time.sleep(60)


if __name__ == "__main__":
    main()
