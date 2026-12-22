// SERVER-ONLY. Keeps the POS DB copy of a store's scheme enrolments (schemeEnrollments_POS) fresh for store
// targets and for the Schemes figure in Reports → Sales Summary (OrnaVerse only reports schemes for the store
// a login is in, so other stores' figures come from this copy): at most one OrnaVerse read per store every
// 15 minutes, while that store's dashboard or reports are open, always for the login's own store. The read is the same SchemeEnrollment/List call the Schemes
// page already makes, run after the response through the server-wide background limit; the dashboard itself
// only ever reads the copy. State lives in buyerSyncState_POS, shared by every server instance.
import { after } from 'next/server';

import { postUpstream } from '@/lib/reports/serverAccess';
import { claimSyncSlot, finishSyncSlot, readSyncSlot, readSyncSlots } from '@/lib/mongo/buyerPurchases';
import { replaceStoreSchemeEnrollments } from '@/lib/mongo/storeTargets';
import { backgroundCall } from '@/lib/ornaverse/backgroundLimiter';
import API from '@/constants/apiEndpoints';

const MIN_INTERVAL_MS = 15 * 60 * 1000;
const STALE_RUN_MS = 5 * 60 * 1000;
const FAILURE_RETRY_MS = 15 * 60 * 1000;

const slotId = (env, companyId) => `${env}|schemes|${companyId}`;

async function runSchemeSync(session, companyId) {
  const id = slotId(session.env, companyId);
  try {
    const data = await backgroundCall(() => postUpstream(session, API.SCHEMES.ENROLLMENTS_LIST, { Take: 0, company_id: companyId }));
    const rows = data?.Entities;
    if (!Array.isArray(rows)) throw new Error('SchemeEnrollment/List returned no Entities');
    // Only this store's rows, in case the store filter is ever ignored upstream.
    const own = rows.filter((r) => r?.company_id == null || r.company_id === companyId);
    // Rows that are all another store's mean the login is not in this store (e.g. it switched mid-read):
    // keep the copy as it is rather than empty it.
    if (rows.length && !own.length) throw new Error(`SchemeEnrollment/List returned no rows for company ${companyId}`);
    const written = await replaceStoreSchemeEnrollments(session.env, companyId, own);
    await finishSyncSlot(id, { lastOk: true, lastOkAt: new Date(), lastError: null, lastResult: { fetched: rows.length, written } });
  } catch (err) {
    await finishSyncSlot(id, {
      lastOk: false,
      lastError: String(err?.message ?? err).slice(0, 300),
      retryAt: new Date(Date.now() + FAILURE_RETRY_MS),
    }).catch(() => {});
    console.error('[targets/schemeSync] failed', companyId, err?.message);
  }
}

/** When each store's scheme copy last refreshed successfully. @returns {Promise<Map<number, Date>>} */
export async function schemeSyncTimes(env, companyIds) {
  const slots = await readSyncSlots(companyIds.map((id) => slotId(env, id)));
  const out = new Map();
  for (const id of companyIds) {
    const at = slots.get(slotId(env, id))?.lastOkAt;
    if (at) out.set(id, new Date(at));
  }
  return out;
}

/**
 * Starts a background refresh of the store's scheme copy when one is due; never waits for it.
 * Only for the store the session is logged into: OrnaVerse returns scheme enrolments for that store alone.
 * @returns {Promise<{ ready: boolean, syncedAt: Date|null }>} ready: at least one refresh has succeeded
 */
export async function refreshStoreSchemes(session, companyId) {
  if (companyId == null || session?.companyId !== companyId) return { ready: false, syncedAt: null };
  const id = slotId(session.env, companyId);
  const slot = await readSyncSlot(id);
  after(async () => {
    try {
      if (await claimSyncSlot(id, { minIntervalMs: MIN_INTERVAL_MS, staleRunMs: STALE_RUN_MS })) {
        await runSchemeSync(session, companyId);
      }
    } catch (err) {
      console.error('[targets/schemeSync] claim failed', companyId, err?.message);
    }
  });
  return { ready: !!slot?.lastOkAt, syncedAt: slot?.lastOkAt ?? null };
}
