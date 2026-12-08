# BAGHERI CRM v167 — Check Date & Payment Sheet UI Fix

## Defects confirmed in v166
- The invoice check collection-date wrapper was rendered with `display:none` whenever the check amount was initially zero. This made the due/collection date appear missing when the check segment was first opened.
- Check date inputs were using the default wheel picker even though the project already includes the Saturday-first Shamsi calendar grid with weekday headers.
- The invoice payment sheet did not provide a dedicated layout for `.shamsi-date` wrappers and visible date fields. The cash/card/transfer note textareas also lacked the same field treatment as the other sheet controls.
- The service-worker shell cache was still `baqeri-shell-v164`, so corrected static assets would not be guaranteed to refresh for offline users.

## Changes in v167
- Invoice check collection/due date is always visible, independent of the amount field's initial value.
- Invoice check issue and due dates now explicitly use the existing `ShamsiCalendar` week-grid picker.
- Standalone customer check creation, supplier check creation/payment, and supplier check editing use the same week-grid calendar for check issue and due dates.
- Added scoped styling for date wrappers, visible date inputs, focus state, and payment-sheet note textareas. Existing payment-sheet layout and financial logic were not changed.
- Bumped the service-worker shell cache to `baqeri-shell-v167` so the changed JS/CSS refreshes on the next successful app load.
- Added `tests/check-ui-regression/run.js` with 13 source-contract assertions covering visibility, calendar routing, field styling, and cache refresh.

## Verification
- 11 Node test suites passed: 520 assertions/cases total, including the 13 new UI regression assertions.
- `node --check` passed for `js/app.js`, `js/views/supplier.js`, `sw.js`, and the new UI regression test.
- `tests/audit-v7_8/run_all.js` could not run because its required fixture `tests/audit-v7_8/baqeri-backup-2026-10-27_2.json` is not present in the supplied archive.
- Browser screenshot verification was attempted with the installed Chromium binary but timed out during headless startup (zygote/GPU process errors). Real iPhone Safari visual and touch verification therefore remains outstanding.

## Scope guard
No financial calculations, customer balances, FIFO allocation, backup schema, migrations, data structures, route behavior, or existing check lifecycle transitions were changed in this correction.
