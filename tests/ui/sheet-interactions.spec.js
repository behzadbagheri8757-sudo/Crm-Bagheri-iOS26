// BAGHERI v190 — isolated Sheet Interaction Audit.
// This suite uses a fresh Playwright BrowserContext per test and a test-only
// in-memory CRM store injected by the local audit server (?sheetAudit=1).
'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const LIVE_MAIN = 'body > main#main';
const results = [];

async function openAuditRoute(page, route) {
  const runtimeErrors = [];
  page.on('pageerror', e => runtimeErrors.push(String(e)));
  await page.goto(`/index.html?sheetAudit=1#${route}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator(LIVE_MAIN)).toBeVisible({ timeout: 30000 });
  await page.waitForFunction(() => {
    const main = document.querySelector('body > main#main');
    return !!main && main.children.length > 0 && main.innerText.trim().length > 0;
  }, null, { timeout: 30000 });
  await expect.poll(() => page.evaluate(() => window.__sheetAuditSeeded === true)).toBe(true);
  await expect.poll(() => page.evaluate(() => isQaDbIsolationActive())).toBe(true);
  return runtimeErrors;
}

async function attachScenarioEvidence(page, info, scenario, status, extra = {}) {
  const dir = info.outputPath('sheet-interaction');
  fs.mkdirSync(dir, { recursive: true });
  const safe = scenario.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const project = info.project.name;
  const screenshot = path.join(dir, `${safe || 'scenario'}.png`);
  if (page && !page.isClosed()) {
    try {
      await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' });
      await info.attach(`${safe}-screenshot`, { path: screenshot, contentType: 'image/png' });
      const artifactDir = path.resolve(__dirname, '../../test-results/sheet-interaction-audit');
      fs.mkdirSync(artifactDir, { recursive: true });
      fs.copyFileSync(screenshot, path.join(artifactDir, `${project}-${safe || 'scenario'}.png`));
    } catch (_) {}
  }
  const record = {
    scenario,
    project,
    route: extra.route || null,
    architecture: extra.architecture || null,
    trigger: extra.trigger || null,
    status,
    assertions: extra.assertions || [],
    runtimeErrors: extra.runtimeErrors || [],
    dataIsolation: extra.dataIsolation || 'not-verified',
    screenshot: `${project}-${safe || 'scenario'}.png`,
    durationMs: info.duration,
    details: extra.details || null
  };
  results.push(record);
  const artifactDir = path.resolve(__dirname, '../../test-results/sheet-interaction-audit');
  fs.mkdirSync(artifactDir, { recursive: true });
  const fileKey = `${project}-${safe || 'scenario'}`;
  fs.writeFileSync(path.join(artifactDir, `scenario-${fileKey}.json`), JSON.stringify(record, null, 2), 'utf8');
}

test.afterEach(async ({ page }, info) => {
  // The More sheet is intentionally marked BLOCKED below, not as a pass.
  const scenario = info.title;
  if (results.some(r => r.scenario === scenario)) return;
  const status = info.status === 'passed' ? 'PASS' : (info.status === 'skipped' ? 'BLOCKED' : 'FAIL');
  await attachScenarioEvidence(page, info, scenario, status, {
    route: info.title.includes('Customer') ? '/customers' : info.title.includes('Invoice') ? '/invoices' : null,
    architecture: info.title.includes('Detent') ? 'DetentSheet' : info.title.includes('Invoice') ? 'Generic modal + nested product picker' : null,
    details: info.error ? String(info.error) : (status === 'BLOCKED' ? 'No production opening trigger exists in v190.' : null)
  });
});


test.describe('BAGHERI Sheet Interaction Audit — isolated', () => {
  test('Customer Detent Sheet opens, changes detent, closes and restores page', async ({ page }) => {
    const runtimeErrors = await openAuditRoute(page, '/customers');
    const customerRow = page.locator('[data-open-customer="qa-customer-1"]');
    await expect(customerRow).toBeVisible();
    await customerRow.click();

    const root = page.locator('#detentRoot');
    const sheet = page.locator('#detentRoot .ds-sheet');
    await expect(root).toHaveClass(/is-shown/);
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('data-detent', 'compact');
    await expect(sheet).toHaveAttribute('aria-modal', 'false');
    await expect(page.locator('#detentRoot .ds-title')).toContainText('مشتری آزمایشی تعامل');
    await expect(page.locator('#detentRoot .ds-size')).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => page.evaluate(() => document.body.classList.contains('ds-open'))).toBe(true);

    await page.locator('#detentRoot .ds-size').click();
    await expect(sheet).toHaveAttribute('data-detent', 'expanded');
    await expect(page.locator('#detentRoot .ds-size')).toHaveAttribute('aria-expanded', 'true');
    await page.locator('#detentRoot .ds-size').click();
    await expect(sheet).toHaveAttribute('data-detent', 'compact');

    await page.locator('#detentRoot .ds-close').click();
    await expect.poll(() => page.evaluate(() => DetentSheet.state())).toBe('closed');
    await expect.poll(() => page.evaluate(() => document.body.classList.contains('ds-open'))).toBe(false);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).position)).not.toBe('fixed');
    await expect(customerRow).toBeVisible();
    expect(runtimeErrors).toEqual([]);

    await attachScenarioEvidence(page, test.info(), test.info().title, 'PASS', {
      route: '/customers', architecture: 'Customer Quick View / DetentSheet',
      trigger: 'Customer row [data-open-customer] click',
      assertions: ['Actual customer row opens Quick View', 'Initial compact detent', 'compact → expanded → compact', 'aria-expanded synchronization', 'aria-modal=false', 'close button returns state to closed', 'body scroll lock released', 'underlying customer list remains visible'],
      runtimeErrors, dataIsolation: 'verified: isQaDbIsolationActive() true; fixture loaded from memory Map'
    });
  });

  test('Invoice customer-first sheet and nested product picker open and dismiss without saving', async ({ page }) => {
    const runtimeErrors = await openAuditRoute(page, '/invoices');
    const before = await page.evaluate(() => ({
      customers: data.customers.length, products: data.products.length,
      invoices: data.invoices.length, payments: data.payments.length, checks: data.checks.length
    }));
    expect(before).toEqual({ customers: 1, products: 1, invoices: 0, payments: 0, checks: 0 });

    await page.locator('#fab').click();
    const host = page.locator('#modalRoot .sheet.inv-sheet-host');
    await expect(host).toBeVisible();
    await expect(host).toHaveAttribute('role', 'dialog');
    await expect(host).toHaveAttribute('aria-modal', 'true');
    await expect(host.locator('#form-customer-select')).toBeVisible();
    await host.locator('#form-customer-select').selectOption('qa-customer-1');
    await expect(page.locator('#modalRoot .inv-sheet-v2')).toBeVisible();
    await expect(page.locator('#modalRoot #add-row')).toBeVisible();

    await page.locator('#modalRoot #add-row').click();
    const picker = page.locator('#inv-picker-layer');
    await expect(picker).toBeVisible();
    await expect(picker.locator('#inv-picker-list .prod-drop-item')).toHaveCount(1);
    await expect(page.locator('#modalRoot .inv-sheet-v2')).toBeVisible();
    await picker.locator('#inv-picker-back').click();
    await expect(picker).toHaveCount(0);
    await expect(page.locator('#modalRoot .inv-sheet-v2')).toBeVisible();

    await page.locator('#modalRoot #inv-cancel').click();
    await expect.poll(() => page.locator('#modalRoot').innerText()).toBe('');
    await expect.poll(() => page.evaluate(() => document.body.classList.contains('modal-open'))).toBe(false);
    const after = await page.evaluate(() => ({
      customers: data.customers.length, products: data.products.length,
      invoices: data.invoices.length, payments: data.payments.length, checks: data.checks.length
    }));
    expect(after).toEqual(before);
    expect(runtimeErrors).toEqual([]);

    await attachScenarioEvidence(page, test.info(), test.info().title, 'PASS', {
      route: '/invoices', architecture: 'Generic invoice modal + nested product picker',
      trigger: 'Invoices FAB → customer select → Add row',
      assertions: ['Customer-first invoice sheet opens', 'Selecting customer renders invoice form in same host', 'Product picker opens through Add row', 'Picker shows seeded product', 'Back closes only picker and preserves invoice form', 'Cancel closes invoice form', 'customer/product/invoice/payment/check counts unchanged'],
      runtimeErrors, dataIsolation: 'verified: fresh BrowserContext + in-memory QA DB; no save action executed'
    });
  });

  test('Shamsi Calendar sheet component opens, navigates month and cancels without changing value', async ({ page }) => {
    const runtimeErrors = await openAuditRoute(page, '/settings');
    await page.evaluate(() => {
      const host = document.createElement('div');
      host.id = 'sheet-audit-calendar-fixture';
      host.innerHTML = shamsiDateInputHTML('qa-calendar-date', '', { mode: 'calendar' });
      document.body.appendChild(host);
    });
    const field = page.locator('#sheet-audit-calendar-fixture [data-shamsi-field]');
    const hidden = page.locator('#sheet-audit-calendar-fixture [data-shamsi-hidden]');
    await expect(hidden).toHaveValue('');
    await field.click();
    const overlay = page.locator('#shamsi-sheet-root');
    await expect(overlay).toBeVisible();
    await expect(overlay.locator('.shamsi-sheet[role="dialog"][aria-modal="true"]')).toBeVisible();
    const title = overlay.locator('[data-shamsi-title]');
    const beforeTitle = await title.innerText();
    await overlay.locator('[data-shamsi-next]').click();
    await expect(title).not.toHaveText(beforeTitle);
    await overlay.locator('[data-shamsi-cancel]').click();
    await expect(overlay).toHaveCount(0);
    await expect(hidden).toHaveValue('');
    expect(runtimeErrors).toEqual([]);

    await attachScenarioEvidence(page, test.info(), test.info().title, 'PASS', {
      route: '/settings (test-only calendar field)', architecture: 'ShamsiCalendar component',
      trigger: 'Production delegated [data-shamsi-field] click on a field generated by shamsiDateInputHTML()',
      assertions: ['Calendar module opens from field click', 'Dialog semantics present', 'Next-month navigation updates title', 'Cancel removes sheet', 'Hidden Gregorian value remains unchanged'],
      runtimeErrors, dataIsolation: 'verified: fresh BrowserContext + in-memory QA DB; calendar fixture is DOM-only'
    });
  });

  test('More Sheet opening — BLOCKED: no production opening trigger in v190', async ({ page }) => {
    await openAuditRoute(page, '/dashboard');
    await attachScenarioEvidence(page, test.info(), test.info().title, 'BLOCKED', {
      route: '/dashboard', architecture: 'More Sheet custom overlay',
      trigger: 'No production trigger found in v190 source',
      assertions: ['Source inspection confirms markup creation and close handler only; no opening API/callsite was found.'],
      dataIsolation: 'verified: fresh BrowserContext + in-memory QA DB',
      details: 'BLOCKED — no reachable production opening trigger. No synthetic open action was substituted.'
    });
    test.skip(true, 'BLOCKED: v190 defines More Sheet markup and close behavior, but exposes no open function or reachable opening callsite.');
  });
});
