// SERVER-ONLY. Finds an attached customer's real mobile for WebEngage when OrnaVerse masked it.
//
// OrnaVerse masks mobiles ("******9991") for store (non-admin) logins, and WebEngage keys a customer on
// their real number. The browser sends only the customer's party id plus the masked number it was shown;
// the real number is looked up here and never sent back to the browser.
//
// A number from any source is used only if it ends in the digits OrnaVerse left visible, so an event can
// never land on a different person. Sources, in order:
//   1. customerMobiles_POS — numbers this module confirmed with OrnaVerse (see rememberCustomerMobile)
//   2. buyerPurchases_POS  — the customer's purchases (OrnaVerse does not mask invoice mobiles)
//   3. customers_POS       — a saved customer profile, when it was saved unmasked
//   4. crmVisits_POS       — a walk-in visit with the same name, only when exactly one number matches
//   5. the POS's own recently-viewed / wishlist / cart records — the browser writes these, so a number from
//      them is used only after OrnaVerse confirms it belongs to this customer, then saved as in 1
import { getDb } from '@/lib/mongo/client';
import { ACTIVE_ENV } from '@/lib/ornaverse/environment';
import { findFullMobileForCustomer } from '@/lib/mongo/buyerPurchases';
import { getCustomerProfile } from '@/lib/mongo/customerProfile';
import { postUpstream } from '@/lib/reports/serverAccess';
import API from '@/constants/apiEndpoints';
import { toE164India } from './phoneFormat';

const COLLECTION = 'customerMobiles_POS';
const HIT_TTL_MS = 6 * 60 * 60 * 1000;
const MISS_TTL_MS = 5 * 60 * 1000;
const VERIFY_RETRY_MS = 60 * 60 * 1000;
const MAX_CACHE = 5000;
const MIN_VISIBLE_DIGITS = 4;
const VERIFY_TIMEOUT_MS = 8000;
const SOURCE_TIMEOUT_MS = 4000;
const APP_RECORDS = ['recentlyViewed_POS', 'wishlist_POS', 'abandonedCarts_POS'];

const hits = new Map();      // partyId → { mobile, at }
const misses = new Map();    // `${partyId}|${tail}` → at
const verified = new Map();  // `${partyId}|${mobile}` → at (confirmed or tried recently)
const inFlight = new Map();  // `${partyId}|${tail}` → Promise — one lookup per customer for a whole batch

function capped(map) {
  if (map.size > MAX_CACHE) map.delete(map.keys().next().value);
  return map;
}

/** The 10-digit Indian mobile in a value, or null. */
function tenDigits(value) {
  const e164 = toE164India(value);
  return e164 && /^\+91[6-9]\d{9}$/.test(e164) ? e164.slice(3) : null;
}

/** Digits OrnaVerse left visible in a masked number ("******9991" → "9991"), or all 10 of a real one. */
function visibleTail(hint) {
  const s = String(hint ?? '');
  const cut = s.lastIndexOf('*');
  if (cut === -1) return tenDigits(s);
  return s.slice(cut + 1).replace(/\D/g, '');
}

const fits = (mobile, tail) => !!mobile && tail.length >= MIN_VISIBLE_DIGITS && mobile.endsWith(tail);
const normalName = (name) => String(name ?? '').toLowerCase().replace(/[^a-z]/g, '');

export function toPartyId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function fromVerified(partyId) {
  const doc = await (await getDb()).collection(COLLECTION)
    .findOne({ _id: `${ACTIVE_ENV}|${partyId}` }, { projection: { mobile: 1 } });
  return doc?.mobile ?? null;
}

async function fromProfile(partyId) {
  const profile = await getCustomerProfile(partyId);
  return tenDigits(profile?.mobile);
}

