# Văn bản pháp luật

Module stores source metadata and immutable source files per tenant. It extracts legal structure, maintains version history, queues uncertain extraction or amendment links for review, and searches chunks for an as-of date. Answer generation uses the shared OpenRouter service and includes only citations to retrieved chunks.

## APIBox synchronization

Set only `APIBOX_API_KEY` in the server's `.env`. The scheduler runs at startup and every 24 hours. By default, each run searches up to 20 pages and requests up to 5 full texts per tenant. Manual runs can change the page limit and resume from the same position as scheduled runs. All tenants share the key quota.

The connector searches central documents (scope=tw) by descending year, 50 results per page, within the 10,000-result window per year. UUID results cannot be fetched through the numeric detail endpoint. They and missing text count as missing originals. The repository stores UTF-8 text snapshots, preserves existing uploads and queues changed content for review. The legacy source enum only preserves historical documents.

Embeddings use the ERP's deterministic 96-dimension token-hash method and combine with keyword matching. They provide an inexpensive local ranking signal; they are not a hosted transformer embedding model. The answer route calls the configured OpenRouter/FreeLLM text service and instructs it to cite retrieved source entries.

## ERP assistant integration

Legal knowledge questions in both assistant modes (`work` and `qa`) are routed to the existing `legal.document.answer` operation. This uses the common assistant dispatch/completion path and checks module access, `legal-reference:read`, and the user's workflow configuration before calling the tenant-scoped `/legal-reference/answer` endpoint.

The assistant displays the grounded answer with a shared source table containing citation labels, document symbols/titles, articles/clauses, issuing authorities and safe source URLs. Empty retrieval and API errors do not fall back to a general web answer. Explicit application dates such as `tại ngày 01/07/2025` are validated and sent as ISO dates. Short follow-up questions retain the preceding legal topic and application date. Document mutations and questions about uploaded files keep their existing paths.

Conversation regression coverage: `server/assistant/legal-reference-conversation.test.ts` (mocked business HTTP and session storage; no live legal database or model calls).

## APIBox references

- [Search](https://apibox.io.vn/vi/docs/vn-law-search/)
- [Full text](https://apibox.io.vn/vi/docs/vn-law-document/)
