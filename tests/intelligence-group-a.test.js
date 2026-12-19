/* v118 group A tests: fail-open logging (item 1), witness ACTIVE-only dedupe (item 2),
   Watch BEHIND distinct-day denominator (item 3).
   Run: node --test tests/intelligence-group-a.test.js */
'use strict';
// Fixed device zone for the local-day tests (Iran, UTC+03:30, no DST since 2022). Set before any Date is created.
process.env.TZ = 'Asia/Tehran';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadIntelligence } = require('./helpers/load-intelligence');

// ---------- item 2: witness must be an ACTIVE persisted LINE_DROP ----------
test('item 2: only an explicit ACTIVE LINE_DROP witness removes the BASKET_SHRINK account signal', () => {
  const { sandbox } = loadIntelligence();
  const dedupe = sandbox._intelligenceDedupeSkuAgainstAccount;
  const mk = status => {
    const account = [{ category: 'BASKET_SHRINK', evidence: { affectedProducts: [{ productId: 'p1' }] } }];
    const sku = [{ category: 'LINE_DROP', productId: 'p1', evidence: { currentBasketPresence: 0 } }];
    if (status !== undefined) sku[0].status = status;
    dedupe(account, sku, null);
    return account.length;
  };
  assert.equal(mk(undefined), 1, 'undefined status must not witness');
  assert.equal(mk(null), 1, 'null status must not witness');
  assert.equal(mk('pending'), 1, 'pending status must not witness');
  assert.equal(mk('active'), 0, 'active status witnesses and removes the account signal');
});

// ---------- item 3: Watch BEHIND denominator = distinct-day average ----------
test('item 3: Watch BEHIND uses avgDistinctIntervalDays when present (differs from same-day average)', () => {
  const { sandbox } = loadIntelligence();
  const f = sandbox._behindPatternWatchForTest;
  // same-day average 10 would give ratio 1.8 (emitted); distinct average 25 gives 0.72 (below 0.80, not emitted)
  const out = [];
  f('c', { avgIntervalDays: 10, avgDistinctIntervalDays: 25, daysSinceLast: 18 }, out);
  assert.equal(out.length, 0);
});

test('item 3: fallback to avgIntervalDays when the distinct field is absent', () => {
  const { sandbox } = loadIntelligence();
  const f = sandbox._behindPatternWatchForTest;
  const out = [];
  f('c', { avgIntervalDays: 10, daysSinceLast: 9 }, out); // ratio 0.9 -> emitted
  assert.equal(out.length, 1);
  assert.equal(out[0].category, 'BEHIND_PATTERN_WATCH');
  assert.equal(out[0].evidence.averageIntervalDays, 10);
});

test('item 3: threshold 0.80 is inclusive (>=) and unchanged', () => {
  const { sandbox } = loadIntelligence();
  const f = sandbox._behindPatternWatchForTest;
  const at = []; f('c', { avgDistinctIntervalDays: 25, avgIntervalDays: 99, daysSinceLast: 20 }, at);
  assert.equal(at.length, 1, 'ratio exactly 0.80 is emitted');
  const below = []; f('c', { avgDistinctIntervalDays: 25, avgIntervalDays: 99, daysSinceLast: 19 }, below);
  assert.equal(below.length, 0, 'ratio 0.76 is not emitted');
});

// ---------- item 1: policy failure is logged, marked and fail-open ----------
test('item 1: a policy exception is logged, marked as _policyError on the output, and signals still return', () => {
  const errors = [];
  const { sandbox, run } = loadIntelligence({ consoleError: (...a) => errors.push(a.join(' ')) });
  // Force the decision gate to throw; the customer id is unknown to the data, so the gate is the failing step.
  sandbox._integratedAlertPolicyForTest.apply = () => { throw new Error('boom-policy'); };
  const out = run('extractCustomerSignals("no-such-customer", __ctx, true)');
  assert.ok(Array.isArray(out), 'fail-open: an array is still returned');
  assert.equal(out._policyError, 'boom-policy', 'failure is marked on the output');
  assert.equal(sandbox.__intelErrorCounts['policy.customerSignals|boom-policy'], 1);
  assert.ok(errors.some(e => e.includes('policy.customerSignals') && e.includes('no-such-customer') && e.includes('boom-policy')));
});

test('item 1: repeated identical failures are counted but printed only once per session', () => {
  const errors = [];
  const { sandbox, run } = loadIntelligence({ consoleError: (...a) => errors.push(a.join(' ')) });
  for (let i = 0; i < 5; i++) sandbox._logIntelErrorForTest('watch.confirmedForSupersession', 'c' + i, new Error('x'));
  assert.equal(sandbox.__intelErrorCounts['watch.confirmedForSupersession|x'], 5);
  assert.equal(errors.filter(e => e.includes('watch.confirmedForSupersession')).length, 1);
});

test('item 1: _markPolicyError sets a non-enumerable _policyError on the output array', () => {
  const { run } = loadIntelligence();
  const { sandbox } = loadIntelligence();
  const a = [1];
  sandbox._markPolicyErrorForTest(a, 'c', new Error('m'));
  assert.equal(a._policyError, 'm');
  assert.equal(Object.keys(a).indexOf('_policyError'), -1, 'not enumerable, so counts and JSON output are unaffected');
});

// ---------- item 2b: peek is read-only and agrees with applyPersistence ----------
test('item 2b: peekPersistenceStatus writes nothing and equals applyPersistence for the same signal', () => {
  const { sandbox, run } = loadIntelligence();
  const memBefore = JSON.stringify(sandbox._intelligencePersistenceMem());
  const lsBefore = JSON.stringify(sandbox.localStorage.getItem('bagheri_intelligence_occurrences'));
  const mk = day => ({ customerId: 'c1', category: 'LINE_DROP', productId: 'p1', familyId: 'g1', detectedAt: day + 'T12:00:00.000Z' });
  // 1) fresh key: peek must be pending and must not create a key
  const fresh = mk('2026-12-09');
  const peekFresh = sandbox.peekPersistenceStatus(fresh, sandbox.__ctx);
  assert.equal(peekFresh, 'pending');
  assert.equal(JSON.stringify(sandbox._intelligencePersistenceMem()), memBefore, 'peek must not write occurrences');
  assert.equal(JSON.stringify(sandbox.localStorage.getItem('bagheri_intelligence_occurrences')), lsBefore, 'peek must not write localStorage');
  // 2) real history: two earlier distinct days, then compare peek vs applyPersistence on the third day
  run('applyPersistence([' + JSON.stringify(mk('2026-12-01')) + '], __ctx)');
  run('applyPersistence([' + JSON.stringify(mk('2026-12-03')) + '], __ctx)');
  const third = mk('2026-12-05');
  const peeked = sandbox.peekPersistenceStatus(third, sandbox.__ctx);
  const applied = { ...third };
  sandbox.applyPersistence([applied], sandbox.__ctx);
  assert.equal(peeked, applied.status, 'peek and applyPersistence agree');
});

