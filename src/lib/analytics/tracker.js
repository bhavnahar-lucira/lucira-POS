import { sendToGA } from './gtag';
import { sendToWebEngageServer, upsertWebEngageUserServer } from './webengageBridge';
import { toE164India } from './phoneFormat';
import EVENTS from './events';

const SOURCE_PROPS = { utm_source: 'pos' };

// WebEngage gets website/GTM-named events via trackWebEngage; only these POS-named ones still go as POS_Event,
// tied to the attached customer's mobile (WebEngage cuid). A scan with no customer attached goes under the POS login.
// POS_Event already uses all 25 text and 25 number attribute slots WebEngage allows, so a NEW property name is
// silently dropped there: these events must only carry names that already have a column (see useBarcodeLookup).
const WEBENGAGE_POS_EVENTS = new Set([
  EVENTS.WALKIN_RECORDED,
  EVENTS.BARCODE_SCANNED,
  EVENTS.BARCODE_SCAN_FAILED,
]);
// Sent even with no customer attached: the server files them under the POS login (see api/analytics/webengage).
const SCAN_EVENTS = new Set([EVENTS.BARCODE_SCANNED, EVENTS.BARCODE_SCAN_FAILED]);
const sentOnce = new Set();
const GUEST_ID = 'guest';

function omitUndefined(obj) {
  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function omitNullish(obj) {
  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined && value !== null) result[key] = value;
  }
  return result;
}

const SESSION_KEY = 'lucira_session';
const EVENTS_KEY  = 'lucira_events';
const AGENT_KEY   = 'lucira_agent_events';
const MAX_EVENTS  = 500;
const eventCaches = new Map(); // key -> array

function getEventCache(key) {
  let cache = eventCaches.get(key);
  if (!cache) {
    cache = safeGet(key) ?? [];
    eventCaches.set(key, cache);
  }
  return cache;
}

function setEventCache(key, events) {
  eventCaches.set(key, events);
  safeSet(key, events);
}

// Who a WebEngage event is for. A real mobile goes as userId (with the party id, so the server can keep it
// for later visits). A masked one ("******9991", what store logins see) can't be a WebEngage id, so the
// server gets the party id plus the masked number and looks the real one up itself — the browser never has it.
function webengageIdentity(session) {
  if (!session?.customerId) return null;
  if (session.webengageUserId) return { userId: session.webengageUserId, customerId: session.customerId };
  if (!session.customerMobile) return null;
  return { customerId: session.customerId, mobileHint: String(session.customerMobile), customerName: session.customerName ?? undefined };
}

function safeGet(key) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function safeSet(key, value) {
  try { sessionStorage.setItem(key, JSON.stringify(value)); }
  catch {} // sessionStorage full — silently drop
}

function safeRemove(key) {
  try { sessionStorage.removeItem(key); }
  catch {} // matches safeGet/safeSet's own silent-fail convention
}

// Last 4 digits only. Never send the full number to GA.
function maskMobile(mobile) {
  if (!mobile) return null;
  const digits = String(mobile).replace(/\D/g, '');
  if (digits.length <= 4) return digits;
  return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
}

// Security audit finding (Low, 2026-10-05): `properties` here is whatever
// raw object the call site passed in — across this codebase that's
// sometimes a customer's name or mobile number, unmasked, unlike the
// GA-bound copy (always maskMobile()'d) a few lines below. This dev
// console trace has no business running in production at all, on a shared
// POS terminal a customer could glance at.
function logEvent(eventName, properties) {
  if (typeof window === 'undefined' || typeof console === 'undefined') return;
  if (process.env.NODE_ENV === 'production') return;
  console.log(
    `%c[POS Analytics] ${eventName}`,
    'color:#7c3aed;font-weight:600',
    properties,
  );
}

