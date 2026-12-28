/* js/views/watches.js — SPA Watch List + Watch Detail (UX patch).
   Presentation/navigation layer only. Reads existing Watch data via the
   existing public Watch Lifecycle API (getActiveWatchOccurrences,
   reconcileWatchLifecycle, watchReasonLabel). Does NOT generate, score,
   or resolve Watches, and does NOT duplicate js/views/customer.js's
   per-customer Watch reason-recording UI.
*/
'use strict';

(function (global) {

  /* ---------- shared helpers ---------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function watchesHref() {
    return '#/watches';
  }


  function navigateToWatch(occId) {
    AppRouter.navigate('/watch', { id: occId });
  }

  /* Where the watch detail returns to: the customer's watch list when it was opened from there
     (fromCustomer + fromSection=watches in the hash), otherwise the global watch list. */
  function navigateToWatches() {
    var h = String(location.hash || '');
    var qi = h.indexOf('?');
    var q = qi >= 0 ? new URLSearchParams(h.slice(qi + 1)) : null;
    if (q && q.get('fromCustomer')) {
      var sec = q.get('fromSection') === 'watches' ? '&section=watches' : '';
      /* Use the router's back navigation (replaces the entry) so the device back gesture
         does not return to this detail page. */
      var target = '/customer', params = { id: String(q.get('fromCustomer')) };
      if (q.get('fromSection') === 'watches') params.section = 'watches';
      if (typeof AppRouter !== 'undefined' && AppRouter.navigateBack) {
        AppRouter.navigateBack(target, params);
      } else {
        location.hash = '#/customer?id=' + encodeURIComponent(params.id) + sec;
      }
      return;
    }
    navigateToWatchesGlobal();
  }
  function navigateToWatchesGlobal() {
    AppRouter.navigate('/watches',{filter:'all'});
  }

  function customerNameById(cid) {
    if (typeof data === 'undefined' || !Array.isArray(data.customers)) return '—';
    var c = data.customers.find(function (x) { return x && x.id === cid; });
    return (c && c.name) ? c.name : '—';
  }

  function productNameForOccurrence(o) {
    if (!o) return null;
    if (o.productName) return o.productName;
    if (o.productId && typeof data !== 'undefined' && Array.isArray(data.products)) {
      var p = data.products.find(function (x) { return x && x.id === o.productId; });
      if (p && p.name) return p.name;
    }
    return null;
  }

  /* Level 0: one human sentence. Level 2: raw evidence lines inside a single «جزئیات»
     disclosure (nothing is dropped — it just no longer sits on the first level).
     Both come from js/app.js → BagheriPresent (presentation only). */
  function humanSentence(o) {
    var P = global.BagheriPresent;
    if (P) return P.watchSentence(o);
    return (o && o.generatedReason) || '';
  }

  function watchEvidenceText(o) {
    var P = global.BagheriPresent;
    return P ? P.detailsHtml(P.watchDetailLines(o)) : '';
  }

  /* Existing stored severity only — never recalculated. */
  function levelLabel(level) {
    return level === 'high' ? 'زیاد' : level === 'medium' ? 'متوسط' : level === 'low' ? 'کم' : (level || '—');
  }

  /* Human label for the watch type (presentation text only; falls back to a neutral phrase). */
  function categoryLabel(cat) {
    var P = global.BagheriPresent;
    return P ? P.watchLabel(cat) : (cat ? 'تغییر در رفتار خرید' : '—');
  }

  function watchReasonSheet(occurrenceId, onDone) {
    if (!occurrenceId || typeof recordWatchReason !== 'function' || typeof openSheet !== 'function') return;
    var options = (typeof getWatchResponseOptions === 'function')
      ? getWatchResponseOptions(occurrenceId)
      : ((typeof WATCH_REASON_OPTIONS !== 'undefined' && Array.isArray(WATCH_REASON_OPTIONS)) ? WATCH_REASON_OPTIONS : []);
    var optsHtml = options.map(function (o) {
      return '<button type="button" class="btn secondary small watch-reason-option" data-watch-reason="' + esc(o.code) + '">' + esc(o.label) + '</button>';
    }).join('');
    openSheet(
      '<div class="sheet-title">ثبت پاسخ</div><p>'+esc(humanSentence(findActiveOccurrence(occurrenceId)||{})||'بررسی وضعیت مشتری')+'</p>' +
      '<div class="report-note watch-sheet-note">پاسخ‌های «هنوز موجودی دارد»، «این محصول را نمی‌خواهد»، «بعداً پیگیری می‌کنم» و «فعلاً نیاز ندارد» هشدار را می‌بندند و همان مورد را فوراً برنمی‌گردانند؛ سایر علت‌ها فقط ثبت می‌شوند.</div>' +
      '<div class="field"><label>موعد برای «بعداً پیگیری می‌کنم»</label>'+shamsiDateInputHTML('watch-due','',{mode:'calendar'})+'<small id="watch-due-error" role="alert"></small></div>'+
      '<div class="watch-reason-options">' + optsHtml + '</div>' +
      '<div class="field watch-sheet-note-field"><label>یادداشت (اختیاری)</label><input type="text" id="watch-detail-reason-note" autocomplete="off" placeholder="توضیح کوتاه..."></div>' +
      '<div class="btn-row watch-sheet-actions"><button type="button" class="btn secondary" id="watch-detail-dismiss">بستن هشدار</button><button type="button" class="btn secondary" id="watch-detail-cancel">انصراف</button></div>'
    );
    var cancel = document.getElementById('watch-detail-cancel');
    if (cancel) cancel.onclick = function () { if (typeof closeModal === 'function') closeModal(); };
    var dismiss = document.getElementById('watch-detail-dismiss');
    if (dismiss) dismiss.onclick = function () {
      if (typeof dismissWatchOccurrence !== 'function') return;
      var noteEl = document.getElementById('watch-detail-reason-note');
      try {
        dismissWatchOccurrence(occurrenceId, noteEl ? noteEl.value : '');
        if (typeof showToast === 'function') showToast('هشدار بسته شد');
      } catch (e) {
        console.error(e);
        if (typeof showToast === 'function') appAlert('بستن هشدار ممکن نشد');
      }
      if (typeof closeModal === 'function') closeModal();
      if (typeof onDone === 'function') onDone();
    };
    var list = document.querySelector('.watch-reason-options');
    if (list) list.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-watch-reason]');
      if (!btn) return;
      var noteEl = document.getElementById('watch-detail-reason-note');
      try {
        const code=btn.dataset.watchReason,date=document.getElementById('watch-due').value;
        const err=document.getElementById('watch-due-error');
        if(code==='follow_up_later'&&(SalesDesk.day(date)==null||date<todayISO())){
          err.textContent='امروز یا یکی از روزهای آینده را انتخاب کن.';err.scrollIntoView({block:'center'});return;
        }
        if(!recordWatchReason(occurrenceId,code,noteEl?noteEl.value:'',code==='follow_up_later'?date:null)){
          err.textContent='این هشدار دیگر فعال نیست.';return;
        }
        if (typeof showToast === 'function') showToast('علت ثبت شد');
      } catch (err) {
        console.error(err);
        if (typeof showToast === 'function') appAlert('ثبت علت ممکن نشد');
      }
      if (typeof closeModal === 'function') closeModal();
      if (typeof onDone === 'function') onDone();
    });
  }

  /* ---------- WatchesView (list) ---------- */

  var listRootEl = null;
  var listClickHandler = null;
  var listKeydownHandler = null;


  /* ---------- Filters (Watches page) ----------
     همه‌ی فیلترها فقط «نمایش» را محدود می‌کنند؛ هیچ Watch ای ساخته/تغییر داده نمی‌شود.
       attention : هشدارهای فعال با شدت «زیاد» (همان سطح ذخیره‌شده؛ بازمحاسبه نمی‌شود)
       unvisited : هشدارهای فعالِ مشتری‌ای که هنوز هیچ ویزیتی برایش ثبت نشده
       check_due : هشدارهای فعالِ مشتری‌ای که چک وصول‌نشده‌ی معوق یا تا ۳ روز آینده دارد
                   (همان تعریف صفحه‌ی چک‌ها: فقط status==='cleared' تسویه است)
       followup  : خودِ موردهایی که فروشنده «بعداً پیگیری می‌کنم» زده — این‌ها status فعال
                   ندارند و در فهرست عادی نیستند، پس فهرستشان جداست و ردیف‌هایشان به
                   صفحه‌ی مشتری می‌رود (جزئیات هشدار فقط برای هشدار فعال کار می‌کند). */
  var WATCH_FILTERS = [
    { id: 'all',       label: 'همه' },
    { id: 'attention', label: 'نیازمند توجه' },
    { id: 'unvisited', label: 'ندیده‌شده' },
    { id: 'check_due', label: 'چک سررسید' }
  ];
  var WATCH_FILTER_HINTS = {
    all: 'هر مورد یک نشانه است، نه لزوماً یک مشکل قطعی',
    attention: 'هشدارهایی که شدتشان «زیاد» است',
    unvisited: 'مشتریانی که هنوز ویزیت نشده‌اند',
    check_due: 'مشتریانی که چک معوق یا نزدیک سررسید دارند',
    followup: 'مواردی که قرار شد بعداً پیگیری کنی'
  };
  var watchFilter = 'all';
  var watchQuery = '';

  function isActiveCustomer(cid) {
    if (typeof data === 'undefined' || !Array.isArray(data.customers)) return false;
    var c = data.customers.find(function (x) { return x && x.id === cid; });
    return isTrackedCustomer(c);
  }

  /* مشتری‌هایی که چک وصول‌نشده‌ی معوق/تا ۳ روز آینده دارند (نیمه‌شب محلی، مثل صفحه‌ی چک‌ها). */
  function customerIdsWithCheckDue() {
    var ids = Object.create(null);
    if (typeof data === 'undefined' || !Array.isArray(data.checks)) return ids;
    var todayMs = new Date(todayISO() + 'T00:00:00').getTime();
    data.checks.forEach(function (ch) {
      if (!ch || ch.status === 'cleared' || ch.status === 'bounced' || !ch.dueDate || !ch.customerId) return;
      var dueMs = new Date(String(ch.dueDate).slice(0, 10) + 'T00:00:00').getTime();
      if (!isFinite(dueMs)) return;
      if (Math.round((dueMs - todayMs) / 86400000) <= 3) ids[ch.customerId] = true;
    });
    return ids;
  }

  function customerIdsNeverVisited() {
    var ids = Object.create(null);
    if (typeof data === 'undefined' || !Array.isArray(data.customers)) return ids;
    data.customers.forEach(function (c) {
      if (c && !(Array.isArray(c.visits) && c.visits.length)) ids[c.id] = true;
    });
    return ids;
  }

  function buildFilterSets(occs) {
    var dueIds = customerIdsWithCheckDue();
    var unvisitedIds = customerIdsNeverVisited();
    var followUps = [];
    if (typeof getPendingWatchFollowUps === 'function') {
      try {
        followUps = (getPendingWatchFollowUps() || []).filter(function (o) { return o && isActiveCustomer(o.customerId); });
      } catch (e) { followUps = []; }
    }
    return {
      all: occs,
      attention: occs.filter(function (o) { return o.level === 'high'||o.level==='critical'; }),
      unvisited: occs.filter(function (o) { return !!unvisitedIds[o.customerId]; }),
      check_due: occs.filter(function (o) { return !!dueIds[o.customerId]; }),
      followup: followUps
    };
  }

  /* Open follow-up: where does it stand against ITS OWN date (suppression.followUpDate)?
     No date => honest «بدون موعد» (the lifecycle stores none); otherwise overdue / today / in N days. */
  function followUpStatusBadge(o) {
    var dueDate = (o && o.suppression && o.suppression.followUpDate)
      ? String(o.suppression.followUpDate).slice(0, 10) : null;
    if (SalesDesk.day(dueDate) == null) {
      return { label: 'بدون موعد', cls: 'followup-status-none' };
    }
    var today = (typeof todayISO === 'function') ? todayISO() : new Date().toISOString().slice(0, 10);
    var dueMs = new Date(dueDate + 'T00:00:00').getTime();
    var todayMs = new Date(today + 'T00:00:00').getTime();
    if (!isFinite(dueMs) || !isFinite(todayMs)) return { label: 'بدون موعد', cls: 'followup-status-none' };
    var diff = Math.round((dueMs - todayMs) / 86400000);
    if (diff < 0) return { label: 'عقب‌افتاده ' + enToFaDigits(Math.abs(diff)) + ' روز', cls: 'followup-status-overdue' };
    if (diff === 0) return { label: 'امروز', cls: 'followup-status-today' };
    return { label: 'تا ' + enToFaDigits(diff) + ' روز', cls: 'followup-status-future' };
  }

  /* Search row is built once; only #watch-body re-renders, so the keyboard and focus stay put. */
  var lane='today',limit=12,queue=[],deskFailed=false;
  function refreshDesk(){
    try{queue=SalesDesk.current();deskFailed=false}
    catch(e){queue=[];deskFailed=true;console.error('sales desk',e)}
  }
  function salesCard(r){
    const c=data.customers.find(x=>x.id===r.id),tel=String(c?.phone||'').replace(/[ ()-]/g,'');
    const btn=(key,label,id)=>'<button type="button" data-sales="'+key+'" data-ref="'+esc(id||'')+'">'+label+'</button>';
    const pat=r.pattern;
    const evidence=pat?enToFaDigits((pat.adaptive==='shift'?'میانگین دو فاصلهٔ اخیر، ':pat.adaptive?'ریتم نامنظم، حدود ':'معمولاً هر ')+pat.m+' روز · '+pat.age+' روز از آخرین خرید'+(r.kind!=='retain'&&r.product?' این کالا':'')+' گذشته · '+pat.n+' نوبت خرید') :r.why;
    const link='#/customer?id='+encodeURIComponent(r.id);
    const scheduled=r.due.map((j,i)=>'<div class="sd-job">'+esc(faDate(j.date))+(r.due.length>1?' · '+esc(j.title):'')+(j.note?' · '+esc(j.note):'')+
      (j.ref?btn('finish','ثبت نتیجه',j.ref):'')+'</div>').join('');
    return '<article class="sd-card" data-seller="'+esc(r.id)+'"><header><a href="'+link+'">'+esc(r.name)+'&nbsp;‹</a><small>'+esc(r.route)+'</small></header>'+
      '<strong>'+esc(r.title)+'</strong>'+(r.product?'<div class="sd-prod">'+esc(r.product)+'</div>':'')+
      (scheduled||'<p>'+esc(evidence)+'</p>')+
      (r.caution?'<p class="sd-care">'+esc(r.caution)+'</p>':'')+
      (pat&&pat.tested>=3?'<small>'+enToFaDigits('در '+pat.hits+' از '+pat.tested+' نوبت قبلی، خرید نزدیک موعد برآوردی بود.')+'</small>':'')+
      '<div class="sd-script">'+esc(r.ask)+'</div><footer>'+
      (r.caution||r.kind==='review'?'<a href="'+link+'">بررسی پرونده</a>':/^\+?[0-9]{7,15}$/.test(tel)?'<a href="tel:'+tel+'">تماس</a>':'')+
      btn('visit','ثبت ویزیت')+(!r.caution&&r.kind!=='review'?btn('bill','فاکتور'):'')+
      (r.watchId?btn('reason','ثبت پاسخ',r.watchId):'')+'</footer></article>';
  }
  function salesHtml(q){
    const names={today:'اقدام',due:'قرارها',retain:'حفظ مشتری',order:'سفارش',review:'بررسی'};
    const rows=queue.filter(r=>!q||normalizePersianSearchText([r.name,r.product,r.route,...r.due.map(x=>x.note)].join(' ')).includes(q));
    const pool=k=>rows.filter(r=>k==='today'?r.kind!=='review':r.kind===k);
    const selected=pool(lane);
    return '<div class="sd-board"><div class="sd-lead"><strong>برنامهٔ فروش امروز</strong><div>'+enToFaDigits(pool('today').length)+' مشتری برای اقدام · '+enToFaDigits(pool('review').length)+' برای بررسی</div></div>'+
      '<div class="sd-tabs" role="group" aria-label="نوع اقدام">'+Object.keys(names).map(k=>'<button type="button" data-lane="'+k+'" aria-pressed="'+(lane===k)+'">'+names[k]+' '+enToFaDigits(pool(k).length)+'</button>').join('')+'</div>'+
      (deskFailed?'<p>ساخت برنامه ممکن نشد. هشدارها و پیگیری‌ها را جداگانه بررسی کن.</p>':selected.length?selected.slice(0,limit).map(salesCard).join(''):'<p class="sd-script">در این بخش موردی برای نمایش نیست.</p>')+
      (selected.length>limit?'<button type="button" data-sales="more">نمایش موارد بیشتر</button>':'')+
      '<details><summary>مبنای پیشنهادها</summary>قرارهای سررسیده اولویت دارند. الگوی عادی بر اساس ۴ تا ۹ نوبت خرید در روزهای جداگانه است. تغییر دو فاصلهٔ اخیر یا خرید نامنظم فقط پس از مهلت بیشتر به پیشنهاد احوال‌پرسی می‌رسد. وقفه نشانه‌ای برای پرسیدن است و ریزش قطعی نیست. سابقهٔ محدود، مرجوعی و ریسک پرداخت را در «بررسی» ببین. برای سنجش موعد، هر خرید قبلی فقط با اطلاعات پیش از همان خرید مقایسه می‌شود. نزدیکی یعنی اختلاف حداکثر دو روز یا یک‌چهارم فاصلهٔ معمول، هرکدام بیشتر باشد. ثبت ویزیت، خرید و پاسخ واچ روی پیشنهاد بعدی اثر دارد. پیگیری‌های بدون تاریخ فقط در «پیگیری‌ها» هستند.</details></div>';
  }
  function modes(sets){
    return '<div class="sd-modes" role="group" aria-label="بخش فروش و پیگیری">'+[['sales','فروش'],['all','هشدارها'],['followup','پیگیری‌ها']].map(([k,t])=>'<button type="button" data-watch-filter="'+k+'" aria-pressed="'+(watchFilter===k||(k==='all'&&!['sales','followup'].includes(watchFilter)))+'">'+t+(k==='followup'?' '+enToFaDigits(sets.followup.length):'')+'</button>').join('')+'</div>';
  }
  function ensureWatchSkeleton(root) {
    if (root.querySelector('#watch-search') && root.querySelector('#watch-body')) return;
    root.innerHTML =
      '<div class="lp-search-row"><div class="field lp-search">' +
      '<input id="watch-search" aria-label="جستجوی مشتری یا کالا" placeholder="جستجوی نام مشتری یا کالا..." value="' + esc(watchQuery) + '" autocomplete="off">' +
      '</div></div><div id="watch-body"></div>';
    root.querySelector('#watch-search').addEventListener('input', function (e) {
      watchQuery = e.target.value;
      renderWatchList(root);
    });
  }

  /* Alerts tab in the same visual language as the Sales tab (sd-* classes). Rows still
     navigate through the existing data-watch-id / data-sales handlers. */
  function alertDeskHtml(shown, sets, filter) {
    var follow = filter === 'followup';
    var tabs = follow ? '' : '<div class="sd-tabs" id="watch-filters" role="group" aria-label="فیلتر هشدارها">' +
      WATCH_FILTERS.map(function (f) {
        return '<button type="button" data-watch-filter="' + f.id + '" aria-pressed="' + (filter === f.id) + '">' +
          esc(f.label) + ' ' + enToFaDigits(sets[f.id].length) + '</button>';
      }).join('') + '</div>';
    var lead = '<div class="sd-lead"><strong>' + (follow ? 'پیگیری‌های باز' : 'هشدارهای زودهنگام') + '</strong><div>' +
      esc(WATCH_FILTER_HINTS[filter] || WATCH_FILTER_HINTS.all) + '</div></div>';
    var groups = Object.create(null), order = [];
    shown.slice().sort(function (a, b) {
      if (follow) {
        const when = o => SalesDesk.day(o.suppression?.followUpDate) ?? Infinity;
        const delta = when(a) - when(b);
        if (delta) return delta;
      }
      var cmp = customerNameById(a.customerId).localeCompare(customerNameById(b.customerId), 'fa');
      return cmp || String(a.id || '').localeCompare(String(b.id || ''));
    }).forEach(function (o) {
      var key = String(o.customerId || '');
      if (!groups[key]) { groups[key] = { cid: o.customerId, name: customerNameById(o.customerId), items: [] }; order.push(key); }
      groups[key].items.push(o);
    });
    var cards = order.map(function (key) {
      var g = groups[key];
      var items = g.items.map(function (o) {
        var prod = productNameForOccurrence(o) || categoryLabel(o.watchCategory);
        var sentence = humanSentence(o);
        if (follow) {
          const status = followUpStatusBadge(o);
          const date = o.suppression?.followUpDate;
          return '<div class="sd-job"><strong>' + esc(prod) + '</strong>' +
            '<span class="followup-status-badge ' + status.cls + '">' + esc(status.label) + '</span>' +
            (SalesDesk.day(date) == null ? '' : '<small>' + esc(faDate(date)) + '</small>') +
            (o.reason?.comment ? '<p>' + esc(o.reason.comment) + '</p>' : '') +
            (sentence ? '<p>' + esc(sentence) + '</p>' : '') +
            '<footer><button type="button" data-sales="finish" data-ref="' + esc(o.id) + '">ثبت نتیجه</button>' +
            '<button type="button" data-watch-customer="' + esc(o.customerId) + '">پرونده مشتری</button></footer></div>';
        }
        var reviewed = !!o.reason;
        return '<div class="sd-job">' +
          '<strong>' + esc(prod) + '</strong>' +
          '<small>' + esc(levelLabel(o.level)) + (reviewed ? ' · علت ثبت شده' : '') + '</small>' +
          (sentence ? '<p>' + esc(sentence) + '</p>' : '') +
          '<footer><button type="button" data-watch-id="' + esc(o.id) + '">بررسی</button>' +
          '<button type="button" data-sales="reason" data-ref="' + esc(o.id) + '">ثبت پاسخ</button></footer>' +
        '</div>';
      }).join('');
      return '<article class="sd-card" data-seller="' + esc(g.cid) + '"><header><a href="#/customer?id=' + encodeURIComponent(g.cid) + '">' +
        esc(g.name) + '&nbsp;‹</a><small>' + enToFaDigits(g.items.length) + ' مورد</small></header>' + items + '</article>';
    }).join('');
    var emptyText = watchQuery.trim() ? 'نتیجه‌ای برای این جست‌وجو پیدا نشد' : {
      followup:'پیگیری باز نداری',
      all: 'هشدار فعالی نیست',
      attention: 'هشدار با شدت زیاد وجود ندارد',
      unvisited: 'همه مشتریان ویزیت شده‌اند',
      check_due: 'چک سررسیدگذشته یا نزدیک سررسید وجود ندارد'
    }[filter] || 'موردی با این فیلتر پیدا نشد';
    var body = shown.length ? cards : '<p class="sd-script">' + esc(emptyText) + '</p>';
    return '<div class="sd-board">' + lead + tabs +
      '<div class="lp-count sd-count">' + enToFaDigits(shown.length) + ' مورد</div>' + body + '</div>';
  }

  function renderWatchList(root) {
    if (!root) return;
    var occs = [];
    if (typeof getActiveWatchOccurrences === 'function') {
      try { occs = getActiveWatchOccurrences() || []; } catch (e) { occs = []; }
    }
    var sets = buildFilterSets(occs);
    var q = normalizePersianSearchText(watchQuery);
    var shown = (watchFilter==='sales'?[]:(sets[watchFilter] || sets.all)).filter(function (o) {
      if (!q) return true;
      return normalizePersianSearchText(customerNameById(o.customerId)).indexOf(q) >= 0 ||
        normalizePersianSearchText(productNameForOccurrence(o)).indexOf(q) >= 0;
    });

    const previous = root.querySelector('.sd-tabs');
    const scroll = previous?.scrollLeft || 0;
    ensureWatchSkeleton(root);
    const body = root.querySelector('#watch-body');
    body.innerHTML = modes(sets) + (watchFilter === 'sales'
      ? salesHtml(q) : alertDeskHtml(shown,sets,watchFilter));
    const tabs = body.querySelector('.sd-tabs');
    if (tabs) {
      tabs.scrollLeft = scroll;
      const active = tabs.querySelector('[aria-pressed=true]');
      if (active) {
        const a = active.getBoundingClientRect(), r = tabs.getBoundingClientRect();
        if (a.left < r.left || a.right > r.right) tabs.scrollLeft += (a.left+a.right-r.left-r.right)/2;
      }
    }

    function go(el) {
      const tab=el.closest('[data-lane]');
      if(tab){lane=tab.dataset.lane;limit=12;renderWatchList(root);return true}
      const act=el.closest('[data-sales]');
      if(act){
        const id=act.closest('[data-seller]')?.dataset.seller;
        const done=()=>{if(listRootEl===root){refreshDesk();renderWatchList(root)}};
        switch(act.dataset.sales){
          case 'more':limit+=12;renderWatchList(root);break;
          case 'visit':openAddVisit(id);break;
          case 'bill':openAddInvoice(id);break;
          case 'finish':global.openWatchFollowUpSheet(act.dataset.ref,id,done);break;
          case 'reason':watchReasonSheet(act.dataset.ref,done);break;
        }
        return true;
      }
      var chipEl = el.closest('[data-watch-filter]');
      if (chipEl) {
        var next = chipEl.getAttribute('data-watch-filter');
        if (next && next !== watchFilter) { watchFilter = next; renderWatchList(root); }
        return true;
      }
      var row = el.closest('[data-watch-id]');
      if (row) { navigateToWatch(row.getAttribute('data-watch-id')); return true; }
      var crow = el.closest('[data-watch-customer]');
      if (crow) { AppRouter.navigate('/customer', { id: crow.getAttribute('data-watch-customer') }); return true; }
      return false;
    }

    if (listClickHandler) root.removeEventListener('click', listClickHandler);
    listClickHandler = function (e) {
      if (go(e.target)) e.preventDefault();
    };
    root.addEventListener('click', listClickHandler);
    if (listKeydownHandler) root.removeEventListener('keydown', listKeydownHandler);
    listKeydownHandler = function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (go(e.target)) e.preventDefault();
    };
    root.addEventListener('keydown', listKeydownHandler);
  }

  function watchesMount(root, params) {
    if (!root) return function () {};
    listRootEl = root;
    var cancelled = false;

    let renderedDay=todayISO();
    const updateDay=()=>{
      if(!cancelled&&!document.hidden&&renderedDay!==todayISO()){
        renderedDay=todayISO();refresh();
      }
    };
    document.addEventListener('visibilitychange',updateDay);
    const dayTimer=setInterval(updateDay,60000);
    var incomingWatchFilter = params && params.filter;
    watchQuery='';lane='today';limit=12;
    watchFilter = ['sales','followup'].includes(incomingWatchFilter)||WATCH_FILTERS.some(function (f) { return f.id === incomingWatchFilter; }) ? incomingWatchFilter : 'sales';

    var nav = document.getElementById('nav');
    if (nav) nav.style.display = '';
    var ctx = typeof createComputationContext === 'function'
      ? createComputationContext({ data: data })
      : null;

    function refresh() {
      if (cancelled) return;
      ctx = typeof createComputationContext === 'function'
        ? createComputationContext({ data: data })
        : null;
      refreshDesk();renderWatchList(root);
    }

    // Reconcile first (existing lifecycle logic; fail-open) so a direct
    // deep link to #/watches shows current data, same as the Dashboard does.
    if (typeof reconcileWatchLifecycle === 'function') {
      reconcileWatchLifecycle(null, ctx).then(refresh).catch(function (e) {
        console.warn('watch lifecycle reconcile failed', e);
        refresh();
      });
    } else {
      refresh();
    }

    var refreshToken = (typeof ViewHost !== 'undefined' && ViewHost.setRefresh) ? ViewHost.setRefresh(refresh) : null;

    return function unmount() {
      clearInterval(dayTimer);
      document.removeEventListener('visibilitychange',updateDay);
      cancelled = true;
      if (typeof ViewHost !== 'undefined' && ViewHost.clearRefresh) ViewHost.clearRefresh(refreshToken);
      if (listClickHandler) { root.removeEventListener('click', listClickHandler); listClickHandler = null; }
      if (listKeydownHandler) { root.removeEventListener('keydown', listKeydownHandler); listKeydownHandler = null; }
      root.innerHTML = '';
      listRootEl = null;
    };
  }

  global.WatchesView = { mount: watchesMount, unmount: function () {} };

  /* ---------- WatchDetailView ---------- */

  var detailRootEl = null;
  var detailOccId = null;

  /* Public-API-only lookup: getActiveWatchOccurrences() has no id filter,
     so we search the full active list. (There is no getOccurrenceById in
     the existing public API, and private Lifecycle state is out of scope.) */
  function findActiveOccurrence(id) {
    if (!id || typeof getActiveWatchOccurrences !== 'function') return null;
    var occs = [];
    try { occs = getActiveWatchOccurrences() || []; } catch (e) { occs = []; }
    for (var i = 0; i < occs.length; i++) {
      if (occs[i] && occs[i].id === id) return occs[i];
    }
    return null;
  }

  function renderWatchDetail(root, id) {
    if (!root) return;
    var occ = null;
    try { occ = findActiveOccurrence(id); } catch (e) { occ = null; }
    if (!id || !occ) {
      root.innerHTML = '<div class="watch-page-head"><div><h2 class="section-title">جزئیات هشدار</h2></div></div><div class="empty">این هشدار پیدا نشد یا دیگر فعال نیست.</div><div class="btn-row"><a class="btn secondary" href="' + watchesHref() + '">بازگشت به هشدارها</a></div>';
      return;
    }
    var custName = customerNameById(occ.customerId), prodName = productNameForOccurrence(occ), catLabel = categoryLabel(occ.watchCategory), sentence = humanSentence(occ);
    var reasonHtml = occ.reason ? '<div class="watch-detail-block"><div class="label">علت ثبت‌شده</div><div class="watch-detail-value">' + esc((typeof watchReasonLabel === 'function') ? watchReasonLabel(occ.reason.code) : occ.reason.code) + (occ.reason.comment ? ' — ' + esc(occ.reason.comment) : '') + '</div></div>' : '';
    root.innerHTML =
      '<div class="card wide watch-detail-card" data-watch-open-customer="' + esc(occ.customerId) + '" role="link" tabindex="0">' +
        '<div class="watch-detail-head"><div class="watch-detail-customer"><div class="watch-detail-kicker">مشتری</div><div class="watch-detail-customer-name">' + esc(custName) + '</div></div><span class="watch-severity-badge watch-severity-' + esc(occ.level || 'low') + '">' + esc(levelLabel(occ.level)) + '</span></div>' +
        (prodName ? '<div class="watch-detail-block"><div class="label">محصول</div><div class="watch-detail-value">' + esc(prodName) + '</div></div>' : '') +
        '<div class="watch-detail-block"><div class="label">موضوع</div><div class="watch-detail-value">' + esc(catLabel) + '</div></div>' +
        '<div class="watch-detail-block watch-detail-reason"><div class="label">چرا نمایش داده شده؟</div><div class="watch-detail-value">' + esc(sentence || 'نشانه‌ای از تغییر در رفتار خرید مشاهده شده است.') + '</div></div>' +
        reasonHtml +
        watchEvidenceText(occ) +
      '</div>' +
      (typeof ackListHtml === 'function'
        ? ackListHtml(occ.customerId, (occ.productId && typeof resolveFamilyId === 'function') ? resolveFamilyId(occ.productId) : null)
        : '') +
      '<div class="watch-detail-actions tx-actions-primary">' +
        '<button type="button" class="btn primary" data-watch-reason-open="' + esc(occ.id) + '">' + (occ.reason ? 'ویرایش علت' : 'ثبت علت') + '</button>' +
        '<button type="button" class="btn secondary" data-watch-dismiss="' + esc(occ.id) + '">بستن هشدار</button>' +
      '</div>' +
      '<div class="watch-detail-footnote">علت‌های «قیمت»، «رقیب» و مانند آن فقط ثبت می‌شوند؛ «هنوز موجودی دارد»، «این محصول را نمی‌خواهد» و «بعداً پیگیری می‌کنم» هشدار را می‌بندند.</div>';
    if (typeof bindAckReverse === 'function') bindAckReverse(root, function () {
      // Cancelling an ACK releases the Watch suppression but the occurrence is still "dismissed"
      // until the lifecycle is reconciled. Reconcile first, then re-render; never show a raw
      // "not found" — fall back to the Watches list instead.
      var backToList = function () { try { AppRouter.navigate('/watches',{filter:'all'}); } catch (eNav) { /* ignore */ } };
      if (typeof reconcileWatchLifecycle !== 'function') { backToList(); return; }
      var rctx = typeof createComputationContext === 'function' ? createComputationContext({ data: data }) : null;
      reconcileWatchLifecycle(null, rctx).then(function () {
        var again = null;
        try { again = findActiveOccurrence(id); } catch (eF) { again = null; }
        if (again) renderWatchDetail(root, id); else backToList();
      }).catch(function (e) {
        console.warn('watch lifecycle reconcile failed after ACK reversal', e);
        backToList();
      });
    });
  }

  function watchDetailMount(root, params) {
    if (!root) return function () {};
    detailRootEl = root;
    detailOccId = params && params.id ? params.id : null;
    var cancelled = false;

    var nav = document.getElementById('nav');
    if (nav) nav.style.display = '';
    var ctx = typeof createComputationContext === 'function'
      ? createComputationContext({ data: data })
      : null;

    function refresh() {
      if (cancelled) return;
      ctx = typeof createComputationContext === 'function'
        ? createComputationContext({ data: data })
        : null;
      renderWatchDetail(root, detailOccId);
    }

    if (typeof reconcileWatchLifecycle === 'function') {
      reconcileWatchLifecycle(null, ctx).then(refresh).catch(function (e) {
        console.warn('watch lifecycle reconcile failed', e);
        refresh();
      });
    } else {
      refresh();
    }

    var refreshToken = (typeof ViewHost !== 'undefined' && ViewHost.setRefresh) ? ViewHost.setRefresh(refresh) : null;

    function onDetailClick(e) {
      var reasonBtn = e.target.closest('[data-watch-reason-open]');
      if (reasonBtn) { e.preventDefault(); watchReasonSheet(reasonBtn.getAttribute('data-watch-reason-open'), function () {
        // A closing decision leaves nothing active to show here -> back to the list.
        if (findActiveOccurrence(detailOccId)) refresh(); else navigateToWatches();
      }); return; }
      var dismissBtn = e.target.closest('[data-watch-dismiss]');
      if (dismissBtn) {
        e.preventDefault();
        if (typeof dismissWatchOccurrence !== 'function') return;
        try { dismissWatchOccurrence(dismissBtn.getAttribute('data-watch-dismiss'), ''); if (typeof showToast === 'function') showToast('هشدار بسته شد'); }
        catch (err) { console.error(err); if (typeof showToast === 'function') appAlert('بستن هشدار ممکن نشد'); }
        navigateToWatches();
        return;
      }
      var card = e.target.closest('[data-watch-open-customer]');
      if (card && !e.target.closest('button,a')) {
        var cid = card.getAttribute('data-watch-open-customer');
        if (cid) { AppRouter.navigate('/customer', {id: cid}); }
      }
    }
    root.addEventListener('click', onDetailClick);
    function onDetailKeydown(e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var card = e.target.closest('[data-watch-open-customer]');
      if (!card) return;
      e.preventDefault();
      var cid = card.getAttribute('data-watch-open-customer');
      if (cid) { AppRouter.navigate('/customer', {id: cid}); }
    }
    root.addEventListener('keydown', onDetailKeydown);

    return function unmount() {
      cancelled = true;
      if (typeof ViewHost !== 'undefined' && ViewHost.clearRefresh) ViewHost.clearRefresh(refreshToken);
      root.removeEventListener('click', onDetailClick);
      root.removeEventListener('keydown', onDetailKeydown);
      root.innerHTML = '';
      detailRootEl = null;
      detailOccId = null;
    };
  }

  global.WatchDetailView = { mount: watchDetailMount, unmount: function () {} };

})(typeof window !== 'undefined' ? window : this);
