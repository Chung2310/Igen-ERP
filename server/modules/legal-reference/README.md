# Văn bản pháp luật

Module stores source metadata and immutable source files per tenant. It extracts legal structure, maintains version history, queues uncertain extraction or amendment links for review, and searches chunks for an as-of date. Answer generation uses the shared OpenRouter service and includes only citations to retrieved chunks.

## APIBox synchronization

Set only `APIBOX_API_KEY` in the server's `.env`. The scheduler runs at startup and every 24 hours. By default, each run searches up to 20 pages and requests up to 5 full texts per tenant. Manual runs can change the page limit and resume from the same position as scheduled runs. All tenants share the key quota.

The connector searches central documents (scope=tw) by descending year, 50 results per page, within the 10,000-result window per year. UUID results cannot be fetched through the numeric detail endpoint. They and missing text count as missing originals. The repository stores UTF-8 text snapshots, preserves existing uploads and queues changed content for review. The legacy source enum only preserves historical documents.

Embeddings use the ERP's deterministic 96-dimension token-hash method and combine with keyword matching. They provide an inexpensive local ranking signal; they are not a hosted transformer embedding model. The answer route calls the configured OpenRouter/FreeLLM text service and instructs it to cite retrieved source entries.

## Superadmin initial import

Use **Tổng quan hệ thống → Đồng bộ kho pháp luật** once to populate shared retrieval. This privileged operation consumes the APIBox quota. The server scans central, then local records, from the current year back to 1945, keeping each public source in a reserved namespace by APIBox ID so identical local symbols cannot collide. Search is limited to the first 10,000 results per scope and year. The dashboard reports inaccessible results and missing originals separately.

The singleton MongoDB job saves the page IDs and the next offset after each successful record. A two-minute lease protects against concurrent workers. The recovery loop checks every 30 seconds for interrupted jobs or retries due after provider errors. For a failed job, correct the underlying problem and choose **Tiếp tục đồng bộ**. Updates are idempotent by source and file hash if the worker exits between storing a document and saving its cursor. Opening the dashboard never starts a new import.

## Shared legal retrieval

The search and answer endpoints combine the requesting company's own indexed content with verified public APIBox chunks. Only server-side ingestion can mark a chunk public. A manual upload, replacement version or corrected transcription stays private, including corrections to APIBox records. At startup, the server compares legacy first editions with their original APIBox files before sharing matching chunks. Original files, review actions and synchronization cursors stay tenant-scoped.

## ERP assistant integration

Readers in companies with the legal module can turn on “Hỏi về pháp luật” in chat. Explicit legal mode sends even short text questions to the repository. Turning it off restores general chat. Work mode and older clients retain legal topic detection. Legal questions use the existing `legal.document.answer` operation. This uses the common assistant dispatch/completion path and checks module access, `legal-reference:read`, and the user's workflow configuration before calling the tenant-scoped `/legal-reference/answer` endpoint.

The assistant displays the grounded answer with a shared source table containing citation labels, document symbols/titles, articles/clauses, issuing authorities and safe source URLs. Empty retrieval and API errors do not fall back to a general web answer. Explicit application dates such as `tại ngày 01/07/2025` are validated and sent as ISO dates. Short follow-up questions retain the preceding legal topic and application date. Document mutations and questions about uploaded files keep their existing paths.

Conversation regression coverage: `server/assistant/legal-reference-conversation.test.ts` (mocked business HTTP and session storage; no live legal database or model calls).

## APIBox references

- [Search](https://apibox.io.vn/vi/docs/vn-law-search/)
- [Full text](https://apibox.io.vn/vi/docs/vn-law-document/)
