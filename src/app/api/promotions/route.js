import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { hasPromotionAccess } from '@/lib/promotions/staff-auth';
import { getAdminSession } from '@/lib/admin-session';
import { active, eligible, discount, effectiveBase, money, phoneKey, millis } from '@/lib/promotions/engine.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(d,s=200)=>NextResponse.json(d,{status:s,headers:{'Cache-Control':'no-store'}});
const campaigns=()=>adminDb.collection('promotions');
const publicData=(id,p)=>({id,title:p.title,description:p.description,startsAt:p.startsAt,endsAt:p.endsAt,reward:p.reward,value:p.value,minBill:p.minBill,maxDiscount:p.maxDiscount,requiresCode:Boolean(p.code)});
async function identity(request) {
  const authorization = request.headers.get('authorization');
  if (authorization !== null) {
    const token = authorization.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return null;
    let user;
    try { user = await adminAuth.verifyIdToken(token, true); }
    catch { return null; }

    // Existing settlement privilege remains separate from preview access.
    const canApply = user.admin === true || user.promotionStaff === true;
    const staff = canApply || await hasPromotionAccess(user);
    return { staff, canApply, phone: phoneKey(user.phone_number), actor: user.uid };
  }
  const session = await getAdminSession();
  return session ? { staff: true, canApply: true, actor: session.email || session.name || 'Admin' } : null;
}
async function live(reader){const q=campaigns().where('status','==','active').limit(101);const s=await reader(q);if(s.size>100)throw Error('Too many active campaigns; archive expired campaigns');return s.docs.filter(d=>active(d.data()));}
async function history(reader,phone,excludedId){const s=await reader(adminDb.collection('orders').where('mobileNumberNormalized','==',phone).limit(1001));if(s.size>1000)throw Error('Customer history exceeds the supported limit');return s.docs.filter(d=>d.id!==excludedId).map(d=>({...d.data(),__orderId:d.id}));}
function usageRef(id,phone){return campaigns().doc(id).collection('customers').doc(phone);}
const usageData=s=>({count:s.data()?.count??0,lastAt:millis(s.data()?.lastAt)||0,lastOrderId:s.data()?.lastOrderId??null});
const needsHistory=p=>!['all','targeted'].includes(p.audience);
export async function GET(){try{const docs=await live(q=>q.get());return reply({campaigns:docs.filter(d=>d.data().visibility==='public').map(d=>publicData(d.id,d.data()))});}catch(e){console.error(e);return reply({error:'Unable to load offers'},503);}}
export async function POST(request){
  let user;
  try { user=await identity(request); }
  catch (error) { console.error('[Promotion authorization]',error?.message); return reply({error:'Unable to verify employee permissions'},503); }
  if(!user)return reply({error:'Unauthorized'},401);
  try{
    const b=await request.json();
    if (!b || typeof b !== 'object' || Array.isArray(b)) return reply({error:'Invalid request body'},400);
    if(b.action==='myOffers'){
      if(!user.phone)return reply({error:'Verified mobile number required'},403);
      if(process.env.PROMOTION_HISTORY_READY!=='true')return reply({error:'Historical eligibility not enabled'},503);
      const docs=(await live(q=>q.get())).filter(d=>d.data().visibility!=='staff');
      const orders=docs.some(d=>needsHistory(d.data()))?await history(q=>q.get(),user.phone):[];
      const result=[];for(const d of docs){const p=d.data(),u=await usageRef(d.id,user.phone).get();if(eligible(p,orders,user.phone,Date.now(),usageData(u)))result.push(publicData(d.id,p));}
      return reply({campaigns:result});
    }
    if(!user.staff)return reply({error:'Staff access required'},403);
    if(b.action==='apply')return reply({error:'Standalone redemption disabled; use the reviewed delivery settlement workflow'},410);
    if(!['quote','apply'].includes(b.action))return reply({error:'Unknown action'},400);
    if(typeof b.orderId!=='string'||!/^[-\w]+$/.test(b.orderId))return reply({error:'Invalid order ID'},400);
    if(b.action==='apply'&&!user.canApply)return reply({error:'Settlement permission required'},403);
    if(b.action==='apply'&&process.env.PROMOTION_SETTLEMENT_READY!=='true')return reply({error:'Settlement integration is not enabled'},503);
    const ref=adminDb.collection('orders').doc(b.orderId);
    const evaluate=async(reader,tx)=>{
      const now=Date.now(),snap=await reader(ref);if(!snap.exists)throw Error('Order not found');const order=snap.data();
      if(order.promotionApplied){if(b.action==='apply'&&b.promotionId!==order.promotionApplied.id)throw Error('Order already has a different settled promotion');return {settled:true,promotion:order.promotionApplied,payable:order.pricePayableTotal};}
      if(!['Pending','Ongoing'].includes(order.status))throw Error('Order is not open for pricing');
      const phone=phoneKey(order.mobileNumber);if(!phone||order.mobileNumberNormalized!==phone)throw Error('Normalize customer mobile number before quoting');
      const base=money(effectiveBase(order));if(!Number.isSafeInteger(base)||base<0)throw Error('Invalid stored order total');
      let docs=await live(reader);
      if(b.action==='apply'){if(typeof b.promotionId!=='string')throw Error('Select a promotion');docs=docs.filter(d=>d.id===b.promotionId);if(!docs.length)throw Error('Campaign is no longer available');}
      const historical=docs.some(d=>needsHistory(d.data()));if(historical&&process.env.PROMOTION_HISTORY_READY!=='true')throw Error('Historical eligibility not enabled');
      const orders=historical?await history(reader,phone,ref.id):[];
      const results=[];
      for(const d of docs){const p=d.data(),uRef=usageRef(d.id,phone),uSnap=await reader(uRef);if(!eligible(p,orders,phone,now,usageData(uSnap)))continue;const cut=discount(p,order,b.code??'');if(cut>0)results.push({id:d.id,title:p.title,discount:cut/100,payable:(base-cut)/100,base:base/100,_ref:d.ref,_uRef:uRef,_p:p});}
      results.sort((a,b)=>b.discount-a.discount||a.id.localeCompare(b.id));
      if(!tx)return {settled:false,base:base/100,offers:results.map(({_ref,_uRef,_p,...r})=>r)};
      if(!results.length)throw Error('Order no longer qualifies for this promotion');
      const {_ref,_uRef,_p,...r}=results[0];
      if(money(b.expectedPayable)!==money(r.payable))throw Error('Bill changed. Refresh the quote before applying.');
      // All reads above; atomic redemption, per-customer usage, campaign cap and order snapshot.
      const redeemedAt=FieldValue.serverTimestamp();
      tx.create(adminDb.collection('promotionRedemptions').doc(ref.id),{...r,orderId:ref.id,mobileNumberNormalized:phone,appliedBy:user.actor,redeemedAt});
      tx.set(_uRef,{count:FieldValue.increment(1),lastAt:redeemedAt,lastOrderId:ref.id},{merge:true});
      tx.update(_ref,{redemptions:FieldValue.increment(1)});
      tx.update(ref,{promotionApplied:{...r,appliedBy:user.actor},promotionDiscountAmount:r.discount,pricePayableTotal:r.payable,promotionAppliedAt:redeemedAt});
      return {settled:true,promotion:r,payable:r.payable};
    };
    const result=b.action==='apply'?await adminDb.runTransaction(tx=>evaluate(q=>tx.get(q),tx)):await evaluate(q=>q.get(),null);
    return reply(result);
  }catch(e){console.error(e);return reply({error:user.staff?e.message:'Unable to check offers'},400);}
}
