import { active, eligible, discount, effectiveBase, money, phoneKey, millis } from './engine.mjs';

export class SettlementError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}
const fail = (message, status) => { throw new SettlementError(message, status); };
export function checkEmployee(token, employee, action) {
  if (!token?.uid) fail('Authentication required', 401);
  if (!employee || employee.active === false || employee.isActive === false || employee.disabled === true)
    fail('Active employee profile required', 403);
  const flag = action === 'reviewQuote' || action === 'saveReviewedQuote' ? 'isOrderReviewConfirmed' : 'isDeliveryConfirmed';
  if (employee[flag] !== true) fail('Employee permission required', 403);
}
export function requestId(order) {
  const r = order.promotionRequested;
  if (!r || typeof r !== 'object' || r.status !== 'pending' || typeof r.id !== 'string' || !/^[-\w]{1,128}$/.test(r.id))
    fail('No valid saved promotion request. Review this order first.');
  return r.id;
}
export function quoteRequested({order, campaign, campaignId, history, usage, code = '', now = Date.now(), historyReady}) {
  if (order.promotionApplied != null || order.pricePayableTotal != null || (order.promotionDiscountAmount != null && money(order.promotionDiscountAmount) !== 0)) fail('Order already has settlement data; review its recorded bill.');
  if (!['Pending', 'Ongoing', 'Wait for Review', 'Completed'].includes(order.status)) fail('Order is not open for promotion review');
  const id = requestId(order);
  if (id !== campaignId || !campaign || !active(campaign, now)) fail('Selected promotion is no longer available');
  const phone = phoneKey(order.mobileNumber);
  if (!phone || phone !== order.mobileNumberNormalized) fail('Customer mobile number needs verification');
  if (!['all','targeted'].includes(campaign.audience) && !historyReady) fail('Historical eligibility is not enabled', 503);
  if (!eligible(campaign, history, phone, now, usage)) fail('Customer no longer qualifies for this promotion');
  const base = money(effectiveBase(order));
  if (!Number.isSafeInteger(base) || base < 0) fail('Invalid stored order total');
  const cut = discount(campaign, order, code);
  if (!Number.isSafeInteger(cut) || cut <= 0 || cut > base) fail('Promotion is not applicable to the current services, bill or code');
  return { id, title: String(campaign.title ?? 'Promotion'), base: base/100, discount: cut/100, payable: (base-cut)/100 };
}
export function verifyConfirmation(body, quote, revision) {
  if (body.orderRevision !== revision || body.promotionId !== quote.id ||
      typeof body.expectedPayable !== 'number' || money(body.expectedPayable) !== money(quote.payable) ||
      typeof body.expectedDiscount !== 'number' || money(body.expectedDiscount) !== money(quote.discount))
    fail('Bill or promotion changed. Refresh the quote and confirm again.');
}
export function usageFrom(data) {
  const count = data?.count ?? 0;
  if (!Number.isSafeInteger(count) || count < 0) fail('Invalid promotion usage record');
  const lastAt = data?.lastAt == null ? 0 : millis(data.lastAt);
  if (!Number.isFinite(lastAt) || lastAt < 0) fail('Invalid promotion usage date');
  return {count, lastAt, lastOrderId: data?.lastOrderId ?? null};
}

// Review records are keyed by service name in the existing Flutter workflow.
export function verifyServiceReview(order, review) {
  const services = order.servicesRequested;
  if (!Array.isArray(services) || !services.length) fail('No services available for review');
  const names = new Set();
  for (const service of services) {
    const name = service?.name;
    if (typeof name !== 'string' || !name.trim() || names.has(name)) fail('Service names require manual review');
    names.add(name);
    const record = review?.services?.[name];
    if (String(service.status ?? '').toLowerCase() !== 'done' || record?.reviewed !== true || record?.status !== 'Done')
      fail('All services must be completed and reviewed before confirmation');
  }
}
