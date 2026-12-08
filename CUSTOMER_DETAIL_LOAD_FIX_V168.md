# BAGHERI CRM v168 — Customer Detail Load Fix

## Root cause
In `js/views/customer.js`, the invoice-history renderer (`invs.map(function (inv) { ... })`) referenced `ch.note`. The identifier `ch` is scoped to the separate checks renderer and does not exist in the invoice callback. Rendering any customer with invoice history could therefore throw `ReferenceError: ch is not defined`, preventing the customer detail page from completing its render.

## Change
- Removed the stray check-note expression from the invoice row only.
- Preserved check-note rendering in the checks list, where `ch` is the current check record.
- Bumped the service-worker shell cache from `baqeri-shell-v167` to `baqeri-shell-v168` so deployed clients can receive the corrected JavaScript.
- Added `tests/customer-detail-load/run.js` to guard the invoice/check renderer variable scopes and cache version.

## Scope
No changes to customer data, IndexedDB schema, invoice calculations, payments, check lifecycle, balances, FIFO, routes, or customer-detail layout.

## Verification
- `node --check js/views/customer.js`: passed.
- `node tests/customer-detail-load/run.js`: 7 assertions passed.
- `node tests/check-ui-regression/run.js`: 13 assertions passed.
- Browser/Safari runtime smoke test against live customer data: not run in this environment.