test('item 2b: a witness that is peeked but then removed by the gate leaves no occurrence', () => {
  const { sandbox } = loadIntelligence();
  const mem = sandbox._intelligencePersistenceMem();
  const before = JSON.stringify(mem);
  const sku = [{ category: 'LINE_DROP', customerId: 'c1', productId: 'p9', familyId: 'g9',
                 evidence: { currentBasketPresence: 0 } }];
  const account = [{ category: 'BASKET_SHRINK', evidence: { affectedProducts: [{ productId: 'p9' }] } }];
  sku[0].status = sandbox.peekPersistenceStatus(sku[0], sandbox.__ctx);
  sandbox._intelligenceDedupeSkuAgainstAccount(account, sku, sandbox.__ctx);
  delete sku[0].status;               // what signals.js does after dedupe
  // the gate removes the SKU signal: nothing is persisted for it
  assert.equal(JSON.stringify(mem), before);
});

// ---------- item 9: memo freshness ----------
test('item 9: memo recomputes when a source array length changes, and after ctx.invalidate()', () => {
  const { sandbox, run } = loadIntelligence();
  run('var __m = createComputationContext({ data: { invoices: [{ id: 1 }] }, asOfDate: "2026-12-09" });');
  run('var __n = 0; var __f = function(){ return __m.memo("b", "k", function(){ __n += 1; return __n; }); };');
  assert.equal(run('__f()'), 1);
  assert.equal(run('__f()'), 1, 'cached while data is unchanged');
  run('__m.data.invoices.push({ id: 2 });');
  assert.equal(run('__f()'), 2, 'length change invalidates the memo');
  run('__m.data.invoices[0].qty = 999;');      // in-place edit, same length: not detected by design
  assert.equal(run('__f()'), 2, 'in-place edit without invalidate stays cached (documented limit)');
  run('__m.invalidate();');
  assert.equal(run('__f()'), 3, 'ctx.invalidate() clears the memo');
});

// ---------- item 9: ACK application is idempotent ----------
test('item 9: applying the same ACKs twice gives the same derived fields (no double count)', () => {
  const { sandbox } = loadIntelligence();
  const acks = [{ id: 'a1', status: 'active', scope: 'product', familyId: 'g1', decision: 'still_stock',
                  createdAt: '2026-12-01T00:00:00.000Z', effects: {} }];
  const sig = () => ({ category: 'SKU_DELAY', customerId: 'c1', productId: 'p1', familyId: 'g1', type: 'risk' });
  const once = [sig()]; sandbox.applyAcksToSignals(once, acks);
  const twice = [sig()]; sandbox.applyAcksToSignals(twice, acks); sandbox.applyAcksToSignals(twice, acks);
  assert.ok(sandbox.getAckEffectForSignal(sig(), acks), 'fixture ACK must actually match, otherwise the test is vacuous');
  assert.deepEqual(twice[0], once[0]);
});

test('item 9: a signal whose ACK is no longer active does not keep stale deltas', () => {
  const { sandbox } = loadIntelligence();
  const acks = [{ id: 'a1', status: 'active', scope: 'product', familyId: 'g1', decision: 'still_stock',
                  createdAt: '2026-12-01T00:00:00.000Z', effects: {} }];
  const s = [{ category: 'SKU_DELAY', customerId: 'c1', productId: 'p1', familyId: 'g1', type: 'risk' }];
  sandbox.applyAcksToSignals(s, acks);
  sandbox.applyAcksToSignals(s, []);
  assert.equal(s[0].ackRiskDelta, undefined);
  assert.equal(s[0].ackIds, undefined);
});

// ================= v118 group B =================
const { loadIntelligence: loadB } = require('./helpers/load-intelligence');

// ---------- item 4: shared purchase predicate ----------
test('item 4: isValidPurchaseInvoice rejects future, zero-total, all-zero-qty, bad-date invoices', () => {
  const { sandbox } = loadIntelligence();
  const ok = { date: '2026-12-01', total: 100, items: [{ qty: 2, price: 50 }] };
  const v = (inv) => sandbox.isValidPurchaseInvoice(inv, '2026-12-09');
  assert.equal(v(ok), true);
  assert.equal(v({ ...ok, date: '2026-12-10' }), false, 'future day');
  assert.equal(v({ ...ok, date: '2026-12-09' }), true, 'reference day itself is allowed');
  assert.equal(v({ ...ok, total: 0 }), false, 'total = 0');
  assert.equal(v({ ...ok, items: [{ qty: 0, price: 50 }] }), false, 'no line with qty > 0');
  assert.equal(v({ ...ok, date: 'yesterday' }), false, 'not an ISO day');
});

test('item 4: purchaseDayOf groups same-day invoices under one purchase day', () => {
  const { sandbox } = loadIntelligence();
  assert.equal(sandbox.purchaseDayOf({ date: '2026-12-01' }), '2026-12-01');
  assert.equal(sandbox.purchaseDayOf({ date: '2026-12-01T10:00:00Z' }), '2026-12-01');
});

