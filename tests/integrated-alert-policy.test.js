/* Integrated Intelligence decision-gate tests. Run: node tests/integrated-alert-policy.test.js */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const sourcePath = path.join(__dirname, '..', 'js', 'intelligence', 'signals.js');
// v118: signals.js depends on the shared invoice helpers in computation-bank.js (loaded first in the app).
const sharedPath = path.join(__dirname, '..', 'js', 'computation-bank.js');
let signalsSource = fs.readFileSync(sourcePath, 'utf8');
signalsSource = signalsSource.replace("})(typeof window !== 'undefined' ? window : this);", "globalThis.__policyTest = _integratedAlertPolicy.apply;\n})(typeof window !== 'undefined' ? window : this);");
const source = fs.readFileSync(sharedPath, 'utf8') + '\n' + signalsSource;
const sandbox = { console, Date, Math, Set, Map, Object, Array, String, Number, isFinite, data: {}, isValidOneOffConversionInvoice: i => !!i.valid };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(source, sandbox);
const apply = sandbox.__policyTest;
const products = [
  { id: 'p1', name: 'لوبیا چیتی', analysisGroupId: 'g1' },
  { id: 'p2', name: 'عدس', analysisGroupId: 'g2' }
];
let seq = 0;
function invoice(date, productId = 'p1', qty = 10) {
  return { id: 'test-' + (++seq), customerId: 'c', date, valid: true, items: [{ productId, qty, price: 100 }] };
}
function signal(category = 'KEY_PRODUCT_LOST', type = 'risk') {
  return { id: 'same', customerId: 'c', type, status: 'active', category, reason: 'کاهش خرید لوبیا چیتی', familyId: 'g1', productId: 'p1' };
}
function run(invoices, asOf = '2026-12-10', s = signal(), customerName = 'مشتری') {
  return apply('c', [s], [], { products, invoices, today: asOf, customerName }).keepSignal.get(s) || null;
}
const results = [];
let s = signal();
let x = run([invoice('2026-10-01'), invoice('2026-10-01'), invoice('2026-10-01'), invoice('2026-10-01', 'p2')], '2026-12-10', s);
results.push(['سه فاکتور خانواده در یک روز، فقط یک روز خرید محسوب می‌شود', x === null]);
s = signal(); x = run([invoice('2026-09-01'), invoice('2026-09-01'), invoice('2026-09-21'), invoice('2026-09-21')], '2026-12-10', s);
results.push(['دو روز خرید با عقب‌افتادگی فقط LOW_FREQ_CHECK می‌شود', !!x && x.category === 'KEY_PRODUCT_LOST' && x.displayAdvisory?.code === 'LOW_FREQ_CHECK' && !x.reason.includes('کلیدی')]);
s = signal(); x = run([invoice('2026-08-01'), invoice('2026-09-01'), invoice('2026-10-01'), invoice('2026-10-01')], '2026-12-10', s);
results.push(['سه روز خرید متمایز هشدار کامل می‌دهد', !!x && x.category === 'KEY_PRODUCT_LOST' && !x.displayAdvisory]);
s = signal('KEY_PRODUCT_LOST', 'opportunity'); x = run([invoice('2026-08-01'), invoice('2026-08-01'), invoice('2026-09-01'), invoice('2026-09-01')], '2026-12-10', s);
results.push(['KEY_PRODUCT_LOST از نوع opportunity همان گیت‌ها را می‌گذراند', !!x && x.displayAdvisory?.code === 'LOW_FREQ_CHECK']);
s = signal('PURCHASE_DECLINE_MILD'); x = run([invoice('2026-10-01'), invoice('2026-10-02'), invoice('2026-10-03'), invoice('2026-10-04')], '2026-12-10', s, 'متفرقه');
results.push(['متفرقه هشدار رفتاری را حذف می‌کند', x === null]);
const multiProducts = products.concat([{ id: 'p3', name: 'کشمش پلویی', analysisGroupId: 'g3' }]);
const multiInvoices = [invoice('2026-09-01'), invoice('2026-09-21'), invoice('2026-08-01', 'p3'), invoice('2026-09-01', 'p3'), invoice('2026-10-01', 'p3')];
const multiSignal = { id: 'multi', customerId: 'c', type: 'risk', status: 'active', category: 'KEY_PRODUCT_LOST', reason: 'محصولات کلیدی لوبیا چیتی و کشمش پلویی دیگر خریداری نمی‌شوند', productId: 'multi' };
const multiResult = apply('c', [multiSignal], [], { products: multiProducts, invoices: multiInvoices, today: '2026-12-10', customerName: 'مشتری' }).keepSignal.get(multiSignal);
results.push(['LOW_FREQ برای هر محصول جداست و محصول سه‌روزه هشدار کامل می‌ماند', !!multiResult && multiResult.category === 'KEY_PRODUCT_LOST' && multiResult.displayAdvisory?.products?.includes('لوبیا چیتی') && !multiResult.displayAdvisory?.products?.includes('کشمش پلویی') && multiResult.reason.includes('کشمش پلویی')]);
s = signal(); x = run([invoice('2026-09-01'), invoice('2026-09-10'), invoice('2026-09-20'), invoice('2026-10-08')], '2026-10-10', s);
results.push(['R4 از تاریخ مرجع asOfDate غیرامروز استفاده می‌کند', x === null]);
const financial = { id: 'fin', customerId: 'c', type: 'risk', status: 'active', category: 'CHECK_BOUNCED', reason: 'چک برگشتی' };
const financialResult = apply('c', [financial], [], { products, invoices: [invoice('2026-10-01')], today: '2026-12-10', customerName: 'متفرقه' });
results.push(['CHECK_BOUNCED با R0 و R1 حذف نمی‌شود', financialResult.keepSignal.has(financial)]);
s = signal('PURCHASE_DECLINE_MILD');
const lowHistory = apply('c', [s], [], { products, invoices: [invoice('2026-10-01'), invoice('2026-10-02'), invoice('2026-10-03')], today: '2026-12-10', customerName: 'مشتری' });
results.push(['کمتر از چهار فاکتور هشدار رفتاری را حذف می‌کند', !lowHistory.keepSignal.has(s)]);
s = signal('PURCHASE_DECLINE_MILD');
const pauseDates = ['2026-07-01', '2026-07-15', '2026-07-29', '2026-08-12'];
const pauseResult = apply('c', [s], [], { products, invoices: pauseDates.map(d => invoice(d)), today: '2026-12-10', customerName: 'مشتری' });
results.push(['مکث بر اساس تاریخ مرجع به PAUSE_CHECK تبدیل می‌شود', pauseResult.keepSignal.get(s)?.displayAdvisory?.code === 'PAUSE_CHECK']);
for (const [name, ok] of results) process.stdout.write((ok ? 'PASS ' : 'FAIL ') + name + '\n');
if (results.some(([, ok]) => !ok)) process.exitCode = 1;
