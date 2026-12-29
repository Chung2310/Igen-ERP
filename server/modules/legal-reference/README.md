# Văn bản pháp luật

Accounts with read access use one shared catalog. SuperAdmin manages the initial ZIP and daily APIBox updates. Existing company files and revisions remain in storage and are excluded from shared module endpoints.

## Research and verification

The reader opens published chunks in document order, with older indexed versions available for comparison when the shared publisher supplies them. Relations refer to the July snapshot. A relation alone does not establish legal effect. Private notes and metadata watches in `legal_personal_notes` are scoped by authenticated user and company and never enter retrieval. Users see changes on opening saved items. The latest 500 saved items are listed.

To reproduce the audit with the original extracted ZIP, run:

```sh
node tools/legal-audit.mjs <extracted-directory> <output-directory>
node --import tsx tools/legal-coverage.mjs <output-directory>
```

Only publish the regenerated `research.json.gz` as `server/assets/legal/research-20260723.json.gz` after reviewing the report. It contains derived headings, links between selected documents and counts from [Vietnamese Legal Documents by Thịnh Ngô](https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source-directed test questions check document and article resolution. They do not evaluate open-ended legal reasoning.

The lexical heading index uses token frequencies and a terminology dictionary. Citation checks compare reference IDs, article identifiers, document numbers and selected monetary/percentage expressions against the union of cited evidence, with one retry. They cannot prove entailment. No model training or external vector service is required.

## Optional multilingual heading index

For Docker Compose on the same host as the ERP, use the additional file `docker-compose.legal-semantic.yml` with the main Compose file. Build the sidecar from the repository, including both legal assets. The sidecar runs only on loopback in the ERP network namespace. It needs no account or database connection. The first startup embeds the 7,850 headings in the July snapshot and caches the normalized vectors in the model directory. Rebuild with the associated ERP release when headings change. The API falls back to lexical retrieval during warmup and after a 1.2 second timeout. No outbound request is made by the sidecar at query time.

For local development use Python 3.12, install `tools/legal-semantic-requirements.txt`, and set `IGEN_E5_MODEL` to a writable directory containing `tokenizer.json` and `model_quantized.onnx` from [Xenova/multilingual-e5-small](https://huggingface.co/Xenova/multilingual-e5-small/tree/761b726dd34fb83930e26aab4e9ac3899aa1fa78). Verify the two file digests in `Dockerfile.legal-semantic`. Run `python tools/legal-semantic.py` from the repository root. Set `LEGAL_SEMANTIC_SEARCH=true` in the ERP process. Set it to false to disable the local request immediately on restart.

Run `node --import tsx tools/legal-benchmark.mjs` after the index is ready. The two development samples measure whether an expected heading appears among the first three at the heading selection stage. The examples were used to adjust terminology and are not a blind assessment. Explicit references, agency restrictions, the subsequent availability checks and final answer generation are separate steps.

## Optional review of legal statements

Questions that involve applying a rule, comparing subjects, penalties, procedures, conditions or changes use a second call to the configured ERP model by default. The review checks each cited statement and the overall answer against the question and retrieved evidence, including exceptions. A missing material fact requires a conditional answer and a focused follow-up question. This review is automated and can still make mistakes.

Set `LEGAL_CLAIM_REVIEW=true` to extend statement review to simple lookups. This uses the existing billing path. It can add one call per generation attempt, including one retry for a rejected answer. A missing or invalid verdict never releases the unverified draft. The source list remains available for manual review. With the switch off, deterministic citation and selected numeric checks still run per sentence.

The optional switches default to off. The default semantic index covers article headings of selected laws. Passage retrieval requires the additional setup below.

## Shared catalog

The completed ZIP supplies one entry per source ID. The server reads a compressed public metadata catalog after the publication job completes. Rebuild it from the extracted ZIP with `node tools/build-legal-catalog.mjs <directory>`. The generator verifies the pinned manifest, selection and all 171 shards. The catalog derives from [Vietnamese Legal Documents by Thịnh Ngô](https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), filtered to the current subset on 23/07/2026. It includes no text or embeddings. Central updates replace matching IDs. Pending and excluded daily records are hidden. Catalog changes can take up to 30 seconds to appear. The initial counts describe the ZIP before updates.

Set APIBOX_API_KEY on the server for shared synchronization.

Embeddings use the ERP's deterministic 96-dimension token-hash method and combine with keyword matching. They provide an inexpensive local ranking signal; they are not a hosted transformer embedding model. The answer route calls the configured OpenRouter/FreeLLM text service and instructs it to cite retrieved source entries.

## Superadmin initial import

Use **Tổng quan hệ thống → Đồng bộ kho pháp luật** once to populate shared retrieval. This privileged operation consumes the APIBox quota. The server scans central, then local records, from the current year back to 1945, keeping each public source in a reserved namespace by APIBox ID so identical local symbols cannot collide. Search is limited to the first 10,000 results per scope and year. The dashboard reports inaccessible results and missing originals separately.

The singleton MongoDB job saves the page IDs and the next offset after each successful record. A two-minute lease protects against concurrent workers. The recovery loop checks every 30 seconds for interrupted jobs or retries due after provider errors. For a failed job, correct the underlying problem and choose **Tiếp tục đồng bộ**. Updates are idempotent by source and file hash if the worker exits between storing a document and saving its cursor. Opening the dashboard never starts a new import.

## Shared legal retrieval

Search, answers and the ERP assistant use the published ZIP and verified public chunks from the reserved @APIBOX namespace. A company copy cannot replace a shared record.

## ERP assistant integration

Readers in companies with the legal module can turn on “Hỏi về pháp luật” in chat. Explicit legal mode sends even short text questions to the repository. Turning it off restores general chat. Work mode and older clients retain legal topic detection. Legal questions use the existing `legal.document.answer` operation. This uses the common assistant dispatch/completion path and checks module access, `legal-reference:read`, and the user's workflow configuration before calling the permission-checked `/legal-reference/answer` endpoint.

The assistant displays the grounded answer with a shared source table containing citation labels, document symbols/titles, articles/clauses, issuing authorities and safe source URLs. Empty retrieval and API errors do not fall back to a general web answer. Explicit application dates such as `tại ngày 01/07/2025` are validated and sent as ISO dates. Short follow-up questions retain the preceding legal topic and application date. Company accounts have no document management operations in this module.

Conversation regression coverage: `server/assistant/legal-reference-conversation.test.ts` (mocked business HTTP and session storage; no live legal database or model calls).

## Optional passage index and version alerts

With the same Python environment and IGEN_E5_MODEL as the heading service, run
`python tools/legal_chunks.py <extracted-snapshot> <private-output> --sample 120`
for a small benchmark. Omit the sample option to index all 171 pages. Run only
one writer per output directory. Restart the same command to reuse complete pages.
A failed checksum requires restoring or rebuilding the affected page. Reserve at
least 1.5 GB for the float16 vectors plus working space. E5 sees up to 128 tokens
per passage. Keep the index outside the repository and web root.

### Passage retrieval with E5 and Qdrant

For local development, set `IGEN_E5_CHUNKS` to the private output directory
in the Python service. With `LEGAL_SEMANTIC_SEARCH=true`, the ERP can rerank
passages from an eligible ZIP document. Set `LEGAL_VECTOR_SEARCH=true` in
the ERP to also retrieve candidates across documents. The default NumPy
backend scans each verified page and may exceed the 1.8 second search timeout
on a large snapshot. Retrieval falls back to existing search on timeout or
service failure. Leave `IGEN_E5_CHUNKS` unset for headings only.

For a persistent Qdrant index, set `IGEN_E5_CHUNKS_DIR` in the Compose
environment to the absolute path of the private output directory. Grant UID
65534 read access to the files and traversal access to the directories.
Set `IGEN_E5_QDRANT=true` and `LEGAL_VECTOR_SEARCH=true` and run

```sh
docker compose -f docker-compose.yml -f docker-compose.legal-semantic.yml --profile legal-qdrant up -d --build
```

The override enables `LEGAL_SEMANTIC_SEARCH`. Both Python containers mount
the same output read-only. The importer watches for complete pages every
60 seconds, verifies their checksums and offsets, and exits after all pages
are indexed. Start it again with the same command to resume an interruption.
Stable point IDs allow replay of partially imported pages. Reserve additional
disk space for Qdrant vectors, indexes and compaction in the
`legal_qdrant_data` volume. Keep ports 6333, 6334 and 18345 private.
For a native local installation, run Qdrant on loopback port 6333, set
`IGEN_E5_QDRANT=true` in the Python service and run
`python tools/legal_vectors.py <private-output> --watch` with the same model.

Check `GET http://127.0.0.1:18345/status` inside the ERP network namespace.
Expect `backend=qdrant`, `indexed=1886096`, `complete=true` and
`available=true` after all 171 pages and the final manifest are verified.
Keep `IGEN_E5_ALLOW_PARTIAL=false` outside isolated benchmarks. Partial
coverage can bias results toward the documents indexed first. Sample
indexes are always excluded.

Qdrant receives vectors and page tags. The service recomputes similarity
from the local float16 files. ERP filters candidate IDs and uses the shared
legal repository for the actual cited passages. Setting
`LEGAL_VECTOR_SEARCH=false` disables cross-document vector retrieval on
restart. Run `python -m unittest discover -s tools -p "test_legal*.py"`
for restart and integrity checks.

The open legal module refreshes saved items every minute while visible and
when the tab becomes visible. Saving records the current revision as reviewed.
The comparison lists textual differences by article label across two published
versions. Version dates do not establish separate effective dates for articles.
The article timeline follows supersedesVersionId from the published current
revision. Rejected revisions can also carry the superseded status and must
never be inferred from lifecycleStatus alone. Only linked, indexed revisions
with non-overlapping dates participate in reading, comparisons and retrieval.
Missing text in a prior edition is presented as missing, not as repeal.

## Retrieval checks across legal subjects

Run `node --import tsx tools/legal-title-coverage.mjs` for every catalog title
and source URL. Duplicate normalized titles should ask for clarification.
The existing `tools/legal-coverage.mjs` separately checks the article and
source in each generated question from the ZIP audit.

The cross-domain Vitest suite uses the catalog and indexed heading samples.
It checks inclusion of the intended article in the evidence supplied to the
answer model. It does not measure model answers, confirm current legal effect,
or imply that every document has indexed headings. The working set of
questions is used for tuning and must not be treated as a blind accuracy test.

## Vận hành chỉ mục dùng chung

Sau khi triển khai lên kho đã có dữ liệu, mở Superadmin, vào Kho văn bản và bắt đầu lập chỉ mục một lần. Không cần tải lại ZIP. Khi nhập ZIP mới thành công, máy chủ tự khởi động tác vụ. Khi APIBox công bố bản cập nhật trong lịch hằng ngày, hệ thống lập lại chỉ mục cho văn bản đó. Có thể tạm dừng và tiếp tục từ lô gần nhất. Số liệu chỉ mục mô tả lần chạy gần nhất. Hãy chạy lại sau các cập nhật thủ công để đối soát toàn bộ.

Chỉ mục gồm tiêu đề điều và các liên kết sửa đổi, thay thế, bãi bỏ có dấu hiệu rõ trong văn bản. Liên kết chỉ dùng để tìm nguồn đối chiếu. Với câu hỏi về thay đổi của một điều, máy chủ đọc lại đoạn gốc qua bộ lọc phiên bản, ngày, phạm vi và cơ quan trước khi gửi cho mô hình. Không suy ra hiệu lực pháp lý từ liên kết. Kho có thể thiếu văn bản, thiếu tiêu đề hoặc thiếu quan hệ sửa đổi.

Tách ý bằng quy tắc và kiểm tra trích dẫn theo từng câu hoạt động mặc định. Đặt `LEGAL_INTENT_PLANNING=true` để cho phép thêm một lượt gọi mô hình khi truy vấn đủ điều kiện chưa tìm được nguồn. Truy vấn chỉ đích danh văn bản, địa phương hoặc điều khoản vẫn giữ giới hạn ban đầu. Tắt tùy chọn này nếu cần giới hạn chi phí. Số liệu theo ngày Việt Nam chỉ gồm bộ đếm tổng hợp, thời gian phản hồi và phần chi phí nhà cung cấp đã báo. P95 là cận trên của nhóm thời gian. Chỉ số thiếu nguồn và chưa xác minh không đo trực tiếp độ đúng của câu trả lời.

Xem [hướng dẫn đo chất lượng](../../../tools/legal-quality.md) để chạy kiểm tra từng tài liệu và tập câu hỏi tự sinh. Luôn kiểm tra độc lập trên câu hỏi người dùng thực tế trước khi kết luận về độ chính xác.

## APIBox references

- [Search](https://apibox.io.vn/vi/docs/vn-law-search/)
- [Full text](https://apibox.io.vn/vi/docs/vn-law-document/)
