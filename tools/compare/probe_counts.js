const fs=require('fs'),path=require('path'),vm=require('vm');
const [,,srcDir,backupPath,ASOF]=process.argv;
const backup=JSON.parse(fs.readFileSync(backupPath,'utf8'));
const store=Object.create(null);
const I=backup.intelligence||{}; const occ={}; for(const r of (I.occurrences||[])) occ[r.key]=r.dates||[];
store['bagheri_intelligence_occurrences']=JSON.stringify(occ);
const sb={console:{log(){},warn(){},info(){},debug(){},error(){}},Date,Math,JSON,Object,Array,Set,Map,Number,String,Boolean,RegExp,Error,Promise,Symbol,parseInt,parseFloat,isFinite,isNaN,setTimeout:()=>0,clearTimeout(){},localStorage:{getItem:k=>(k in store?store[k]:null),setItem:(k,v)=>{store[k]=String(v)},removeItem(k){delete store[k]}},data:backup,todayISO:()=>ASOF,navigator:{userAgent:'node'}};
sb.global=sb; const ctx=vm.createContext(sb);
['js/computation-bank.js','js/calc.js','js/intelligence/persistence.js','js/intelligence/feedback.js','js/intelligence/baseline_manager.js','js/intelligence/seasonality.js','js/intelligence/interpretation.js','js/intelligence/signals.js','js/intelligence/sku_intelligence.js','js/intelligence/risk.js','js/intelligence/priority.js','js/intelligence/action.js','js/intelligence/ack.js','js/intelligence/watch_lifecycle.js'].forEach(r=>vm.runInContext(fs.readFileSync(path.join(srcDir,r),'utf8'),ctx,{filename:r}));
vm.runInContext(`var __c=createComputationContext({data:data,asOfDate:'${ASOF}'});`,ctx);
const out=vm.runInContext(`(function(){ var rows=[]; (data.customers||[]).forEach(function(c){ var cid=c.id;
  var valid=customerInvoices(cid,__c).filter(function(i){return isValidPurchaseInvoice(i,'${ASOF}')});
  var purchase=purchaseInvoicesFor(cid,__c);
  var validDays=new Set(valid.map(purchaseDayOf)).size, purDays=new Set(purchase.map(purchaseDayOf)).size;
  var split=null; try{ split=_watchRawInvoiceSplitForTest(cid,__c);}catch(e){}
  if(valid.length!==purchase.length){ rows.push({cid:cid, validInvoices:valid.length, purchaseInvoices:purchase.length, validDays:validDays, purchaseDays:purDays, watchSplitDays: split? split.purchaseDayCount : null, removed: valid.filter(function(i){return purchase.indexOf(i)<0}).map(function(i){return i.id+'@'+i.date})}); } });
  return JSON.stringify(rows); })()`,ctx);
console.log(out);