// ---------- item 5: line values after line and invoice discount ----------
test('item 5: invoice discount is allocated proportionally to lines; the total is conserved', () => {
  const { sandbox } = loadIntelligence();
  const inv = { discount: 30, discountType: 'fixed', items: [{ qty: 1, price: 100 }, { qty: 2, price: 50 }, { qty: 0, price: 999 }] };
  const vals = sandbox.invoiceLineValues(inv);
  assert.equal(vals[2], 0, 'qty <= 0 line contributes nothing');
  assert.ok(Math.abs(vals[0] - 100 * (1 - 30 / 200)) < 1e-9);
  assert.ok(Math.abs(vals[1] - 100 * (1 - 30 / 200)) < 1e-9);
  assert.ok(Math.abs(vals[0] + vals[1] - 170) < 1e-9, 'gross 200 minus fixed discount 30');
});

test('item 5: percent invoice discount is applied to the line sum; line discount comes first', () => {
  const { sandbox } = loadIntelligence();
  const inv = { discount: 10, discountType: 'percent', items: [{ qty: 1, price: 100, discount: 20 }] };
  const vals = sandbox.invoiceLineValues(inv);
  assert.ok(Math.abs(vals[0] - 80 * 0.9) < 1e-9, '(100 - 20) minus 10% = 72');
});

test('item 5: no discounts means the line value is qty * price, unchanged', () => {
  const { sandbox } = loadIntelligence();
  assert.deepEqual(Array.from(sandbox.invoiceLineValues({ items: [{ qty: 3, price: 7 }] })), [21]);
});

// ---------- item 8: invoice order is deterministic ----------
test('item 8: same-day invoices sort by number, then id, regardless of input order', () => {
  const { sandbox } = loadIntelligence();
  const a = { id: 'b', date: '2026-12-01', number: '7' };
  const b = { id: 'a', date: '2026-12-01', number: '7' };
  const c = { id: 'z', date: '2026-12-01', number: '8' };
  const d = { id: 'm', date: '2026-11-30', number: '99' };
  const orders = [[a, b, c, d], [d, c, b, a], [c, a, d, b]].map(list => list.slice().sort(sandbox.invoiceOrderCmp).map(x => x.id).join(','));
  assert.equal(orders[0], 'm,a,b,z');
  assert.equal(orders[1], orders[0]);
  assert.equal(orders[2], orders[0]);
});

// ---------- item 7: one family resolver ----------
test('item 7: family() uses the shared resolver: group members, or only the product itself when ungrouped', () => {
  const { sandbox } = loadIntelligence({ data: { products: [], customers: [], invoices: [] } });
  const ctx = { products: [
    { id: 'p1', analysisGroupId: 'g1' }, { id: 'p2', analysisGroupId: 'g1' }, { id: 'p3' }
  ] };
  const fam = sandbox._familyForTest;
  assert.deepEqual(Array.from(fam(ctx, 'p1')).sort(), ['p1', 'p2']);
  assert.deepEqual(Array.from(fam(ctx, 'p3')), ['p3']);
  assert.deepEqual(Array.from(fam(ctx, 'unknown')), ['unknown']);
});

// ---------- item 6: occurrence day is the analysis day, not the operational timestamp ----------
test('item 6: applyPersistence records the analysis day even when detectedAt is a later UTC timestamp', () => {
  const { sandbox } = loadIntelligence({ todayISO: '2026-12-11' });
  sandbox.clearIntelligencePersistence();
  const ctxAsOf = sandbox.createComputationContext({ data: {}, asOfDate: '2026-12-09' });
  const sig = [{ customerId: 'c1', category: 'LINE_DROP', productId: 'p1', detectedAt: '2026-12-11T08:00:00.000Z' }];
  sandbox.applyPersistence(sig, ctxAsOf);
  const dates = Array.from(sandbox._intelligencePersistenceMem()['c1|LINE_DROP|p1']);
  assert.deepEqual(dates, ['2026-12-09']);
});

test('item 6: maintenance sweep is anchored to the newest recorded day, not the wall clock', () => {
  const { sandbox } = loadIntelligence({ todayISO: '2026-12-11' });
  const mem = sandbox._intelligencePersistenceMem();
  // 2026-10-10 is inside 60 days of 2026-12-08 but outside 60 days of the wall clock 2026-12-11
  mem['c1|LINE_DROP|p1'] = ['2026-10-10', '2026-12-08'];
  sandbox._intelligenceColdKeySweep();
  assert.deepEqual(Array.from(mem['c1|LINE_DROP|p1']), ['2026-10-10', '2026-12-08']);
});

test('item 2b: peek uses the analysis day; a detectedAt timestamp does not move the peeked day', () => {
  const { sandbox } = loadIntelligence({ todayISO: '2026-12-11' });
  sandbox.clearIntelligencePersistence();
  const ctxAsOf = sandbox.createComputationContext({ data: {}, asOfDate: '2026-12-09' });
  const base = { customerId: 'c1', category: 'LINE_DROP', productId: 'p9' };
  sandbox.applyPersistence([{ ...base }], ctxAsOf);            // day 1: 2026-12-09
  const p = sandbox.peekPersistenceStatus({ ...base, detectedAt: '2026-12-11T09:00:00Z' }, ctxAsOf);
  assert.equal(p, sandbox.peekPersistenceStatus({ ...base }, ctxAsOf));
});


// ================= v118 step 4 =================

// ---------- item 2: device calendar day (not the UTC day) ----------
test('step4 item 2: local 00:30 to 03:30 in Tehran belongs to the device calendar day', () => {
  const { sandbox } = loadIntelligence();
  assert.equal(new Date(2026, 11, 10, 0, 30).getHours(), 0, 'zone is really Asia/Tehran');
  for (const [h, m] of [[0, 30], [2, 59], [3, 30]]) {
    const d = new Date(2026, 11, 10, h, m);
    assert.equal(sandbox.localDayOf(d), '2026-12-10', `Date at ${h}:${m}`);
    assert.equal(sandbox.localDayOf(d.toISOString()), '2026-12-10', `ISO instant at ${h}:${m}`);
  }
  // the UTC slice of the same instant is the previous day: this is what the fix avoids
  assert.equal(new Date(2026, 11, 10, 0, 30).toISOString().slice(0, 10), '2026-12-09');
});

test('step4 item 2: a plain YYYY-MM-DD is kept as is; garbage gives null', () => {
  const { sandbox } = loadIntelligence();
  assert.equal(sandbox.localDayOf('2026-12-10'), '2026-12-10');
  assert.equal(sandbox.localDayOf('not a date'), null);
  assert.equal(sandbox.localDayOf(null), null);
});

