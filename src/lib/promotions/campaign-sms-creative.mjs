import { segmentEstimate } from './campaign-sms-core.mjs';
import { millis } from './engine.mjs';

export const styles = [
  {id:'standard',label:'Fresh & premium',description:'A polished, brand-led invitation.',hook:'Step out fresh!',cta:'Bring your shoes in.'},
  {id:'loyalty',label:'VIP appreciation',description:'Recognize the relationship, not just the discount.',hook:'Good care deserves a reward!',cta:'Enjoy it on your next eligible visit.'},
  {id:'welcome',label:'Warm welcome',description:'An inviting first experience.',hook:'Give your shoes a fresh start!',cta:'Visit us for your next clean.'},
  {id:'winback',label:'Reconnect',description:'A friendly reason to return.',hook:'Ready for a fresh comeback?',cta:'Come back for a refresh.'},
  {id:'value',label:'Offer first',description:'Lead with the actual reward in a concise message.',hook:'',cta:''},
  {id:'refresh',label:'Sneaker revival',description:'A lifestyle-inspired call to action.',hook:'Love that fresh-shoe feeling?',cta:'Treat your shoes to some care.'}
];
export function recommendedStyle(p){return ({orders:'loyalty',spend:'loyalty',serviceHistory:'loyalty',returning:'loyalty',new:'welcome',inactive:'winback'})[p.audience]||'standard';}
const cash=v=>`Rs ${Number(v).toLocaleString('en-LK',{maximumFractionDigits:2})}`;
const date=v=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Colombo',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(millis(v)));
const clean=s=>String(s).replace(/[\r\n\t]+/g,' ').trim();
export function campaignCopy(p,names){
  const service=id=>{const n=names.get(id);if(!n)throw Error('Promotion service is missing or ambiguous.');return clean(n);};
  const v=Number(p.value), cap=Number(p.maxDiscount)||0;
  if(p.reward!=='freeService'&&(!Number.isFinite(v)||v<=0))throw Error('Invalid reward amount.');
  if(['percent','servicePercent'].includes(p.reward)&&v>100)throw Error('Invalid reward percentage.');
  if(!Number.isFinite(millis(p.startsAt))||!Number.isFinite(millis(p.endsAt))||millis(p.endsAt)<=millis(p.startsAt))throw Error('Invalid campaign dates.');
  const amount=cash(cap>0?Math.min(v,cap):v);
  let offer;
  switch(p.reward){
    case 'credit':offer=`Up to ${amount} bill credit`;break;
    case 'fixed':offer=`Up to ${amount} off your bill`;break;
    case 'percent':offer=`${v}% off your bill`;break;
    case 'freeService':offer=cap>0?`Up to ${cash(cap)} off one ${service(p.rewardServiceId)}`:`One ${service(p.rewardServiceId)} free`;break;
    case 'servicePercent':offer=`${v}% off ${service(p.rewardServiceId)}`;break;
    case 'serviceFixed':offer=`Up to ${amount} off ${service(p.rewardServiceId)}`;break;
    default:throw Error('Unsupported reward type.');
  }
  const terms=[];
  if(Number(p.minBill)>0)terms.push(`Min bill ${cash(p.minBill)}`);
  if(cap>0)terms.push(`Max discount ${cash(cap)}`);
  if(p.requiredServiceId)terms.push(`Requires ${service(p.requiredServiceId)}`);
  if(p.code)terms.push(`Code ${clean(p.code)}`);
  if(p.frequency==='once')terms.push('Once per customer');
  if(p.frequency==='repeat')terms.push('Requalify after redemption');
  if(Number(p.maxUses)>0)terms.push('Limited redemptions');
  const expiry=`Until ${date(p.endsAt)} SL time`;
  // Draft and scheduled copy must not imply an offer is already active.
  const validity=`From ${date(p.startsAt)} to ${date(p.endsAt)} SL time`;
  return {offer,expiry,validity,terms};
}
export function creativeTemplates(p,names,{draft=false,now=Date.now()}={}){
  const info=campaignCopy(p,names);
  const timing=draft||millis(p.startsAt)>now?info.validity:info.expiry;
  const terms=[timing,...info.terms,'Eligibility & availability apply'].join('. ')+'.';
  const variants=styles.map(s=>{
    const hook=s.hook;
    const message=s.id==='value'?`${info.offer} at Deluxe Shoe Laundry. ${terms}`:`Deluxe Shoe Laundry: ${hook} ${info.offer}. ${s.cta} ${terms}`;
    // If long service names/terms prevent a style, keep it visible but unavailable.
    return {...s,message,estimate:segmentEstimate(message),available:message.length<=500};
  });
  return {offer:info.offer,validity:timing,terms:info.terms,recommended:recommendedStyle(p),templates:variants};
}
export function creativeMessage(p,id,names){
  const t=creativeTemplates(p,names).templates.find(x=>x.id===id);
  if(!t)throw Error('Invalid SMS template.');
  if(!t.available)throw Error('SMS exceeds 500 characters. Choose a shorter style or simplify campaign terms.');
  return t;
}
