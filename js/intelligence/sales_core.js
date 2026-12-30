/* SalesDeskCore — the purchase-evidence rules of SalesDesk (contract: PURCHASE_EVIDENCE.md).
   Loaded before every Intelligence consumer. Pure: no DOM, no clock, no storage, never mutates input. */
(function (g) {
  'use strict';
  var EPS = 1e-9, BAD_STATUS = ['cancelled', 'void', 'voided', 'draft'];
  function isDay(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
    var t = Date.parse(v + 'T00:00:00Z');
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
  }
  function positive(x) { return !!x && Number(x.qty) > 0; }

  /* null = accepted, otherwise the rejection reason. */
  function rejection(inv, asOfISO) {
    if (!inv) return 'missing';
    var day = String(inv.date || '').slice(0, 10);
    if (!isDay(day)) return 'bad_date';
    if (asOfISO && day > String(asOfISO).slice(0, 10)) return 'future';
    if (inv.voided || inv.cancelled || inv.draft || BAD_STATUS.indexOf(String(inv.status || '').toLowerCase()) >= 0) return 'status';
    var total = Number(inv.total);
    if (!Number.isFinite(total) || !(total > 0)) return 'non_positive_total';
    if (!(inv.items || []).some(positive)) return 'no_items';
    return null;
  }

  /* Weighted and legacy raisin-pilaf rows of one product use different units (same rule as calc.js). */
  function mixedUnits(rows) {
    if (typeof g._isRaisinPilafItem !== 'function' || typeof g._raisinPilafProductIds !== 'function') return false;
    if (!g._isRaisinPilafItem(rows[0], g._raisinPilafProductIds())) return false;
    return rows.some(function (r) { return r.weight > 0; }) && rows.some(function (r) { return !(r.weight > 0); });
  }

  /* Return state of one invoice. `returns` = return payments linked to it. Item quantities decide when
     present; the amount decides only for a return that has no items at all. */
  function returnState(inv, returns) {
    var total = Number(inv.total) || 0, amount = 0, amountOnly = 0, got = Object.create(null), rows = Object.create(null);
    returns.forEach(function (p) {
      amount += Number(p.amount) || 0;
      var items = (p.returnItems || []).filter(positive);
      if (!items.length) { amountOnly += Number(p.amount) || 0; return; }
      items.forEach(function (r) { got[r.productId] = (got[r.productId] || 0) + Number(r.qty); });
    });
    (inv.items || []).filter(positive).forEach(function (it) { (rows[it.productId] = rows[it.productId] || []).push(it); });
    var flags = [], lines = Object.keys(rows).map(function (pid) {
      var sold = rows[pid].reduce(function (s, r) { return s + Number(r.qty); }, 0), back = got[pid] || 0;
      var mixed = back > 0 && mixedUnits(rows[pid]);
      if (mixed) flags.push('unit_ambiguous');
      if (back > sold + EPS) flags.push('over_return');
      return { productId: pid, soldQty: sold, returnedQty: Math.min(back, sold),
        netQty: mixed || amountOnly > 0 ? null : Math.max(0, sold - back) };
    });
    Object.keys(got).forEach(function (pid) { if (!rows[pid]) flags.push('item_not_on_invoice'); });
    if (amountOnly > 0) flags.push('amount_only_return');
    var allBack = lines.length > 0 && lines.every(function (l) { return !(l.netQty > EPS) && l.netQty !== null; });
    var state = 'none';
    if (flags.indexOf('unit_ambiguous') >= 0) state = 'uncertain';
    else if (allBack || (amountOnly > 0 && amount >= total - 0.5)) state = 'full';
    else if (amountOnly > 0 || lines.some(function (l) { return l.returnedQty > 0; })) state = 'partial';
    if (state === 'full') lines.forEach(function (l) { l.netQty = 0; });
    return { state: state, amount: state === 'full' ? total : Math.min(total, amount), lines: lines, flags: flags };
  }

  /* Purchase view of an accepted invoice: returned quantities taken off the rows, discounts scaled by the
     same proportion, returned-in-full products dropped. Untouched invoices are returned as-is. */
  function view(inv, st, net) {
    if (st.state === 'none') return inv;
    var by = Object.create(null);
    st.lines.forEach(function (l) { by[l.productId] = l; });
    function value(it) { return Number(it.qty) * (Number(it.price) || 0) - (Number(it.discount) || 0); }
    var before = 0, after = 0, items = [];
    (inv.items || []).forEach(function (it) {
      if (!positive(it)) return;
      var l = by[it.productId], ratio = l.netQty === null ? 1 : l.netQty / l.soldQty;
      before += value(it);
      if (!(ratio > EPS)) return;
      var copy = Object.assign({}, it, { qty: Number(it.qty) * ratio });
      if (it.discount) copy.discount = Number(it.discount) * ratio;
      after += value(copy);
      items.push(copy);
    });
    var out = Object.assign({}, inv, { items: items, total: net });
    if (inv.discount && inv.discountType !== 'percent' && before > 0) out.discount = Number(inv.discount) * after / before;
    return out;
  }

  /* Evidence for one customer as of an explicit day. `opts.family(productId)` groups SKUs. */
  function evidence(source, customerId, asOfISO, opts) {
    var out = { customerId: customerId, asOf: asOfISO, invoices: [], purchases: [], days: [], lastDay: null,
      netTotal: 0, unlinkedReturns: [], ok: isDay(asOfISO) };
    if (!out.ok) return out;
    var mine = ((source && source.invoices) || []).filter(function (i) { return i && i.customerId === customerId; });
    var ids = Object.create(null), linked = Object.create(null), seen = Object.create(null);
    mine.forEach(function (i) { if (i.id) ids[i.id] = true; });
    ((source && source.payments) || []).forEach(function (p) {
      if (!p || p.customerId !== customerId || p.method !== 'return') return;
      if (p.id) { if (seen[p.id]) return; seen[p.id] = true; }
      var paymentDay = String(p.date || '').slice(0, 10);
      var validDate = isDay(paymentDay);
      if (validDate && paymentDay > String(asOfISO).slice(0, 10)) return;
      if (!p.invoiceId || !ids[p.invoiceId]) {
        out.unlinkedReturns.push({ paymentId: p.id || null, date: p.date, reason: !p.invoiceId ? 'no_invoice_id' : (!validDate ? 'invalid_date' : 'unknown_invoice') });
        return;
      }
      if (!validDate) {
        (linked[p.invoiceId] = linked[p.invoiceId] || []).push({ __uncertainDate: true });
        return;
      }
      (linked[p.invoiceId] = linked[p.invoiceId] || []).push(p);
    });
    var days = Object.create(null);
    mine.forEach(function (inv) {
      var reason = rejection(inv, asOfISO);
      var rec = { customerId: customerId, invoiceId: inv.id || null, date: inv.date, valid: !reason, reason: reason || 'accepted',
        source: 'data.invoices+data.payments', grossAmount: Number(inv.total) || 0, returnedAmount: 0, netAmount: 0,
        returnState: 'none', lines: [], flags: [] };
      if (!reason) {
        var rs = (inv.id && linked[inv.id]) || [];
        var uncertainDate = rs.some(function (p) { return p.__uncertainDate; });
        var st = returnState(inv, rs.filter(function (p) { return !p.__uncertainDate; }));
        if (uncertainDate) {
          st.state = 'uncertain'; st.lines.forEach(function (l) { l.netQty = null; });
          st.flags.push('return_date_invalid'); st.amount = 0;
        }
        rec.returnState = st.state; rec.flags = st.flags;
        rec.lines = st.lines;
        if (st.state === 'partial' && rs.some(function (p) { return (p.returnItems || []).some(positive); }) && !rs.some(function (p) { return !(p.returnItems || []).some(positive); })) {
          var positiveItems = (inv.items || []).filter(positive);
          var allHavePrice = positiveItems.length > 0 && positiveItems.every(function (it) { return Number(it.price) > 0; });
          var grossItems = positiveItems.reduce(function (a, it) { return a + Number(it.qty) * (Number(it.price) || 0) - (Number(it.discount) || 0); }, 0);
          var remainingItems = positiveItems.reduce(function (a, it) {
            var line = st.lines.find(function (l) { return String(l.productId) === String(it.productId); });
            var ratio = line && line.netQty != null && line.soldQty > 0 ? line.netQty / line.soldQty : 1;
            return a + Number(it.qty) * ratio * (Number(it.price) || 0) - (Number(it.discount) || 0) * ratio;
          }, 0);
          var discount = Math.max(0, grossItems - Number(inv.total));
          var scaledDiscount = grossItems > 0 ? discount * remainingItems / grossItems : 0;
          if (grossItems > 0 && allHavePrice) {
            rec.netAmount = Math.max(0, remainingItems - scaledDiscount);
            rec.returnedAmount = Math.max(0, rec.grossAmount - rec.netAmount);
          } else {
            rec.netAmount = Math.max(0, rec.grossAmount - st.amount);
            rec.returnedAmount = Math.min(rec.grossAmount, st.amount);
          }
        } else {
          rec.returnedAmount = uncertainDate ? 0 : st.amount;
          rec.netAmount = uncertainDate ? rec.grossAmount : Math.max(0, rec.grossAmount - st.amount);
        }
        if (st.state === 'full') { rec.valid = false; rec.reason = 'fully_returned'; }
        else {
          out.purchases.push(view(inv, st, rec.netAmount));
          days[String(inv.date).slice(0, 10)] = true;
          out.netTotal += rec.netAmount;
        }
      }
      out.invoices.push(rec);
    });
    out.days = Object.keys(days).sort(); out.lastDay = out.days[out.days.length - 1] || null;
    return out;
  }

  g.SalesDeskCore = Object.freeze({ isDay: isDay, rejection: rejection, returnState: returnState, evidence: evidence });
})(typeof window === 'undefined' ? globalThis : window);
