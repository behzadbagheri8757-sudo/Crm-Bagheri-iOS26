import json,sys
b=json.load(open(sys.argv[1]))['customers']; n=json.load(open(sys.argv[2]))['customers']
def keyset(lst): return [json.dumps(x,sort_keys=True,ensure_ascii=False) for x in lst]
tot=0
for cid in b:
    bs=keyset(b[cid].get('signals',[])+b[cid].get('watches',[])); ns=keyset(n[cid].get('signals',[])+n[cid].get('watches',[]))
    if sorted(bs)!=sorted(ns):
        for x in sorted(set(bs)-set(ns)): print('-',cid,x); tot+=1
        for x in sorted(set(ns)-set(bs)): print('+',cid,x); tot+=1
    pb=b[cid].get('policyError'); pn=n[cid].get('policyError')
    if pb!=pn: print('policyError',cid,pb,pn)
print('TOTAL DIFF LINES:',tot)
