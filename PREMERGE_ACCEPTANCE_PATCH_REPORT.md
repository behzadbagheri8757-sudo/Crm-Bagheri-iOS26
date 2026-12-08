# BAGHERI CRM v164 — Pre-Merge Acceptance Patch

## Release decision

**AUTOMATED TEST GATE: PASS. DEVICE ACCEPTANCE: PENDING.** The requested code changes are applied and every automated suite passes. Do not mark the release fully accepted or merge it until the required real-iPhone workflow is executed and recorded.

## Implemented changes

1. **Valid one-off invoice count fallback** — `js/views/customers.js` now filters fallback invoice rows through the same valid-invoice predicate instead of counting every invoice.
2. **Persian buyer-name normalization** — `normalizeOneOffBuyerName()` applies Unicode NFKC, maps Arabic `ي/ى` to Persian `ی`, Arabic `ك` to Persian `ک`, and removes all whitespace, ZWNJ, ZWJ, and BOM characters. Therefore `محمدعلیزاده` and `محمد علیزاده` produce the same identity key.
3. **Editing unnamed aggregate invoices** — the buyer-name field is enabled when editing an invoice belonging to the public aggregate account. A typed name resolves to an exact normalized named one-off identity; the user must select an existing match or create a new account. The invoice keeps its invoice ID and moves to the chosen customer ID. Linked payment/check rows are synchronized to that customer and retain their existing row IDs; amounts are synchronized to the edited invoice fields. If stock application or persistence fails, the full pre-edit data graph is restored.
4. **Unlinked payment/check migration** — a payment or check without `invoiceId` is movable only when every stored allocation is an invoice allocation and every referenced invoice belongs to the same named-buyer group. Such records move with the person, retain their stored `debtAllocations` and row IDs, and live FIFO is recalculated for the destination account. If an allocation spans multiple people, references an unknown invoice, or includes a non-invoice allocation alongside that person's invoice, the migration is blocked as ambiguous.
5. **Old-history migration approval** — migration is only exposed after a name search in the one-off customer section. The user must choose an explicit destination (one of the exact-name existing accounts or a new account) and then confirm the operation. No startup/background migration is performed.
6. **Service worker cache** — cache name advanced from `baqeri-shell-v158` to `baqeri-shell-v159` so updated application scripts are fetched.

## Automated validation

| Suite | Passed | Failed |
|---|---:|---:|
| delivery-promises | 51 | 0 |
| named-oneoff-conversion | 44 | 0 |
| one-off-customer | 21 | 0 |
| payment-promises | 50 | 0 |
| quick-view-summary | 21 | 0 |
| v117 | 213 | 0 |
| visit-plan | 28 | 0 |
| watch-ack-integrity | 56 | 0 |
| **Total** | **484** | **0** |

The three previously failing Quick View assertions were traced to the test harness: it did not load the production `js/intelligence/sku_intelligence.js` dependency, and two fixtures expected a due-cycle recommendation without enough purchase history. The harness now loads the real dependency and uses sufficient dated purchase history for the cycle-dependent cases. The deferred-reaction assertion now verifies the documented behavior: a deferred product appears in «قبل از پیشنهاد بررسی کن» and is not duplicated in suggestions. No Quick View production logic was changed for this test repair.

Additional checks:

- `node --check` across all JavaScript files: **PASS**.
- CSS parser across all 7 CSS files: **PASS**.
- CSS files changed by this patch: **none**.
- Focused identity/migration suite: **44/44 PASS**.
- Quick View summary suite: **21/21 PASS** with production SKU-intelligence dependency loaded.
- Migration tests cover explicit destination selection, exact normalized existing-account selection, linked payment/check movement, unlinked payment/check movement with allocation preservation, ambiguous allocation blocking, FIFO recalculation invocation, save rollback, and invoice-linked payment/check ID preservation during edit synchronization.

## Required real-iPhone acceptance — NOT RUN

A desktop/Node test cannot establish iOS Safari behavior, Home Screen PWA cache behavior, IndexedDB persistence, or an actual restore. These steps remain manual acceptance blockers:

1. Create an invoice from the public «متفرقه» account with no buyer name; verify it remains in the aggregate account.
2. Edit that invoice, enter a buyer name, choose an existing exact-name account or create a new one, and save.
3. Verify the invoice and its linked payment/check rows appear under the selected named account, with unchanged invoice ID and linked-row IDs.
4. Create a new invoice with a buyer name and verify it is searchable in «مشتری یک‌بارمصرف» with invoice count, payments, and balance.
5. With 1–3 valid invoices, verify no identity-specific card, count, or suggestion appears on the dashboard.
6. At exactly 4 valid invoices, verify «پیشنهاد تبدیل به مشتری» appears with the correct count.
7. Defer the suggestion; verify it hides, then reappears after the next successfully saved invoice or visit event.
8. Convert the account; verify the same `customerId`, invoices, payments, checks, and balance remain intact.
9. Export a backup, restore it on the iPhone, and verify the converted and unconverted identities, invoice links, payments, checks, and balances remain intact.
10. Repeat the dashboard visibility check after a hard refresh / service-worker update.

## Changed files

- `js/app.js`
- `js/models.js`
- `js/views/customers.js`
- `js/views/dashboard.js`
- `sw.js`
- `tests/named-oneoff-conversion/run.js`

No database schema version, IndexedDB store, FIFO source-of-truth, backup format, or financial balance formula was changed.

## Merge gate

Automated test gate is green. Final merge approval remains pending until:

- the iPhone acceptance steps above are completed and recorded as PASS;
- the final backup/restore check succeeds on the actual device;
- the resulting customer IDs, linked-row IDs, and balances are checked against the pre-test backup.

---

## UI/UX follow-up addendum — 2026-11-29

A separate UI-only follow-up patch is included in `NAMED_ONEOFF_UIUX_PATCH_REPORT.md`.

- Named one-off wording is now «مشتری بالقوه» with a subtle «بالقوه» list badge.
- Buyer-name input layout, iOS touch target, Safari text rendering, live matching feedback, and migration controls were refined.
- Service worker cache advanced to `baqeri-shell-v160`.
- Current automated regression total after the follow-up: **488 PASS / 0 FAIL**.
- Real iPhone/Safari and backup/restore acceptance remain pending; see the follow-up report's manual checklist.
