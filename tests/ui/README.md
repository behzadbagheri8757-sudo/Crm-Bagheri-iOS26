# BAGHERI UI audit

Run from the project root:

```bash
npm ci
npx playwright install webkit chromium
npm run test:ui
```

The suite uses isolated browser contexts and a local static server. It does not import, seed, or mutate the user's production CRM database.

## Current coverage

- 18 registered, data-independent page routes: dashboard, customers, products, inventory, suppliers, invoices, payments, checks, visits, prospects, reports, settings, more, watches, game, locations, prospect routes, and evaluation.
- Five bottom-tab destinations and dashboard quick-action menu behavior.
- Per-page RTL/language metadata, live route rendering, uncaught browser errors, horizontal overflow, visible interactive controls under 44 CSS px, Liquid Glass/backdrop-filter inventory, axe accessibility findings, full-page screenshot, and JSON audit report.
- Runs in mobile WebKit and mobile Chromium projects.

Each route gets its own JSON and PNG attachments in the Playwright test results. The accessibility findings, overflow, and compact touch targets are captured as evidence rather than all being treated as blind release gates.

## Deliberate coverage boundary

Dynamic detail routes (`/customer`, `/invoice`, `/supplier`, `/prospect`, `/watch`) and create/edit sheets are not fabricated with guessed IDs or synthetic production records. They need a dedicated, deterministic test fixture that matches the app's actual IndexedDB schema and can be safely loaded into an isolated test context. Add those flows after the fixture is verified; do not write to real user data.

This is a mobile-browser UI audit, not complete Apple HIG certification. Native iOS-only behavior (real touch physics, safe-area behavior on device, keyboard, native Safari/PWA chrome) still needs a physical iPhone check.
