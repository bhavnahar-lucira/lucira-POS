import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { sendServerEventToWebEngage } from '@/lib/analytics/webengageServer';
import { checkRateLimit } from '@/lib/security/rateLimit';
import EVENTS, { WEBENGAGE_EVENTS } from '@/lib/analytics/events';
import { toE164India } from '@/lib/analytics/phoneFormat';
import { resolveCustomerMobile, rememberCustomerMobile, redactResult, toPartyId } from '@/lib/analytics/customerMobileResolver';
import { staffWebEngageId } from '@/lib/analytics/staffIdentity';

// SECURITY (2026-10-19): this route trusted eventName/properties/userId
// verbatim from the client with no allowlist — any authenticated session
// (not just an anonymous attacker, since this does require real login) could
// inject an arbitrary event, under ANY customer's userId, with arbitrary
// properties. Worst case was spamming a real customer's WebEngage-driven
// journeys (emails/SMS), not a data breach, but worth closing cheaply: the
// app itself only EVER sends one of the fixed EVENTS.* values (see
// webengageBridge.js, the only caller) — a stray/forged eventName outside
// that set can only be someone bypassing the UI, so it's safe to reject.
const KNOWN_EVENT_NAMES = new Set([...Object.values(EVENTS), ...Object.values(WEBENGAGE_EVENTS)]);
const RATE_LIMIT = { limit: 120, windowMs: 60 * 1000 };
const MAX_BATCH = 25;
const USER_EVENTS = new Set([WEBENGAGE_EVENTS.LOGIN, WEBENGAGE_EVENTS.LOGOUT, WEBENGAGE_EVENTS.SIGNUP]);
const WEBSITE_EVENTS = new Set(Object.values(WEBENGAGE_EVENTS));
// The only events that may go without a customer: barcode scans, under the POS login.
const SCAN_EVENTS = new Set([EVENTS.BARCODE_SCANNED, EVENTS.BARCODE_SCAN_FAILED]);

// The real number found server-side goes where the event would have carried it had it not been masked.
function withRealMobile(eventName, properties, userId) {
  const out = { ...(properties ?? {}) };
  if (USER_EVENTS.has(eventName)) Object.assign(out, { cuid: userId, mobile: userId, phone: userId });
  else if (!WEBSITE_EVENTS.has(eventName)) out.customer_mobile = userId;
  return out;
}

// Store logins only ever see masked mobiles. For those the browser sends the customer's party id and the
// masked number it was shown, and the real number is looked up here (see customerMobileResolver.js).
async function resolveIdentity(session, event) {
  const userId = toE164India(event?.userId);
  if (userId) return { userId, resolved: false };
  const partyId = toPartyId(event?.customerId);
  if (!partyId) return { userId: null, resolved: false };
  const real = await resolveCustomerMobile(session, {
    partyId,
    mobileHint:   typeof event.mobileHint === 'string' ? event.mobileHint.slice(0, 20) : null,
    customerName: typeof event.customerName === 'string' ? event.customerName.slice(0, 120) : null,
  });
  return { userId: real, resolved: !!real };
}

export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return Response.json({ ok: false, error: 'not_authenticated' }, { status: 401 });
  }

  const limit = checkRateLimit(`webengage-event:${session.cookie}`, RATE_LIMIT);
  if (!limit.allowed) {
    return Response.json(
      { ok: false, error: 'too_many_requests' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }

  const events = Array.isArray(payload?.events) ? payload.events : [payload];
  if (!events.length || events.length > MAX_BATCH) {
    return Response.json({ ok: false, error: 'invalid_batch_size' }, { status: 400 });
  }

  const results = await Promise.all(events.map(async (event) => {
    const { eventName, properties } = event ?? {};
    if (!eventName) return { ok: false, reason: 'eventName_required' };
    if (!KNOWN_EVENT_NAMES.has(eventName)) return { ok: false, reason: 'unknown_event_name', eventName };
    // A scan with no customer attached: filed under the signed-in POS login (from the session, never the browser).
    if (SCAN_EVENTS.has(eventName) && !event?.userId && !event?.customerId) {
      const staffUserId = staffWebEngageId(session.username);
      if (!staffUserId) return { ok: false, reason: 'invalid_pos_login' };
      const result = await sendServerEventToWebEngage({ eventName, properties, staffUserId });
      return { ...redactResult(result), resolved: false };
    }
    const { userId, resolved } = await resolveIdentity(session, event);
    if (!userId) return { ok: false, reason: event?.customerId ? 'customer_mobile_not_found' : 'invalid_user_id' };
    const result = await sendServerEventToWebEngage({
      userId, eventName, properties: resolved ? withRealMobile(eventName, properties, userId) : properties,
    });
    return { ...redactResult(result), resolved };
  }));

  // A real number the browser had for a customer is saved (once OrnaVerse confirms it) so later visits,
  // even ones where staff searched by name, still reach WebEngage.
  const toRemember = new Map();
  for (const event of events) {
    const partyId = toPartyId(event?.customerId);
    const userId = toE164India(event?.userId);
    if (partyId && userId) toRemember.set(`${partyId}|${userId}`, { partyId, mobile: userId });
  }
  await Promise.all([...toRemember.values()].map((p) => rememberCustomerMobile(session, p)));

  const anyOk = results.some((r) => r.ok);
  return Response.json({ ok: results.every((r) => r.ok), results }, { status: anyOk ? 200 : 502 });
}
