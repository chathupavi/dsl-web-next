import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { getServiceCategories } from '@/lib/admin-data';
import { active, eligible, qualifyingOrders, discount, money, phoneKey, millis } from '@/lib/promotions/engine.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const reply = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const needsHistory = p => !['all', 'targeted'].includes(p.audience);
const summary = (id,p) => ({ id, title:p.title, description:p.description, reward:p.reward, value:p.value, audience:p.audience, orderCountMode:p.orderCountMode ?? 'completed', frequency:p.frequency, threshold:p.threshold, lookbackDays:p.days, startsAt:p.startsAt, endsAt:p.endsAt, requiresCode:Boolean(p.code), minBill:p.minBill, maxDiscount:p.maxDiscount });

async function authorized(request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return 401;
  try {
    const user = await adminAuth.verifyIdToken(token, true);
    return user.admin === true || user.promotionStaff === true ? 200 : 403;
  } catch { return 401; }
}

export async function POST(request) {
  const access = await authorized(request);
  if (access !== 200) return reply({ error: access === 401 ? 'Staff sign-in required' : 'Staff promotion permission required' }, access);
  let b;
  try { b = await request.json(); } catch { return reply({ error:'Invalid JSON' },400); }
  if (!['campaigns','customerEligibility','draftQuote'].includes(b?.action)) return reply({error:'Unknown staff promotion action'},400);
  const now=Date.now();
  try {
    const snap=await adminDb.collection('promotions').where('status','==','active').limit(101).get();
    if (snap.size>100) return reply({error:'Too many active campaigns; archive old campaigns'},503);
    const docs=snap.docs.filter(d=>active(d.data(),now));
    if(b.action==='campaigns') return reply({campaigns:docs.map(d=>summary(d.id,d.data()))});
    const phone=phoneKey(b.mobileNumber);
    if(!phone) return reply({error:'Invalid mobile number'},400);
    const historical=docs.some(d=>needsHistory(d.data()));
    if(historical&&process.env.PROMOTION_HISTORY_READY!=='true') return reply({error:'Historical eligibility not enabled; complete the order migration first'},503);
    let orders=[];
    if(historical){
      const h=await adminDb.collection('orders').where('mobileNumberNormalized','==',phone).limit(1001).get();
      if(h.size>1000)return reply({error:'Customer history exceeds supported limit'},503);
      orders=h.docs.map(d=>({...d.data(),__orderId:d.id}));
    }
    const usages=await Promise.all(docs.map(d=>d.ref.collection('customers').doc(phone).get()));
    const matches=docs.map((d,i)=>{
      const p=d.data(),u=usages[i].data()??{};
      const usage={count:u.count??0,lastAt:millis(u.lastAt)||0,lastOrderId:u.lastOrderId??null};
      const qualifies=eligible(p,orders,phone,now,usage);
      return {p,qualifies,data:{...summary(d.id,p),eligible:qualifies,alreadyRedeemed:p.frequency==='once'&&usage.count>0,
        ...(p.audience==='orders'?{qualifyingOrders:qualifyingOrders(p,orders,now,usage).length,requiredOrders:p.threshold}:{})}};
    });
    if(b.action==='customerEligibility')return reply({campaigns:matches.map(x=>x.data)});
    // Draft is explicitly an estimate. Never use client subtotal for a persisted price.
    const base=money(b.subtotal);
    if(!Number.isSafeInteger(base)||base<=0||base>1e9||!Array.isArray(b.serviceIds)||!b.serviceIds.length||b.serviceIds.length>100||b.serviceIds.some(x=>typeof x!=='string'||!x||x.length>200))return reply({error:'Invalid draft subtotal or services'},400);
    const ids=[...new Set(b.serviceIds)];
    const cats=await getServiceCategories();
    const servicesRequested=[];
    for(const id of ids){
      const found=cats.filter(c=>c.name!=='Order Type').flatMap(c=>c.services??[]).filter(s=>s.id===id);
      if(found.length!==1)return reply({error:'Selected service is missing or ambiguous; refresh catalogue'},409);
      const s=found[0],price=Number(s.price),pct=Number(s.discount??0);
      if(!Number.isFinite(price)||price<0||!Number.isFinite(pct)||pct<0||pct>100)return reply({error:'Invalid catalogue pricing'},409);
      servicesRequested.push({serviceId:id,price,priceAfterDiscount:Math.round(price*(1-pct/100)*100)/100});
    }
    const draft={priceFinalTotal:base/100,servicesRequested};
    const offers=matches.filter(x=>x.qualifies).map(x=>{
      const cut=discount(x.p,draft,b.code??'');
      return {...x.data,discount:cut/100,payable:(base-cut)/100,base:base/100};
    }).filter(x=>x.discount>0).sort((a,b)=>b.discount-a.discount||a.id.localeCompare(b.id));
    return reply({settled:false,estimateOnly:true,base:base/100,offers});
  }catch(error){console.error('[Staff promotions preview]',error?.message);return reply({error:'Unable to check promotions. Try again or contact your administrator.'},503);}
}
