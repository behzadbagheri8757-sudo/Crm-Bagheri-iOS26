/* BAGHERI — مدیر فروش روزانه (مرحلهٔ دوم، spec §4).
   A separate layer that COLLECTS candidates from the existing queue, DEDUPES and RANKS them,
   then applies the daily capacity to ordinary opportunities only.
   It never re-derives signals, actions, money or watch lifecycle. It writes nothing.
   Public surface: one global, SalesManager. */
(function (global) {
  'use strict';

  var TIER_LABEL = {
    1: 'مالی فوری', 2: 'پیگیری موعددار', 3: 'موعد بررسی محصول',
    4: 'سیگنال فعال', 5: 'مشتری بالقوه', 6: 'کم‌اطمینان'
  };
  var SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 };
  var FINANCIAL = { CHECK_BOUNCED: true, PAYMENT_OVERDUE: true };
  var CAP_KEY = 'bagheri_sales_manager_capacity';
  var CAP_DEFAULT = 5, CAP_MIN = 1, CAP_MAX = 20;
  var CONF_MIN = 0.6;

  function isDay(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00');
    return !isNaN(d.getTime()) && dayOf(d) === s;
  }
  function dayOf(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // ---------- capacity (the only persisted preference; no data-model change) ----------
  function clampCap(n) {
    n = Math.floor(Number(n));
    if (!isFinite(n)) return CAP_DEFAULT;
    return Math.min(CAP_MAX, Math.max(CAP_MIN, n));
  }
  function getCapacity() {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(CAP_KEY) : null;
      return raw == null ? CAP_DEFAULT : clampCap(raw);
    } catch (e) { return CAP_DEFAULT; }
  }
  function setCapacity(n) {
    var v = clampCap(n);
    try { if (global.localStorage) global.localStorage.setItem(CAP_KEY, String(v)); } catch (e) { /* ignore */ }
    return v;
  }

  // ---------- candidate construction ----------
  function confidenceOf(hasProduct, evidenceCount) {
    if (hasProduct && evidenceCount >= 3) return 'high';
    if (hasProduct || evidenceCount >= 1) return 'medium';
    return 'low';
  }

  // A candidate is a plain object; `eligible` is decided here, never later.
  function fromEngineItem(a, day, opts) {
    if (!a) return null;
    if (a.type === 'prospect') {
      if (!a.prospectId) return null;
      return {
        id: 'sm|prospect|' + a.prospectId + '|' + day, kind: 'PROSPECT', type: 'prospect', tier: 5,
        customerId: null, prospectId: a.prospectId, productId: null, familyId: null,
        dueDate: null, reason: a.reason || 'مشتری بالقوهٔ قابل پیگیری',
        priorityScore: typeof a.unifiedScore === 'number' ? a.unifiedScore : null,
        severity: 'medium', confidence: 'medium', estimatedValue: null,
        evidence: { source: 'prospect_scout', prospectId: a.prospectId, merged: [] }
      };
    }
    if (a.type !== 'customer' || !a.customerId) return null;
    var sig = a.primarySignal;
    if (!sig || !sig.category) return null;
    var cat = String(sig.category);
    var ev = sig.evidence && typeof sig.evidence === 'object' ? sig.evidence : {};
    var productId = sig.productId != null && sig.productId !== '' && sig.productId !== 'multi' ? sig.productId : null;
    var familyId = sig.familyId != null && sig.familyId !== '' ? sig.familyId : (productId && opts.familyOf ? opts.familyOf(productId) : null);
    var base = {
      customerId: a.customerId, prospectId: null, productId: productId, familyId: familyId,
      priorityScore: typeof a.priorityScore === 'number' ? a.priorityScore : null,
      severity: sig.severity || 'low', estimatedValue: null
    };

    if (FINANCIAL[cat]) {
      return Object.assign(base, {
        id: 'sm|' + a.customerId + '|' + cat + '|' + day, kind: cat, type: 'financial_exception', tier: 1,
        dueDate: null, reason: a.reason || sig.reason || 'استثنای مالی فوری',
        confidence: 'high', evidence: { source: 'signal', signalCategory: cat, merged: [] }
      });
    }

    if (cat === 'WATCH_FOLLOWUP_DUE') {
      // Due only when the engine's own watch candidate carries a valid day that is not in the future.
      var wd = ev.dueDate;
      if (!isDay(wd) || wd > day) return null;
      return Object.assign(base, {
        id: 'sm|' + a.customerId + '|' + (familyId || productId || 'account') + '|followup|' + day,
        kind: 'WATCH_FOLLOWUP_DUE', type: 'watch_followup_due', tier: 2,
        dueDate: wd, reason: a.reason || sig.reason || 'زمان پیگیری ثبت‌شده رسیده است',
        confidence: ev.occurrenceId ? 'high' : 'medium',
        evidence: { source: 'watch_lifecycle', occurrenceId: ev.occurrenceId || null, signalCategory: cat, merged: [] }
      });
    }

    if (cat === 'OFFER_DEFERRED_FOLLOWUP') {
      // The engine records the visit day, not a review day. No real due date => not a due opportunity.
      return null;
    }

    if (sig.status === 'pending' || sig.seasonallySuppressed === true) return null;

    var conf = typeof sig.confidence === 'number' ? sig.confidence : 0;
    var lowConf = sig.severity === 'low' || conf < CONF_MIN;
    return Object.assign(base, {
      id: 'sm|' + a.customerId + '|' + (familyId || productId || 'account') + '|' + cat + '|' + day,
      kind: cat, type: 'signal', tier: lowConf ? 6 : 4,
      dueDate: null, reason: a.reason || sig.reason || '',
      confidence: confidenceOf(!!productId, Object.keys(ev).length),
      evidence: { source: 'signal', signalId: sig.id || null, signalCategory: cat,
        ackIds: Array.isArray(sig.ackIds) ? sig.ackIds.slice(0, 5) : [], merged: [] }
    });
  }

  // Product re-check due: uses the phase-1 helper only (explicit review day, no purchase since).
  function productRecheckDue(input, day) {
    var out = [];
    if (typeof input.getProductState !== 'function') return out;
    var customers = Array.isArray(input.customers) ? input.customers : [];
    var acks = Array.isArray(input.acks) ? input.acks : [];
    var invoices = Array.isArray(input.invoices) ? input.invoices : [];
    customers.forEach(function (c) {
      if (!c || !c.id || c.active === false || c.oneOff) return;
      var pids = {};
      (Array.isArray(c.visits) ? c.visits : []).forEach(function (v) {
        (v && Array.isArray(v.offeredProducts) ? v.offeredProducts : []).forEach(function (op) {
          if (op && op.productId && op.rejectionReason === 'still_stock') pids[op.productId] = true;
        });
      });
      acks.forEach(function (a) {
        if (a && String(a.customerId) === String(c.id) && a.decision === 'still_stock' && a.productId && !a.reversedAt) pids[a.productId] = true;
      });
      Object.keys(pids).forEach(function (pid) {
        var st = input.getProductState({
          customerId: c.id, productId: pid, asOfDate: day,
          visits: c.visits || [], acks: acks,
          invoices: invoices.filter(function (inv) { return inv && inv.customerId === c.id; })
        });
        if (!st || st.status !== 'due' || !isDay(st.dueDate)) return;
        var familyId = input.familyOf ? input.familyOf(pid) : null;
        var name = input.productName ? input.productName(pid) : null;
        out.push({
          id: 'sm|' + c.id + '|' + (familyId || pid) + '|followup|' + day,
          kind: 'PRODUCT_RECHECK_DUE', type: 'product_recheck_due', tier: 3,
          customerId: c.id, prospectId: null, productId: pid, familyId: familyId || null,
          dueDate: st.dueDate, priorityScore: null, severity: 'medium', estimatedValue: null,
          reason: 'موعد بررسی مجدد موجودی ' + (name || 'این محصول') + ' رسیده است',
          confidence: 'high',
          evidence: { source: 'product_followup', holdAt: st.holdAt || null, merged: [] }
        });
      });
    });
    return out;
  }

  // ---------- dedupe, order, capacity ----------
  function groupOf(c) { return (c.type === 'watch_followup_due' || c.type === 'product_recheck_due') ? 'followup' : c.kind; }
  function dedupeKey(c) {
    var who = c.customerId != null ? String(c.customerId) : 'prospect:' + String(c.prospectId);
    return who + '|' + (c.familyId || c.productId || 'account') + '|' + groupOf(c);
  }
  function betterOf(x, y) {
    if (x.tier !== y.tier) return x.tier < y.tier ? x : y;
    var xd = x.dueDate || '9999-99-99', yd = y.dueDate || '9999-99-99';
    if (xd !== yd) return xd < yd ? x : y;
    if (x.id !== y.id) return x.id < y.id ? x : y;
    return x;
  }
  function dedupe(list) {
    var map = Object.create(null), order = [];
    list.forEach(function (c) {
      var k = dedupeKey(c);
      if (!map[k]) { map[k] = c; order.push(k); return; }
      var keep = betterOf(map[k], c), drop = keep === map[k] ? c : map[k];
      keep.evidence.merged = (keep.evidence.merged || []).concat([drop.kind + ':' + drop.type]);
      map[k] = keep;
    });
    return order.map(function (k) { return map[k]; });
  }
  function compare(a, b) {
    if (a.tier !== b.tier) return a.tier - b.tier;
    var ad = a.dueDate || '9999-99-99', bd = b.dueDate || '9999-99-99';
    if (ad !== bd) return ad < bd ? -1 : 1;
    var sa = SEV_RANK[a.severity] != null ? SEV_RANK[a.severity] : 9, sb = SEV_RANK[b.severity] != null ? SEV_RANK[b.severity] : 9;
    if (sa !== sb) return sa - sb;
    var pa = a.priorityScore == null ? -Infinity : a.priorityScore, pb = b.priorityScore == null ? -Infinity : b.priorityScore;
    if (pa !== pb) return pb - pa;
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  }

  /* build(input) -> descriptive result. input:
       day (YYYY-MM-DD), engineItems (calculateAllActions output), customers, invoices, acks,
       getProductState (getProductFollowUpState), familyOf(pid)->familyId|null, productName(pid)->string|null,
       capacity (optional; default from storage) */
  function build(input) {
    input = input || {};
    var day = isDay(input.day) ? input.day : dayOf(new Date());
    var cap = input.capacity != null ? clampCap(input.capacity) : getCapacity();
    var opts = { familyOf: typeof input.familyOf === 'function' ? input.familyOf : null };

    var cands = [];
    var excluded = 0;
    (Array.isArray(input.engineItems) ? input.engineItems : []).forEach(function (a) {
      var c = fromEngineItem(a, day, opts);
      if (c) cands.push(c); else if (a) excluded++;
    });
    productRecheckDue(input, day).forEach(function (c) { cands.push(c); });

    var eligible = dedupe(cands).sort(compare);
    var financial = eligible.filter(function (c) { return c.tier === 1; });
    var normal = eligible.filter(function (c) { return c.tier !== 1; });
    var shown = normal.slice(0, cap);

    var byTier = {};
    eligible.forEach(function (c) { byTier[c.tier] = (byTier[c.tier] || 0) + 1; });

    return {
      day: day,
      capacity: cap,
      opportunities: financial.concat(shown),
      eligibleCount: eligible.length,
      hiddenByCapacity: normal.length - shown.length,
      excludedCount: excluded,
      byTier: byTier,
      tierLabels: TIER_LABEL,
      // Outcome linkage needs a source id on each action; none exists yet, so it is reported as unlinked.
      outcomeLinkage: 'not_linked'
    };
  }

  global.SalesManager = {
    build: build,
    getCapacity: getCapacity,
    setCapacity: setCapacity,
    dayOf: dayOf,
    TIER_LABEL: TIER_LABEL,
    CAP_DEFAULT: CAP_DEFAULT,
    CAP_MIN: CAP_MIN,
    CAP_MAX: CAP_MAX
  };
})(typeof window !== 'undefined' ? window : this);
