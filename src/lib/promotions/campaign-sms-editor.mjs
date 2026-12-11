const basic = new Set(Array.from('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'));
const ext = new Set(Array.from('^{}\\[~]|€\f'));
export function segmentEstimate(s){let n=0;for(const c of s){if(basic.has(c))n++;else if(ext.has(c))n+=2;else return {encoding:'Unicode',units:s.length,segments:s.length<=70?1:Math.ceil(s.length/67)};}return {encoding:'GSM-7',units:n,segments:n<=160?1:Math.ceil(n/153)};}

export const MAX_MESSAGE_LENGTH = 500;
export const WIDE_NOTICE = 'Check eligibility with Deluxe before redeeming.';
export function finalMessage(value, scope='eligible') {
  if (typeof value !== 'string') throw Error('Enter a message.');
  // Keep line breaks and exact content; normalize only CRLF and outer whitespace.
  const body=value.replace(/\r\n?/g,'\n').trim();
  if (!body) throw Error('Enter a message.');
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(body)) throw Error('Remove unsupported control characters.');
  const message=scope!=='eligible'&&!body.endsWith(WIDE_NOTICE)?body+'\n'+WIDE_NOTICE:body;
  if(message.length>MAX_MESSAGE_LENGTH)throw Error('Final SMS exceeds 500 characters, including the eligibility notice. Shorten your message.');
  return {message,estimate:segmentEstimate(message)};
}
