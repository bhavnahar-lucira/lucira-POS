// SERVER-ONLY. Store target progress for the POS dashboard (constants/storeTargets.js).
//
// Load rules (the POS went down once from too many OrnaVerse calls):
//   - Every number is read from this POS's own Mongo copies; nothing here waits on OrnaVerse.
//   - Each store's answer is worked out once and shared by all its terminals for CACHE_MS; concurrent
//     requests share the one computation in flight.
//   - A store with no targets costs one indexed Mongo read; the only sync it starts is its scheme copy.
//   - Walk-in copies are refreshed after the response, through the existing sync slots and the server-wide
//     background limit, only when walk-ins have a target. The scheme copy is refreshed the same way for every
//     store (at most once per 15 minutes): Reports → Sales Summary reads it for stores other than the login's.
import { TARGET_METRICS, istMonth } from '@/constants/storeTargets';
import { getStoreTargets, countStoreWalkIns, sumStoreSchemeEnrollments, saveTargetProgress } from '@/lib/mongo/storeTargets';
import { sumStoreSales } from '@/lib/mongo/buyerPurchases';
import { refreshStoreVisits } from '@/lib/nonBuyers/visitSync';
import { refreshStoreSchemes } from '@/lib/targets/schemeSync';

const CACHE_MS = 3 * 60 * 1000;
const cache = (globalThis.__posTargetProgressCache ??= new Map()); // key -> { at, value } | { promise }

const isTarget = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

async function compute(session, companyId, period) {
  const [targets, schemeSync] = await Promise.all([
    getStoreTargets(period.month, companyId),
    refreshStoreSchemes(session, companyId).catch((err) => {
      console.error('[targets/progress] scheme refresh', err?.message);
      return null;
    }),
  ]);
  const wanted = TARGET_METRICS.filter((m) => isTarget(targets?.[m.key]));
  const base = { month: period.month, day: period.day, daysInMonth: period.daysInMonth };
  if (!wanted.length) return { ...base, metrics: [], computedAt: new Date().toISOString() };

  const want = (key) => wanted.some((m) => m.key === key);
  const wantSchemes = want('schemeEnrollments') || want('schemeValue');

  const [sales, walkIns, walkInSync, schemes] = await Promise.all([
    want('salesRevenue') ? sumStoreSales(companyId, period.from, period.to) : null,
    want('walkIns') ? countStoreWalkIns(session.env, companyId, period.firstDay, period.lastDay) : null,
    want('walkIns') ? refreshStoreVisits(session, companyId) : null,
    wantSchemes ? sumStoreSchemeEnrollments(session.env, companyId, period.firstDay, period.lastDay) : null,
  ]);

  const actualOf = {
    salesRevenue: { actual: sales?.total ?? 0, ready: true, syncedAt: null },
    walkIns: { actual: walkIns ?? 0, ready: walkInSync?.ready ?? false, syncedAt: walkInSync?.syncedAt ?? null },
    schemeEnrollments: { actual: schemes?.count ?? 0, ready: schemeSync?.ready ?? false, syncedAt: schemeSync?.syncedAt ?? null },
    schemeValue: { actual: Math.round(schemes?.value ?? 0), ready: schemeSync?.ready ?? false, syncedAt: schemeSync?.syncedAt ?? null },
  };

  const metrics = wanted.map((m) => ({
    key: m.key,
    label: m.label,
    unit: m.unit,
    target: targets[m.key],
    actual: actualOf[m.key].actual,
    // false: the store's copy is still being filled for the first time — show "counting…", not a low number.
    ready: actualOf[m.key].ready,
    syncedAt: actualOf[m.key].syncedAt ? new Date(actualOf[m.key].syncedAt).toISOString() : null,
  }));
  const value = { ...base, metrics, computedAt: new Date().toISOString() };

  saveTargetProgress({ env: session.env, month: period.month, companyId, metrics, computedAt: new Date() })
    .catch((err) => console.error('[targets/progress] snapshot', err?.message));
  return value;
}

/**
 * This month's targets and progress for the operator's store.
 * @returns {Promise<{ month: string, day: number, daysInMonth: number, computedAt: string,
 *   metrics: { key, label, unit, target: number, actual: number, ready: boolean, syncedAt: string|null }[] }>}
 */
export async function getStoreTargetProgress(session, companyId) {
  const period = istMonth();
  const key = `${session.env}|${companyId}|${period.month}`;
  const hit = cache.get(key);
  if (hit?.value && Date.now() - hit.at < CACHE_MS) return hit.value;
  if (hit?.promise) return hit.promise;

  const promise = compute(session, companyId, period)
    .then((value) => {
      cache.set(key, { at: Date.now(), value });
      return value;
    })
    .catch((err) => {
      // Keep the last good answer (if any) and let the next request try again.
      if (hit?.value) cache.set(key, hit);
      else cache.delete(key);
      throw err;
    });
  cache.set(key, { ...hit, promise });
  return promise;
}
