"""Offline unit tests. No external services or model weights required."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import numpy as np

import legal_vectors as v


def write(folder, page, docs, matrix):
    prefix = folder / f"{page:03d}"
    path = prefix.with_suffix(".npy")
    np.save(path, matrix, allow_pickle=False)
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    prefix.with_suffix(".json").write_text(json.dumps({"docs": docs, "sha": sha}), encoding="utf8")
    return sha


class TestVectors(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.key = "a" * 64
        self.docs = {"97": ["000", 0, 2], "63": ["000", 2, 3]}
        self.matrix = np.eye(3, 384, dtype=np.float16)
        self.sha = write(self.folder, 0, self.docs, self.matrix)
        self.query = np.asarray(self.matrix[2], dtype=np.float32)
        self.db = v.Qdrant(self.key, 6333)

    def test_completed_shards_only_and_partial_opt_in(self):
        np.save(self.folder / "001.npy", self.matrix)
        snap = v.VectorService(self.folder, self.key, None, False)
        snap.refresh()
        self.assertEqual(snap.current.status(), dict(backend="numpy", indexed=3, total=1886096,
                                                     complete=False, available=False))
        self.assertEqual(snap.current.search(self.query), [])
        self.assertEqual(snap.current.rank("63", self.query), [])
        snap.allow_partial = True
        snap.refresh()
        self.assertEqual(snap.current.search(self.query)[0], ["63", 0, 1.0])
        self.assertEqual(snap.current.rank("63", self.query), [[0, 1.0]])
        self.assertEqual(snap.current.rank("not-present", self.query), [])
        write(self.folder, 1, {"91": ["001", 0, 3]}, self.matrix)
        snap.refresh()
        self.assertEqual(snap.current.indexed, 6)
        self.assertEqual(snap.current.search(self.query)[:2], [["63", 0, 1.0], ["91", 2, 1.0]])

    def test_reject_corrupt_cached_page(self):
        snap = v.VectorService(self.folder, self.key, None, True)
        snap.refresh()
        self.assertTrue(snap.current.available)
        (self.folder / "000.npy").write_bytes(b"bad")
        self.assertRaises(ValueError, snap.current.rank, "63", self.query)
        self.assertRaises(ValueError, snap.current.search, self.query)
        snap.refresh()
        self.assertFalse(snap.current.available)
        self.assertEqual(snap.current.indexed, 0)

    def test_reject_invalid_rows_and_vectors(self):
        for docs in [
            None, {"31": []}, {"31": ["000", "0", 3]},
            {"bad:id": ["000", 0, 3]}, {"31": ["000", 1, 3]}, {"31": ["001", 0, 3]},
            {"31": ["000", 0, 2], "32": ["000", 1, 3]}, {"31": ["000", 0, 4]},
        ]:
            with self.subTest(docs=docs):
                write(self.folder, 0, docs, self.matrix)
                self.assertRaises(ValueError, v.scan, self.folder, self.key)
        for matrix in [self.matrix[:, :2], self.matrix.astype(np.float64), self.matrix * 0,
                       np.full_like(self.matrix, np.nan)]:
            write(self.folder, 0, self.docs, matrix)
            self.assertRaises(ValueError, v.scan, self.folder, self.key)

    def test_slow_search_never_returns_a_partial_ranking(self):
        write(self.folder, 1, {"91": ["001", 0, 3]}, self.matrix)
        snap = v.VectorService(self.folder, self.key, None, True)
        snap.refresh()
        with patch("legal_vectors.time.monotonic", side_effect=[0, 1, 2]):
            self.assertEqual(snap.current.search(self.query), [])

    def test_validate_final_manifest(self):
        with patch.multiple(v, PAGES=1, DOCS=2, TOTAL=3):
            info = {"signature": self.key, "sample": 0, "docs": self.docs, "sha": {"000": self.sha}}
            for extra in [{"sample": 3}, {"signature": "x"}, {"sha": {}}, {"docs": {}}]:
                (self.folder / "index.json").write_text(json.dumps({**info, **extra}))
                self.assertRaises(ValueError, v.scan, self.folder, self.key, None, 1)
            (self.folder / "index.json").write_text(json.dumps(info))
            self.assertTrue(v.scan(self.folder, self.key, None, 1)[1])

    def test_qdrant_idempotent_upload_and_replay(self):
        write(self.folder, 1, {"9": ["001", 0, 3]}, self.matrix)
        part = v.Shard(self.folder, 1)
        self.db.count = Mock(side_effect=[3, 1, 3])
        self.db.request = Mock(return_value={"status": "completed"})
        self.assertFalse(self.db.upload(part))
        self.db.request.assert_not_called()
        self.assertTrue(self.db.upload(part))
        batch = self.db.request.call_args.args[2]["batch"]
        self.assertEqual(batch["ids"], [v.STRIDE + i for i in range(3)])
        self.assertEqual(batch["payloads"], [{"shard": part.tag}] * 3)
        self.db.count = Mock(side_effect=[1, 2])
        self.assertRaises(RuntimeError, self.db.upload, part)

    def test_query_only_verified_shards_and_recompute_scores(self):
        part = v.Shard(self.folder, 0)
        service = v.VectorService(self.folder, self.key, self.db, True)
        self.db.count = Mock(side_effect=[2, 3, OSError("down")])
        self.db.request = Mock(return_value={"points": [
            {"id": 0, "payload": {"shard": part.tag}, "score": 1.0},
            {"id": 1, "payload": {"shard": "stale"}},
            {"id": 2, "payload": {"shard": part.tag}, "score": 0.1},
            {"id": 99, "payload": {"shard": part.tag}},
            {"id": v.STRIDE, "payload": {"shard": part.tag}},
        ]})
        service.refresh()
        self.assertFalse(service.current.available)
        service.refresh()
        self.assertEqual(service.current.search(self.query), [["63", 0, 1.0], ["97", 0, 0.0]])
        self.assertEqual(self.db.request.call_args.args[2]["filter"]["must"][0]["match"], {"any": [part.tag]})
        service.refresh()
        self.assertFalse(service.current.available)


if __name__ == "__main__":
    unittest.main()
