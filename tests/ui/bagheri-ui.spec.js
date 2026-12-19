'use strict';
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('node:fs');
const path = require('node:path');

async function openApp(page) {
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(String(error)));
  await page.goto('/index.html#/dashboard', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#main .dashboard-shell')).toBeVisible({ timeout: 30_000 });
  return runtimeErrors;
}

async function saveAudit(page, testInfo, axeResults) {
  const audit = await page.evaluate(() => {
    const rect = el => { const r = el.getBoundingClientRect(); return { x:Math.round(r.x), y:Math.round(r.y), width:Math.round(r.width), height:Math.round(r.height) }; };
    const interactive = [...document.querySelectorAll('a,button,input,select,textarea,[role="button"],[role="tab"]')]
      .filter(el => { const s=getComputedStyle(el); return s.display!=='none' && s.visibility!=='hidden' && el.getClientRects().length; })
      .map(el => ({ tag:el.tagName.toLowerCase(), label:(el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '').trim().slice(0,90), ...rect(el) }))
      .filter(x => x.width < 44 || x.height < 44);
    const glass = [...document.querySelectorAll('body *')].filter(el => {
      const s=getComputedStyle(el); return (s.backdropFilter && s.backdropFilter!=='none') || (s.webkitBackdropFilter && s.webkitBackdropFilter!=='none');
    }).map(el => ({ selector:el.id ? '#'+el.id : el.className && typeof el.className==='string' ? '.'+el.className.trim().split(/\\s+/).join('.') : el.tagName.toLowerCase(), rect:rect(el) })).slice(0,80);
    const main=document.querySelector('#main');
    const nav=document.querySelector('#bottom-nav');
    return {
      capturedAt:new Date().toISOString(),
      page:{ title:document.title, lang:document.documentElement.lang, dir:document.documentElement.dir, viewport:{width:innerWidth,height:innerHeight}, document:{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight}, horizontalOverflow:document.documentElement.scrollWidth > innerWidth + 1 },
      shell:{ spa:document.documentElement.getAttribute('data-spa-shell'), mainPresent:!!main, mainClass:main?.className || '', bottomNavPresent:!!nav, bottomNavItems:nav?.querySelectorAll('.bottom-nav-item').length || 0, bottomNavRect:nav?rect(nav):null },
      touchTargetsUnder44px:interactive,
      glassElements:glass,
      notes:[
        'Touch target dimensions are heuristic; some compact controls may intentionally have a larger hit area supplied by a parent.',
        'Backdrop-filter presence is inventory only. It does not determine whether Liquid Glass is used in an appropriate semantic layer.',
        'This browser run is a mobile WebKit/Chromium approximation, not native iOS Safari running on an iPhone.'
      ]
    };
  });
  audit.accessibility = { violations: axeResults.violations.map(v => ({ id:v.id, impact:v.impact, help:v.help, nodes:v.nodes.map(n => ({ target:n.target, summary:n.failureSummary })) })), passes:axeResults.passes.length, incomplete:axeResults.incomplete.length };
  const outDir = testInfo.outputPath('audit');
  fs.mkdirSync(outDir, { recursive:true });
  const jsonPath=path.join(outDir,'ui-audit.json');
  fs.writeFileSync(jsonPath, JSON.stringify(audit,null,2));
  await testInfo.attach('ui-audit-json', { path:jsonPath, contentType:'application/json' });
  await page.screenshot({ path:path.join(outDir,'dashboard.png'), fullPage:true });
  await testInfo.attach('dashboard-screenshot', { path:path.join(outDir,'dashboard.png'), contentType:'image/png' });
  return audit;
}

test('dashboard shell, RTL and responsive layout', async ({ page }, testInfo) => {
  const runtimeErrors = await openApp(page);
  await expect(page.locator('#bottom-nav .bottom-nav-item')).toHaveCount(5);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  const audit = await saveAudit(page, testInfo, axe);
  expect(audit.page.lang).toBe('fa');
  expect(audit.page.dir).toBe('rtl');
  expect(audit.shell.spa).toBe('1');
  expect(audit.page.horizontalOverflow, 'Unexpected horizontal page overflow').toBe(false);
  expect(runtimeErrors, 'Uncaught browser runtime errors').toEqual([]);
  // Accessibility violations and small targets are reported as evidence, not used as a blind release gate.
});

test('primary tab navigation opens customers and reports', async ({ page }) => {
  await openApp(page);
  await page.locator('#bottom-nav a[data-spa-path="/customers"]').click();
  await expect(page).toHaveURL(url => url.hash === '#/customers');
  await expect(page.locator('body > main#main')).not.toBeEmpty();
  await page.locator('#bottom-nav a[data-spa-path="/reports"]').click();
  await expect(page).toHaveURL(url => url.hash === '#/reports');
  await expect(page.locator('body > main#main')).not.toBeEmpty();
});

test('quick action menu opens and exposes menu items', async ({ page }) => {
  await openApp(page);
  const trigger=page.locator('.dash-glass-trigger');
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('#dash-glass-actions [role="menuitem"]')).toHaveCount(4);
});
