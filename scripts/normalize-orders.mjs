// Run from your existing Next.js project with Firebase Admin SDK and ADC configured.
// Default dry run. Writes only with --write. Repeat after securing all new order writers.
import {initializeApp,applicationDefault} from 'firebase-admin/app';
import {getFirestore,FieldPath} from 'firebase-admin/firestore';
import {phoneKey} from '../src/lib/promotions/engine.mjs';
if(!process.env.GOOGLE_CLOUD_PROJECT)throw Error('Set GOOGLE_CLOUD_PROJECT explicitly');
initializeApp({credential:applicationDefault(),projectId:process.env.GOOGLE_CLOUD_PROJECT});
const db=getFirestore(),write=process.argv.includes('--write');let cursor,total=0,changed=0,invalid=0;
while(true){let q=db.collection('orders').orderBy(FieldPath.documentId()).limit(300);if(cursor)q=q.startAfter(cursor);const s=await q.get();if(s.empty)break;const batch=db.batch();let n=0;for(const d of s.docs){total++;const p=phoneKey(d.data().mobileNumber);if(!p){invalid++;continue;}if(d.data().mobileNumberNormalized!==p){changed++;n++;if(write)batch.update(d.ref,{mobileNumberNormalized:p});}}if(write&&n)await batch.commit();cursor=s.docs.at(-1);}
console.log({project:process.env.GOOGLE_CLOUD_PROJECT,write,total,changed,invalid});
