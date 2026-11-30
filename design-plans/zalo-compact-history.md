# Gọn bảng lịch sử gửi Zalo

Written against: e9b0f740bffb8b184203c8a96aba11996d0744e3

## Evidence chain
- User screenshot proves the history repeats status/counters and full guidance, causing very tall rows, fragmented names and wrapped delete buttons.
- Surface: ZaloZbsTab.tsx history/batches table and BatchOutcome; existing detailed modal must retain full counts/errors.
- Contract: user explicitly requests this table be simpler/compact, while earlier requests require failures and delete still visible and accepted never mislabeled delivered.
- Design sources: DESIGN.md semantic tokens; existing shared ErpTableHead, buttons and ErpModal.
- Uncertainty: no need to redesign other workspace/composer or backend.

## Design decision
Use compact history-only outcome (one short truthful status, one concise count line, at most one short error reason); full instructions in the already-existing detail modal. Give text/action columns enough width with horizontal table scrolling when necessary instead of tiny wrapping.

## Reuse
- BatchOutcome compact prop or local history-only renderer; existing ErpTableHead, secondaryBtnClass, semantic error/surface/outline tokens.

## Changes
1. ZaloZbsTab.tsx table: shorter primary states such as Chờ xác nhận giao / Thất bại / Đã giao, no duplicate accepted/failure paragraphs. One count line (e.g. 1 tin · 0 đã giao or 0/1 đã giao · 1 lỗi) and optional brief error summary, e.g. Chỉ quản trị viên (-127), never hide failure entirely. No long remediation paragraphs in list; detail modal preserves all reasons and recovery instructions. Avoid deriving actual success from completed.
2. Table layout: use four columns, grouping method/test and the full timestamp below the session name; template/name at most 2 lines, preserve full text via accessible existing open-detail action. Delete button and method/date shouldn't wrap into fragments; whitespace-nowrap for actions and timestamp, proper min widths/colgroup and overflow region. Use Tailwind stock widths/tokens. Keep direct delete and confirmations/disabled/read-only behavior intact.
3. Tests: compact summary does not repeat full guidance, details still show it; counts/status accepted/delivered correct; existing deletion tests stay passing.

## Validation
- baseline-ui and fixing-accessibility review, focused ZBS tests, typecheck and frontend build.
- Parent browser:390/768/1440 in light mode, long template/error and full detail verified. Existing deletion tests pass; dark mode was not rechecked in this compact presentation pass. Keep shown QA tab open for user afterward.

## Scope and stop conditions
- Only history presentation and tests; no backend semantics, no real sends/deletes, no shared unrelated table style changes.

## Design documentation
- None beyond accepted plan.
