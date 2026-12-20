'use strict';
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('node:fs');
const path = require('node:path');

const ROUTES = [
  { path: '/dashboard', name: 'dashboard' },
  { path: '/customers', name: 'customers' },
  { path: '/products', name: 'products' },
  { path: '/inventory', name: 'inventory' },
  { path: '/suppliers', name: 'suppliers' },
  { path: '/invoices', name: 'invoices' },
  { path: '/payments', name: 'payments' },
  { path: '/checks', name: 'checks' },
  { path: '/visits', name: 'visits' },
  { path: '/prospects', name: 'prospects' },
  { path: '/reports', name: 'reports' },
  { path: '/settings', name: 'settings' },
  { path: '/more', name: 'more' },
  { path: '/watches', name: 'watches' },
  { path: '/game', name: 'game' },
  { path: '/locations', name: 'locations' },
  { path: '/prospect-routes', name: 'prospect-routes' },
  { path: '/evaluation', name: 'evaluation' }
];

const LIVE_MAIN = 'body > main#main';

async function openRoute(page, routePath) {
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(String(error)));
  await page.goto(`/index.html#${routePath}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator(LIVE_MAIN)).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const main = document.querySelector('body > main#main');
    return !!main && main.children.length > 0 && main.innerText.trim().length > 0;
  }, null, { timeout: 30_000 });
  // Allow route transition and deferred view rendering to settle before auditing.
  await page.waitForTimeout(300);
  return runtimeErrors;
}

async function collectAudit(page, route, axeResults, runtimeErrors) {
  const audit = await page.evaluate(({ routeName, routePath, errors }) => {
    const rect = el => {
      const r = el.getBoundingClientRect();
      return { x:Math.round(r.x), y:Math.round(r.y), width:Math.round(r.width), height:Math.round(r.height) };
    };
    const visible = el => {
      const s = getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) !== 0 && el.getClientRects().length > 0;
    };
    const labelOf = el => (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 100);
    const interactive = [...document.querySelectorAll('a,button,input,select,textarea,[role="button"],[role="tab"],[role="menuitem"]')]
      .filter(visible)
      .map(el => ({
        tag:el.tagName.toLowerCase(), role:el.getAttribute('role'), label:labelOf(el),
        rect:rect(el),
        inViewport: (() => { const r=el.getBoundingClientRect(); return r.right>0 && r.bottom>0 && r.left<innerWidth && r.top<innerHeight; })(),
        ariaLabel:el.getAttribute('aria-label'), tabIndex:el.tabIndex
      }))
      .filter(x => x.rect.width < 44 || x.rect.height < 44);
    const glass = [...document.querySelectorAll('body *')].filter(el => {
      if (!visible(el)) return false;
      const s=getComputedStyle(el);
      return (s.backdropFilter && s.backdropFilter!=='none') || (s.webkitBackdropFilter && s.webkitBackdropFilter!=='none');
    }).map(el => ({
      selector:el.id ? '#'+el.id : el.className && typeof el.className==='string' ? '.'+el.className.trim().split(/\s+/).join('.') : el.tagName.toLowerCase(),
      rect:rect(el)
    })).slice(0,100);
    const main=document.querySelector('body > main#main');
    const nav=document.querySelector('#bottom-nav');
    const doc=document.documentElement;
    return {
      capturedAt:new Date().toISOString(),
      route:{ name:routeName, path:routePath },
      page:{
        title:document.title, lang:doc.lang, dir:doc.dir,
        viewport:{width:innerWidth,height:innerHeight},
        document:{width:doc.scrollWidth,height:doc.scrollHeight},
        horizontalOverflow:doc.scrollWidth > innerWidth + 1,
        verticalOverflow:doc.scrollHeight > innerHeight + 1
      },
      shell:{
        spa:doc.getAttribute('data-spa-shell'), mainPresent:!!main,
        mainClass:main?.className || '', mainTextLength:main?.innerText?.trim().length || 0,
        bottomNavPresent:!!nav, bottomNavItems:nav?.querySelectorAll('.bottom-nav-item').length || 0,
        bottomNavRect:nav?rect(nav):null
      },
      runtimeErrors:errors,
      touchTargetsUnder44px:interactive,
      glassElements:glass,
      notes:[
        'Touch-target dimensions are a heuristic. A parent or pseudo-element may provide a larger hit area; verify flagged controls before changing CSS.',
        'Controls outside the viewport are reported separately and may belong to a horizontally scrollable region.',
        'Backdrop-filter presence is inventory only; it does not establish correct Liquid Glass semantics.',
        'WebKit/Chromium mobile emulation is not native iOS Safari on a physical iPhone.'
      ]
    };
  }, { routeName:route.name, routePath:route.path, errors:runtimeErrors });

  audit.accessibility = {
    violations: axeResults.violations.map(v => ({
      id:v.id, impact:v.impact, help:v.help,
      nodes:v.nodes.map(n => ({ target:n.target, summary:n.failureSummary }))
    })),
    passes:axeResults.passes.length,
    incomplete:axeResults.incomplete.length
  };

  const outDir = test.info().outputPath('audit');
  fs.mkdirSync(outDir, { recursive:true });
  const jsonPath = path.join(outDir, `${route.name}.json`);
  const screenshotPath = path.join(outDir, `${route.name}.jpg`);
  fs.writeFileSync(jsonPath, JSON.stringify(audit, null, 2), 'utf8');
  // One compressed visual capture per route, from Chromium only. WebKit still
  // runs the same layout/accessibility assertions without duplicating 18 images.
  if (test.info().project.name === 'mobile-chromium') {
    await page.screenshot({ path:screenshotPath, type:'jpeg', quality:72, fullPage:true, animations:'disabled' });
    await test.info().attach(`${route.name}-screenshot`, { path:screenshotPath, contentType:'image/jpeg' });
  }
  await test.info().attach(`${route.name}-audit-json`, { path:jsonPath, contentType:'application/json' });
  return audit;
}

test.describe('BAGHERI full-page mobile UI audit', () => {
  for (const route of ROUTES) {
    test(`${route.name}: route renders, RTL/layout and accessibility audit`, async ({ page }) => {
      const runtimeErrors = await openRoute(page, route.path);
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa'])
        .analyze();
      const audit = await collectAudit(page, route, axe, runtimeErrors);

      expect(audit.page.lang, `${route.name}: document language`).toBe('fa');
      expect(audit.page.dir, `${route.name}: document direction`).toBe('rtl');
      expect(audit.shell.spa, `${route.name}: SPA shell`).toBe('1');
      expect(audit.shell.mainPresent, `${route.name}: live main element`).toBe(true);
      expect(audit.shell.mainTextLength, `${route.name}: rendered page content`).toBeGreaterThan(0);
      expect(runtimeErrors, `${route.name}: uncaught browser runtime errors`).toEqual([]);
      // Accessibility violations, overflow and small hit targets are captured as audit evidence.
      // They are intentionally not all hard release gates until reviewed against the actual UI.
    });
  }
});

test('primary bottom tabs navigate to all five destinations', async ({ page }) => {
  await openRoute(page, '/dashboard');
  const destinations = ['/dashboard','/customers','/reports','/invoices','/more'];
  for (const destination of destinations) {
    const link = page.locator(`#bottom-nav a[data-spa-path="${destination}"]`);
    await expect(link, `bottom tab ${destination}`).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(url => url.hash === `#${destination}`);
    await expect(page.locator(LIVE_MAIN)).not.toBeEmpty();
  }
});

test('quick action menu opens and exposes four menu items', async ({ page }) => {
  await openRoute(page, '/dashboard');
  const trigger=page.locator('.dash-glass-trigger');
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('#dash-glass-actions [role="menuitem"]')).toHaveCount(4);
});
