# BAGHERI CRM v166 — Check Lifecycle & Invoice Payment Sheet

## Scope implemented
- Extended customer checks with check series, serial number, 16-digit Sayad ID, issuing bank, issue date, due/collection date, and note.
- Extended supplier-issued check entry/edit/detail views with the same metadata.
- Persisted customer-check metadata through `normalizeData()` without changing the schema version.
- Invoice payment methods now open as a bottom-anchored iOS-style sheet with a grabber, backdrop, safe-area padding, and the four existing methods: cash, card, bank transfer, and check.
- Each payment method has its own amount, date, and note. Check additionally has series, serial, Sayad ID, issuing bank, issue date, and due date.
- Payment dates and notes are stored on their corresponding payment records; check metadata is stored on the linked check record.
- Customer check list now exposes metadata and supports a bounced filter/status action.
- Customer detail and supplier check details show the extended metadata.

## Accounting behavior
- Pending and cleared customer checks continue to count as customer settlement.
- A bounced customer check is excluded from customer check totals and from live FIFO events.
- For invoice-linked checks, `invoiceOnRecordPaid()` now excludes bounced linked check amounts, so the invoice's effective paid amount and FIFO open balance are reversed consistently.
- Editing an invoice preserves bounced check records as history; bounced rows are not silently deleted when the active check amount is zero.
- Reinstating a bounced check to pending restores its settlement effect.
- Dashboard overdue/due-soon check counts ignore bounced customer checks; the existing `CHECK_BOUNCED` intelligence signal remains intact.
- Supplier checks retain their existing supplier accounting lifecycle; only their metadata entry/display was expanded.

## Verification
- JavaScript syntax checks: 9 modified JS files, all passed.
- Node test suites: 10 suites, all passed.
- Existing suite totals reported: 506 assertions/cases passed (including the new check-lifecycle regression cases).
- New check-lifecycle tests verify pending → bounced → pending balance and FIFO behavior, and metadata preservation through `normalizeData()` for customer and supplier checks.
- Browser screenshot/UI automation was attempted but could not launch because the Playwright Chromium executable is not installed in the environment. Therefore, actual iPhone Safari visual/gesture verification remains outstanding.

## Files changed
- `css/visual-grammar-pages.css`
- `js/app.js`
- `js/calc.js`
- `js/db.js`
- `js/views/checks.js`
- `js/views/customer.js`
- `js/views/dashboard.js`
- `js/views/invoice.js`
- `js/views/supplier.js`
- `js/views/watches.js`
- `sw.js`
- `tests/check-lifecycle/run.js`
