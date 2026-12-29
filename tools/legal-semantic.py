"""Local-only Vietnamese legal heading retrieval. See legal-reference/README.md."""
import gzip
import hashlib
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

root = Path(os.environ["IGEN_E5_MODEL"])
assets = Path("server/assets/legal")
raw = (assets / "research-20260723.json.gz").read_bytes()
topics = json.loads(gzip.decompress(raw))["topics"]
catalog = json.loads(gzip.decompress((assets / "catalog-20260723.json.gz").read_bytes()))
titles = {r["id"]: r["title"] for r in catalog["entries"]}
sentences = ["passage: " + titles[id] + " " + heading for id, _, heading in topics]
options = ort.SessionOptions()
options.intra_op_num_threads = 2
options.inter_op_num_threads = 1
model = root / "model_quantized.onnx"
tokenizer = root / "tokenizer.json"
engine = ort.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])
tok = Tokenizer.from_file(str(tokenizer))
tok.enable_padding(pad_id=1, pad_token="<pad>")
tok.enable_truncation(max_length=128)


def embed(batch):
    tokens = tok.encode_batch(batch)
    ids = np.asarray([t.ids for t in tokens], dtype=np.int64)
    mask = np.asarray([t.attention_mask for t in tokens], dtype=np.int64)
    fields = {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
    hidden = engine.run(None, {k.name: fields[k.name] for k in engine.get_inputs()})[0]
    pooled = (hidden * mask[:, :, None].astype(np.float32)).sum(axis=1)
    return pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-9)


def build():
    digest = hashlib.sha256(json.dumps(sentences, ensure_ascii=False).encode())
    for file in [model, tokenizer]:
        with file.open("rb") as stream:
            digest.update(hashlib.file_digest(stream, "sha256").digest())
    cache = root / ("legal-" + digest.hexdigest() + ".npy")
    if not cache.exists():
        order = sorted(range(len(sentences)), key=lambda i: len(sentences[i]))
        vectors = np.empty((len(order), 384), dtype=np.float32)
        for start in range(0, len(order), 24):
            indices = order[start:start + 24]
            vectors[indices] = embed([sentences[i] for i in indices])
            if start % 480 == 0:
                print(start + len(indices), "/", len(order), flush=True)
        tmp = cache.with_suffix(".partial.npy")
        np.save(tmp, vectors, allow_pickle=False)
        tmp.replace(cache)
    return np.load(cache, allow_pickle=False)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if self.path not in ("/rank", "/chunks") or not 0 < length <= 4096 or self.headers.get("Origin"):
                self.send_error(400)
                return
            body = json.loads(self.rfile.read(length))
            query = body["query"]
            doc = body.get("id")
            if self.path == "/chunks" and (not isinstance(doc, str) or not doc.isdecimal()):
                raise ValueError()
            if not isinstance(query, str) or not 0 < len(query) <= 500:
                raise ValueError()
        except (KeyError, TypeError, ValueError):
            self.send_error(400)
            return
        if self.path == "/chunks":
            results = chunks.rank(doc, embed(["query: " + query])[0]) if chunks and doc in chunks.docs else []
        else:
            scores = vectors @ embed(["query: " + query])[0]
            results = [[*topics[i][:2], float(scores[i])] for i in np.argsort(-scores)[:40]]
        data = json.dumps(results, allow_nan=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    chunks = None
    if os.environ.get("IGEN_E5_CHUNKS"):
        from legal_chunks import ChunkIndex, identity
        signature = identity(model, tokenizer)
        chunks = ChunkIndex(Path(os.environ["IGEN_E5_CHUNKS"]) / signature / "full", signature)
    vectors = build()
    print("Ready", len(vectors), flush=True)
    HTTPServer(("127.0.0.1", 18345), Handler).serve_forever()
