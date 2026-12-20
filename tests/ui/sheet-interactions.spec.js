// BAGHERI v190 — isolated Sheet Interaction Audit.
// A test-only fixture is injected by tools/ui-audit/server.cjs before bootSpaShell().
// All CRM data reads/writes in these tests stay in db.js's in-memory QA Map.
'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const LIVE_MAIN = 'body > main#main';
const REPORT_DIR = path.resolve(__dirname, '../../test-results/sheet-interaction-audit');

function safeName(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scenario';
}
function reportPaths(info, scenario) {
  const key = `${info.project.name}-${safeName(scenario)}`;
  return {
    key,
    json: path.join(REPORT_DIR, `scenario-${key}.json`)
  };
}

async function openAuditRoute(page, route) {
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(String(error)));
  await page.goto(`/index.html?sheetAudit=1#${route}`, { waitUntil: 'domcontentloaded' });

  // Fail with the actual bootstrap error instead of timing out on an opaque
  // boolean predicate. Also wait until loadData has populated the fixture.
  await page.waitForFunction(() => {
    return window.__sheetAuditSeeded === true || !!window.__sheetAuditSeedError;
  }, null, { timeout: 15000 });
  const bootstrap = await page.evaluate(() => ({
    seeded: window.__sheetAuditSeeded === true,
    error: window.__sheetAuditSeedError || null,
    isolated: typeof isQaDbIsolationActive === 'function' && isQaDbIsolationActive()
  }));
  expect(bootstrap.seeded, `Sheet audit seed failed: ${bootstrap.error || 'seed flag is false'}`).toBe(true);
  expect(bootstrap.isolated, 'QA database isolation must be active before app boot').toBe(true);

  await expect(page.locator(LIVE_MAIN)).toBeVisible({ timeout: 30000 });
  await page.waitForFunction(() => {
    const main = document.querySelector('body > main#main');
    return !!main && main.children.length > 0 && main.innerText.trim().length > 0;
  }, null, { timeout: 30000 });
  await expect.poll(() => page.evaluate(() => ({
    customers: typeof data !== 'undefined' ? data.customers.length : -1,
    products: typeof data !== 'undefined' ? data.products.length : -1,
    invoices: typeof data !== 'undefined' ? data.invoices.length : -1,
    payments: typeof data !== 'undefined' ? data.payments.length : -1,
    checks: typeof data !== 'undefined' ? data.checks.length : -1
  })), { timeout: 15000 }).toEqual({ customers: 1, products: 1, invoices: 0, payments: 0, checks: 0 });

  return runtimeErrors;
}

async function captureVisibleSheet(page, info, scenario, suffix) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const fileName = `${info.project.name}-${safeName(scenario)}${suffix ? `-${suffix}` : ''}.jpg`;
  const filePath = path.join(REPORT_DIR, fileName);
  await page.screenshot({ path: filePath, type: 'jpeg', quality: 78, fullPage: false, animations: 'disabled' });
  return fileName;
}

function writeScenarioRecord(info, scenario, status, extra = {}) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const paths = reportPaths(info, scenario);
  const record = {
    scenario,
    project: info.project.name,
    route: extra.route || null,
    architecture: extra.architecture || null,
    trigger: extra.trigger || null,
    status,
    assertions: extra.assertions || [],
    runtimeErrors: extra.runtimeErrors || [],
    dataIsolation: extra.dataIsolation || 'not-verified',
    screenshots: extra.screenshots || [],
    durationMs: info.duration,
    retry: info.retry,
    details: extra.details || null
  };
  fs.writeFileSync(paths.json, JSON.stringify(record, null, 2), 'utf8');
  return record;
}

/* ---------- diagnostics for pointer-targeted interactions ----------
   Called only after a click has already failed. It never retries, never
   forces, and rethrows the original Playwright error so its message and
   stack survive unchanged. */
