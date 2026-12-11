import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { getAdminSession } from '@/lib/admin-session';
import { getServiceCategories } from '@/lib/admin-data';
import { LIMIT,TTL,approvedPhones,isSendable,fingerprint,phoneKey } from '@/lib/promotions/campaign-sms-core.mjs';
import { validScope, isCustom, broader, previewKind } from '@/lib/promotions/campaign-sms-scope.mjs';
import { deletionReason, hasCommitments } from '@/lib/promotions/campaign-deletion.mjs';
import { finalMessage } from '@/lib/promotions/campaign-sms-editor.mjs';
import { testablePreview, acceptedTest } from '@/lib/promotions/campaign-sms-proof.mjs';
import { validate } from '@/lib/promotions/engine.mjs';
import { creativeTemplates, creativeMessage } from '@/lib/promotions/campaign-sms-creative.mjs';
import { buildAudience } from '@/lib/promotions/campaign-audience.mjs';
export const runtime='nodejs';
export const maxDuration=60;
const reply=(d,status=200)=>NextResponse.json(d,{status,headers:{'Cache-Control':'no-store'}});
const validId=s=>typeof s==='string'&&/^[-\w]{1,100}$/.test(s);
const who=s=>String(s.uid??s.email??s.name??'');
const mask=p=>p.slice(0,3)+'*****'+p.slice(-4);
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
async function bounded(ref,max,label){const s=await ref.limit(max+1).get();if(s.size>max)throw fail(`${label} exceeds safe scan limit; use paginated worker before sending.`,409);return s.docs;}
function config(){
  const secret=process.env.PROMOTION_SMS_INTERNAL_SECRET;
  if(process.env.PROMOTION_SMS_ENABLED!=='true'||!secret||secret.length<32)throw fail('Campaign SMS is not configured/enabled.',503);
  return {secret};
}
async function loadAudience(campaignId,approved=null,scope='eligible',custom=[]){
  if(!validScope(scope))throw fail('Invalid SMS audience scope');
  const ref=adminDb.collection('promotions').doc(campaignId);
  const p=(await ref.get()).data(),now=Date.now();
  if(!isSendable(p,now))throw fail('Only active, non-staff campaigns can send SMS.',409);
  const ready=process.env.PROMOTION_HISTORY_READY==='true';
  if(!ready&&!['all','targeted'].includes(p.audience))throw fail('Historical eligibility is not enabled.',409);
  const [orders,usage,attempts]=await Promise.all([
    bounded(adminDb.collection('orders'),10000,'Order history'),
    bounded(ref.collection('customers'),5000,'Redemption history'),
    bounded(ref.collection('smsAttempts'),5000,'SMS ledger')
  ]);
  return {ref,p,now,...buildAudience({campaign:p,campaignId,orders,usage,attempts,approved,now,historyReady:ready,scope,custom})};
}
async function audience(b){
  const {rows,knownCustomers,eligibleCount,notInHistory,ineligible,alreadyAttempted,historyMismatch}=await loadAudience(b.campaignId,null,b.scope??'eligible');
  if(rows.length>5000)throw fail('Eligible audience exceeds 5,000 customers; narrow campaign targeting before sending.',409);
  return {rows,knownCustomers,eligibleCount,notInHistory,ineligible,alreadyAttempted,historyMismatch};
}
async function serviceNames(){
  const cats=await getServiceCategories(),names=new Map();
  for(const cat of cats.filter(c=>c.name!=='Order Type'))for(const s of cat.services??[]){if(s.id)names.set(s.id,names.has(s.id)?null:s.name||null);}
  return names;
}
async function copyOptions(p,draft=false){
  try{return creativeTemplates(p,await serviceNames(),{draft});}catch(e){throw fail(e.message);}
}
async function preview(b,owner){
  if(b.permissionConfirmed!==true)throw fail('Confirm that the selected recipients are approved for marketing.');
  const scope=b.scope??'eligible';if(!validScope(scope))throw fail('Invalid SMS audience scope');
  if(broader(scope)&&b.widerAudienceConfirmed!==true)throw fail('Confirm that receiving this SMS does not grant reward eligibility.');
  let approved,custom=[];try{
    approved=typeof b.approvedMobiles==='string'&&b.approvedMobiles.trim()?approvedPhones(b.approvedMobiles):new Set();
    if(isCustom(scope)){custom=[...approvedPhones(b.customMobiles)];for(const phone of custom)approved.add(phone);}
    if(!approved.size||approved.size>5000)throw Error('Select 1 to 5,000 unique approved numbers.');
  }catch(e){throw fail(e.message);}
  const {ref,p,now,rows,eligibleCount,notInHistory,ineligible,alreadyAttempted,historyMismatch}=await loadAudience(b.campaignId,approved,scope,custom);
  let message,estimate,templateId;
  try{
    if(b.messageMode==='manual'||b.messageMode==='edited'){
      ({message,estimate}=finalMessage(b.message,scope));
      templateId=b.messageMode;
    }else{
      const option=creativeMessage(p,b.template,await serviceNames());
      ({message,estimate}=finalMessage(option.message,scope));
      templateId=b.template;
    }
  }catch(e){throw fail(e.message);}
  const recipients=rows.slice(0,LIMIT).map(r=>r.mobile);
  const customRecipients=recipients.filter(phone=>custom.includes(phone));
  if(!recipients.length)return {previewId:null,message,estimate,eligibleCount,recipients:[],notInHistory,ineligible,alreadyAttempted,historyMismatch};
  const job=ref.collection('smsPreviews').doc();
  await job.create({owner,audienceSource:'operator-approved-v2',permissionConfirmed:true,audienceScope:scope,customRecipients,template:templateId,message,recipients,fingerprint:fingerprint(p),expiresAt:now+TTL,createdAt:FieldValue.serverTimestamp()});
  return {previewId:job.id,message,estimate,audienceScope:scope,eligibleCount,recipients:recipients.map((phone,index)=>({index,mobile:mask(phone)})),expiresAt:now+TTL,notInHistory,ineligible,alreadyAttempted,historyMismatch};
}
export async function POST(request){
  const session=await getAdminSession();if(!session||!who(session))return reply({error:'Unauthorized'},401);
  // Cookie-authenticated administrative writes must be same-origin.
  const origin=process.env.PROMOTION_SMS_ADMIN_ORIGIN||new URL(request.url).origin;
  if(request.headers.get('origin')!==origin)return reply({error:'Invalid request origin'},403);
  try{
    const b=await request.json();
    // Draft previews are read-only, including when sending is disabled.
    if(b.action==='draftCopy'){
      let p;try{p=validate(b.promotion??{});}catch(e){throw fail(e.message);}
      return reply(await copyOptions(p,true));
    }
    if(!validId(b.campaignId))throw fail('Invalid campaign');
    const ref=adminDb.collection('promotions').doc(b.campaignId), owner=who(session);
    if(b.action==='deleteCampaign'||b.action==='archiveCampaign'){
      if(b.confirmDelete!==true)throw fail('Confirm deletion.');
      await adminDb.runTransaction(async tx=>{
        const snap=await tx.get(ref),p=snap.data(),now=Date.now();
        const reason=deletionReason(p,now);if(reason)throw fail(reason,409);
        // Refuse to cancel an offer already promised to a customer, or with any customer send attempt.
        const [usage,attempts,requests]=await Promise.all([
          tx.get(ref.collection('customers').limit(1)),tx.get(ref.collection('smsAttempts').limit(1)),
          tx.get(adminDb.collection('orders').where('promotionRequested.id','==',b.campaignId).limit(1))
        ]);
        const commitments=hasCommitments(p,{usage:!usage.empty,attempts:!attempts.empty,requests:!requests.empty});
        if(b.action==='archiveCampaign'){
          tx.update(ref,{smsArchivedAt:FieldValue.serverTimestamp(),smsArchivedBy:owner,updatedAt:FieldValue.serverTimestamp(),updatedBy:owner});
          return;
        }
        if(commitments)throw Object.assign(fail('This campaign has customer activity. Archive it to remove it from the main registry while keeping rewards and history.',409),{code:'ARCHIVE_REQUIRED'});
        tx.update(ref,{status:'deleted',deletedAt:FieldValue.serverTimestamp(),deletedBy:owner,deletedOriginalEndsAt:p.endsAt,endsAt:Math.min(Number(p.endsAt)||now,now),updatedAt:FieldValue.serverTimestamp(),updatedBy:owner});
      });
      return reply({ok:true,archived:b.action==='archiveCampaign'});
    }
    if(b.action==='status'){
      const docs=await bounded(ref.collection('smsAttempts'),5000,'SMS ledger');
      const counts={accepted:0,failed:0,unknown:0,sending:0};
      for(const d of docs){const s=d.data().status;if(s in counts)counts[s]++;}
      return reply({counts});
    }
    if(b.action==='copy'){
      const p=(await ref.get()).data();if(!p)throw fail('Campaign not found.',404);
      return reply({...await copyOptions(p),sendable:isSendable(p),sendingEnabled:process.env.PROMOTION_SMS_ENABLED==='true'&&String(process.env.PROMOTION_SMS_INTERNAL_SECRET??'').length>=32});
    }
    const {secret}=config();
    if(b.action==='audience')return reply(await audience(b));
    if(b.action==='preview')return reply(await preview(b,owner));
    if(['testSend','testStatus'].includes(b.action)){
      if(!validId(b.previewId)||!validId(b.testId))throw fail('Invalid test request');
      const jobRef=ref.collection('smsPreviews').doc(b.previewId);
      const job=(await jobRef.get()).data();
      if(!job||job.owner!==owner)throw fail('Preview not authorized.',403);
      if(b.action==='testStatus'){
        const t=(await jobRef.collection('smsTests').doc(b.testId).get()).data();
        return reply({status:t?.status??'not_found',id:t?.transactionId??null,verified:acceptedTest(job,t)});
      }
      const p=(await ref.get()).data(),phone=phoneKey(b.phone);
      if(!phone||b.testPermission!==true)throw fail('Enter your approved test mobile number and confirm the test send.');
      if(!testablePreview(p,job))throw fail('Campaign or preview changed or expired. Generate a new preview.',409);
      return await dispatch(secret,{action:'test',campaignId:b.campaignId,previewId:b.previewId,testId:b.testId,phone});
    }
    if(b.action!=='send'||b.testReceived!==true||!validId(b.testId)||b.permissionConfirmed!==true||!validId(b.previewId)||!Number.isInteger(b.index)||b.index<0||b.index>=LIMIT)throw fail('Invalid SMS action');
    const job=(await ref.collection('smsPreviews').doc(b.previewId).get()).data();
    if(!job||job.owner!==owner||job.expiresAt<=Date.now()||!previewKind(job,job.recipients?.[b.index]))throw fail('Preview expired or not authorized; regenerate it.',409);
    const test=(await ref.collection('smsPreviews').doc(b.previewId).collection('smsTests').doc(b.testId).get()).data();
    if(!acceptedTest(job,test))throw fail('Send a test of this exact preview and confirm receipt first.',409);
    return await dispatch(secret,{campaignId:b.campaignId,previewId:b.previewId,index:b.index,testId:b.testId,testReceived:true});
  }catch(e){console.error('[Campaign SMS]',e.status??500);return reply({error:e.status?e.message:'Campaign SMS request failed. Check server logs.',...(e.code==='ARCHIVE_REQUIRED'?{code:e.code}:{})},e.status??500);}
}

async function dispatch(secret,body){
  // Fixed internal endpoint; no browser-supplied SMS body or customer dispatch number.
  let r;try{r=await fetch('https://shoelaundry-backend-531378737192.us-central1.run.app/api/sms/campaign',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${secret}`},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(45000)});}catch{return reply({status:'unknown',error:'SMS response unconfirmed; check the attempt before continuing.'},502);}
  let d;try{d=await r.json();}catch{return reply({status:'unknown',error:'Unexpected SMS backend response.'},502);}
  return reply({status:d.status??(r.status===503&&d.error==='Campaign SMS disabled'?'blocked':r.status===401&&d.error==='Unauthorized'?'blocked':'unknown'),id:d.id??null,error:d.error??null},r.ok?200:r.status);
}
