// SERVER-ONLY. Keeps the POS DB copy of a store's walk-in visits (crmVisits_POS) fresh from OrnaVerse with
// one full paged pass per IST day (the first Non-Buyers open of the day; it also drops visits OrnaVerse no
// longer has), plus a one-page top-up only after a walk-in is registered through this POS (the proxy flags
// the store, see markVisitsDirty). Page views never read OrnaVerse. State lives in buyerSyncState_POS, shared
// by every server instance.
import { after } from 'next/server';

import { postUpstream } from '@/lib/reports/serverAccess';
import { claimSyncSlot, heartbeatSyncSlot, finishSyncSlot, readSyncSlot, markSyncDirty } from '@/lib/mongo/buyerPurchases';
import { upsertVisits, listStoreVisits, deleteVisitsNotIn } from '@/lib/mongo/crmVisits';
import { rememberLeadMobiles } from '@/lib/mongo/leadMobiles';
import { normalizeCrmVisit } from '@/lib/normalizers/customer';
import { startOfTodayIst } from '@/lib/buyers/storeSync';
import API from '@/constants/apiEndpoints';
import { backgroundCall } from '@/lib/ornaverse/backgroundLimiter';

const PAGE_SIZE = 200;
const MAX_PAGES = 200;
const TOP_UP_INTERVAL_MS = 60 * 1000;
const CONTINUE_AFTER_MS = 10 * 60 * 1000;
const FAILURE_RETRY_MS = 15 * 60 * 1000;
const RUN_BUDGET_MS = 3 * 60 * 1000;
const STALE_RUN_MS = 6 * 60 * 1000;
const OVERLAP_DAYS = 2;
const FIRST_SYNC_WAIT_MS = 90 * 1000;

