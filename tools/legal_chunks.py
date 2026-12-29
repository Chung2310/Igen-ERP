"""Offline, restartable E5 indexing for the published July snapshot."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import time

import numpy as np

PIN = "a0ee93e5b2aacf71a518e8127f503208d21996643a204657a85a89bc72775fbc"


def identity(model, tokenizer):
    digest = hashlib.sha256((PIN + ":e5-passage-128-v1").encode())
    for file in (model, tokenizer):
        with file.open("rb") as stream:
            digest.update(hashlib.file_digest(stream, "sha256").digest())
    return digest.hexdigest()


def checked(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(path)
    return data


def atomic(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value), encoding="utf8")
    tmp.replace(path)


def build_index(source, output, limit, signature, embed):
    manifest = json.loads(checked(source / "manifest.json", PIN))

    def read(name):
        return checked(source / name, manifest[name]["sha256"])

    selected = {(p, i): str(doc) for doc, p, i, state, *_ in
                map(json.loads, read("selection.jsonl").splitlines()) if state == "current"}
    folder = output / signature / ("sample-" + str(limit) if limit else "full")
    folder.mkdir(parents=True, exist_ok=True)
    total, docs, checksums = 0, {}, {}
    started = time.monotonic()
    for page in range(171):
        name = f"{page:03d}"
        path = folder / (name + ".npy")
        meta = folder / (name + ".json")
        if path.exists() and meta.exists():
            info = json.loads(meta.read_text())
            checked(path, info["sha"])
        else:
            texts, offsets = [], {}
            lines = gzip.decompress(read("rag/" + name + ".jsonl.gz")).splitlines()
            for i, line in enumerate(lines, 1):
                doc = selected.get((page, i))
                if not doc:
                    continue
                row = json.loads(line)
                if str(row["id"]) != doc or doc in offsets:
                    raise ValueError(doc)
                start = len(texts)
                for chunk in row["chunks"]:
                    texts.append("passage: " + chunk["text"])
                    if limit and total + len(texts) >= limit:
                        break
                offsets[doc] = [name, start, len(texts)]
                if limit and total + len(texts) >= limit:
                    break
            matrix = np.empty((len(texts), 384), dtype=np.float16)
            order = sorted(range(len(texts)), key=lambda j: len(texts[j]))
            for pos in range(0, len(order), 24):
                indices = order[pos:pos + 24]
                matrix[indices] = embed([texts[j] for j in indices])
            tmp = path.with_suffix(".tmp.npy")
            np.save(tmp, matrix, allow_pickle=False)
            tmp.replace(path)
            info = {"sha": hashlib.sha256(path.read_bytes()).hexdigest(), "docs": offsets}
            atomic(meta, info)
        checksums[name] = info["sha"]
        if docs.keys() & info["docs"].keys():
            raise ValueError("Duplicate document")
        docs.update(info["docs"])
        total += sum(end - start for _, start, end in info["docs"].values())
        print(name, len(docs), total, round(time.monotonic() - started, 2), "seconds", flush=True)
        if limit and total >= limit:
            break
    if not limit and (len(docs) != 53204 or total != 1886096 or set(docs) != set(selected.values())):
        raise ValueError("Incomplete snapshot")
    atomic(folder / "index.json", {"signature": signature, "sample": limit, "docs": docs, "sha": checksums})
    return folder


class ChunkIndex:
    def __init__(self, folder, signature, sample=False):
        self.folder = folder
        info = json.loads((folder / "index.json").read_text())
        self.docs = info["docs"]
        if info["signature"] != signature or bool(info["sample"]) != sample:
            raise ValueError("Wrong index")
        if not sample and (len(self.docs) != 53204 or len(info["sha"]) != 171 or
                           sum(b - a for _, a, b in self.docs.values()) != 1886096):
            raise ValueError("Incomplete index")
        for name, sha in info["sha"].items():
            checked(folder / (name + ".npy"), sha)

    def rank(self, doc, query):
        if doc not in self.docs:
            return []
        name, start, end = self.docs[doc]
        matrix = np.load(self.folder / (name + ".npy"), mmap_mode="r", allow_pickle=False)
        scores = matrix[start:end].astype(np.float32) @ query
        return [[int(i), float(scores[i])] for i in np.argsort(-scores)[:40]]


if __name__ == "__main__":
    import importlib
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--sample", type=int, default=0)
    args = parser.parse_args()
    if args.sample < 0:
        parser.error("Invalid sample size")
    e5 = importlib.import_module("legal-semantic")
    key = identity(e5.model, e5.tokenizer)
    result = build_index(args.source, args.output, args.sample, key, e5.embed)
    index = ChunkIndex(result, key, bool(args.sample))
    if args.sample:
        first = next(iter(index.docs))
        print(first, index.rank(first, e5.embed(["query: quy định chung"])[0])[:3])