test('step4 item 2: createdAt / detectedAt stay full ISO instants (the helper never rewrites them)', () => {
  const { sandbox } = loadIntelligence();
  const iso = new Date(2026, 11, 10, 0, 30).toISOString();
  assert.equal(sandbox.localDayOf(iso), '2026-12-10');
  assert.match(iso, /T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, 'the stored instant itself is unchanged');
});

test('step4 item 2: feedback TTL day of a 00:30 Tehran instant is the device day (feedback relevance uses it)', () => {
  const { sandbox } = loadIntelligence();
  // helper-level check through the day parser used by feedback: a 00:30 local createdAt must not shift back one day
  const iso = new Date(2026, 11, 10, 0, 30).toISOString();
  assert.equal(sandbox._feedbackDayForTest(iso), '2026-12-10');
  assert.equal(sandbox._feedbackDayForTest('2026-12-10'), '2026-12-10');
});

// ---------- item 3: retention window anchored to the newest recorded day ----------
const KEY_A = 'c1|LINE_DROP|pA';
const KEY_B = 'c1|LINE_DROP|pB';
const seed = (obj) => ({ bagheri_intelligence_occurrences: JSON.stringify(obj) });

test('step4 item 3: store is not swept on load; an expired key stays until the next write', () => {
  const { sandbox } = loadIntelligence({ storage: seed({ [KEY_A]: ['2026-12-01'], [KEY_B]: ['2026-08-01'] }) });
  const mem = sandbox._intelligencePersistenceMem();
  assert.ok(mem[KEY_B], 'expired key still present right after load');
});

test('step4 item 3: app unused for more than 60 days: nothing active is deleted (anchor = newest stored day)', () => {
  const { sandbox } = loadIntelligence({ storage: seed({ [KEY_A]: ['2026-08-01'], [KEY_B]: ['2026-07-20', '2026-08-01'] }) });
  sandbox._intelligenceColdKeySweep();
  const mem = sandbox._intelligencePersistenceMem();
  assert.ok(mem[KEY_A] && mem[KEY_B], 'both keys are within the window of the newest stored day');
});

test('step4 item 3: an expired key is removed by the next write, and active keys are kept', () => {
  const { sandbox, run } = loadIntelligence({ storage: seed({ [KEY_A]: ['2026-12-01'], [KEY_B]: ['2026-08-01'] }) });
  // a write for a new key on 2026-12-10 moves the anchor; KEY_B (2026-08-01) is now more than 60 days old
  run('applyPersistence([{ customerId: "c2", category: "LINE_DROP", productId: "pC" }], __ctx)');
  const mem = sandbox._intelligencePersistenceMem();
  assert.equal(mem[KEY_B], undefined, 'expired key removed on write');
  assert.deepEqual(Array.from(mem[KEY_A]), ['2026-12-01'], 'active key kept');
  assert.ok(mem['c2|LINE_DROP|pC'], 'the written key is kept');
});

test('step4 item 3: a key with a date inside 60 days of the newest stored day is never removed', () => {
  const { sandbox } = loadIntelligence({ storage: seed({ [KEY_A]: ['2026-10-10', '2026-12-08'] }) });
  sandbox._intelligenceColdKeySweep();
  assert.deepEqual(Array.from(sandbox._intelligencePersistenceMem()[KEY_A]), ['2026-10-10', '2026-12-08']);
});

// ================= v118 step 5 =================

// ---------- item 1: fully returned invoices are not purchases (calc.js rule); partial ones are ----------
const RET_DATA = {
  customers: [{ id: 'c1', name: 'A', active: true, openingBalance: 0 }],
  products: [{ id: 'p1', name: 'x' }],
  invoices: [
    { id: 'i1', customerId: 'c1', date: '2026-12-01', number: 1, total: 100, items: [{ productId: 'p1', qty: 2, price: 50 }] },
    { id: 'i2', customerId: 'c1', date: '2026-12-02', number: 2, total: 100, items: [{ productId: 'p1', qty: 2, price: 50 }] },
    { id: 'i3', customerId: 'c1', date: '2026-12-03', number: 3, total: 50, items: [{ productId: 'p1', qty: 1, price: 50 }] }
  ],
  payments: [
    // i1: every ordered unit returned -> fully returned
    { id: 'r1', customerId: 'c1', method: 'return', invoiceId: 'i1', date: '2026-12-04', amount: 100, returnItems: [{ productId: 'p1', qty: 2 }] },
    // i2: one of two units returned -> partial, stays a purchase
    { id: 'r2', customerId: 'c1', method: 'return', invoiceId: 'i2', date: '2026-12-04', amount: 50, returnItems: [{ productId: 'p1', qty: 1 }] }
  ],
  checks: [], paymentPromises: [], deliveryPromises: [], suppliers: [], inventoryLayers: []
};

test('step5 item 1: a fully returned invoice is not a purchase; a partially returned one still is', () => {
  const { sandbox, run } = loadIntelligence({ data: RET_DATA });
  const ids = Array.from(sandbox.purchaseInvoicesFor('c1', sandbox.__ctx), i => i.id);
  assert.deepEqual(ids, ['i2', 'i3']);
  assert.equal(run('purchaseInvoicesFor("c1", __ctx).length'), 2);
});

test('step5 item 1: Account and Watch purchase-day counts exclude the fully returned invoice (locked)', () => {
  const { sandbox } = loadIntelligence({ data: RET_DATA });
  const split = sandbox._watchRawInvoiceSplitForTest('c1', sandbox.__ctx);
  assert.ok(split, 'split exists with two valid purchase days');
  assert.equal(split.purchaseDayCount, 2, '12-01 (fully returned) is not counted; 12-02 and 12-03 are');
  assert.equal(split.invoiceCount, 2);
});

test('step5 item 1: with the fully returned invoice removed there is a single purchase day, so no Watch split', () => {
  const data = JSON.parse(JSON.stringify(RET_DATA));
  data.invoices = data.invoices.filter(i => i.id !== 'i2');
  const { sandbox } = loadIntelligence({ data });
  assert.equal(sandbox._watchRawInvoiceSplitForTest('c1', sandbox.__ctx), null, 'one valid purchase day is below the minimum');
});