const slotId = (env, companyId) => `${env}|visits|${companyId}`;
const dayOf = (value) => (value ? String(value).slice(0, 10) : '');
const daysBefore = (date, days) => new Date(new Date(date).getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Called by the proxy after a walk-in is registered: the store's next Non-Buyers view tops visits up. */
export async function markVisitsDirty(env, companyId) {
  await markSyncDirty(slotId(env, companyId));
}

async function readVisitPages(session, companyId, { sinceDay, deadline }) {
  const page = async (skip, take) => (await backgroundCall(() => postUpstream(session, API.CRM.CUSTOMER_VISITS_LIST, {
    Take: take, Skip: skip, EqualityFilter: { company_id: companyId }, Sort: ['date DESC'],
  })))?.Entities ?? [];

  const rows = [];
  for (let i = 0; i < MAX_PAGES; i += 1) {
    if (Date.now() >= deadline) return { rows, complete: false };
    const batch = await page(i * PAGE_SIZE, PAGE_SIZE);
    // OrnaVerse ignoring Skip would repeat page 1; read the whole list in one call instead.
    if (i > 0 && batch.length && batch[0]?.id === rows[0]?.id) return { rows: await page(0, 0), complete: true };
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return { rows, complete: true };
    if (sinceDay && dayOf(batch.at(-1)?.date) < sinceDay) return { rows, complete: true };
  }
  return { rows, complete: false };
}

async function runVisitSync(session, companyId, { full, sinceDay = '' }) {
  const id = slotId(session.env, companyId);
  const startedAt = new Date();
  try {
    await heartbeatSyncSlot(id);
    const { rows, complete } = await readVisitPages(session, companyId, {
      sinceDay: full ? '' : sinceDay, deadline: Date.now() + RUN_BUDGET_MS,
    });
    let changed = await upsertVisits(session.env, companyId, rows);
    await rememberLeadMobiles(session.env, rows.map(normalizeCrmVisit).filter(Boolean))
      .catch((err) => console.error('[nonBuyers/visitSync] remember mobiles', err?.message));
    if (full && complete) changed += await deleteVisitsNotIn(session.env, companyId, new Set(rows.map((r) => r.id)));
    await finishSyncSlot(id, {
      lastOk: true,
      complete,
      lastResult: { fetched: rows.length, changed, full },
      lastError: null,
      ...(complete && { watermarkAt: startedAt }),
      ...(full && complete && { lastFullAt: startedAt }),
      ...(full && !complete && { lastSyncAt: new Date(0), retryAt: new Date(Date.now() + CONTINUE_AFTER_MS) }),
    });
    return { changed };
  } catch (err) {
    await finishSyncSlot(id, {
      lastOk: false,
      lastError: String(err?.message ?? err).slice(0, 300),
      ...(full && { lastSyncAt: new Date(0), retryAt: new Date(Date.now() + FAILURE_RETRY_MS) }),
    }).catch(() => {});
    throw err;
  }
}

function claimFullPass(session, companyId) {
  return claimSyncSlot(slotId(session.env, companyId), { cutoff: startOfTodayIst(), staleRunMs: STALE_RUN_MS });
}

function claimTopUp(session, companyId) {
  return claimSyncSlot(slotId(session.env, companyId), {
    minIntervalMs: TOP_UP_INTERVAL_MS, staleRunMs: STALE_RUN_MS, onlyIfDirty: true,
  });
}

async function waitForRunningSync(env, companyId) {
  const until = Date.now() + FIRST_SYNC_WAIT_MS;
  while (Date.now() < until) {
    const slot = await readSyncSlot(slotId(env, companyId));
    const runningSince = slot?.runningSince ? new Date(slot.runningSince).getTime() : null;
    if (runningSince == null || Date.now() - runningSince >= STALE_RUN_MS) return;
    await wait(2000);
  }
}

/**
 * A store's raw visit rows from the POS DB, from fromDate (minus a day, since visit dates are UTC and the
 * period is IST) on. The very first time a store is opened its visits are synced before answering; after
 * that, today's full pass or a flagged top-up runs in the background when due. onChanged runs after a
 * background run that changed anything.
 */
export async function loadStoreVisits(session, companyId, fromDate = '', { onChanged } = {}) {
  const slot = await readSyncSlot(slotId(session.env, companyId));
  const isDueToday = !slot?.lastFullAt || new Date(slot.lastFullAt) < startOfTodayIst();

  if (!slot?.watermarkAt) {
    const claimed = await claimFullPass(session, companyId);
    if (claimed) await runVisitSync(session, companyId, { full: true });
    else await waitForRunningSync(session.env, companyId);
  } else if (isDueToday || slot.dirty) {
    after(async () => {
      try {
        let result = null;
        if (isDueToday && await claimFullPass(session, companyId)) {
          result = await runVisitSync(session, companyId, { full: true });
        } else if (await claimTopUp(session, companyId)) {
          result = await runVisitSync(session, companyId, { full: false, sinceDay: daysBefore(slot.watermarkAt, OVERLAP_DAYS) });
        }
        if (result?.changed) onChanged?.();
      } catch (err) {
        console.error('[nonBuyers/visitSync] background sync failed', companyId, err?.message);
      }
    });
  }
  return listStoreVisits(session.env, companyId, fromDate ? daysBefore(`${fromDate}T00:00:00Z`, 1) : '');
}

/**
 * Keeps a store's walk-in copy fresh WITHOUT waiting on OrnaVerse (store targets on the dashboard): the same
 * daily full pass / flagged top-up as loadStoreVisits, always after the response, through the same slot and
 * background limit. A store never synced before gets its first full pass in the background too.
 * Only called for stores that have targets (lib/targets/progress.js); loadStoreVisits above is unchanged.
 * @returns {Promise<{ ready: boolean, syncedAt: Date|null }>} ready: the copy has completed a pass
 */
export async function refreshStoreVisits(session, companyId) {
  const slot = await readSyncSlot(slotId(session.env, companyId));
  const isDueToday = !slot?.lastFullAt || new Date(slot.lastFullAt) < startOfTodayIst();
  if (slot?.watermarkAt && !isDueToday && !slot.dirty) {
    return { ready: true, syncedAt: slot.watermarkAt };
  }
  after(async () => {
    try {
      if (isDueToday && await claimFullPass(session, companyId)) {
        await runVisitSync(session, companyId, { full: true });
      } else if (slot?.watermarkAt && await claimTopUp(session, companyId)) {
        await runVisitSync(session, companyId, { full: false, sinceDay: daysBefore(slot.watermarkAt, OVERLAP_DAYS) });
      }
    } catch (err) {
      console.error('[nonBuyers/visitSync] background refresh failed', companyId, err?.message);
    }
  });
  return { ready: !!slot?.watermarkAt, syncedAt: slot?.watermarkAt ?? null };
}
