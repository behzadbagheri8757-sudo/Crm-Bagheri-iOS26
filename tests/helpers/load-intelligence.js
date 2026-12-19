'use strict';
// Loads the Intelligence modules into a sandbox in the same order as the app (see js/intelligence/README.md).
// Used by tests; keeps no customer data — each test passes its own synthetic `data`.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const ORDER = [
  'js/computation-bank.js', 'js/calc.js',
  'js/intelligence/persistence.js', 'js/intelligence/feedback.js', 'js/intelligence/baseline_manager.js',
  'js/intelligence/seasonality.js', 'js/intelligence/interpretation.js', 'js/intelligence/signals.js',
  'js/intelligence/sku_intelligence.js', 'js/intelligence/risk.js', 'js/intelligence/priority.js',
  'js/intelligence/action.js', 'js/intelligence/ack.js', 'js/intelligence/watch_lifecycle.js'
];

function loadIntelligence({ data, todayISO = '2026-12-09', consoleError = () => {}, storage = {} } = {}) {
  const store = Object.assign(Object.create(null), storage);   // localStorage pre-seeded before the modules load
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, debug() {}, error: consoleError },
    Date, Math, JSON, Object, Array, Set, Map, Number, String, Boolean, RegExp, Error, Promise, Symbol,
    parseInt, parseFloat, isFinite, isNaN, setTimeout: () => 0, clearTimeout() {},
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    data: data || {}, todayISO: () => todayISO, navigator: { userAgent: 'node' }
  };
  sandbox.global = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const rel of ORDER) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  vm.runInContext(`var __ctx = createComputationContext({ data: data, asOfDate: '${todayISO}' });`, ctx);
  return { sandbox, ctx, run: code => vm.runInContext(code, ctx) };
}

module.exports = { loadIntelligence, ROOT };
