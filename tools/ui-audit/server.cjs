'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const port = Number(process.env.PORT || 4173);
const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.png':'image/png', '.svg':'image/svg+xml', '.webmanifest':'application/manifest+json'
};
const SHEET_AUDIT_MARKER = '<script>\n/* Phase 3-9 SPA shell */\nbootSpaShell();\n</script>';
const SHEET_AUDIT_BOOTSTRAP = `<script>
(function(){
  try {
    if (typeof enableQaDbIsolation !== 'function' || typeof emptyData !== 'function' || typeof RECORD_KEY === 'undefined') {
      throw new Error('QA isolation bootstrap unavailable: db.js/models.js not loaded');
    }
    var seed = emptyData();
    seed.customers.push({
      id:'qa-customer-1', name:'مشتری آزمایشی تعامل', ownerName:'کاربر تست',
      phone:'09120000000', active:true, openingBalance:0, visits:[]
    });
    seed.products.push({
      id:'qa-product-1', name:'کالای آزمایشی تعامل', category:'حبوبات',
      buy:100, wholesale:120, retail:150, sell:150, stockQty:50,
      stockLog:[], packageWeight:1, active:true
    });
    var entries = {};
    entries[RECORD_KEY] = JSON.stringify(seed);
    enableQaDbIsolation(entries);
    window.__sheetAuditSeeded = true;
    window.__sheetAuditSeedError = null;
  } catch (error) {
    window.__sheetAuditSeeded = false;
    window.__sheetAuditSeedError = String(error && error.stack || error);
  }
})();
</script>
`;

http.createServer((req, res) => {
  let requestUrl;
  let pathname;
  try {
    requestUrl = new URL(req.url, 'http://localhost');
    pathname = decodeURIComponent(requestUrl.pathname);
  } catch (_) {
    res.writeHead(400); return res.end('Bad request');
  }
  if (pathname === '/') pathname = '/index.html';
  const file = path.resolve(root, '.' + pathname);
  if (!file.startsWith(root + path.sep) && file !== root) {
    res.writeHead(403); return res.end('Forbidden');
  }

  fs.stat(file, (statError, stat) => {
    if (statError || !stat.isFile()) {
      res.writeHead(404); return res.end('Not found');
    }

    const isSheetAudit = pathname === '/index.html' && requestUrl.searchParams.get('sheetAudit') === '1';
    if (isSheetAudit) {
      // The fixture exists only in this test response and only in the fresh
      // Playwright context. db.js routes all main CRM reads/writes to a Map.
      fs.readFile(file, 'utf8', (readError, source) => {
        if (readError) { res.writeHead(500); return res.end('Could not read audit entry point'); }
        if (!source.includes(SHEET_AUDIT_MARKER)) {
          res.writeHead(500, { 'Content-Type':'text/plain; charset=utf-8' });
          return res.end('Sheet audit bootstrap marker not found in index.html');
        }
        const html = source.replace(SHEET_AUDIT_MARKER, SHEET_AUDIT_BOOTSTRAP + SHEET_AUDIT_MARKER);
        res.writeHead(200, {
          'Content-Type': types['.html'],
          'Cache-Control':'no-store',
          'X-Bagheri-Sheet-Audit':'isolated-memory-fixture'
        });
        res.end(html);
      });
      return;
    }

    res.writeHead(200, {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Cache-Control':'no-store'
    });
    fs.createReadStream(file).pipe(res);
  });
}).listen(port, '127.0.0.1', () => process.stdout.write(`BAGHERI UI audit server: http://127.0.0.1:${port}\n`));