async function collectPointerDiagnostics(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { selector: sel, found: false };
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    const sheet = document.querySelector('#detentRoot .ds-sheet');
    return {
      selector: sel,
      found: true,
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      hitPoint: { x: cx, y: cy },
      hitElement: hit ? (hit.className || hit.tagName) : null,
      hitIsTargetOrDescendant: !!hit && (hit === el || el.contains(hit)),
      computed: {
        position: cs.position, clipPath: cs.clipPath, pointerEvents: cs.pointerEvents,
        visibility: cs.visibility, opacity: cs.opacity, zIndex: cs.zIndex,
        width: cs.width, height: cs.height, transform: cs.transform
      },
      sheet: sheet ? {
        className: sheet.className, detent: sheet.getAttribute('data-detent'),
        inlineTransform: sheet.style.transform, inert: sheet.hasAttribute('inert')
      } : null,
      detentState: typeof DetentSheet !== 'undefined' ? DetentSheet.state() : null,
      detentValue: typeof DetentSheet !== 'undefined' ? DetentSheet.detent() : null,
      bodyClassName: document.body.className,
      rootClassName: document.getElementById('detentRoot')?.className || null
    };
  }, selector);
}

async function clickWithDiagnostics(page, testInfo, locator, selector, label) {
  try {
    await locator.click();
  } catch (error) {
    const diagnostics = await collectPointerDiagnostics(page, selector)
      .catch(e => ({ diagnosticsError: String(e) }));
    await testInfo.attach(`${safeName(label)}-diagnostics.json`, {
      body: JSON.stringify(diagnostics, null, 2), contentType: 'application/json'
    });
    await testInfo.attach(`${safeName(label)}-failure.png`, {
      body: await page.screenshot({ animations: 'disabled', type: 'png' }).catch(() => Buffer.alloc(0)),
      contentType: 'image/png'
    });
    throw error;
  }
}

test.afterEach(async ({ page }, info) => {
  const paths = reportPaths(info, info.title);
  // Successful scenarios write their own record only after all assertions pass.
  // A retry can overwrite an earlier failed attempt with the final PASS record.
  if (fs.existsSync(paths.json)) {
    try {
      const existing = JSON.parse(fs.readFileSync(paths.json, 'utf8'));
      if ((existing.status === 'PASS' && info.status === 'passed') || (existing.status === 'BLOCKED' && info.status === 'skipped')) return;
    } catch (_) {}
  }

  const status = info.status === 'skipped' ? 'BLOCKED' : (info.status === 'passed' ? 'PASS' : 'FAIL');
  const route = info.title.includes('Dashboard Quick Action') ? '/dashboard'
    : info.title.includes('Customer detail') ? '/customer?id=qa-customer-1'
    : info.title.includes('Customer Detent') ? '/customers'
    : info.title.includes('Invoices header') ? '/invoices'
    : info.title.includes('Invoice') ? '/invoices'
    : info.title.includes('Calendar') ? '/settings'
    : info.title.includes('More') ? '/dashboard' : null;
  writeScenarioRecord(info, info.title, status, {
    route,
    architecture: info.title.includes('Detent') ? 'DetentSheet'
      : info.title.includes('Invoice') ? 'Generic modal + nested product picker'
      : info.title.includes('Calendar') ? 'ShamsiCalendar component' : 'More Sheet custom overlay',
    details: info.error ? String(info.error) : (status === 'BLOCKED' ? 'No production opening trigger exists in v190.' : null)
  });
  // Deliberately do not take a scenario-labelled screenshot here. On setup or
  // interaction failure, Playwright's only-on-failure screenshot/trace is the
  // evidence; it must never be mislabeled as a successfully opened sheet.
});

