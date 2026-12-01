// src/lib/frejun/frejunClient.js
// SERVER-ONLY. Client for Frejun Cloud Telephony API (v2).

const DEFAULT_BASE_URL = 'https://api.frejun.com/api/v2';
function getApiKey() {
  const key = process.env.FREJUN_API_KEY;
  if (!key) throw new Error('FREJUN_API_KEY is not configured.');
  return key;
}

function getBaseUrl() {
  return (process.env.FREJUN_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * Frejun's DD/MM/YY HH:MM:SS filter format. FreJun reads it as UTC, so a plain YYYY-MM-DD is taken as an IST day
 * (00:00:00 / 23:59:59 IST) and shifted to UTC.
 */
export function toFrejunDateFormat(dateStr, isEnd = false) {
  if (!dateStr) return null;
  const str = String(dateStr).trim();
  if (/^\d{2}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(str)) return str;

  let d;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [yyyy, mm, dd] = str.split('-').map(Number);
    d = new Date(Date.UTC(yyyy, mm - 1, dd, isEnd ? 23 : 0, isEnd ? 59 : 0, isEnd ? 59 : 0) - IST_OFFSET_MS);
  } else {
    d = new Date(str);
  }
  if (isNaN(d.getTime())) return null;

  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${String(d.getUTCFullYear()).slice(-2)} `
    + `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/** FreJun sends UTC timestamps without a zone ("2026-11-25T06:18:52"), which browsers read as local (IST) time. */
const asUtc = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && !/(Z|[+-]\d{2}:?\d{2})$/.test(v) ? `${v}Z` : v);

function withUtcTimes(call) {
  const out = { ...call };
  for (const [k, v] of Object.entries(call)) if (/(_time|_at)$/.test(k)) out[k] = asUtc(v);
  return out;
}

/**
 * Normalizes an Indian phone query (strips spaces, dashes, parentheses).
 */
export function normalizePhoneNumber(phone) {
  if (!phone) return null;
  const clean = String(phone).replace(/[\s\-()]/g, '');
  return clean || null;
}

/**
 * Fetch paginated call logs from Frejun
 */
export async function getFrejunCalls({
  page = 1,
  pageSize = 50,
  userEmail,
  candidateNumber,
  dateStart,
  dateEnd,
  callId,
} = {}) {
  const apiKey = getApiKey();
  const baseUrl = getBaseUrl();

  // Frejun API times out (504) if no date or user or phone filter is provided over 138k+ records.
  // Safeguard: default to last 30 days if completely unbounded.
  let effectiveDateStart = dateStart;
  let effectiveDateEnd = dateEnd;
  if (!effectiveDateStart && !effectiveDateEnd && !userEmail && !candidateNumber && !callId) {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    effectiveDateEnd = `${d.getFullYear()}-${mm}-${dd}`;
    d.setDate(d.getDate() - 30);
    const mmPast = String(d.getMonth() + 1).padStart(2, '0');
    const ddPast = String(d.getDate()).padStart(2, '0');
    effectiveDateStart = `${d.getFullYear()}-${mmPast}-${ddPast}`;
  }

  const params = new URLSearchParams();
  if (page) params.set('page', String(page));
  if (pageSize) params.set('page_size', String(pageSize));
  if (userEmail) params.set('user_email', String(userEmail).trim());
  if (candidateNumber) {
    const cleanNumber = normalizePhoneNumber(candidateNumber);
    if (cleanNumber) params.set('candidate_number', cleanNumber);
  }
  if (effectiveDateStart) {
    const formatted = toFrejunDateFormat(effectiveDateStart, false);
    if (formatted) params.set('date', formatted);
  }
  if (effectiveDateEnd) {
    const formatted = toFrejunDateFormat(effectiveDateEnd, true);
    if (formatted) params.set('date_end', formatted);
  }
  if (callId) params.set('call_id', String(callId).trim());

  const url = `${baseUrl}/integrations/calls/?${params.toString()}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Api-Key ${apiKey}`,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => '');
    if (isNothingFound(res.status, errorText)) return { count: 0, next: null, previous: null, results: [] };
    throw new Error(`Frejun API responded with ${res.status}: ${errorText || res.statusText}`);
  }

  const json = await res.json();
  const data = json?.data ?? { count: 0, next: null, previous: null, results: [] };
  return { ...data, results: (data.results ?? []).map(withUtcTimes) };
}

/** FreJun answers an empty period with 400/404 "No Calllog Found" rather than an empty list. */
function isNothingFound(status, body) {
  return (status === 400 || status === 404) && /no\s*call\s*log|no\s+\w+\s+found|not\s+found/i.test(body);
}

/**
 * Updates one call log. `callId` is the short call_id string from the calls list. Omitted fields are left alone;
 * `tagIds` and `notes` REPLACE what is on the call (verified live 2026-12-01), so callers merge first.
 */
export async function updateFrejunCallLog({ callId, notes, candidateId, name, tagIds }) {
  const body = { call_id: callId };
  if (notes != null) body.notes = notes;
  if (name) body.name = name;
  if (candidateId != null) body.candidate_id = String(candidateId);
  if (tagIds) body.tag_ids = tagIds;

  const res = await fetch(`${getBaseUrl()}/integrations/update-call-log/`, {
    method: 'PATCH',
    headers: { Authorization: `Api-Key ${getApiKey()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.success === false) {
    throw new Error(`FreJun update failed (${res.status}): ${json?.message || res.statusText}`);
  }
  return json?.data ?? null;
}

/**
 * Fetch staff call analytics from Frejun
 */
export async function getFrejunAnalytics({
  dateStart,
  dateEnd,
  users,
} = {}) {
  const apiKey = getApiKey();
  const baseUrl = getBaseUrl();

  const params = new URLSearchParams();
  // date_start and date_end must be YYYY-MM-DD
  if (dateStart) {
    const isoStart = String(dateStart).slice(0, 10);
    params.set('date_start', isoStart);
  }
  if (dateEnd) {
    const isoEnd = String(dateEnd).slice(0, 10);
    params.set('date_end', isoEnd);
  }
  if (users) {
    params.set('users', String(users).trim());
  }

  const url = `${baseUrl}/integrations/call-analytics/?${params.toString()}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Api-Key ${apiKey}`,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => '');
    if (isNothingFound(res.status, errorText)) return [];
    throw new Error(`Frejun API Analytics responded with ${res.status}: ${errorText || res.statusText}`);
  }

  const json = await res.json();
  return json?.data ?? [];
}
