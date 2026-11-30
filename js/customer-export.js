/* Customer analysis export — independent from backup/restore. Read-only. */
(function (global) {
  'use strict';
  var VERSION = 1;
  function arr(v) { return Array.isArray(v) ? v : []; }
  function n(v) { var x = Number(v); return Number.isFinite(x) ? x : 0; }
  function isoNow() { return new Date().toISOString(); }
  function safeVisit(v) {
    if (!v || typeof v !== 'object') return null;
    var out = {};
    ['date','time','kind','result','ordered','nextVisitDate','note','nextAction'].forEach(function(k){
      if (v[k] !== undefined && v[k] !== null && typeof v[k] !== 'function') out[k] = v[k];
    });
    if (Array.isArray(v.offeredProducts)) out.offeredProducts = v.offeredProducts.map(function(op){
      if(!op || typeof op !== 'object') return null;
      var prod=arr(data.products).find(function(p){return p && p.id===op.productId;});
      return {product:prod?prod.name:'کالای ثبت‌شده',reaction:op.reaction||null,rejectionReason:op.rejectionReason||null,stockSource:op.stockSource||null};
    }).filter(Boolean);
    return out;
  }
  function buildCustomer(c) {
    var cid = c.id;
    var invoices = arr(data.invoices).filter(function(x){ return x && x.customerId === cid; }).sort(function(a,b){ return String(a.date||'').localeCompare(String(b.date||'')) || n(a.number)-n(b.number); });
    var payments = arr(data.payments).filter(function(x){ return x && x.customerId === cid; }).sort(function(a,b){ return String(a.date||'').localeCompare(String(b.date||'')); });
    var checks = arr(data.checks).filter(function(x){ return x && x.customerId === cid; }).sort(function(a,b){ return String(a.dueDate||'').localeCompare(String(b.dueDate||'')); });
    var paymentPromises = arr(data.paymentPromises).filter(function(x){ return x && x.customerId === cid; });
    var deliveryPromises = arr(data.deliveryPromises).filter(function(x){ return x && x.customerId === cid; });
    var visits = arr(c.visits).map(safeVisit).filter(Boolean);
    var totalSales = invoices.reduce(function(s,x){ return s+n(x.total); },0);
    var totalPayment = payments.reduce(function(s,x){ return s+n(x.amount); },0);
    var totalChecks = checks.reduce(function(s,x){ return s+n(x.amount); },0);
    var dates = invoices.map(function(x){ return String(x.date||''); }).filter(function(x){ return /^\d{4}-\d{2}-\d{2}$/.test(x); }).sort();
    var gaps = [];
    for (var i=1;i<dates.length;i++) { var d1=new Date(dates[i-1]+'T00:00:00'); var d2=new Date(dates[i]+'T00:00:00'); var days=(d2-d1)/86400000; if(Number.isFinite(days)&&days>=0) gaps.push(days); }
    var products = Object.create(null);
    invoices.forEach(function(inv){ arr(inv.items).forEach(function(it){
      var key=String(it.productId||it.name||'نامشخص');
      if(!products[key]) products[key]={name:String(it.name||'کالای نامشخص'),quantity:0,salesAmount:0,costAmount:0,invoiceCount:0};
      var p=products[key]; p.quantity+=n(it.qty); p.salesAmount+=n(it.qty)*n(it.price); p.costAmount+=n(it.qty)*n(it.buyPrice); p.invoiceCount++;
    }); });
    var invoiceRows = invoices.map(function(inv){ return {
      number: inv.number == null ? null : inv.number, date: inv.date||null, dueDate: inv.dueDate||null,
      items: arr(inv.items).map(function(it){ return {name:it.name||'',quantity:n(it.qty),unitPrice:n(it.price),unitCost:n(it.buyPrice),discount:n(it.discount),weight:n(it.weight)}; }),
      discount:n(inv.discount), total:n(inv.total), paymentsAtInvoice:{cash:n(inv.cashPaid),card:n(inv.cardPaid),transfer:n(inv.transferPaid),check:n(inv.checkPaid)}
    }; });
    var paymentRows = payments.map(function(p){ return {date:p.date||null,amount:n(p.amount),method:p.method||'cash',note:p.note||'',returns:arr(p.returnItems).map(function(r){return {name:r.name||'',quantity:n(r.qty),unitPrice:n(r.price)};})}; });
    var checkRows = checks.map(function(ch){ return {amount:n(ch.amount),dueDate:ch.dueDate||null,status:ch.status||'pending'}; });
    return {
      customer:{name:c.name||'',region:c.region||'',route:c.route||'',openingBalance:n(c.openingBalance),active:c.active!==false,oneOff:!!c.oneOff},
      summary:{invoiceCount:invoices.length,totalSales:totalSales,totalPayments:totalPayment,totalChecks:totalChecks,openingBalance:n(c.openingBalance),lastPurchaseDate:dates.length?dates[dates.length-1]:null,averagePurchaseIntervalDays:gaps.length?Math.round(gaps.reduce(function(a,b){return a+b;},0)/gaps.length*10)/10:null,visitCount:visits.length,productCount:Object.keys(products).length},
      productSummary:Object.keys(products).map(function(k){return products[k];}).sort(function(a,b){return b.salesAmount-a.salesAmount;}),
      invoices:invoiceRows,payments:paymentRows,checks:checkRows,visits:visits,
      paymentPromises:paymentPromises.map(function(p){return {date:p.date||null,promiseDate:p.promiseDate||null,amount:n(p.amount),note:p.note||'',status:p.status||'pending',keptAmount:p.keptAmount==null?null:n(p.keptAmount)};}),
      deliveryPromises:deliveryPromises.map(function(p){return {date:p.date||null,deliveryDate:p.deliveryDate||null,items:arr(p.items).map(function(it){return {name:it.name||'',quantity:n(it.qty)};}),note:p.note||'',status:p.status||'pending'};})
    };
  }
  function download(blob,name){ var url=URL.createObjectURL(blob); var a=document.createElement('a'); a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){URL.revokeObjectURL(url);},30000); }
  function jsonBlob(obj){ return new Blob([JSON.stringify(obj)],{type:'application/json;charset=utf-8'}); }
  function crc32(bytes){ var c=0xffffffff; for(var i=0;i<bytes.length;i++){c^=bytes[i];for(var j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0; }
  function u16(v){return [v&255,(v>>>8)&255];} function u32(v){return [v&255,(v>>>8)&255,(v>>>16)&255,(v>>>24)&255];}
  async function zipStore(files){
    var enc=new TextEncoder(), local=[], central=[], offset=0;
    for (var fi=0;fi<files.length;fi++) {
      var f=files[fi], name=enc.encode(f.name), bytes=enc.encode(f.content), crc=crc32(bytes), packed=bytes, method=0;
      // Deflate JSON for materially smaller uploads; fall back to valid STORE ZIP if unavailable.
      try {
        if (typeof CompressionStream === 'function') {
          var stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
          var zlibBytes=new Uint8Array(await new Response(stream).arrayBuffer());
          // ZIP requires raw DEFLATE; CompressionStream('deflate') wraps it in a 2-byte zlib header + 4-byte Adler checksum.
          if(zlibBytes.length>6){packed=zlibBytes.slice(2,-4);method=8;}
        }
      } catch (eCompress) { packed=bytes; method=0; }
      var lh=[0x50,0x4b,3,4].concat(u16(20),u16(0),u16(method),u16(0),u16(33),u32(crc),u32(packed.length),u32(bytes.length),u16(name.length),u16(0),Array.from(name),Array.from(packed));
      local=local.concat(lh);
      var ch=[0x50,0x4b,1,2].concat(u16(20),u16(20),u16(0),u16(method),u16(0),u16(33),u32(crc),u32(packed.length),u32(bytes.length),u16(name.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset),Array.from(name));
      central=central.concat(ch); offset+=lh.length;
    }
    var end=[0x50,0x4b,5,6].concat(u16(0),u16(0),u16(files.length),u16(files.length),u32(central.length),u32(offset),u16(0));
    return new Blob([new Uint8Array(local.concat(central,end))],{type:'application/zip'});
  }
  function stamp(){return new Date().toISOString().slice(0,10);}
  function exportOne(id){ var c=arr(data.customers).find(function(x){return x&&x.id===id;}); if(!c) throw new Error('مشتری پیدا نشد'); var obj={exportType:'bagheri_customer_analysis',version:VERSION,exportedAt:isoNow(),currency:'TOMAN',customer:buildCustomer(c)}; download(jsonBlob(obj),'bagheri-customer-'+stamp()+'.json'); }
  async function exportAll(){ var customers=arr(data.customers).filter(function(c){return c&&c.id;}); var chunks=[]; for(var i=0;i<customers.length;i+=10){ var group=customers.slice(i,i+10).map(buildCustomer); chunks.push({name:'customers-'+String(Math.floor(i/10)+1).padStart(3,'0')+'.json',content:JSON.stringify({exportType:'bagheri_customer_analysis_batch',version:VERSION,exportedAt:isoNow(),currency:'TOMAN',customerCount:group.length,customers:group})}); }
    var index={exportType:'bagheri_customer_analysis_index',version:VERSION,exportedAt:isoNow(),totalCustomers:customers.length,files:chunks.map(function(x){return x.name;}),note:'هر فایل حداکثر شامل ۱۰ پرونده مشتری است.'};
    chunks.unshift({name:'index.json',content:JSON.stringify(index)}); var zip=await zipStore(chunks); download(zip,'bagheri-customers-analysis-'+stamp()+'.zip');
  }
  document.addEventListener('click',function(e){ var one=e.target.closest&&e.target.closest('[data-export-customer]'); if(one){e.preventDefault();try{exportOne(one.getAttribute('data-export-customer'));if(typeof showToast==='function')showToast('پرونده تحلیلی مشتری آماده شد');}catch(err){if(typeof appAlert==='function')appAlert(err.message||'خروجی مشتری انجام نشد');}return;} var all=e.target.closest&&e.target.closest('[data-export-all-customers]'); if(all){e.preventDefault();try{exportAll().then(function(){if(typeof showToast==='function')showToast('خروجی مشتریان آماده شد');}).catch(function(err){if(typeof appAlert==='function')appAlert(err.message||'خروجی مشتریان انجام نشد');});}catch(err){if(typeof appAlert==='function')appAlert(err.message||'خروجی مشتریان انجام نشد');}} });
  global.BagheriCustomerExport={buildCustomer:buildCustomer,exportOne:exportOne,exportAll:exportAll};
})(window);