test.describe('BAGHERI Sheet Interaction Audit — isolated', () => {
  test('Customer Detent Sheet opens, changes detent, closes and restores page', async ({ page }, testInfo) => {
    const scenario = testInfo.title;
    const runtimeErrors = await test.step('1. Bootstrap isolated customers route', async () =>
      openAuditRoute(page, '/customers')
    );
    const customerRow = page.locator('[data-open-customer="qa-customer-1"]');
    const root = page.locator('#detentRoot');
    const sheet = page.locator('#detentRoot .ds-sheet');
    // The pointer-visible expand gesture is a tap on the handle (documented in
    // js/ui-detent-sheet.js onSheetUp). #detentRoot .ds-size is the accessible
    // control: it carries .ds-sr, so it is 1x1px and clipped by design and is
    // activated by keyboard/AT, never by pointer.
    const handle = page.locator('#detentRoot .ds-handle-zone');
    const sizeButton = page.locator('#detentRoot .ds-size');
    const closeButton = page.locator('#detentRoot .ds-close');
    const screenshots = [];
    let scrollBefore = null;

    await test.step('2. Open Quick View from the actual customer row', async () => {
      await expect(customerRow).toBeVisible();
      scrollBefore = await page.evaluate(() => window.scrollY);
      await clickWithDiagnostics(page, testInfo, customerRow,
        '[data-open-customer="qa-customer-1"]', 'open customer row');
      await expect(root).toHaveClass(/is-shown/);
      await expect(sheet).toBeVisible();
    });

    await test.step('3. Verify initial compact state and capture evidence', async () => {
      await expect(sheet).toHaveAttribute('data-detent', 'compact');
      await expect(sheet).toHaveAttribute('aria-modal', 'false');
      await expect(page.locator('#detentRoot .ds-title')).toContainText('مشتری آزمایشی تعامل');
      await expect(sizeButton).toHaveAttribute('aria-expanded', 'false');
      await expect.poll(() => page.evaluate(() => document.body.classList.contains('ds-open'))).toBe(true);
      screenshots.push(await captureVisibleSheet(page, testInfo, scenario, 'compact-open'));
    });

    await test.step('4. Expand and collapse with the visible handle gesture (pointer)', async () => {
      await expect(handle).toBeVisible();
      await clickWithDiagnostics(page, testInfo, handle,
        '#detentRoot .ds-handle-zone', 'handle tap to expand');
      await expect(sheet).toHaveAttribute('data-detent', 'expanded');
      await expect(sizeButton).toHaveAttribute('aria-expanded', 'true');
      await expect(sizeButton).toHaveAttribute('aria-label', 'کوچک‌تر کردن پنجره');
      await expect.poll(() => page.evaluate(() => DetentSheet.detent())).toBe('expanded');

      await clickWithDiagnostics(page, testInfo, handle,
        '#detentRoot .ds-handle-zone', 'handle tap to compact');
      await expect(sheet).toHaveAttribute('data-detent', 'compact');
      await expect(sizeButton).toHaveAttribute('aria-expanded', 'false');
      await expect.poll(() => page.evaluate(() => DetentSheet.detent())).toBe('compact');
    });

    await test.step('5. Expand and collapse with the accessible size control (keyboard)', async () => {
      // Keyboard activation of the native <button> fires the same click handler
      // without relying on pointer hit-testing (the button is visually hidden).
      await sizeButton.focus();
      await expect(sizeButton).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(sheet).toHaveAttribute('data-detent', 'expanded');
      await expect(sizeButton).toHaveAttribute('aria-expanded', 'true');

      await page.keyboard.press('Enter');
      await expect(sheet).toHaveAttribute('data-detent', 'compact');
      await expect(sizeButton).toHaveAttribute('aria-expanded', 'false');
    });

    await test.step('6. Close Quick View and verify page restoration', async () => {
      await clickWithDiagnostics(page, testInfo, closeButton,
        '#detentRoot .ds-close', 'close button');
      await expect.poll(() => page.evaluate(() => DetentSheet.state())).toBe('closed');
      await expect.poll(() => page.evaluate(() => document.body.classList.contains('ds-open'))).toBe(false);
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).position)).not.toBe('fixed');
      await expect.poll(() => page.evaluate(() => document.body.style.top)).toBe('');
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollBefore);
      await expect(root).toHaveClass(/is-closed/);
      await expect(sheet).toHaveAttribute('inert', '');
      await expect(customerRow).toBeVisible();
    });

    await test.step('7. Verify underlying page is interactive again and record PASS', async () => {
      // Hit-test the real customer row: it must be the topmost element and must
      // not sit inside the (now closed) detent root.
      await expect.poll(() => page.evaluate(() => {
        const row = document.querySelector('[data-open-customer="qa-customer-1"]');
        const r = row.getBoundingClientRect();
        const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!el && !!el.closest('[data-open-customer="qa-customer-1"]') && !el.closest('#detentRoot');
      })).toBe(true);
      expect(runtimeErrors).toEqual([]);
      writeScenarioRecord(testInfo, scenario, 'PASS', {
        route: '/customers', architecture: 'Customer Quick View / DetentSheet',
        trigger: 'Customer row [data-open-customer] click; handle tap; keyboard on .ds-size; .ds-close click', screenshots,
        assertions: ['Actual customer row opens Quick View', 'Initial compact detent', 'Handle tap compact → expanded → compact', 'Keyboard activation of accessible size control expanded → compact', 'aria-expanded synchronization', 'aria-modal=false', 'close returns state to closed', 'body scroll lock released and scrollY restored', 'underlying customer row hit-testable after close', 'underlying customer list remains visible'],
        runtimeErrors, dataIsolation: 'verified: in-memory QA Map; no production IndexedDB access'
      });
    });
  });

  test('Dashboard Quick Action → invoice → customer → product picker opens and dismisses without saving', async ({ page }) => {
    const runtimeErrors = await openAuditRoute(page, '/dashboard');
    const scenario = test.info().title;
    const before = await page.evaluate(() => ({
      customers: data.customers.length, products: data.products.length,
      invoices: data.invoices.length, payments: data.payments.length, checks: data.checks.length
    }));
    expect(before).toEqual({ customers: 1, products: 1, invoices: 0, payments: 0, checks: 0 });

    const capsule = page.locator('.dash-glass-capsule');
    await expect(capsule).toBeVisible();
    await capsule.locator('.dash-glass-trigger').click();
    await expect(capsule).toHaveAttribute('data-open', 'true');
    const invoiceAction = capsule.locator('[data-qa="invoice"]');
    await expect(invoiceAction).toBeVisible();
    await invoiceAction.click();

    const host = page.locator('#modalRoot .sheet.inv-sheet-host');
    await expect(host).toBeVisible();
    await expect(host).toHaveAttribute('role', 'dialog');
    await expect(host).toHaveAttribute('aria-modal', 'true');
    await expect(host.locator('#form-customer-select')).toBeVisible();
    const screenshots = [await captureVisibleSheet(page, test.info(), scenario, 'customer-first-open')];

    await host.locator('#form-customer-select').selectOption('qa-customer-1');
    await expect(page.locator('#modalRoot .inv-sheet-v2')).toBeVisible();
    await expect(page.locator('#modalRoot #add-row')).toBeVisible();
    await page.locator('#modalRoot #add-row').click();
    const picker = page.locator('#inv-picker-layer');
    await expect(picker).toBeVisible();
    await expect(picker.locator('#inv-picker-list .prod-drop-item')).toHaveCount(1);
    await expect(page.locator('#modalRoot .inv-sheet-v2')).toBeVisible();
    screenshots.push(await captureVisibleSheet(page, test.info(), scenario, 'nested-product-picker-open'));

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

    writeScenarioRecord(test.info(), scenario, 'PASS', {
      route: '/dashboard', architecture: 'Dashboard Quick Action → customer-first invoice sheet → nested product picker',
      trigger: '.dash-glass-trigger → [data-qa="invoice"] → customer select → Add row', screenshots,
      assertions: ['Quick Action capsule opens', 'Invoice menu item opens customer-first invoice sheet', 'Selecting QA customer activates invoice form in the same sheet', 'Add row opens nested product picker', 'Back closes only picker and preserves invoice form', 'Cancel closes invoice form', 'customer/product/invoice/payment/check counts unchanged'],
      runtimeErrors, dataIsolation: 'verified: fresh BrowserContext + in-memory QA DB; no save action executed'
    });
  });

  test('Customer detail invoice action opens a preselected invoice form without saving', async ({ page }) => {
    const runtimeErrors = await openAuditRoute(page, '/customer?id=qa-customer-1');
    const scenario = test.info().title;
    const before = await page.evaluate(() => ({
      customers: data.customers.length, products: data.products.length,
      invoices: data.invoices.length, payments: data.payments.length, checks: data.checks.length
    }));
    expect(before).toEqual({ customers: 1, products: 1, invoices: 0, payments: 0, checks: 0 });

    const invoiceAction = page.locator('#act-invoice');
    await expect(invoiceAction).toBeVisible();
    await invoiceAction.click();

    const host = page.locator('#modalRoot .sheet.inv-sheet-host');
    await expect(host).toBeVisible();
    await expect(host.locator('.inv-sheet-v2')).toBeVisible();
    await expect(host.locator('#form-customer-select')).toHaveValue('qa-customer-1');
    await expect(host.locator('#add-row')).toBeVisible();
    const screenshots = [await captureVisibleSheet(page, test.info(), scenario, 'customer-bound-invoice-open')];

    await host.locator('#inv-cancel').click();
    await expect.poll(() => page.locator('#modalRoot').innerText()).toBe('');
    const after = await page.evaluate(() => ({
      customers: data.customers.length, products: data.products.length,
      invoices: data.invoices.length, payments: data.payments.length, checks: data.checks.length
    }));
    expect(after).toEqual(before);
    expect(runtimeErrors).toEqual([]);

    writeScenarioRecord(test.info(), scenario, 'PASS', {
      route: '/customer?id=qa-customer-1', architecture: 'Customer detail → customer-bound invoice form',
      trigger: '#act-invoice (ثبت فاکتور)', screenshots,
      assertions: ['Customer detail loads QA customer', 'ثبت فاکتور opens invoice form directly', 'Customer selector is preselected to the current customer', 'Cancel closes the sheet', 'customer/product/invoice/payment/check counts unchanged'],
      runtimeErrors, dataIsolation: 'verified: fresh BrowserContext + in-memory QA DB; no save action executed'
    });
  });

  test('Invoices header Add opens customer-first invoice sheet and dismisses without saving', async ({ page }) => {
    const runtimeErrors = await openAuditRoute(page, '/invoices');
    const scenario = test.info().title;
    const before = await page.evaluate(() => ({
      customers: data.customers.length, products: data.products.length,
      invoices: data.invoices.length, payments: data.payments.length, checks: data.checks.length
    }));
    expect(before).toEqual({ customers: 1, products: 1, invoices: 0, payments: 0, checks: 0 });

    // #fab is intentionally hidden in v190; the visible header control forwards
    // to the existing view FAB handler and is the real user-facing entry point.
    const addButton = page.locator('header .hdr-add');
    await expect(addButton).toBeVisible();
    await addButton.click();

    const host = page.locator('#modalRoot .sheet.inv-sheet-host');
    await expect(host).toBeVisible();
    await expect(host.locator('#form-customer-select')).toBeVisible();
    const screenshots = [await captureVisibleSheet(page, test.info(), scenario, 'customer-first-open')];
    await host.locator('#form-customer-select').selectOption('qa-customer-1');
    await expect(host.locator('.inv-sheet-v2')).toBeVisible();
    await expect(host.locator('#form-customer-select')).toHaveValue('qa-customer-1');
    await host.locator('#inv-cancel').click();
    await expect.poll(() => page.locator('#modalRoot').innerText()).toBe('');

    const after = await page.evaluate(() => ({
      customers: data.customers.length, products: data.products.length,
      invoices: data.invoices.length, payments: data.payments.length, checks: data.checks.length
    }));
    expect(after).toEqual(before);
    expect(runtimeErrors).toEqual([]);

    writeScenarioRecord(test.info(), scenario, 'PASS', {
      route: '/invoices', architecture: 'Invoices header Add → customer-first invoice sheet',
      trigger: 'header .hdr-add → existing #fab.onclick → openAddInvoice()', screenshots,
      assertions: ['Visible header Add control opens customer-first invoice sheet', 'Selecting QA customer activates invoice form', 'Cancel closes invoice form', 'customer/product/invoice/payment/check counts unchanged'],
      runtimeErrors, dataIsolation: 'verified: fresh BrowserContext + in-memory QA DB; no save action executed'
    });
  });

  test('Shamsi Calendar sheet component opens, navigates month and cancels without changing value', async ({ page }) => {
    const runtimeErrors = await openAuditRoute(page, '/settings');
    const scenario = test.info().title;
    await page.evaluate(() => {
      const host = document.createElement('div');
      host.id = 'sheet-audit-calendar-fixture';
      host.innerHTML = shamsiDateInputHTML('qa-calendar-date', '', { mode: 'calendar' });
      const main = document.querySelector('main#main');
      if (!main) throw new Error('Calendar audit fixture could not find main#main');
      host.style.position = 'relative';
      host.style.zIndex = '2';
      host.style.padding = '12px';
      main.prepend(host);
    });
    const field = page.locator('#sheet-audit-calendar-fixture [data-shamsi-field]');
    const hidden = page.locator('#sheet-audit-calendar-fixture [data-shamsi-hidden]');
    await expect(hidden).toHaveValue('');
    await field.click();
    const overlay = page.locator('#shamsi-sheet-root');
    await expect(overlay).toBeVisible();
    await expect(overlay.locator('.shamsi-sheet[role="dialog"][aria-modal="true"]')).toBeVisible();
    const screenshots = [await captureVisibleSheet(page, test.info(), scenario, 'calendar-open')];
    const title = overlay.locator('[data-shamsi-title]');
    const beforeTitle = await title.innerText();
    await overlay.locator('[data-shamsi-next]').click();
    await expect(title).not.toHaveText(beforeTitle);
    await overlay.locator('[data-shamsi-cancel]').click();
    await expect(overlay).toHaveCount(0);
    await expect(hidden).toHaveValue('');
    expect(runtimeErrors).toEqual([]);

    writeScenarioRecord(test.info(), scenario, 'PASS', {
      route: '/settings (test-only calendar field)', architecture: 'ShamsiCalendar component',
      trigger: 'Production delegated [data-shamsi-field] click on a field generated by shamsiDateInputHTML()', screenshots,
      assertions: ['Calendar module opens from field click', 'Dialog semantics present', 'Next-month navigation updates title', 'Cancel removes sheet', 'Hidden Gregorian value remains unchanged'],
      runtimeErrors, dataIsolation: 'verified: fresh BrowserContext + in-memory QA DB; calendar fixture is DOM-only'
    });
  });

  test('More Sheet opening — BLOCKED: no production opening trigger in v190', async ({}, testInfo) => {
    writeScenarioRecord(testInfo, testInfo.title, 'BLOCKED', {
      route: '/dashboard', architecture: 'More Sheet custom overlay',
      trigger: 'No production opening function or reachable callsite exists in v190.',
      assertions: ['No synthetic opening action was substituted.'],
      dataIsolation: 'not-needed: scenario is source-blocked and performs no app interaction',
      details: 'BLOCKED — v190 contains More Sheet markup/close behavior but no production opening trigger.'
    });
    test.skip(true, 'BLOCKED: v190 defines More Sheet markup and close behavior, but exposes no open function or reachable opening callsite.');
  });
});
