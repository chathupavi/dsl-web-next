import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { phoneKey, money } from '@/lib/promotions/engine.mjs';
import { SettlementError, checkEmployee, requestId, quoteRequested, verifyConfirmation, usageFrom, verifyServiceReview } from '@/lib/promotions/settlement-core.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const reply = (data, status = 200) => NextResponse.json(data, {status, headers: {'Cache-Control':'no-store, private'}});
const fail = (message, status = 409) => { throw new SettlementError(message, status); };
const actions = ['reviewQuote','saveReviewedQuote','deliveryQuote','confirmDelivery'];
const version = s => `${s.updateTime.seconds}:${s.updateTime.nanoseconds}`;

export async function POST(request) {
  const bearer = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!bearer) return reply({error:'Authentication required'},401);
  let token;
  try { token = await adminAuth.verifyIdToken(bearer, true); }
  catch { return reply({error:'Invalid or expired employee session'},401); }
  let b;
  try { b = await request.json(); }
  catch { return reply({error:'Invalid request body'},400); }
  if (!b || !actions.includes(b.action) || typeof b.orderId !== 'string' || !/^[-\w]{1,128}$/.test(b.orderId) || (b.code != null && (typeof b.code !== 'string' || b.code.length > 40)))
    return reply({error:'Invalid request'},400);
  // Keep all production financial writes disabled until actual dialog schema,
  // security rules, all Admin SDK writers, accounting and migration are verified.
  const write = ['saveReviewedQuote','confirmDelivery'].includes(b.action);
  if (write && (process.env.PROMOTION_SETTLEMENT_READY !== 'true' || process.env.PROMOTION_DELIVERY_SCHEMA_VERIFIED !== 'true'))
    return reply({error:'Promotion settlement integration is not enabled'},503);

  const ref = adminDb.collection('orders').doc(b.orderId);
  try {
    const result = await adminDb.runTransaction(async tx => {
      const employee = await tx.get(adminDb.collection('users').doc(token.uid));
      checkEmployee(token, employee.data(), b.action);
      const snap = await tx.get(ref);
      if (!snap.exists) fail('Order not found',404);
      const order = snap.data();
      const ledger = adminDb.collection('promotionRedemptions').doc(ref.id);
      const existing = await tx.get(ledger);
      // Idempotent retry after a lost successful response. No additional usage.
      if (b.action === 'confirmDelivery' && order.status === 'Delivered' && order.promotionApplied && existing.exists) {
        const p = order.promotionApplied, l = existing.data();
        if (p.id !== b.promotionId || l.id !== p.id || l.orderId !== ref.id ||
            money(l.payable) !== money(order.pricePayableTotal) || money(p.payable) !== money(order.pricePayableTotal) ||
            money(l.discount) !== money(p.discount) || money(p.discount) !== money(order.promotionDiscountAmount) ||
            money(p.payable) + money(p.discount) !== money(p.base)) fail('Existing settlement requires administrator review');
        return {settled:true, alreadySettled:true, promotion:{id:p.id,title:p.title,base:p.base,discount:p.discount,payable:p.payable},payable:order.pricePayableTotal};
      }
      if (existing.exists) fail('Existing redemption requires administrator review');
      if (['deliveryQuote','confirmDelivery'].includes(b.action) && order.status !== 'Completed') fail('Complete the service review before delivery');
      const id = requestId(order);
      if (b.action !== 'reviewQuote') {
        const review = await tx.get(adminDb.collection('servicesReview').doc(ref.id));
        verifyServiceReview(order, review.data());
      }
      const phone = phoneKey(order.mobileNumber);
      if (!phone || phone !== order.mobileNumberNormalized) fail('Customer mobile number needs verification');
      const campaignRef = adminDb.collection('promotions').doc(id);
      const usageRef = campaignRef.collection('customers').doc(phone);
      const campaignSnap = await tx.get(campaignRef);
      const campaign = campaignSnap.data();
      if (!campaign) fail('Selected campaign no longer exists');
      const usageSnap = await tx.get(usageRef);
      const historical = !['all','targeted'].includes(campaign.audience);
      const historyReady = process.env.PROMOTION_HISTORY_READY === 'true';
      if (historical && !historyReady) fail('Historical eligibility is not enabled',503);
      let history = [];
      if (historical) {
        const h = await tx.get(adminDb.collection('orders').where('mobileNumberNormalized','==',phone).limit(1001));
        if (h.size > 1000) fail('Customer history requires manual review');
        history = h.docs.filter(d=>d.id!==ref.id).map(d=>({...d.data(),__orderId:d.id}));
      }
      const q = quoteRequested({order,campaign,campaignId:id,history,usage:usageFrom(usageSnap.data()),code:b.code ?? '',historyReady});
      const orderRevision = version(snap);
      if (!write) return {settled:false, promotion:q, orderRevision};
      verifyConfirmation(b,q,orderRevision);
      const at = FieldValue.serverTimestamp();
      if (b.action === 'saveReviewedQuote') {
        // Complete review and update the estimate together. No redemption yet.
        const alreadyCompleted = order.status === 'Completed';
        tx.update(ref, {status:'Completed', ...(alreadyCompleted ? {} : {completedAt:at}), 'promotionRequested.title':q.title,'promotionRequested.estimatedBase':q.base,'promotionRequested.estimatedDiscount':q.discount,'promotionRequested.estimatedPayable':q.payable,'promotionRequested.reviewedAt':at});
        return {settled:false, reviewed:true, alreadyCompleted, promotion:q};
      }
      // PROPOSED delivery schema: status=Delivered, deliveredAt and deliveredBy.
      // Must be reconciled with actual ConfirmDeliveryDialog before activation.
      // No payment receipt, method, inventory or SMS behavior is assumed here.
      tx.create(ledger,{...q,orderId:ref.id,mobileNumberNormalized:phone,appliedBy:token.uid,redeemedAt:at});
      tx.set(usageRef,{count:FieldValue.increment(1),lastAt:at,lastOrderId:ref.id},{merge:true});
      tx.update(campaignRef,{redemptions:FieldValue.increment(1)});
      tx.update(ref,{status:'Delivered',deliveredAt:at,deliveredBy:token.uid,promotionApplied:{...q,appliedBy:token.uid},promotionDiscountAmount:q.discount,pricePayableTotal:q.payable,promotionAppliedAt:at,'promotionRequested.status':'redeemed'});
      return {settled:true,promotion:q,payable:q.payable};
    });
    return reply(result);
  } catch(e) {
    if (e instanceof SettlementError) return reply({error:e.message},e.status);
    console.error('[Promotion settlement]',e?.code ?? 'unexpected');
    return reply({error:'Unable to verify promotion settlement. Retry or contact the administrator.'},503);
  }
}
