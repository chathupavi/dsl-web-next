import test from 'node:test';
import assert from 'node:assert/strict';
import { deletionReason, creationMillis, DELETE_WINDOW_MS } from '../src/lib/promotions/campaign-deletion.mjs';
const now=1_800_000_000_000;
test('24-hour window is strict, based on creation time not update time',()=>{assert.equal(deletionReason({createdAt:now-DELETE_WINDOW_MS+1},now),null);assert(deletionReason({createdAt:now-DELETE_WINDOW_MS,updatedAt:now},now));});
test('serialized Firestore timestamp supported',()=>{assert.equal(creationMillis({_seconds:now/1000,_nanoseconds:0}),now);assert.equal(deletionReason({createdAt:{toMillis:()=>now}},now),null);});
test('redeemed, missing, future or deleted campaigns rejected',()=>{for(const p of [{createdAt:now,redemptions:1},{createdAt:now+1},{},{createdAt:now,status:'deleted'},null])assert(deletionReason(p,now));});
