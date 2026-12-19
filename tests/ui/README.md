# BAGHERI UI audit

Run from the project root:

```bash
npm ci
npx playwright install webkit chromium
npm run test:ui
```

The suite uses an isolated browser context and a local static server. It does not import, seed, or mutate the user's production CRM database. Tests currently cover the dashboard shell, RTL metadata, horizontal overflow, primary navigation, the dashboard quick-action menu, axe accessibility findings, touch-target dimensions, and a screenshot/audit JSON artifact.

The axe findings and compact touch targets are reported, not blindly treated as failures. The audit is a baseline, not a complete Apple HIG certification. Native iOS-only behavior (real touch physics, safe-area behavior on device, keyboard, native Safari/PWA chrome) still needs a physical iPhone check.
