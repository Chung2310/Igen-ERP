# Đơn giản hóa gửi mẫu cho người ít dùng công nghệ

Written against: 2f7c617b536a10613f330b57297358c30a8f0e4f

## Evidence chain
- Surface: CRM Lead -> ZaloLeadSendDialog -> ZaloZbsTab mode=lead-send; Zalo ZBS workspace -> manual test composer.
- Problem: user approved simplifying a dense technical composer after reviewing screenshots and discussion. Existing ZaloZbsTab exposes batch name, mapping source/key controls, internal variable names, template params/CTA metadata and Development alongside ordinary send actions.
- Design evidence: user explicitly selected clearer recipient count, automatic existing mappings, missing-data-only basic controls, advanced disclosure, plain Vietnamese action labels. DESIGN.md governs semantic tokens and shared controls.
- Owners: `src/modules/marketing-suite/message/components/zbs/ZaloZbsTab.tsx`, ZaloLeadSendDialog.tsx, tests; shared zbs labels only if clearly needed.
- Uncertainty: no live test with inexperienced users; do not claim usability validated with that group.

## Design decision
Reduce initial information to recipients, chosen approved template, method, visible content and missing values. Keep configuration available under a native accessible Thiết lập nâng cao disclosure. Preserve exact API payloads and explicit send confirmation.

## Reuse
- ErpModal, StyledSelect, Field, TemplateInformation, existing buttons, shared semantic tokens in DESIGN.md.
- Native details/summary already used in Lead bulk sync. Do not add wizard dependencies or redesign the whole workspace.

## Changes
1. Lead composer clearly states Gửi cho N khách đã chọn. Keep selection read-only, never query/reselect Leads here. Show existing preview and choose template. Rename Tạo đợt gửi to Gửi tin cho khách in customer-facing main headings. Name field belongs in advanced.
2. Reuse saved mapping automatically; infer only deterministic matches to approved Lead fields/collected keys if needed, never invent values. Basic form displays only required mappings/values missing for selected recipients, with clear explanation and a way to enter missing values. Full mapping and save configuration available under Thiết lập nâng cao. Preserve backend preview as authoritative for UID, permissions, exact value constraints. Do not block unrelated eligible recipients unnecessarily; preview still explains per-row issues.
3. Manual test stays manual one UID/phone, no Lead selector. Label choices Qua Zalo UID and Qua số điện thoại. Plain helper explains UID belongs to selected OA. Variable entries remain necessary; add friendly labels where known and retain exact variable key as secondary detail when useful. Move Development option into advanced, explain only OA/App administrator phone test without requiring jargon. Keep existing semantics/defaults unless user explicitly changes option.
4. Keep actual content preview visible while collapse technical template ID/params/CTA metadata in lead compact view; normal full template detail remains available. No fabricated body/preview when Zalo supplies none.
5. One main button per stage: Xem trước tin nhắn -> Xác nhận gửi N tin (or equally clear count-preserving label) -> Gửi ngay. Preserve explicit final confirmation. Explain success/queued/failure in plain Vietnamese, do not claim queued means delivered. Keep history/public status accuracy.

## Scope
- Inherit: both composer modes and detail rendering consumers only when relevant.
- Verify: manual test does not save mapping, no Lead loading in ZBS, exact selected IDs in Lead, busy/error/missing/empty/unsupported/read-only states, sync preserves edits.
- Exclude: backend/OA integration, real sending, sidebar rename, bulk module changes, unrelated root edits.

## Validation
- Apply baseline-ui and fixing-accessibility to all changed UI.
- Tests: existing ZaloZbsTab tests plus meaningful missing-data/advanced visibility and payload-preservation coverage; relevant Lead regression.
- npm run typecheck; npm run build; focused Vitest pass.
- Parent browser verifies 390/768/1440, light/dark, missing fields, advanced keyboard behavior, busy/error states where supported, no real sends.

## Stop conditions
- Do not weaken confirmation/permissions, invent preview/data, lose mappings, select additional recipients, or allow workspace real Lead sends.

## Design documentation
- No global design contract changes.
