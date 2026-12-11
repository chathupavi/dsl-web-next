export const DELETE_WINDOW_MS=24*60*60*1000;
export function creationMillis(v){
  if(typeof v?.toMillis==='function')return v.toMillis();
  if(typeof v==='number')return v;
  if(typeof v==='string')return Date.parse(v);
  const seconds=v?.seconds??v?._seconds;
  const nanos=v?.nanoseconds??v?._nanoseconds??0;
  return Number.isFinite(seconds)&&Number.isFinite(nanos)?seconds*1000+nanos/1e6:NaN;
}
export function deletionReason(p,now=Date.now()){
  if(!p||p.deletedAt||p.smsArchivedAt||p.status==='deleted')return 'Campaign not found or already deleted.';
  const created=creationMillis(p.createdAt);
  if(!Number.isFinite(created)||created>now||now-created>=DELETE_WINDOW_MS)return 'Campaign deletion is only available during the first 24 hours after creation.';
  return null;
}

export function hasCommitments(p,{usage=false,attempts=false,requests=false}={}){
  const count=p?.redemptions??0;
  return !Number.isSafeInteger(count)||count>0||usage||attempts||requests;
}
