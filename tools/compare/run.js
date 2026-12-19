// Usage: node run.js <srcDir> <backupJson> <outJson>
const fs = require('fs'), path = require('path'), vm = require('vm');
const [,, srcDir, backupPath, outPath] = process.argv;
const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
const ASOF = process.env.ASOF || '2026-12-09';
const store = Object.create(null);
// Seed the backup's real intelligence state (occurrence history, baseline, feedback, ACKs, Watch lifecycle)
// through the same localStorage keys the modules read on load. Without this, every status is recomputed
// from an empty history and the comparison is not against the stored state.
const I = backup.intelligence || {}, W = backup.watchLifecycle || {};
const occObj = {}; for (const r of (I.occurrences || [])) occObj[r.key] = r.dates || [];
const baseObj = {}; for (const r of (I.baseline_cache || [])) baseObj[r.key] = r;
const wlObj = {}; for (const r of (W.occurrences || [])) if (r && r.id) wlObj[r.id] = r;
store['bagheri_intelligence_occurrences'] = JSON.stringify(occObj);
store['bagheri_intelligence_baseline_cache'] = JSON.stringify(baseObj);
store['bagheri_intelligence_seller_feedback'] = JSON.stringify(I.seller_feedback || []);
store['bagheri_seller_acks_v1'] = JSON.stringify(I.seller_acks || []);
store['bagheri_watch_occurrences_v1'] = JSON.stringify(wlObj);
// Fixed wall clock for the sandbox (CLOCK env, default: the reference day at local noon, Tehran offset).
// Without it, base code that stamps the real UTC clock makes the comparison depend on the day it is run.
const CLOCK = process.env.CLOCK || ((process.env.SYSDAY || ASOF) + 'T12:00:00+03:30');
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...a) { if (a.length === 0) super(CLOCK); else super(...a); }
  static now() { return new RealDate(CLOCK).getTime(); }
}
const sandbox = {
  Date: FixedDate,
  console: { log(){}, warn(){}, info(){}, debug(){}, error: (...a)=>{ if (process.env.HARNESS_VERBOSE) console.error('[console.error]', ...a.map(x=>String(x&&x.message||x))); } },
  Math, JSON, Object, Array, Set, Map, Number, String, Boolean, RegExp, Error, Promise, Symbol, parseInt, parseFloat, isFinite, isNaN,
  setTimeout: ()=>0, clearTimeout(){}, 
  localStorage: { getItem:k=>(k in store? store[k]:null), setItem:(k,v)=>{store[k]=String(v);}, removeItem:k=>{delete store[k];} },
  data: backup,
  todayISO: () => (process.env.SYSDAY || ASOF),
  document: undefined, navigator: { userAgent: 'node' },
};
sandbox.window = undefined;
sandbox.global = sandbox;
const ctx = vm.createContext(sandbox);
const order = [
  'js/computation-bank.js','js/calc.js',
  'js/intelligence/persistence.js','js/intelligence/feedback.js','js/intelligence/baseline_manager.js',
  'js/intelligence/seasonality.js','js/intelligence/interpretation.js','js/intelligence/signals.js',
  'js/intelligence/sku_intelligence.js','js/intelligence/risk.js','js/intelligence/priority.js',
  'js/intelligence/action.js','js/intelligence/ack.js','js/intelligence/watch_lifecycle.js'
];
const loadErrors = [];
for (const rel of order) {
  const f = path.join(srcDir, rel);
  if (!fs.existsSync(f)) { loadErrors.push(rel + ': missing'); continue; }
  try { vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: rel }); }
  catch (e) { loadErrors.push(rel + ': ' + e.message); }
}
const run = (code) => vm.runInContext(code, ctx);
const result = { loadErrors, customers: {}, meta: { seeded: { occurrences: Object.keys(occObj).length, acks: (I.seller_acks||[]).length, feedback: (I.seller_feedback||[]).length, watchRecords: Object.keys(wlObj).length } } };
try {
  run(`this.__ctx = createComputationContext({ data: data, asOfDate: '${ASOF}' });`);
} catch (e) { result.meta.ctxError = e.message; }
const cids = (backup.customers || []).map(c => c.id);
const summarize = (arr, kind) => (arr || []).map(s => ({
  kind, cid: s.customerId, pid: s.productId ?? null, fam: s.familyId ?? null,
  cat: s.category, status: s.status ?? null, type: s.type ?? null, level: s.level ?? null, ev: s.evidence ? { ratio: s.evidence.ratio ?? null, avg: s.evidence.averageIntervalDays ?? null, days: s.evidence.daysSinceLast ?? null, presence: s.evidence.currentBasketPresence ?? null } : null, occ: s.occurrenceCount ?? null
}));
for (const cid of cids) {
  try {
    const sigs = run(`extractCustomerSignals(${JSON.stringify(cid)}, __ctx, true)`) || [];
    const wat = run(`(typeof extractWatchObservations==='function') ? extractWatchObservations(${JSON.stringify(cid)}, null, __ctx, true) : []`) || [];
    const policyErr = run(`(function(){ var s = extractCustomerSignals(${JSON.stringify(cid)}, __ctx, true); return s && s._policyError ? String(s._policyError) : null; })()`);
    let risk = null;
    try { risk = run(`(typeof calculateCustomerRisk==='function') ? (function(r){ return r ? { score: r.score ?? null, level: r.level ?? null } : null; })(calculateCustomerRisk(${JSON.stringify(cid)}, __ctx, true)) : null`); } catch (eR) { risk = { error: eR.message }; }
    result.customers[cid] = { signals: summarize(sigs, 'signal'), watches: summarize(wat, 'watch'), policyError: policyErr, risk };
  } catch (e) { result.customers[cid] = { error: e.message }; }
}
fs.writeFileSync(outPath, JSON.stringify(result, null, 1));
console.log('customers:', cids.length, 'loadErrors:', loadErrors.length);
loadErrors.forEach(e => console.log('  LOAD', e));
if (process.env.DBG_CID) {
  const b = run(`customerBehavior(${JSON.stringify(process.env.DBG_CID)}, __ctx)`);
  console.log(JSON.stringify({ avgIntervalDays: b.avgIntervalDays, avgDistinctIntervalDays: b.avgDistinctIntervalDays, distinctIntervalCount: b.distinctIntervalCount, daysSinceLast: b.daysSinceLast, purchaseDayCount: b.purchaseDayCount }));
}
if (process.env.DUMP_STORE) {
  fs.writeFileSync(process.env.DUMP_STORE, run('JSON.stringify(_intelligencePersistenceMem())'));
}