test('step5 item 1: a predicate-valid invoice with no returns is unchanged', () => {
  const data = JSON.parse(JSON.stringify(RET_DATA));
  data.payments = [];
  const { sandbox } = loadIntelligence({ data });
  assert.deepEqual(Array.from(sandbox.purchaseInvoicesFor('c1', sandbox.__ctx), i => i.id), ['i1', 'i2', 'i3']);
});

// ---------- item 2: labels stay ISO; days are device days ----------
test('step5 item 2: _nowISO returns a full ISO instant (label), and the day derived from it is the device day', () => {
  const { sandbox } = loadIntelligence();
  const iso = sandbox._nowISOForTest();
  assert.match(iso, /T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  const now = new Date();
  const localDay = sandbox.localDayOf(now);
  assert.equal(sandbox._feedbackDayForTest(iso), localDay);
});

test('step5 item 2: seasonality reads an instant on the device calendar (00:30 Tehran on 1 December is December)', () => {
  const { sandbox } = loadIntelligence();
  assert.equal(sandbox._calendarMonthForTest(new Date(2026, 11, 1, 0, 30).toISOString()), 12);
  assert.equal(sandbox._calendarMonthForTest('2026-12-01'), 12);
});

// ================= v118 step 6 =================

// ---------- item 2: a witness removed by the gate brings the dedupe-removed account signal back ----------
const WIT_ACC = () => [{ category: 'BASKET_SHRINK', value: 1, severity: 'medium', reason: 'orig', type: 'risk',
                         evidence: { affectedProducts: [{ productId: 'p1' }] } }];
const WIT_SKU = () => [{ category: 'LINE_DROP', productId: 'p1', status: 'active', evidence: { currentBasketPresence: 0 } }];

test('step6 item 2: direct test — witness removed by the gate → the dedupe-removed account signal is restored', () => {
  const { sandbox } = loadIntelligence();
  const account = WIT_ACC(); const sku = WIT_SKU();
  sandbox._intelligenceDedupeSkuAgainstAccount(account, sku, null);
  assert.equal(account.length, 0, 'dedupe removed it (witness active)');
  const audit = sandbox._lastDedupeAuditForTest();
  const gateKeepsNoWitness = w => false;     // the gate removed the witness
  const targets = sandbox._dedupeRestoreTargetsForTest(audit, gateKeepsNoWitness);
  assert.equal(targets.length, 1);
  assert.equal(targets[0].ref.category, 'BASKET_SHRINK');
});

test('step6 item 2: direct test — witness kept by the gate → dedupe stands (no restore)', () => {
  const { sandbox } = loadIntelligence();
  const account = WIT_ACC(); const sku = WIT_SKU();
  sandbox._intelligenceDedupeSkuAgainstAccount(account, sku, null);
  const audit = sandbox._lastDedupeAuditForTest();
  assert.equal(sandbox._dedupeRestoreTargetsForTest(audit, () => true).length, 0);
});

test('step6 item 2: an account signal that no witness covered is never a restore target', () => {
  const { sandbox } = loadIntelligence();
  const account = [{ category: 'BASKET_SHRINK', evidence: { affectedProducts: [{ productId: 'p2' }] } }];
  sandbox._intelligenceDedupeSkuAgainstAccount(account, WIT_SKU(), null);   // p2 is not covered by p1's witness
  const audit = sandbox._lastDedupeAuditForTest();
  assert.equal(sandbox._dedupeRestoreTargetsForTest(audit, () => false).length, 0);
});

test('step6 item 2: a partial key-product-lost dedupe (evidence mutated) is restored to the original evidence', () => {
  const { sandbox } = loadIntelligence();
  const kpl = [{ category: 'KEY_PRODUCT_LOST', value: 2, severity: 'high', reason: 'orig', type: 'risk',
                 evidence: { hardLost: [{ productId: 'p1', name: 'A' }, { productId: 'p2', name: 'B' }], retainedLost: [] } }];
  sandbox._intelligenceDedupeSkuAgainstAccount(kpl, WIT_SKU(), null);   // p1 covered: partial removal
  assert.equal(kpl[0].value, 1, 'dedupe mutated the signal');
  const audit = sandbox._lastDedupeAuditForTest();
  const [entry] = sandbox._dedupeRestoreTargetsForTest(audit, () => false);
  sandbox._restoreSigForTest(entry.ref, entry.snap);
  assert.equal(kpl[0].value, 2);
  assert.equal(kpl[0].evidence.hardLost.length, 2);
  assert.equal(kpl[0].reason, 'orig');
});

test('step6 item 2: the witness predicate is the same for every caller (ACTIVE, zero presence, real product)', () => {
  const { sandbox } = loadIntelligence();
  const m = sandbox._witnessObjectsByPidForTest([
    { category: 'LINE_DROP', productId: 'p1', status: 'pending', evidence: { currentBasketPresence: 0 } },
    { category: 'LINE_DROP', productId: 'p2', status: 'active', evidence: { currentBasketPresence: 0.2 } },
    { category: 'LINE_DROP', productId: 'p3', status: 'active', evidence: { currentBasketPresence: 0 } },
    { category: 'LINE_DROP', productId: 'multi', status: 'active', evidence: { currentBasketPresence: 0 } }
  ]);
  assert.deepEqual(Object.keys(m), ['p3']);
});

// ---------- item 3: boundary tests for exposed thresholds ----------
test('step6 item 3: risk level bands at the boundaries (>= 25, >= 50, >= 75)', () => {
  const { sandbox } = loadIntelligence();
  const L = sandbox._levelFromScoreForTest;
  assert.equal(L(24), 'low'); assert.equal(L(25), 'medium');
  assert.equal(L(49), 'medium'); assert.equal(L(50), 'high');
  assert.equal(L(74), 'high'); assert.equal(L(75), 'critical');
});

test('step6 item 3: occurrence status at minOccurrences = 2 (>=): one day pending, two days active', () => {
  const { sandbox } = loadIntelligence();
  const S = sandbox._statusFromCountForTest;
  assert.equal(S(0), 'pending'); assert.equal(S(1), 'pending');
  assert.equal(S(2), 'active'); assert.equal(S(3), 'active');
});

test('step6 item 3: retention window boundary (windowDays = 60, inclusive): 60 days kept, 61 days removed', () => {
  const { sandbox } = loadIntelligence();
  const P = sandbox._pruneForTest;
  const kept = Array.from(P(['2026-10-10', '2026-10-09'], '2026-12-09'));
  assert.deepEqual(kept, ['2026-10-10']);
});

// ---------- item 1 (decided exception): BASKET_SHRINK Watch is stricter than Confirmed ----------
// Confirmed (calc.js decliningProducts): early net >= 2 and late net < 0.6 × early.
// Watch (signals.js _basketShrinkWatch): early qty >= 2 and late qty <= 0.5 × early.
// Decision: keep it (Watch fires only on a larger drop). Locked here so that any change is deliberate.
// Fixture: early = 5 + 5 = 10 (two invoices), late = two invoices with the given quantities.
const basketData = (late1, late2) => ({
  customers: [{ id: 'c1', name: 'A', active: true, openingBalance: 0 }],
  products: [{ id: 'p1', name: 'x' }],
  invoices: [
    { id: 'i1', customerId: 'c1', date: '2026-11-01', number: 1, total: 50, items: [{ productId: 'p1', qty: 5, price: 10 }] },
    { id: 'i2', customerId: 'c1', date: '2026-11-05', number: 2, total: 50, items: [{ productId: 'p1', qty: 5, price: 10 }] },
    { id: 'i3', customerId: 'c1', date: '2026-12-01', number: 3, total: late1 * 10, items: [{ productId: 'p1', qty: late1, price: 10 }] },
    { id: 'i4', customerId: 'c1', date: '2026-12-05', number: 4, total: late2 * 10, items: [{ productId: 'p1', qty: late2, price: 10 }] }
  ],
  payments: [], checks: [], paymentPromises: [], deliveryPromises: [], suppliers: [], inventoryLayers: []
});

test('step6 item 1 (exception): late 5.5 vs early 10 — Confirmed fires (< 0.6), Watch does not (> 0.5)', () => {
  const { sandbox, run } = loadIntelligence({ data: basketData(2.75, 2.75) });
  const declining = Array.from(run('(function(){ var b = customerBehavior("c1", __ctx); return (b.decliningProducts || []).map(function(p){ return p.productId; }); })()'));
  assert.ok(declining.includes('p1'), 'Confirmed BASKET rule fires');
  const out = [];
  sandbox._basketShrinkWatchForTest('c1', out, sandbox.__ctx, new Map(), new Set());
  assert.equal(out.length, 0, 'Watch does not fire: 5.5 > 0.5 × 10');
});

test('step6 item 1 (exception): late 5 vs early 10 — Watch fires at exactly 0.5 × early (inclusive)', () => {
  const { sandbox } = loadIntelligence({ data: basketData(2.5, 2.5) });
  const out = [];
  sandbox._basketShrinkWatchForTest('c1', out, sandbox.__ctx, new Map(), new Set());
  assert.equal(out.length, 1, 'Watch fires at exactly 0.5 × early');
  assert.equal(out[0].category, 'BASKET_SHRINK_WATCH');
});

// ---------- item 3: KEY_PRODUCT_LOST Watch boundary (early qty >= 3, late qty = 0) ----------
// Confirmed needs early >= 5 and late = 0 with latePurchaseState 'no_purchase' (signals.js _keyProductLostSignal).
const kplData = (earlyQty) => ({
  customers: [{ id: 'c1', name: 'A', active: true, openingBalance: 0 }],
  products: [{ id: 'p1', name: 'x' }, { id: 'p2', name: 'y' }],
  invoices: [
    { id: 'i1', customerId: 'c1', date: '2026-11-01', number: 1, total: earlyQty * 10, items: [{ productId: 'p1', qty: earlyQty, price: 10 }] },
    { id: 'i2', customerId: 'c1', date: '2026-11-05', number: 2, total: 10, items: [{ productId: 'p2', qty: 1, price: 10 }] },
    { id: 'i3', customerId: 'c1', date: '2026-12-01', number: 3, total: 10, items: [{ productId: 'p2', qty: 1, price: 10 }] },
    { id: 'i4', customerId: 'c1', date: '2026-12-05', number: 4, total: 10, items: [{ productId: 'p2', qty: 1, price: 10 }] }
  ],
  payments: [], checks: [], paymentPromises: [], deliveryPromises: [], suppliers: [], inventoryLayers: []
});
test('step6 item 3: KEY_PRODUCT_LOST Watch fires at early qty 3 (>=), not at 2', () => {
  const at = loadIntelligence({ data: kplData(3) });
  const out3 = [];
  at.sandbox._keyProductLostWatchForTest('c1', out3, at.sandbox.__ctx, new Map(), new Set());
  assert.equal(out3.length, 1, 'early 3 fires');
  assert.equal(out3[0].category, 'KEY_PRODUCT_LOST_WATCH');
  const below = loadIntelligence({ data: kplData(2) });
  const out2 = [];
  below.sandbox._keyProductLostWatchForTest('c1', out2, below.sandbox.__ctx, new Map(), new Set());
  assert.equal(out2.length, 0, 'early 2 does not fire');
});

// ================= v118 step 7 =================

// ---------- item 10: retention timestamp chain and what never expires ----------
test('step7 item 10: resolved without resolvedAt — lastEvaluatedAt decides (>90 days expires, <90 kept)', () => {
  const { sandbox } = loadIntelligence();
  const cutoff = Date.parse('2026-12-09T00:00:00Z') - 90 * 86400000;
  const old = { status: 'resolved', lastEvaluatedAt: '2026-08-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z' };
  const recent = { status: 'resolved', lastEvaluatedAt: '2026-11-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z' };
  assert.equal(sandbox._isRetentionExpiredForTest(old, cutoff), true);
  assert.equal(sandbox._isRetentionExpiredForTest(recent, cutoff), false, 'createdAt is not used when lastEvaluatedAt exists');
});

test('step7 item 10: no lastEvaluatedAt — createdAt decides; no timestamp at all — kept', () => {
  const { sandbox } = loadIntelligence();
  const cutoff = Date.parse('2026-12-09T00:00:00Z') - 90 * 86400000;
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'dismissed', createdAt: '2026-06-01T00:00:00Z' }, cutoff), true);
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'dismissed', createdAt: '2026-11-01T00:00:00Z' }, cutoff), false);
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'dismissed' }, cutoff), false, 'no timestamp → keep');
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'dismissed', createdAt: 'not a date' }, cutoff), false, 'unparsable → keep');
});

