// SERVER-ONLY helpers for the /api/loss-of-sale routes.
import API from '@/constants/apiEndpoints';
import { postUpstream, getUserStoresCached, DATE_RE } from '@/lib/reports/serverAccess';
import { resolveCustomerMobile } from '@/lib/analytics/customerMobileResolver';
import { buildRecordFilter } from '@/lib/mongo/lossOfSale';
import { answerText } from './questions';

const ANSWER_PARAM = /^a\.([a-z0-9_]{1,40})$/;
const MAX_ANSWER_FILTERS = 10;

export const positiveInt = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const realTen = (value) => {
  const s = String(value ?? '');
  if (s.includes('*')) return null;
  const digits = s.replace(/\D/g, '').slice(-10);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
};

/**
 * The customer's real 10-digit mobile. Store logins see OrnaVerse numbers masked ("******9991"); the real number
 * is found with the same resolver WebEngage uses, which only accepts a number ending in the visible digits.
 * Returns { mobile, mobileMasked } — when it cannot be found, the masked number is kept and flagged.
 */
export async function unmaskedMobile(session, { party_id: partyId, name, mobile }) {
  const direct = realTen(mobile);
  if (direct) return { mobile: direct, mobileMasked: false };

  let hint = mobile;
  try {
    const entityMobile = (await postUpstream(session, API.CUSTOMERS.RETRIEVE, { EntityId: partyId }))?.Entity?.mobile;
    const fromEntity = realTen(entityMobile);
    if (fromEntity) return { mobile: fromEntity, mobileMasked: false };
    hint ||= entityMobile;
  } catch (err) {
    console.warn('[loss-of-sale] customer lookup failed', partyId, err?.message);
  }
  const resolved = hint ? await resolveCustomerMobile(session, { partyId, mobileHint: hint, customerName: name }) : null;
  if (resolved) return { mobile: resolved.slice(-10), mobileMasked: false };
  return { mobile: hint || null, mobileMasked: !!hint };
}

/** "******9991" for a 10-digit number; anything else as it is. */
const maskMobile = (mobile) => (mobile && /^\d{10}$/.test(mobile) ? `******${mobile.slice(-4)}` : mobile ?? null);

/**
 * The stores this login may see loss of sale records for: every store for a super admin (null), otherwise the
 * stores OrnaVerse lets this login into (the same list as the store picker).
 */
export async function visibleStoreIds(session) {
  if (session.isSuperAdmin) return null;
  return (await getUserStoresCached(session)).map((s) => s.company_id);
}

/** The list/summary/export filter from the URL, limited to what this login may see. Returns { filter } or { error, status }. */
export async function recordFilterFromParams(session, params) {
  const fromDay = params.get('from') || undefined;
  const toDay = params.get('to') || undefined;
  if ((fromDay && !DATE_RE.test(fromDay)) || (toDay && !DATE_RE.test(toDay))) {
    return { error: 'Dates must be YYYY-MM-DD', status: 400 };
  }

  const allowed = await visibleStoreIds(session);
  if (allowed && !allowed.length) return { error: 'This login has no store.', status: 403 };
  const storeId = positiveInt(params.get('storeId'));
  if (storeId && allowed && !allowed.includes(storeId)) return { error: 'You cannot see that store.', status: 403 };
  const storeIds = storeId ? [storeId] : allowed;

  const answers = {};
  for (const [key, value] of params) {
    const m = ANSWER_PARAM.exec(key);
    if (!m || !value || value === 'all') continue;
    if (Object.keys(answers).length >= MAX_ANSWER_FILTERS || value.length > 200) return { error: 'Invalid filter', status: 400 };
    answers[m[1]] = value;
  }

  return {
    filter: buildRecordFilter({ env: session.env, storeIds, fromDay, toDay, jcId: positiveInt(params.get('jcId')), answers }),
  };
}

/** A record as the browser gets it. Only super admins see full mobiles. */
export function toPublicRecord({ _id, eventId, clientId, ...rest }, session) {
  return {
    id: String(_id),
    ...rest,
    eventId: eventId ? String(eventId) : null,
    customer: {
      ...rest.customer,
      mobile: session.isSuperAdmin ? rest.customer?.mobile ?? null : maskMobile(rest.customer?.mobile),
    },
  };
}

const csvCell = (v) => {
  const s = String(v ?? '');
  // A leading = + - @ would run as a formula in Excel.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

const IST = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

/** CSV of public records, one column per question (current questions first, then any older ones). */
export function recordsCsv(rows, questions) {
  const columns = [...questions.map((q) => ({ id: q.id, text: q.text }))];
  for (const r of rows) {
    for (const a of r.answers ?? []) {
      if (!columns.some((c) => c.id === a.id)) columns.push({ id: a.id, text: a.question });
    }
  }
  const header = ['Submitted', 'Store', 'Store code', 'Customer', 'Mobile', 'Jewelry Consultant', 'Source', 'Recorded by', ...columns.map((c) => c.text)];
  const lines = rows.map((r) => {
    const byId = Object.fromEntries((r.answers ?? []).map((a) => [a.id, a]));
    return [
      IST.format(new Date(r.submitted_at)), r.store?.name, r.store?.code, r.customer?.name, r.customer?.mobile, r.jc?.name,
      r.source === 'end_visit' ? 'End of visit' : 'New record', r.submitted_by,
      ...columns.map((c) => answerText(byId[c.id])),
    ].map(csvCell).join(',');
  });
  return `\uFEFF${[header.map(csvCell).join(','), ...lines].join('\r\n')}`;
}
