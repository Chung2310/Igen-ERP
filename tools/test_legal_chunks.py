import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

import legal_chunks as chunks


class TestChunks(unittest.TestCase):
    def test_resume_and_reject_corruption(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp)
            manifest = {"selection.jsonl": {"sha256": ""}, "rag/000.jsonl.gz": {"sha256": ""}}
            doc = {"id": "31", "chunks": [{"text": "first"}, {"text": "second"}]}
            files = [json.dumps(manifest).encode(), b'["31",0,1,"current"]',
                     chunks.gzip.compress(json.dumps(doc).encode())]
            with patch.object(chunks, "checked", side_effect=files):
                folder = chunks.build_index(source, source, 2, "key", lambda _: np.eye(2, 384))
            with patch.object(chunks, "checked", side_effect=files[:2] + [b""]):
                chunks.build_index(source, source, 2, "key", self.fail)
            self.assertRaises(ValueError, chunks.ChunkIndex, folder, "key")
            self.assertRaises(ValueError, chunks.ChunkIndex, folder, "other", True)
            index = chunks.ChunkIndex(folder, "key", True)
            query = np.eye(2, 384)[1]
            self.assertEqual(index.rank("31", query)[0], [1, 1.0])
            self.assertEqual(index.rank("32", query), [])
            (folder / "000.npy").write_bytes(b"broken")
            self.assertRaises(ValueError, chunks.ChunkIndex, folder, "key", True)


if __name__ == "__main__":
    unittest.main()
