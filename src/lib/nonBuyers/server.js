// Server side of the Non-Buyers tab: walk-in visits and purchases both come from our own POS DB copies
// (crmVisits_POS, kept fresh by visitSync.js, and buyerPurchases_POS), so OrnaVerse is only read by those
// background syncs and the browser only ever receives one page of results at a time.
import { after } from 'next/server';

import { postUpstream, getUserStoresCached } from '@/lib/reports/serverAccess';
import { listStoreSales } from '@/lib/mongo/buyerPurchases';
import { unmaskVisitMobiles, maskedLeadIds, rememberLeadMobiles } from '@/lib/mongo/leadMobiles';
import { runStoreSyncIfDue } from '@/lib/buyers/storeSync';
import { loadStoreVisits } from './visitSync';
import { normalizeCrmVisit, normalizeCrmLead, isMaskedValue } from '@/lib/normalizers/customer';
import { deriveNonBuyers } from './deriveNonBuyers';
import { RECENCY_OPTIONS, VISIT_FREQUENCY_OPTIONS, matchesBand, daysSince } from '@/lib/buyers/buyerFilters';
import API from '@/constants/apiEndpoints';
import { mapWithConcurrency } from '@/lib/mapWithConcurrency';

const VISIT_PAGE_SIZE = 200;
const MAX_VISIT_PAGES = 100;
const RESULT_TTL_MS = 2 * 60 * 1000;
const SYNC_CHECK_MS = 15 * 60 * 1000;
const BACKFILL_CHUNK = 500;
const BACKFILL_MAX = 2000;
const BACKFILL_RETRY_MS = 6 * 60 * 60 * 1000;

// shortcut: in-memory per server instance, so another instance may recompute once; move to a shared
// store if Non-Buyers ever runs on many instances under heavy use.
const results = new Map();
const lastSyncAt = new Map();
const backfillTriedAt = new Map(); // CRM lead id → when an admin view last asked OrnaVerse for its full number

const dayOf = (value) => (value ? String(value).slice(0, 10) : null);

/**
 * The store's walk-in visits (raw OrnaVerse rows), newest first, reading page by page only until the
 * period's start date. With no start date the whole history is needed, so it is fetched in one call.
 */