test('step7 item 10: the 90-day boundary (cutoff is strictly less than)', () => {
  const { sandbox } = loadIntelligence();
  const cutoff = Date.parse('2026-09-10T00:00:00Z');
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'resolved', lastEvaluatedAt: '2026-09-09T23:59:59Z' }, cutoff), true);
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'resolved', lastEvaluatedAt: '2026-09-10T00:00:00Z' }, cutoff), false);
});

test('step7 item 10: active records and unreleased suppression never expire', () => {
  const { sandbox } = loadIntelligence();
  const cutoff = Date.parse('2026-12-09T00:00:00Z');
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'active', lastEvaluatedAt: '2020-01-01T00:00:00Z' }, cutoff), false);
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'dismissed', lastEvaluatedAt: '2020-01-01T00:00:00Z',
    suppression: { decidedAt: '2020-01-01T00:00:00Z' } }, cutoff), false, 'unreleased suppression is live state');
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'dismissed', lastEvaluatedAt: '2020-01-01T00:00:00Z',
    suppression: { releasedAt: '2020-02-01T00:00:00Z' } }, cutoff), true, 'released suppression is history');
});

test('step7 item 10: a resolvedAt still wins over lastEvaluatedAt (existing behaviour kept)', () => {
  const { sandbox } = loadIntelligence();
  const cutoff = Date.parse('2026-12-09T00:00:00Z') - 90 * 86400000;
  assert.equal(sandbox._isRetentionExpiredForTest({ status: 'resolved', resolution: { resolvedAt: '2026-06-01T00:00:00Z' },
    lastEvaluatedAt: '2026-12-01T00:00:00Z' }, cutoff), true);
});

