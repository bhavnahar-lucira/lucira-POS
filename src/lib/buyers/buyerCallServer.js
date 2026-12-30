// SERVER-ONLY. Ties a buyer to the calls their store's FreJun line made to them.
import { getUserStoresCached, postUpstream } from '@/lib/reports/serverAccess';
import { storeJcListRequest, uniqueJcs } from '@/lib/storeJcs';
import API from '@/constants/apiEndpoints';
import { getFrejunCalls } from '@/lib/frejun/frejunClient';
import { matchStoreByNameOrCode } from '@/lib/frejun/storeMapping';
import { resolveAllAgents } from '@/lib/frejun/agentInfo';
import { rememberAgentTags } from '@/lib/mongo/frejunAgentTags';
import { normalizeMobileKey } from '@/lib/mongo/normalizeMobile';
import { CALL_OUTCOME_LABELS } from '@/constants/buyerCalls';
export { isSameJc } from './buyerCallDisplay';

const IST_MS = 330 * 60 * 1000;
const SCAN_TTL_MS = 5 * 60 * 1000;
const PAST_TTL_MS = 3 * 60 * 60 * 1000;
const SCAN_MAX_PAGES = 40;
const scanCache = new Map();
const scanInFlight = new Map();

/** The OrnaVerse store this login may use and the FreJun line it maps to (null line for HO etc.). */
export async function resolveBuyerStore(session, companyId) {
  if (!Number.isInteger(companyId)) return null;
  const ovStore = (await getUserStoresCached(session)).find((s) => s.company_id === companyId);
  if (!ovStore) return null;
  const frejunStore = matchStoreByNameOrCode(ovStore.mailing_name) || matchStoreByNameOrCode(ovStore.company_code);
  return { ovStore, frejunStore };
}

const employeeCache = new Map();

/** The store's JCs — the same list checkout shows (see hrService.getEmployeesByCompany), cached 30 s per store. */
export async function listStoreEmployees(session, companyId) {
  const key = `${session.env}|${companyId}`;
  const hit = employeeCache.get(key);
  if (hit && Date.now() - hit.at < 30 * 1000) return hit.rows;
  const json = await postUpstream(session, API.HR.EMPLOYEE_COMPANY_LIST, storeJcListRequest(companyId));
  const rows = uniqueJcs(json?.Entities).filter((e) => Number.isInteger(e.employee_id) && e.employee_name);
  employeeCache.set(key, { at: Date.now(), rows });
  return rows;
}

export const istDay =(ms) => new Date(ms + IST_MS).toISOString().slice(0, 10);

async function scanRange(store, dateStart, dateEnd, ttlMs) {
  const key = `${store.key}|${dateStart}|${dateEnd}`;
  const hit = scanCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.calls;
  if (scanInFlight.has(key)) return scanInFlight.get(key);
  const run = fetchRange(store, dateStart, dateEnd, key).finally(() => scanInFlight.delete(key));
  scanInFlight.set(key, run);
  return run;
}

async function fetchRange(store, dateStart, dateEnd, key) {
  const calls = [];
  for (let page = 1; page <= SCAN_MAX_PAGES; page += 1) {
    const data = await getFrejunCalls({ page, pageSize: 100, userEmail: store.email, dateStart, dateEnd });
    calls.push(...(data.results ?? []));
    if (!data.next) break;
  }
  for (const [k, v] of scanCache) if (Date.now() - v.at > PAST_TTL_MS) scanCache.delete(k);
  scanCache.set(key, { at: Date.now(), calls });
  rememberAgentTags(calls);
  return calls;
}

/** Every call on a store line over the last `days` IST days: earlier days cached 3 h, today re-read every 5 min. */
export async function scanStoreLine(store, days) {
  const now = Date.now();
  const today = istDay(now);
  const [past, current] = await Promise.all([
    days > 1 ? scanRange(store, istDay(now - (days - 1) * 86400000), istDay(now - 86400000), PAST_TTL_MS) : [],
    scanRange(store, today, today, SCAN_TTL_MS),
  ]);
  return [...current, ...past];
}

/** Calls from one store line to one number, newest first. */
export async function callsToNumber(store, mobile, days) {
  const mobileKey = normalizeMobileKey(mobile);
  if (!mobileKey) return [];
  const now = Date.now();
  const data = await getFrejunCalls({
    pageSize: 100,
    userEmail: store.email,
    candidateNumber: `+91${mobileKey}`,
    dateStart: istDay(now - (days - 1) * 86400000),
    dateEnd: istDay(now),
  });
  const calls = data.results ?? [];
  rememberAgentTags(calls);
  return calls.sort((a, b) => new Date(b.call_start_time) - new Date(a.call_start_time));
}

export function callAgents(call) {
  return resolveAllAgents(call).filter((a) => a.tagId);
}

/** The slim call shape the POS shows. */
export function toCallView(call, loggedIds) {
  const agents = callAgents(call);
  return {
    callId: call.call_id,
    startTime: call.call_start_time,
    status: call.status,
    callType: call.call_type,
    durationMin: call.call_duration ?? 0,
    agents: agents.map((a) => ({ name: a.agentName, tag: a.fullTag, tagId: a.tagId })),
    tagIds: (call.tags ?? []).map((t) => t.id).filter((id) => id != null),
    frejunNotes: call.recruiter_notes || '',
    logged: loggedIds?.has(call.call_id) ?? false,
  };
}

const fmtIst = (d) => new Date(d).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
});

/** The note written onto the FreJun call; anything already typed in FreJun is kept above it. */
export function composeFrejunNote({ existing, outcome, jcName, notes, followUpAt, visitAt, loggedBy }) {
  const lines = [`[POS] ${CALL_OUTCOME_LABELS[outcome] ?? outcome}${jcName ? ` · JC: ${jcName}` : ''}`];
  if (visitAt) lines.push(`Store visit: ${fmtIst(visitAt)}`);
  if (followUpAt) lines.push(`Follow-up call: ${fmtIst(followUpAt)}`);
  if (notes) lines.push(`Notes: ${notes}`);
  if (loggedBy) lines.push(`Logged in POS by ${loggedBy}`);
  const block = lines.join('\n');
  const prev = String(existing || '').trim();
  return prev ? `${prev}\n\n${block}` : block;
}