async function fromWalkIns(tail, name) {
  const wanted = normalName(name);
  if (!wanted || tail.length < MIN_VISIBLE_DIGITS) return null;
  const docs = await (await getDb()).collection('crmVisits_POS')
    .find({ environment: ACTIVE_ENV, mobile: { $regex: `${tail}$` } }, { projection: { mobile: 1, 'row.customer_name': 1 } })
    .limit(200)
    .toArray();
  const numbers = new Set(docs
    .filter((d) => normalName(d.row?.customer_name) === wanted)
    .map((d) => tenDigits(d.mobile))
    .filter(Boolean));
  return numbers.size === 1 ? [...numbers][0] : null;
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** Real numbers the POS stored with this customer's own records, newest first (unverified). */
async function fromAppRecords(partyId) {
  const db = await getDb();
  const lists = await Promise.all(APP_RECORDS.map((name) => db.collection(name)
    .find({ party_id: { $in: [partyId, String(partyId)] } }, { projection: { customerMobile: 1, updatedAt: 1 } })
    .sort({ updatedAt: -1 })
    .limit(5)
    .toArray()
    .catch(() => [])));
  return [...new Set(lists.flat().map((d) => tenDigits(d.customerMobile)).filter(Boolean))];
}

/** True when OrnaVerse, under the caller's own session, returns this customer for this number. */
async function ornaverseConfirms(session, partyId, ten) {
  const data = await withTimeout(postUpstream(session, API.CUSTOMERS.LIST, {
    Take: 20, Skip: 0, ContainsText: ten, company_id: session.companyId ?? undefined,
  }), VERIFY_TIMEOUT_MS, 'verify');
  return (data?.Entities ?? []).some((e) => toPartyId(e?.party_id) === partyId);
}

async function saveVerified(partyId, ten) {
  const now = new Date();
  await (await getDb()).collection(COLLECTION).updateOne(
    { _id: `${ACTIVE_ENV}|${partyId}` },
    { $set: { environment: ACTIVE_ENV, partyId, mobile: ten, updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true },
  );
  capped(hits).set(partyId, { mobile: ten, at: Date.now() });
}

/**
 * @param {object|null} session — the caller's verified POS session, used to confirm unverified numbers
 * @param {{ partyId: number, mobileHint: string, customerName?: string }} params
 * @returns {Promise<string|null>} "+91XXXXXXXXXX", or null when no source has a number that fits
 */
export async function resolveCustomerMobile(session, { partyId, mobileHint, customerName }) {
  partyId = toPartyId(partyId);
  const tail = visibleTail(mobileHint);
  if (!partyId || !tail || tail.length < MIN_VISIBLE_DIGITS) return null;
  const key = `${partyId}|${tail}`;
  if (!inFlight.has(key)) {
    inFlight.set(key, lookup(session, partyId, tail, customerName)
      .catch((err) => {
        console.warn('[customerMobileResolver] lookup failed', err?.message); // never fail the caller's request
        return null;
      })
      .finally(() => inFlight.delete(key)));
  }
  return inFlight.get(key);
}

async function lookup(session, partyId, tail, customerName) {
  const cached = hits.get(partyId);
  if (cached && Date.now() - cached.at < HIT_TTL_MS && fits(cached.mobile, tail)) return `+91${cached.mobile}`;
  const missKey = `${partyId}|${tail}`;
  const missedAt = misses.get(missKey);
  if (missedAt && Date.now() - missedAt < MISS_TTL_MS) return null;

  // The connection itself (slow only right after a server restart) is not part of a source's time limit.
  await getDb();

  const sources = [
    () => fromVerified(partyId),
    () => findFullMobileForCustomer(partyId),
    () => fromProfile(partyId),
    () => fromWalkIns(tail, customerName),
  ];
  let incomplete = false; // a source that timed out or failed may still have the number: don't cache a miss
  for (const source of sources) {
    const mobile = tenDigits(await withTimeout(source(), SOURCE_TIMEOUT_MS, 'source').catch((err) => {
      incomplete = true;
      console.warn('[customerMobileResolver] source failed', err?.message);
      return null;
    }));
    if (fits(mobile, tail)) {
      capped(hits).set(partyId, { mobile, at: Date.now() });
      misses.delete(missKey);
      return `+91${mobile}`;
    }
  }

  if (session) {
    const candidates = await withTimeout(fromAppRecords(partyId), SOURCE_TIMEOUT_MS, 'app records').catch(() => {
      incomplete = true;
      return [];
    });
    for (const ten of candidates.filter((m) => fits(m, tail)).slice(0, 2)) {
      const confirmed = await ornaverseConfirms(session, partyId, ten).catch((err) => {
        incomplete = true;
        console.warn('[customerMobileResolver] verify failed', err?.message);
        return false;
      });
      if (!confirmed) continue;
      await saveVerified(partyId, ten).catch((err) => console.warn('[customerMobileResolver] save failed', err?.message));
      misses.delete(missKey);
      return `+91${ten}`;
    }
  }
  if (!incomplete) capped(misses).set(missKey, Date.now());
  return null;
}

/**
 * Saves a real number the browser had for a customer (typed by staff, or seen unmasked by an admin login),
 * but only after OrnaVerse itself — under the caller's own session — returns this customer for that number.
 * A tampered browser therefore cannot tie a customer to someone else's number. Never throws.
 * @returns {Promise<'saved'|'not_matched'|'skipped'|'failed'>}
 */
export async function rememberCustomerMobile(session, { partyId, mobile }) {
  let key = null;
  try {
    partyId = toPartyId(partyId);
    const ten = tenDigits(mobile);
    if (!partyId || !ten || !session) return 'skipped';
    key = `${partyId}|${ten}`;
    const triedAt = verified.get(key);
    if (triedAt && Date.now() - triedAt < VERIFY_RETRY_MS) return 'skipped';
    capped(verified).set(key, Date.now());

    if (!(await ornaverseConfirms(session, partyId, ten))) return 'not_matched';
    await saveVerified(partyId, ten);
    return 'saved';
  } catch (err) {
    if (key) verified.delete(key); // a timeout or outage is retried on the next event, not an hour later
    console.warn('[customerMobileResolver] remember failed', err?.message);
    return 'failed';
  }
}

const IDENTITY_FIELDS = ['cuid', 'mobile', 'phone', 'customer_mobile'];
const mask = (value) => String(value).replace(/\d(?=\d{4})/g, '*');

/** Hides the real number in a send result before it goes back to the browser. */
export function redactResult(result) {
  if (!result?.eventData) return result;
  const eventData = { ...result.eventData };
  for (const key of IDENTITY_FIELDS) if (eventData[key] != null) eventData[key] = mask(eventData[key]);
  return { ...result, eventData };
}
