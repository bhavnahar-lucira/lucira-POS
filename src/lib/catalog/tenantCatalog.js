// SERVER-ONLY. The tenant-wide ProductCatalog/List sweep behind catalog search and the customer Wishlist tab,
// built once on the server and shared by every viewer (in memory, per process) instead of once per browser.
// ProductCatalog/List ignores current_company_id (see services/catalogService.js), so one sweep serves every
// store; callers filter to their store with belongsToStore. Identical concurrent requests share one sweep.
import { postUpstream } from '@/lib/reports/serverAccess';
import API from '@/constants/apiEndpoints';

const PAGE_SIZE = 24;
const CONCURRENCY = 3;
const IN_STOCK_TTL_MS = 30 * 60 * 1000;
const WITH_OUT_OF_STOCK_TTL_MS = 6 * 60 * 60 * 1000;
const FAILURE_RETRY_MS = 60 * 1000;

const state = (globalThis.__tenantCatalog ??= { entries: new Map(), inflight: new Map() });
state.failedAt ??= new Map();

async function sweep(session, seedCompanyId, showOutOfStock) {
  const maxPages = showOutOfStock ? 2000 : 500;
  const all = [];
  const seenIds = new Set();
  let skip = 0;
  let pagesFetched = 0;
  let done = false;

  while (!done && pagesFetched < maxPages) {
    const skips = Array.from({ length: CONCURRENCY }, (_, i) => skip + i * PAGE_SIZE);
    const pages = await Promise.all(skips.map((s) => postUpstream(session, API.CATALOG.GET_PRODUCTS, {
      current_company_id: seedCompanyId, Take: PAGE_SIZE, Skip: s, show_out_of_stock: showOutOfStock,
    }).then((data) => data?.Entities ?? [])));

    let newInRound = 0;
    for (const entities of pages) {
      pagesFetched += 1;
      const fresh = entities.filter((e) => e.item_id == null || !seenIds.has(e.item_id));
      for (const e of fresh) if (e.item_id != null) seenIds.add(e.item_id);
      all.push(...fresh);
      newInRound += fresh.length;
      if (entities.length < PAGE_SIZE) {
        done = true;
        break;
      }
    }
    if (!done && newInRound === 0) done = true;
    skip += CONCURRENCY * PAGE_SIZE;
  }
  if (pagesFetched >= maxPages) console.error(`[tenantCatalog] hit the ${maxPages}-page safety cap`);
  return all;
}

function startSweep(key, session, seedCompanyId, showOutOfStock) {
  if (state.inflight.has(key)) return;
  const run = sweep(session, seedCompanyId, showOutOfStock)
    .then((rows) => {
      state.entries.set(key, { rows, at: Date.now() });
      state.failedAt.delete(key);
    })
    .catch((err) => {
      state.failedAt.set(key, Date.now());
      console.error('[tenantCatalog] sweep failed', err?.message ?? err);
    })
    .finally(() => state.inflight.delete(key));
  state.inflight.set(key, run);
}

/**
 * The whole tenant catalog (unfiltered by store) from the shared copy, never waiting on OrnaVerse: a stale
 * copy is returned while a refresh runs in the background; with no copy yet, a sweep starts and
 * { building: true } comes back so the caller can check again shortly. A failed sweep is not retried for a
 * minute ({ failed: true } with no copy).
 * @returns {{ rows: object[]|null, building: boolean, failed?: boolean }}
 */
export function getTenantCatalog(session, seedCompanyId, showOutOfStock = false) {
  const key = `${session.env}|${showOutOfStock ? 'oos' : 'stock'}|${session.isSuperAdmin ? 'admin' : 'store'}`;
  const ttl = showOutOfStock ? WITH_OUT_OF_STOCK_TTL_MS : IN_STOCK_TTL_MS;
  const hit = state.entries.get(key);
  const recentlyFailed = Date.now() - (state.failedAt.get(key) ?? 0) < FAILURE_RETRY_MS;
  if ((!hit || Date.now() - hit.at >= ttl) && !recentlyFailed) startSweep(key, session, seedCompanyId, showOutOfStock);
  if (hit) return { rows: hit.rows, building: false };
  if (recentlyFailed && !state.inflight.has(key)) return { rows: null, building: false, failed: true };
  return { rows: null, building: true };
}
