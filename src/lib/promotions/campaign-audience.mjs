import { phoneKey, canNotify, usageFrom, ledgerId } from './campaign-sms-core.mjs';
import { audienceKind, validScope } from './campaign-sms-scope.mjs';
import { millis, isCompletedOrder, qualifyingOrders } from './engine.mjs';

// Read-only discovery; eligibility is not marketing permission.
export function buildAudience({campaign, campaignId, orders, usage, attempts, approved=null, now=Date.now(), historyReady, scope='eligible', custom=[]}) {
  if(!validScope(scope))throw Error('Invalid SMS audience scope');
  const histories=new Map(), bad=new Set();
  for(const d of orders){
    const o=d.data(), phone=phoneKey(o.mobileNumber), normalized=o.mobileNumberNormalized;
    if(!phone){if(phoneKey(normalized))bad.add(phoneKey(normalized));continue;}
    if(normalized!==phone){bad.add(phone);if(phoneKey(normalized))bad.add(phoneKey(normalized));continue;}
    const h=histories.get(phone)??[];h.push({...o,__orderId:d.id});histories.set(phone,h);
  }
  const used=new Map(usage.map(d=>[d.id,d.data()])), attempted=new Set(attempts.map(d=>d.id));
  const rows=[];let notInHistory=0,ineligible=0,alreadyAttempted=0,historyMismatch=0;
  for(const phone of approved??new Set([...histories.keys(),...bad])){
    const kind=audienceKind(scope,custom,phone);
    if(!kind)continue;
    if(bad.has(phone)){historyMismatch++;continue;}
    const history=histories.get(phone);
    if(!history&&kind!=='custom'){notInHistory++;continue;}
    if(attempted.has(ledgerId(campaignId,phone))){alreadyAttempted++;continue;}
    if(history&&history.length>1000){historyMismatch++;continue;}
    try{
      const h=history??[];
      const u=kind==='eligible'?usageFrom(used.get(phone)):{};
      if(kind==='eligible'&&!canNotify(campaign,h,phone,u,now,historyReady)){ineligible++;continue;}
      const latest=[...h].sort((a,b)=>(millis(b.timestamp)||0)-(millis(a.timestamp)||0));
      const name=latest.find(o=>typeof o.customerName==='string'&&o.customerName.trim())?.customerName.trim().slice(0,120)||(kind==='custom'?'Custom recipient':'Unnamed customer');
      rows.push({mobile:phone,name,completed:h.filter(isCompletedOrder).length,qualifying:kind==='eligible'?qualifyingOrders(campaign,h,now,u).length:null});
    }catch{historyMismatch++;}
  }
  rows.sort((a,b)=>a.mobile.localeCompare(b.mobile));
  return {rows,knownCustomers:new Set([...histories.keys(),...bad]).size,eligibleCount:rows.length,notInHistory,ineligible,alreadyAttempted,historyMismatch};
}
