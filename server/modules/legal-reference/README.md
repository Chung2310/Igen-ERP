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

## APIBox references

- [Search](https://apibox.io.vn/vi/docs/vn-law-search/)
- [Full text](https://apibox.io.vn/vi/docs/vn-law-document/)