export async function fetchVisits(session, companyId, fromDate) {
  const page = async (skip, take) => (await postUpstream(session, API.CRM.CUSTOMER_VISITS_LIST, {
    Take: take, Skip: skip, EqualityFilter: { company_id: companyId }, Sort: ['date DESC'],
  }))?.Entities ?? [];

  if (!fromDate) return page(0, 0);

  // Dates are stored in UTC; reading one extra day keeps visits just after midnight IST on the start date.
  const stopBefore = new Date(Date.parse(`${fromDate}T00:00:00Z`) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const rows = [];
  for (let i = 0; i < MAX_VISIT_PAGES; i += 1) {
    const batch = await page(i * VISIT_PAGE_SIZE, VISIT_PAGE_SIZE);
    // If OrnaVerse ignored Skip, page 2 repeats page 1 — fall back to one full fetch rather than miss visits.
    if (i > 0 && batch.length && batch[0]?.id === rows[0]?.id) return page(0, 0);
    rows.push(...batch);
    if (batch.length < VISIT_PAGE_SIZE || (dayOf(batch.at(-1)?.date) ?? '') < stopBefore) break;
  }
  return rows;
}

/**
 * Admin sessions only (OrnaVerse shows them full CRM numbers): reads the full mobile of visitors still masked
 * in the POS DB copy, by CRM lead id, and saves them so store staff see them too. A lead OrnaVerse has no full
 * number for isn't asked again for a while. Never fails the page. Returns whether anything was saved.
 */
async function backfillLeadMobiles(session, leadIds) {
  const now = Date.now();
  const ids = leadIds.filter((id) => now - (backfillTriedAt.get(id) ?? 0) > BACKFILL_RETRY_MS).slice(0, BACKFILL_MAX);
  if (!ids.length) return false;
  for (const id of ids) backfillTriedAt.set(id, now);
  try {
    const leads = [];
    for (let i = 0; i < ids.length; i += BACKFILL_CHUNK) {
      const chunk = ids.slice(i, i + BACKFILL_CHUNK);
      const res = await postUpstream(session, API.CRM.CUSTOMER_LIST, { Take: 0, Criteria: [['customer_id'], 'in', [chunk]] });
      leads.push(...(res?.Entities ?? []).map(normalizeCrmLead).filter(Boolean));
    }
    const full = leads.filter((l) => l.mobile && !isMaskedValue(l.mobile));
    if (!full.length) return false;
    await rememberLeadMobiles(session.env, full);
    return true;
  } catch (err) {
    for (const id of ids) backfillTriedAt.delete(id);
    console.error('[nonBuyers] backfill lead mobiles', err?.message);
    return false;
  }
}

/** A POS DB sale in the shape deriveNonBuyers indexes (the same fields the orders list used to give it). */
function toMatchingDocument(sale) {
  const date = sale.documentDate ? new Date(sale.documentDate).toISOString() : null;
  return {
    raw: { document_status: sale.documentStatus, mobile: sale.customerMobile, party_name: sale.customerName },
    balanceAmount: sale.balanceAmount,
    receiptAmount: sale.receiptAmount,
    orderDate: date,
    orderNo: sale.documentNo ?? null,
    documentType: sale.documentType,
    totalAmount: sale.totalAmount ?? null,
    customerName: sale.customerName ?? null,
  };
}

/** Starts the store's once-a-day POS DB sales sync in the background (checked at most every 15 minutes here). */
export function syncStoreInBackground(session, companyId) {
  const key = `${session.env}|${companyId}`;
  if (Date.now() - (lastSyncAt.get(key) ?? 0) < SYNC_CHECK_MS) return;
  lastSyncAt.set(key, Date.now());
  after(async () => {
    try {
      if (!(await runStoreSyncIfDue(session, companyId))) return;
      for (const resultKey of results.keys()) {
        if (resultKey.startsWith(`${key}|`)) results.delete(resultKey);
      }
    } catch (err) {
      lastSyncAt.delete(key);
      console.error('[nonBuyers] store sync failed', companyId, err?.message);
    }
  });
}

/** Every non-buyer for the store and period (cached briefly so scrolling pages don't recompute it). */
export async function getNonBuyers({ session, companyId, fromDate = '', toDate = '', minVisits = 2, refresh = false }) {
  syncStoreInBackground(session, companyId);

  const key = `${session.env}|${companyId}|${fromDate}|${toDate}|${minVisits}|${session.isSuperAdmin ? 'admin' : 'store'}`;
  const cached = results.get(key);
  if (!refresh && cached && Date.now() - cached.at < RESULT_TTL_MS) return cached.rows;

  const clearStoreResults = () => {
    for (const resultKey of results.keys()) {
      if (resultKey.startsWith(`${session.env}|${companyId}|`)) results.delete(resultKey);
    }
  };
  const [visits, sales] = await Promise.all([
    loadStoreVisits(session, companyId, fromDate, { onChanged: clearStoreResults }),
    listStoreSales(companyId),
  ]);
  const normalized = visits.map(normalizeCrmVisit).filter(Boolean);
  const unmask = () => unmaskVisitMobiles(session.env, normalized).catch((err) => {
    console.error('[nonBuyers] unmask mobiles', err?.message);
    return normalized;
  });
  let unmasked = await unmask();
  if (session.isSuperAdmin && await backfillLeadMobiles(session, maskedLeadIds(unmasked))) unmasked = await unmask();
  const rows = deriveNonBuyers({
    visits: unmasked,
    documents: sales.map(toMatchingDocument),
    fromDate,
    toDate,
    minVisits,
  });
  results.set(key, { rows, at: Date.now() });
  return rows;
}

/**
 * Super admin "All stores": each store is still matched on its own (a non-buyer is someone who hasn't
 * bought at the store they visited), and every row says which store that was.
 */
export async function getNonBuyersAllStores({ session, ...options }) {
  const stores = await getUserStoresCached(session);
  const perStore = await mapWithConcurrency(stores, async (store) => {
    const rows = await getNonBuyers({ session, companyId: store.company_id, ...options });
    return rows.map((row) => ({
      ...row, key: `${store.company_id}:${row.key}`, storeId: store.company_id, storeName: store.mailing_name ?? null,
    }));
  });
  return perStore.flat();
}

/** Search, Days / Frequency filters and sort over the full result, then one page of it. */
export function pageNonBuyers(rows, { search = '', sort = 'visits', recency = 'all', frequency = 'all', skip = 0, limit = 48 }) {
  const term = search.trim().toLowerCase();
  const digits = term.replace(/\D/g, '');
  const matching = rows
    .map((n) => ({ ...n, daysSinceLastVisit: daysSince(n.lastVisitAt) }))
    .filter((n) => (!term
      || n.name?.toLowerCase().includes(term)
      || (digits.length >= 3 && String(n.mobile ?? '').replace(/\D/g, '').includes(digits)))
      && matchesBand(n.daysSinceLastVisit, RECENCY_OPTIONS, recency)
      && matchesBand(n.visitCount, VISIT_FREQUENCY_OPTIONS, frequency));
  const byRecent = (a, b) => new Date(b.lastVisitAt) - new Date(a.lastVisitAt);
  const sorted = [...matching].sort(sort === 'recent' ? byRecent : (a, b) => b.visitCount - a.visitCount || byRecent(a, b));
  const page = sorted.slice(skip, skip + limit);
  return {
    rows: page,
    total: sorted.length,
    nextSkip: skip + page.length < sorted.length ? skip + page.length : null,
  };
}
