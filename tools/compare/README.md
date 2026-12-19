# Before/after comparison harness

Loads the Intelligence modules (same order as the app), seeds the backup's stored state
(occurrences, baseline cache, seller feedback, seller ACKs, Watch lifecycle), fixes
ctx.asOfDate and todayISO to 2026-12-09, and records per customer: signals, Watch observations,
risk score, and any policy error.

    node tools/compare/run.js <srcRoot-before> <backup.json> before.json
    node tools/compare/run.js <srcRoot-after>  <backup.json> after.json
    python3 tools/compare/diff.py before.json after.json

Set HARNESS_VERBOSE=1 to print console.error output from the modules (silent catches that fire).
Set DBG_CID=<customerId> to print the interval fields of one customer.
The backup file is read only and is not stored in this repository.

## Controlled clock (step 5)
- CLOCK=<ISO instant> fixes the sandbox wall clock. Default: SYSDAY (or ASOF) at local noon, Tehran offset.
- Always run base and new with the same CLOCK; otherwise base results depend on the day the run happens.
- SYSDAY sets the device day (todayISO); ASOF sets ctx.asOfDate.
- probe_counts.js prints, per customer, the valid and purchase invoice and day counts (returns rule).