const tracker = {
  startSession({ customerId, customerName, customerMobile, agentUsername, storeId, storeName, storeCode }) {
    const webengageUserId = toE164India(customerMobile);

    const session = {
      sessionId:      `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      customerId,
      customerName,
      customerMobile,
      webengageUserId,
      agentUsername,
      storeId,
      storeName,
      storeCode,
      startedAt:      new Date().toISOString(),
      userAgent:      typeof navigator !== 'undefined' ? navigator.userAgent : '',
      screenSize:     typeof window !== 'undefined'
        ? `${window.innerWidth}x${window.innerHeight}`
        : '',
    };

    safeSet(SESSION_KEY, session);
    setEventCache(EVENTS_KEY, []);
    
    const identity = webengageIdentity(session);
    if (identity) {
      upsertWebEngageUserServer({ ...identity, customerName, customerMobile: webengageUserId ?? undefined });
    }

    this.track(EVENTS.SESSION_START, {
      customerId,
      customerMobileMasked: maskMobile(customerMobile),
      storeId,
      storeName,
    });
  },

  /**
   *
   * @param {object} webengageExtra 
   */
  track(eventName, properties = {}, webengageExtra = {}, { identityMobile } = {}) {
    if (typeof window === 'undefined') return;

    const session = this.getSession();
    const timestamp = new Date().toISOString();
    // Full customerName is kept in this local, on-device event log only —
    // it never reaches sendToGA() below.
    const event = {
      event:          eventName,
      timestamp,
      sessionId:      session?.sessionId ?? null,
      customerName:   session?.customerName ?? null,
      customerId:     session?.customerId ?? null,
      properties,
    };

    const events = getEventCache(EVENTS_KEY);
    if (events.length >= MAX_EVENTS) {
      events.splice(0, events.length - MAX_EVENTS + 1);
    }
    events.push(event);
    safeSet(EVENTS_KEY, events);

    logEvent(eventName, properties);

    sendToGA(eventName, omitUndefined({
      timestamp,
      session_id:            session?.sessionId,
      customer_id:            session?.customerId ?? GUEST_ID,
      customer_mobile_masked: maskMobile(session?.customerMobile),
      store_id:               session?.storeId,
      ...SOURCE_PROPS,
      ...properties,
    }));
    
    // Guest (no customer attached) → skip WebEngage, unless the caller names the person (walk-in).
    const identity = identityMobile
      ? (toE164India(identityMobile) ? { userId: toE164India(identityMobile) } : null)
      : webengageIdentity(session);
    if ((identity || SCAN_EVENTS.has(eventName)) && WEBENGAGE_POS_EVENTS.has(eventName)) {
      const payload = omitUndefined({
        timestamp,
        session_id:      session?.sessionId,
        customer_id:     session?.customerId,
        customer_mobile: session?.customerMobile,
        store_id:        session?.storeId,
        ...SOURCE_PROPS,
        ...properties,
        ...omitNullish(webengageExtra),
      });
      // A masked number becomes undefined here; the server fills the real one in (see webengageIdentity).
      payload.customer_mobile = toE164India(payload.customer_mobile) ?? undefined;
      sendToWebEngageServer(eventName, payload, identity ?? {});
    }
  },

  trackWebEngage(eventName, eventData = {}, { identityMobile, onceKey } = {}) {
    if (typeof window === 'undefined') return;
    const session = this.getSession();
    const identity = identityMobile
      ? (toE164India(identityMobile) ? { userId: toE164India(identityMobile) } : null)
      : webengageIdentity(session);
    if (!identity) return;
    if (onceKey) {
      const key = `${identity.userId ?? `party:${identity.customerId}`}|${eventName}|${onceKey}`;
      if (sentOnce.has(key)) return;
      sentOnce.add(key);
    }
    // One attribute only: WebEngage caps attributes per event name and productView's schema is already full.
    const tagged = { ...eventData, source: 'POS' };
    logEvent(eventName, tagged);
    sendToWebEngageServer(eventName, tagged, identity);
  },

  trackAgent(eventName, properties = {}) {
    if (typeof window === 'undefined') return;
    const timestamp = new Date().toISOString();
    const event = {
      event:     eventName,
      timestamp,
      properties,
    };
    const events = getEventCache(AGENT_KEY);
    if (events.length >= MAX_EVENTS) events.splice(0, 1);
    events.push(event);
    safeSet(AGENT_KEY, events);

    logEvent(eventName, properties);

    sendToGA(eventName, omitUndefined({ timestamp, ...SOURCE_PROPS, ...properties }));
  },

  /**
   *
   * @param {string} gaEventName  — exact GA4 reserved name, e.g. 'purchase'
   * @param {string} posEventName — POS_-prefixed equivalent, e.g. EVENTS.ORDER_PLACED
   * @param {object} params — GA4 ecommerce params (items[], value, currency, ...)
   * @param {object} webengageExtra — OPTIONAL, WebEngage-only detail, passed
   *   straight through to track() — see its jsdoc. Never reaches either GA4
   *   call below (the POS_-prefixed one is the bare-name one), by design.
   */
  trackEcommerce(gaEventName, posEventName, params = {}, webengageExtra = {}) {
    this.track(posEventName, params, webengageExtra);
    logEvent(gaEventName, params);
    const session = this.getSession();
    sendToGA(gaEventName, omitUndefined({
      timestamp: new Date().toISOString(),
      customer_id: session?.customerId ?? GUEST_ID,
      store_id: session?.storeId,
      ...SOURCE_PROPS,
      ...params,
    }));
  },

  isSessionActive() {
    const session = this.getSession();
    return !!session?.customerId;
  },

  getSession() {
    return safeGet(SESSION_KEY);
  },

  getEvents() {
    return getEventCache(EVENTS_KEY);
  },

  getAgentEvents() {
    return getEventCache(AGENT_KEY);
  },

  /**
   * End customer session.
   * @param {'manual' | 'idle_timeout' | 'agent_logout'} reason
   */
  endSession(reason = 'manual') {
    const session = this.getSession();
    if (session) {
      const duration = Date.now() - new Date(session.startedAt).getTime();
      this.track(EVENTS.SESSION_END, {
        reason,
        durationMs:  duration,
        durationMin: Math.round(duration / 60000),
        totalEvents: this.getEvents().length,
        customerId:  session.customerId,
      });
      safeRemove(SESSION_KEY);
    }
  },
  
  flush() {
    const events = this.getEvents();
    setEventCache(EVENTS_KEY, []);
    return events;
  },

  clear() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(EVENTS_KEY);
    } catch {}
    eventCaches.delete(EVENTS_KEY);
  },
};

export default tracker;