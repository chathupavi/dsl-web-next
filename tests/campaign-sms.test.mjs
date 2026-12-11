import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {approvedPhones,approvedPreview,canNotify,makeMessage,segmentEstimate,ledgerId,fingerprint,isSendable,usageFrom} from '../nodejs/promotion-sms/campaign-sms-core.mjs';
const require=createRequire(import.meta.url);
const register=require('../nodejs/promotion-sms/register.cjs');
const now=Date.now(), phone='+94771234567';
const p={title:'Loyalty',status:'active',visibility:'public',audience:'orders',orderCountMode:'submitted',threshold:1,days:0,frequency:'once',startsAt:now-10000,endsAt:now+1000000,reward:'credit',value:1000,maxUses:0,minBill:0,maxDiscount:0,redemptions:0};

const o={status:'Wait for Review',timestamp:now-1000,mobileNumberNormalized:phone};
test('approved list normalizes and deduplicates numbers',()=>{assert.deepEqual([...approvedPhones('0771234567, +94771234567')],[phone]);assert.throws(()=>approvedPhones('bad'));assert.throws(()=>approvedPhones(''));});
test('preview requires explicit operator approval and exact recipient',()=>{const j={audienceSource:'operator-approved-v2',permissionConfirmed:true,recipients:[phone]};assert(approvedPreview(j,phone));assert(!approvedPreview({...j,permissionConfirmed:false},phone));assert(!approvedPreview(j,'+94771234568'));});
test('Wait for Review qualifies only for submitted history',()=>{assert(canNotify(p,[o],phone,{},now));assert(!canNotify({...p,orderCountMode:'completed'},[o],phone,{},now));});
test('redeemed once customer excluded',()=>assert(!canNotify(p,[o],phone,{count:1},now)));
test('history gate respected',()=>assert(!canNotify(p,[o],phone,{},now,false)));
test('paused, scheduled, expired, capped and staff-only excluded',()=>{for(const patch of [{status:'paused'},{startsAt:now+1},{endsAt:now},{maxUses:1,redemptions:1},{visibility:'staff'}])assert(!isSendable({...p,...patch},now));});
test('credit is not advertised as free service',()=>{const s=makeMessage(p,'loyalty',new Map());assert.match(s,/Rs 1,000 bill credit/);assert(!s.includes('free'));assert(s.includes('once per customer'));});
test('service discount includes real service and restrictions',()=>{const s=makeMessage({...p,reward:'servicePercent',rewardServiceId:'a',value:25,minBill:1000,maxDiscount:500,requiredServiceId:'a',code:'VIP',maxUses:10},'standard',new Map([['a','Basic Cleaning']]));for(const t of ['25% off Basic Cleaning','min bill Rs 1,000','max discount Rs 500','requires Basic Cleaning','code VIP','limited redemptions'])assert(s.includes(t));});
test('missing service fails closed; no opt-out environment variable required',()=>{assert.throws(()=>makeMessage({...p,reward:'freeService',rewardServiceId:'missing'},'standard',new Map()));assert.match(makeMessage(p,'standard',new Map()),/Subject to eligibility and availability\.$/);});
test('GSM-7 and Unicode segment estimates',()=>{assert.equal(segmentEstimate('A'.repeat(160)).segments,1);assert.equal(segmentEstimate('A'.repeat(161)).segments,2);assert.equal(segmentEstimate('^'.repeat(81)).segments,2);assert.equal(segmentEstimate('අ'.repeat(71)).segments,2);});
test('ledger stable per campaign and mobile; rule changes change fingerprint',()=>{assert.equal(ledgerId('a',phone),ledgerId('a',phone));assert.notEqual(ledgerId('a',phone),ledgerId('b',phone));assert.notEqual(fingerprint(p),fingerprint({...p,value:500}));});
test('usage validation',()=>{assert.throws(()=>usageFrom({count:-1}));assert.equal(usageFrom({count:1,lastAt:now}).lastAt,now);});
function fixture({approved=true,error=null,campaign=p}={}){
  const records=new Map([['promotions/c',campaign],['promotions/c/smsPreviews/j',{audienceSource:'operator-approved-v2',permissionConfirmed:approved,expiresAt:now+900000,fingerprint:fingerprint(campaign),recipients:[phone],message:'test approved',template:'standard'}]]);
  const pathRef=path=>({path,collection:name=>pathRef(path+'/'+name),doc:id=>pathRef(path+'/'+id),get:async()=>snapshot(path),update:async patch=>records.set(path,{...records.get(path),...patch}),where:()=>({limit:()=>({query:true})})});
  const snapshot=path=>({exists:records.has(path),data:()=>records.get(path)});
  const db={collection:pathRef,runTransaction:async fn=>fn({get:async ref=>ref.query?{size:1,docs:[{id:'o',data:()=>o}]}:snapshot(ref.path),create:(ref,d)=>{assert(!records.has(ref.path));records.set(ref.path,d);}})};
  let handler, calls=0;
  register({app:{post:(path,fn)=>{handler=fn;}},db,admin:{firestore:{FieldValue:{serverTimestamp:()=>now}}},getAccessToken:async()=> 'token',newSmsTransactionId:()=>12345,sendSMS:async()=>{calls++;if(error)throw error;return {status:'success',data:{campaignId:7}};}});
  process.env.PROMOTION_SMS_ENABLED='true';process.env.PROMOTION_SMS_INTERNAL_SECRET='a'.repeat(40);process.env.PROMOTION_HISTORY_READY='true';
  return {records,calls:()=>calls,run:async(auth='Bearer '+'a'.repeat(40))=>{let code=200,data;const res={status(n){code=n;return this;},json(d){data=d;return this;}};await handler({get:()=>auth,body:{campaignId:'c',previewId:'j',index:0}},res);return {code,data};}};
}
test('internal endpoint rejects invalid credential',async()=>{const f=fixture();assert.equal((await f.run('wrong')).code,401);assert.equal(f.calls(),0);});
test('endpoint submits once and records duplicate result',async()=>{const f=fixture();assert.equal((await f.run()).data.status,'accepted');assert.equal((await f.run()).data.status,'accepted');assert.equal(f.calls(),1);});
test('unapproved preview prevents submission',async()=>{const f=fixture({approved:false});assert.equal((await f.run()).data.status,'blocked');assert.equal(f.calls(),0);});
test('unknown outcome remains locked and is never automatically retried',async()=>{const f=fixture({error:Object.assign(Error('timeout'),{outcome:'unknown'})});assert.equal((await f.run()).data.status,'unknown');assert.equal((await f.run()).data.status,'unknown');assert.equal(f.calls(),1);});
