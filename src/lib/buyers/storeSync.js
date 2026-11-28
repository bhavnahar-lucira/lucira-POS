// SERVER-ONLY. Refreshes the POS DB copy of a store's purchases (buyerPurchases_POS) from OrnaVerse once per
// IST calendar day: the first Buyers/Non-Buyers open of the day starts one full, paged sync in the background
// and every view reads the POS DB. Sales billed through this POS are written there at checkout
// (lib/checkout/recordBuyerPurchase.js), so they show the same day. State lives in buyerSyncState_POS, shared
// by every server instance, so OrnaVerse sees one sync per store per day however many people open the page.
import { after } from 'next/server';

import { syncStorePurchases } from '@/lib/ornaverse/buyerSync';
import { claimSyncSlot, heartbeatSyncSlot, finishSyncSlot, readSyncSlot } from '@/lib/mongo/buyerPurchases';

const IST_OFFSET_MS = 330 * 60 * 1000;
const CONTINUE_AFTER_MS = 10 * 60 * 1000;
const FAILURE_RETRY_MS = 15 * 60 * 1000;
const RUN_BUDGET_MS = 5 * 60 * 1000;
const STALE_RUN_MS = 12 * 60 * 1000;

const slotId = (env, companyId) => `${env}|${companyId}`;

/** Midnight IST today, as a Date. */
export function startOfTodayIst(now = Date.now()) {
  const istNow = now + IST_OFFSET_MS;
  return new Date(istNow - (istNow % (24 * 60 * 60 * 1000)) - IST_OFFSET_MS);
}

function toStatus(slot) {
  const runningSince = slot?.runningSince ? new Date(slot.runningSince).getTime() : null;
  return {
    running: runningSince != null && Date.now() - runningSince < STALE_RUN_MS,
    lastFinishedAt: slot?.lastFinishedAt ?? null,
    lastCompleteAt: slot?.lastFullAt ?? null,
    lastOk: slot?.lastOk ?? null,
    complete: slot?.complete ?? null,
  };
}

export async function getStoreSyncStatus(env, companyId) {
  return toStatus(await readSyncSlot(slotId(env, companyId)));
}

async function runJob(session, companyId) {
  const id = slotId(session.env, companyId);
  let startedAt = new Date();
  try {
    const result = await syncStorePurchases({
      companyId,
      session,
      sinceMs: null,
      budgetMs: RUN_BUDGET_MS,
      onStart: async () => {
        startedAt = new Date();
        await heartbeatSyncSlot(id);
      },
    });
    await finishSyncSlot(id, {
      lastOk: true,
      complete: result.complete,
      lastResult: result,
      lastError: null,
      ...(result.complete
        ? { lastFullAt: startedAt }
        : { lastSyncAt: new Date(0), retryAt: new Date(Date.now() + CONTINUE_AFTER_MS) }),
    });
    return result;
  } catch (err) {
    await finishSyncSlot(id, {
      lastOk: false,
      lastError: String(err?.message ?? err).slice(0, 300),
      lastSyncAt: new Date(0),
      retryAt: new Date(Date.now() + FAILURE_RETRY_MS),
    }).catch(() => {});
    throw err;
  }
}

function claimIfDue(session, companyId) {
  return claimSyncSlot(slotId(session.env, companyId), { cutoff: startOfTodayIst(), staleRunMs: STALE_RUN_MS });
}

/**
 * Starts today's background sync for the store if it hasn't run yet; replies at once either way.
 * @returns {Promise<{ status: 'started'|'running'|'recent', running: boolean, lastCompleteAt: Date|null }>}
 */
export async function startStoreSync(session, companyId) {
  const slot = await claimIfDue(session, companyId);
  if (!slot) {
    const status = await getStoreSyncStatus(session.env, companyId);
    return { status: status.running ? 'running' : 'recent', ...status };
  }
  after(() => runJob(session, companyId).catch((err) => {
    console.error('[buyers/storeSync] sync failed', companyId, err?.message ?? err);
  }));
  return { status: 'started', ...toStatus(slot) };
}

/** Runs today's sync in the caller's own background work if due; resolves to null when it was not due. */
export async function runStoreSyncIfDue(session, companyId) {
  const slot = await claimIfDue(session, companyId);
  return slot ? runJob(session, companyId) : null;
}