// ---------- item 4: end-to-end through extractCustomerSignals (SKU extractor stubbed, gate real, then gate-wrapped) ----------
// Why the SKU extractor is stubbed: a zero-presence LINE_DROP always competes with quantity/frequency candidates for
// the same product, and the SKU logic then emits COMBINED_SKU_DETERIORATION instead; a LINE_DROP-only history cannot be
// produced without tuning SKU thresholds. The stub is the only synthetic part: dedupe, peek, persistence, the gate,
// the restore and the second gate pass are all the real code.
const E2E_DATA = () => {
  const p1Dates = ['2026-08-01', '2026-08-15', '2026-09-01', '2026-09-15', '2026-10-01'];
  const p2Dates = ['2026-08-01', '2026-08-15', '2026-09-01', '2026-09-15', '2026-10-01', '2026-10-15', '2026-11-01',
                   '2026-11-10', '2026-11-20', '2026-11-27', '2026-12-01', '2026-12-05'];
  const byDate = {};
  p2Dates.forEach(d => { byDate[d] = byDate[d] || { date: d, items: [] }; byDate[d].items.push({ productId: 'p2', qty: 3, price: 10 }); });
  p1Dates.forEach(d => byDate[d].items.push({ productId: 'p1', qty: 2, price: 10 }));
  const invoices = Object.values(byDate).sort((a, b) => (a.date < b.date ? -1 : 1)).map((x, i) => ({
    id: 'i' + (i + 1), customerId: 'c1', date: x.date, number: i + 1, items: x.items,
    total: x.items.reduce((s, y) => s + y.qty * y.price, 0)
  }));
  return { customers: [{ id: 'c1', name: 'A', active: true, openingBalance: 0 }],
           products: [{ id: 'p1', name: 'x' }, { id: 'p2', name: 'y' }], invoices,
           payments: [], checks: [], paymentPromises: [], deliveryPromises: [], suppliers: [], inventoryLayers: [] };
};
const INJECTED_WITNESS = () => [{ category: 'LINE_DROP', customerId: 'c1', productId: 'p1', familyId: 'p1',
  evidence: { currentBasketPresence: 0, historicalPresenceRate: 1 }, severity: 'medium', value: 0 }];
const SEEDED_OCC = { bagheri_intelligence_occurrences: JSON.stringify({ 'c1|LINE_DROP|p1': ['2026-11-20', '2026-11-27'] }) };

test('step7 item 4: witness removed by the gate → the account signal dedupe removed comes back (full extraction)', () => {
  const { sandbox, run } = loadIntelligence({ data: E2E_DATA(), storage: SEEDED_OCC });
  sandbox.extractSkuSignals = INJECTED_WITNESS;
  const before = Array.from(run('extractCustomerSignals("c1", __ctx, true).map(function(s){ return s.category; })'));
  assert.ok(!before.includes('BASKET_SHRINK'), 'with the ACTIVE witness, dedupe removes BASKET_SHRINK');
  assert.ok(before.includes('LINE_DROP'), 'the witness itself is in the output');
  // gate removes the witness (the policy decision, wrapped)
  const gate = sandbox._integratedAlertPolicyForTest;
  const origApply = gate.apply;
  gate.apply = function (cid, list, a, opts) {
    const d = origApply.call(this, cid, list, a, opts);
    for (const k of Array.from(d.keepSignal.keys())) { if (k.category === 'LINE_DROP') d.keepSignal.delete(k); }
    return d;
  };
  try {
    const after = Array.from(run('extractCustomerSignals("c1", __ctx, true).map(function(s){ return s.category; })'));
    assert.ok(after.includes('BASKET_SHRINK'), 'the account signal is restored');
    assert.ok(!after.includes('LINE_DROP'), 'the gate decision on the witness is respected');
  } finally {
    gate.apply = origApply;
  }
});

