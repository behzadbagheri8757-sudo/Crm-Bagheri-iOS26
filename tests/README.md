# Tests

Run from the project root:

    node --test tests/integrated-alert-policy.test.js
    node --test tests/intelligence-group-a.test.js

`node --test tests/` does not work on Node 22 (it tries to load the directory as a module); pass files explicitly.

- `helpers/load-intelligence.js` loads the Intelligence modules in the app's order into a sandbox with synthetic `data`.
- `intelligence-group-a.test.js` covers v118: fail-open logging (item 1), ACTIVE-only SKU witnesses (item 2),
  read-only witness peek with no occurrence left by removed signals (item 2b), Watch BEHIND distinct-day
  denominator and its 0.80 threshold (item 3), memo freshness and ACK idempotence (item 9).
