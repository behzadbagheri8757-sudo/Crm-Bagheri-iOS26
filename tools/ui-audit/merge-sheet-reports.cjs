// Merge per-scenario JSON records produced by the isolated Sheet Interaction Audit.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const dir = path.resolve(__dirname, '../../test-results/sheet-interaction-audit');
fs.mkdirSync(dir, { recursive: true });
const files = fs.readdirSync(dir).filter(name => /^scenario-.+\.json$/.test(name));
const scenarios = files.map(name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
const merged = {
  generatedAt: new Date().toISOString(),
  project: 'BAGHERI CRM v190',
  auditType: 'Sheet Interaction Audit',
  browserProjects: [...new Set(scenarios.map(item => item.project).filter(Boolean))],
  isolation: 'Sheet tests use a fresh Playwright BrowserContext and a test-only in-memory QA Map. No production IndexedDB writes are performed by the sheet scenarios.',
  scenarios,
  summary: {
    pass: scenarios.filter(item => item.status === 'PASS').length,
    fail: scenarios.filter(item => item.status === 'FAIL').length,
    blocked: scenarios.filter(item => item.status === 'BLOCKED').length,
    notImplemented: scenarios.filter(item => item.status === 'NOT_IMPLEMENTED').length
  },
  limitations: [
    'Playwright WebKit/Chromium emulation does not certify native iOS Safari physics, haptics, or gesture physics.',
    'The More Sheet remains BLOCKED because v190 has no reachable production opening callsite.',
    'The calendar component is exercised through its production module and helper-generated test-only field, not a production business form.'
  ]
};
fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(merged, null, 2), 'utf8');
console.log(`Merged ${files.length} Sheet Interaction scenario records.`);