test('step7 item 4: witness kept by the gate → dedupe stands (no restore) through the full extraction', () => {
  const { sandbox, run } = loadIntelligence({ data: E2E_DATA(), storage: SEEDED_OCC });
  sandbox.extractSkuSignals = INJECTED_WITNESS;
  const cats = Array.from(run('extractCustomerSignals("c1", __ctx, true).map(function(s){ return s.category; })'));
  assert.ok(!cats.includes('BASKET_SHRINK'));
  assert.ok(cats.includes('LINE_DROP'));
});

test('step7 item 4: the occurrence store is written only for signals that survive (witness peek leaves no record for a removed one)', () => {
  const { sandbox, run } = loadIntelligence({ data: E2E_DATA(), storage: SEEDED_OCC });
  sandbox.extractSkuSignals = INJECTED_WITNESS;
  const gate = sandbox._integratedAlertPolicyForTest;
  const origApply = gate.apply;
  gate.apply = function (cid, list, a, opts) {
    const d = origApply.call(this, cid, list, a, opts);
    for (const k of Array.from(d.keepSignal.keys())) { if (k.category === 'LINE_DROP') d.keepSignal.delete(k); }
    return d;
  };
  try {
    run('extractCustomerSignals("c1", __ctx, true)');
    const mem = sandbox._intelligencePersistenceMem();
    // the witness was removed by the gate, so no new occurrence day was added for it on the reference day
    assert.deepEqual(Array.from(mem['c1|LINE_DROP|p1']), ['2026-11-20', '2026-11-27']);
  } finally {
    gate.apply = origApply;
  }
});

// ================= v118 step 8 =================
const SKU_EV = (date) => ({ date, qty: 1, revenue: 10 });

// ---------- item 1: timing gate on distinct purchase days and positive intervals ----------
test('step8 item 1: three invoices on the same day are one purchase day (distinctDays = 1, no intervals)', () => {
  const { sandbox } = loadIntelligence();
  const h = sandbox._computeBaselineForTest([SKU_EV('2026-08-01'), SKU_EV('2026-08-01'), SKU_EV('2026-08-01')], null);
  assert.equal(h.purchaseCount, 3, 'three invoices');
  assert.equal(h.distinctDays, 1, 'one purchase day');
  assert.equal(h.intervals.length, 0);
  assert.ok(!(h.distinctDays >= 3 && h.intervals.length >= 2), 'the gate does not pass');
});

test('step8 item 1: three invoices on one day plus a second day: old count rule would pass (4 >= 3), new rule does not (1 interval)', () => {
  const { sandbox } = loadIntelligence();
  const h = sandbox._computeBaselineForTest([SKU_EV('2026-08-01'), SKU_EV('2026-08-01'), SKU_EV('2026-08-01'), SKU_EV('2026-09-01')], null);
  assert.equal(h.purchaseCount, 4);
  assert.equal(h.distinctDays, 2);
  assert.equal(h.intervals.length, 1);
  assert.ok(!(h.distinctDays >= 3 && h.intervals.length >= 2), 'blocked: needs 3 distinct days and 2 positive intervals');
});

test('step8 item 1: three distinct purchase days with two positive intervals pass the gate', () => {
  const { sandbox } = loadIntelligence();
  const h = sandbox._computeBaselineForTest([SKU_EV('2026-08-01'), SKU_EV('2026-08-01'), SKU_EV('2026-08-20'), SKU_EV('2026-09-10')], null);
  assert.equal(h.distinctDays, 3);
  assert.equal(h.intervals.length, 2);
  assert.ok(h.distinctDays >= 3 && h.intervals.length >= 2, 'passes');
});

// ---------- item 4: the context is the source, never the global data ----------
test('step8 item 4: the pair map reads the context invoices, not the global data', () => {
  const globalData = { customers: [{ id: 'c1', name: 'G', active: true }], products: [{ id: 'p1', name: 'x' }], invoices: [], payments: [], checks: [], paymentPromises: [], deliveryPromises: [], suppliers: [], inventoryLayers: [] };
  const { sandbox, run } = loadIntelligence({ data: globalData });
  const ctxData = {
    customers: [{ id: 'c1', name: 'C', active: true }], products: [{ id: 'p1', name: 'x' }], payments: [], checks: [], paymentPromises: [], deliveryPromises: [], suppliers: [], inventoryLayers: [],
    invoices: [
      { id: 'x1', customerId: 'c1', date: '2026-08-01', number: 1, total: 10, items: [{ productId: 'p1', qty: 1, price: 10 }] },
      { id: 'x2', customerId: 'c1', date: '2026-09-01', number: 2, total: 10, items: [{ productId: 'p1', qty: 1, price: 10 }] }
    ]
  };
  sandbox.__ctxData = ctxData;
  run('var __ctxA = createComputationContext({ data: __ctxData, asOfDate: "2026-12-09" });');
  // the global data has no invoices for c1; the context has two
  const map = sandbox._aggregatePairMapForTest('c1', sandbox.__ctxA);
  const keys = Object.keys(map);
  assert.ok(keys.length >= 1, 'pairs come from the context');
  const pair = map[keys.find(k => k.indexOf('p1') >= 0)];
  assert.equal(pair.purchases.length, 2, 'the two context invoices, not the empty global data');
});

test('step8 item 4: the importance basket share reads the context too (no global data invoices involved)', () => {
  const globalData = { customers: [], products: [{ id: 'p1', name: 'x' }], invoices: [{ id: 'g', customerId: 'c1', date: '2026-01-01', total: 1, items: [{ productId: 'p1', qty: 1, price: 1 }] }], payments: [], checks: [], paymentPromises: [], deliveryPromises: [], suppliers: [], inventoryLayers: [] };
  const { sandbox, run } = loadIntelligence({ data: globalData });
  sandbox.__ctxData2 = { customers: [], products: [{ id: 'p1', name: 'x' }], payments: [], checks: [], paymentPromises: [], deliveryPromises: [], suppliers: [], inventoryLayers: [], invoices: [] };
  run('var __ctxB = createComputationContext({ data: __ctxData2, asOfDate: "2026-12-09" });');
  assert.equal(run('purchaseInvoicesFor("c1", __ctxB).length'), 0, 'the global invoice of c1 is not visible through this context');
});
