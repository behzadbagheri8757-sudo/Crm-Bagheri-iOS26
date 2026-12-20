const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/ui',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['dot'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  outputDir: 'test-results',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    // Capture a trace only on the first retry. Video is disabled: it is large
    // and the trace already contains action snapshots for failure diagnosis.
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off'
  },
  projects: [
    {
      // WebKit covers the full page-rendering audit. Sheet interactions are
      // exercised once in Chromium to avoid duplicate media/artifact output.
      name: 'iphone-webkit',
      testMatch: '**/bagheri-ui.spec.js',
      use: { ...devices['iPhone 13 Pro'], browserName: 'webkit' }
    },
    {
      name: 'mobile-chromium',
      testMatch: '**/*.spec.js',
      use: { ...devices['iPhone 13 Pro'], browserName: 'chromium' }
    }
  ],
  webServer: {
    command: 'node tools/ui-audit/server.cjs',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000
  }
});
