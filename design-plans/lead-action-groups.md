# Nhóm thao tác Lead theo phạm vi

Written against: 522962ccb02a35a1015ce4c449a6698ece832a31

## Evidence chain
- Surface: CRM Lead, `src/modules/marketing-suite/message/pages/CRMTab.tsx` renders `components/crm/LeadTable.tsx`, which renders `LeadDetailDrawer.tsx`.
- Problem: User reports too many buttons and explicitly approved grouping page management, selected-row actions, row actions and detail actions. Module sync must remain directly visible.
- Design evidence: `DESIGN.md` requires semantic tokens and existing interaction patterns; user-approved grouping in this conversation is the interaction contract.
- Owners: LeadTable and LeadDetailDrawer.
- Scope: these two UI owners, their tests, local QA fixture if needed.
- Uncertainty: menu primitive selection and clipping within the scrollable table require implementation inspection and rendered validation.

## Design decision
Keep primary business actions visible and group secondary actions by scope. Module sync stays a labeled direct button on each row and in the drawer. Zalo sends selected IDs through the existing callback.

## Reuse
- Existing secondaryBtnClass, primaryCreateButtonClass, ErpRefreshButton, StyledSelect, ErpModal and confirmation dialogs.
- Semantic surface/outline/on-surface/primary/error tokens.
- Existing native details patterns in `src/components/common/AssistantProjectWorkspace.tsx` provide a potential disclosure exemplar. Inspect existing primitives before adding any local reusable action disclosure. Do not hand-build keyboard navigation or introduce a new style system. Ensure menus in scroll containers are not clipped; a shared existing dialog/action sheet is acceptable if no usable menu owner exists.

## Changes
1. LeadTable page toolbar: keep Add Lead and refresh visible; put intake configuration, optional reconciliation and full export under labeled Quản lý disclosure/menu.
2. Selected Lead toolbar: show count, direct Đồng bộ module, Send Zalo (existing permission), Bỏ chọn and Thao tác khác. Secondary actions include updating status/Bot, export selected and delete selected. Preserve disabled/busy states and errors.
3. Row actions: directly expose details and labeled module sync. Put conversation and delete under clearly named row options. Keep 160px sticky action column if appropriate, avoid adding width/height. Disabled already-synced state retained. DOM and visual action order match.
4. Drawer: direct module sync and Send Zalo, with Thêm grouping conversation, history and deletion. Keep save and close in their established locations.

## Scope
- Inherit: CRM Lead across channels, filters and selection.
- Verify: selected ID preservation, correct module dialog, Zalo popup, existing confirmation and busy behavior.
- Exclude: backend sync, OA auth, templates, API changes and unrelated root dirty work.

## Validation
- Product: selecting leads still allows Zalo sending; module sync remains visible and opens correct modal, even with selected leads and hidden UID.
- Interface: 390/768/1440 widths; light/dark, open/closed, disabled, loading, error, Escape/focus; row menu near table bottom must not clip.
- System: apply baseline-ui and fixing-accessibility skills to all changed UI files.
- Repository: targeted LeadTable and affected drawer tests; `npm run typecheck`; `npm run build` pass.

## Stop conditions
- Preserve module sync visibility and underlying behavior. Do not modify unrelated files or add dependencies without necessity.

## Design documentation
- None beyond this accepted plan.

## User correction after a84f8bc1
- Screenshot shows action buttons crowded against row borders. Add real vertical breathing room within the action cell (for example py-2 and gap-2 with shared semantic styles); preserve 160px sticky action column and directly visible labeled sync button. Keep menu and detail on first row and sync on second row, no wrapping text.
- User explicitly requires bulk module sync of checked Leads. This supersedes earlier exclusion of multi-recipient sync. Add direct bulk button to selected toolbar (same management permission as send/update). Open preview dialog listing exactly the selected Leads, skip already linked/transferred records, resolve module destinations and allowed modules for each, require explicit destination choice when mixed/unconfigured, allow one common permitted target. Validate required data before creation; show missing fields per row and let user correct them or skip blocked rows.
- Reuse single sync's field mapping/create/link workflow through shared helpers; process eligible rows sequentially after explicit confirmation, show progress and per-row results, update parent with successful links, never silently re-create a target when linking failed. Retry only failed linking using retained target ID. No real record creation in QA; all tests/browser use mocked data. Preserve successes and selection when closing.
- Add meaningful tests for selected IDs, skips, missing required values, partial failure, retained IDs on link retry, and direct single sync still available. Typecheck/build + focused tests and rendered 390/768/1440 required.
