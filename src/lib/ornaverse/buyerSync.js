// SERVER-ONLY. Shared logic behind both on-demand Buyers-module syncs:
//   - src/app/api/buyers/sync-store/[companyId]/route.js  — every Invoice/
//     Order/Return/Exchange/BuyBack for one store (powers the /buyers LIST
//     page, which otherwise has a chicken-and-egg problem: it can only show
//     customers that already have a Mongo record, so the first time a store
//     is opened there's nothing to click into and nothing ever gets synced).
//   - src/app/api/buyers/sync/[customerId]/route.js — every purchase AND
//     every post-sale outcome (return/exchange/buyback, plus a cancelled
//     order/return/etc — see documentStatus) for one customer across every
//     store (powers the /buyers/[customerId] detail page's own
//     freshen-on-load). This is what lets the Buyers module flag which
//     leads already gave an item back — worth skipping on a follow-up call —
//     versus a genuine repeat customer.
//
// Both call straight into OrnaVerse using the CURRENT request's own session
// cookie (getSessionFromRequest) — same direct-fetch-with-session pattern
// src/app/api/customers/sync/route.js already uses — so no manual cookie
// copy-paste is needed; it works for whichever store/customer the logged-in
// operator can already see.
//
// scripts/backfillBuyerPurchases.mjs duplicates the store-level half of this
// (List → Receipt-List fallback → Retrieve) rather than importing it,
// because a standalone .mjs script run with plain `node` can't resolve this
// app's `@/` path alias.

import { UPSTREAM } from '@/lib/ornaverse/upstream';
import {
  getBuyerHistory, upsertPurchase, unnamedSalesPersonIds, fillSalesPersonNames, recordsMissingCategory, markCategoriesChecked,
  storeDocumentFingerprints,
} from '@/lib/mongo/buyerPurchases';
import API from '@/constants/apiEndpoints';
import { backgroundCall } from '@/lib/ornaverse/backgroundLimiter';

const CONCURRENCY = 2;
const RECENT_MS = 45 * 24 * 60 * 60 * 1000;
const CALL_TIMEOUT_MS = 20_000;
const LIST_PAGE_SIZE = 100;
const MAX_LIST_PAGES = 400;

let storeSyncChain = Promise.resolve();
function oneStoreAtATime(fn) {
  const run = storeSyncChain.then(fn, fn);
  storeSyncChain = run.catch(() => {});
  return run;
}

const norm = (v) => {
  if (v == null || v === '' || v === 'NA') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : String(v);
};

const LIST_VS_SAVED = [
  ['document_status', 'documentStatus'],
  ['net_amount', 'totalAmount'],
  ['balance_amount', 'balanceAmount'],
  ['receipt_amount', 'receiptAmount'],
];

function changedSinceSaved(row, saved) {
  if (!saved) return true;
  return LIST_VS_SAVED.some(([listField, savedField]) => row[listField] !== undefined && norm(row[listField]) !== norm(saved[savedField]));
}

function ornaversePost(path, body, session) {
  return backgroundCall(() => ornaversePostNow(path, body, session));
}

async function ornaversePostNow(path, body, session) {
  const headers = { 'Content-Type': 'application/json', Cookie: session.cookie };
  if (session.csrf) headers['X-CSRF-TOKEN'] = session.csrf;
  const res = await fetch(`${UPSTREAM}/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`${path} failed: HTTP ${res.status}`);
  return res.json();
}

/** One employee-list fetch per company per sync run, however many document types need names. */
function createEmployeeLoader(session) {
  const byCompany = new Map();
  let everyone = null;
  const load = (body, label) => ornaversePost(API.HR.EMPLOYEE_LIST, body, session)
    .then((data) => data?.Entities ?? [])
    .catch((error) => {
      console.warn(`[buyerSync] employee list ${label} failed`, error.message);
      return [];
    });
  return {
    forCompany(companyId) {
      if (!byCompany.has(companyId)) byCompany.set(companyId, load({ Take: 5000, company_id: companyId }, `for company ${companyId}`));
      return byCompany.get(companyId);
    },
    all() {
      everyone ??= load({ Take: 5000 }, '(all)');
      return everyone;
    },
  };
}

async function getSalesPersonNames(companyIds, salesPersonIds, employees) {
  const names = new Map();
  for (const companyId of companyIds) {
    for (const e of await employees.forCompany(companyId)) names.set(e.employee_id, e.employee_name);
  }
  // A sales person can be set up under another company than the store they sell at, so anyone still
  // unnamed is looked up once in the full employee list.
  if ([...salesPersonIds].some((id) => !names.has(id))) {
    for (const e of await employees.all()) if (!names.has(e.employee_id)) names.set(e.employee_id, e.employee_name);
  }
  return names;
}

async function runWithConcurrency(items, worker, concurrency, deadline = Infinity) {
  const results = [];
  let nextIndex = 0;
  async function runNext() {
    while (nextIndex < items.length && Date.now() < deadline) {
      const i = nextIndex++;
      results[i] = await worker(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, runNext));
  return results;
}

function shapeRecord(kind, entity, salesPersonNames) {
  const items = (entity.line_items ?? []).map((row) => ({
    item_id:       row.item_id != null ? String(row.item_id) : undefined,
    item_name:     row.item_name ?? undefined,
    item_category: row.type_name ?? row.item_group_name ?? undefined,
    item_size:     row.item_size_name ?? undefined,
    item_weight:   row.net_weight ?? row.weight ?? undefined,
    price:         row.sub_total ?? row.item_rate ?? undefined,
    quantity:      row.pieces ?? 1,
  }));

  const promoByCode = new Map();
  for (const row of entity.promotion_details ?? []) {
    if (!row?.promotion_code) continue;
    const amount = Number(row.promotion_amount) || 0;
    const existing = promoByCode.get(row.promotion_code);
    if (existing) existing.amount += amount;
    else promoByCode.set(row.promotion_code, { code: row.promotion_code, name: row.promotion_name || row.promotion_code, amount });
  }

  const payments = (entity.receipt_details ?? []).map((p) => ({
    modeName: p.mode_name ?? null,
    amount:   p.amount ?? 0,
    refNo:    p.ref_no ?? null,
  }));

  return {
    customerId:      entity.party_id,
    customerName:    entity.party_name ?? null,
    customerMobile:  entity.mobile ?? null,
    customerEmail:   (entity.email && entity.email !== 'NA') ? entity.email : (entity.party_email && entity.party_email !== 'NA' ? entity.party_email : null),
    customerAddress: null,
    transactionId:   entity.transaction_id,
    documentType:    kind,
    documentNo:      entity.document_no ?? null,
    documentDate:    entity.document_date ?? new Date().toISOString(),
    companyId:       entity.company_id,
    storeName:       entity.company_name ?? null,
    salesPersonId:   entity.sales_person_id ?? null,
    salesPersonName: salesPersonNames.get(entity.sales_person_id) ?? null, // not resolvable from the retrieved entity alone
    items,
    promotions: [...promoByCode.values()],
    payments,
    totalAmount: entity.net_amount ?? null,
    // Same raw document_status every Retrieve call already returns — carried
    // through unchanged so the Buyers module can flag a cancelled order (or
    // a cancelled return/exchange/buyback) without a second lookup.
    documentStatus: entity.document_status ?? null,
    balanceAmount:  entity.balance_amount  ?? null,
    receiptAmount:  entity.receipt_amount  ?? null,
  };
}

async function upsertEntities(kind, entities, employees) {
  const withSalesPerson = entities.filter((e) => e?.sales_person_id != null);
  const companyIds = new Set(withSalesPerson.map((e) => e.company_id));
  const salesPersonNames = await getSalesPersonNames(companyIds, new Set(withSalesPerson.map((e) => e.sales_person_id)), employees);
  let synced = 0;
  for (const entity of entities) {
    if (entity?.party_id == null) continue; // guest sale — nothing to retarget
    await upsertPurchase(shapeRecord(kind, entity, salesPersonNames));
    synced += 1;
  }
  return synced;
}

// ── Store-level sync (every document for one company) ──────────────────────
// List's own rows do NOT carry line_items/promotion_details — confirmed
// live: every purchase synced via List alone came back with items:[] and
// promotions:[] (only receipt_details/payments were present). Retrieve is
// the only endpoint that returns the full document, so List (or, when it
// can't be trusted for this company, the Receipt List fallback — same
// src/services/crossStoreDocuments.js approach) is used ONLY to discover
// which transaction_ids belong to this store; every one of them is then
// Retrieved individually for the real record.

// Return/Exchange/Buyback have no InvoiceReceipt/List-style fallback (that
// fallback exists only because Invoice/Order List was once found unreliably
// scoped by company_id for one real tenant — never observed on these three)
// — RECEIPT_PATH is intentionally left without entries for them; see
// fetchStoreDocuments's own fallback branch, skipped when absent.
const LIST_PATH     = {
  order:    'Services/POS/Order/List',
  invoice:  'Services/POS/Invoice/List',
  return:   'Services/POS/Return/List',
  exchange: 'Services/POS/Exchange/List',
  buyback:  'Services/POS/BuyBack/List',
};
const RETRIEVE_PATH = {
  order:    'Services/POS/Order/Retrieve',
  invoice:  'Services/POS/Invoice/Retrieve',
  return:   'Services/POS/Return/Retrieve',
  exchange: 'Services/POS/Exchange/Retrieve',
  buyback:  'Services/POS/BuyBack/Retrieve',
};
const RECEIPT_PATH  = { order: 'Services/POS/OrderReceipt/List', invoice: 'Services/POS/InvoiceReceipt/List' };
const STORE_SYNC_KINDS = ['invoice', 'order', 'return', 'exchange', 'buyback'];

function groupReceiptsByTransaction(rows) {
  const byTx = new Map();
  for (const row of rows) {
    const key = row.transaction_id;
    const rowDateMs = row.document_date ? new Date(row.document_date).getTime() : 0;
    const existing = byTx.get(key);
    if (existing) {
      if (rowDateMs > existing.documentDateMs) existing.documentDateMs = rowDateMs;
    } else {
      byTx.set(key, { transactionId: key, documentDateMs: rowDateMs });
    }
  }
  return [...byTx.values()];
}

const rowDateMs = (row) => (row?.document_date ? new Date(row.document_date).getTime() : NaN);

/**
 * Newest-first pages of a List, read only as far back as sinceMs (null = every page). Stops early when the
 * run's deadline passes (complete: false), and on a list not scoped to the store (unscoped: true) when the
 * caller has a better source for that case.
 */
async function listStoreRows(path, companyId, session, { sinceMs, deadline, stopIfUnscoped = false }) {
  const rows = [];
  let previousLastId = Infinity;
  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    if (Date.now() >= deadline) return { rows, complete: false };
    let batch;
    try {
      batch = (await ornaversePost(path, {
        Take: LIST_PAGE_SIZE, Skip: page * LIST_PAGE_SIZE, company_id: companyId, Sort: ['transaction_id DESC'],
      }, session))?.Entities ?? [];
    } catch (err) {
      if (page > 0 || err.name === 'TimeoutError') throw err;
      console.warn(`[buyerSync] paged ${path} refused, reading it in one call`, err.message);
      const all = (await ornaversePost(path, { Take: 0, Skip: 0, company_id: companyId }, session))?.Entities ?? [];
      return { rows: all, complete: true };
    }

    if (page === 0 && stopIfUnscoped && batch.length && !batch.some((e) => e.company_id === companyId)) {
      return { rows: batch, complete: true, unscoped: true };
    }
    // OrnaVerse ignoring Skip would repeat page 1 forever; read the whole list in one call instead.
    if (page > 0 && batch.length && batch[0].transaction_id === rows[0]?.transaction_id) {
      const all = (await ornaversePost(path, { Take: 0, Skip: 0, company_id: companyId }, session))?.Entities ?? [];
      return { rows: all, complete: true };
    }

    rows.push(...batch);
    if (batch.length < LIST_PAGE_SIZE) return { rows, complete: true };

    const ids = batch.map((e) => e.transaction_id);
    const newestFirst = ids[0] <= previousLastId && ids.every((id, i) => i === 0 || id <= ids[i - 1]);
    previousLastId = ids.at(-1);
    if (sinceMs != null && newestFirst && batch.every((e) => rowDateMs(e) < sinceMs)) return { rows, complete: true };
  }
  return { rows, complete: false };
}

async function fetchStoreDocuments(kind, companyId, session, { sinceMs, deadline }) {
  const saved = await storeDocumentFingerprints(companyId, kind);
  const listed = await listStoreRows(LIST_PATH[kind], companyId, session, {
    sinceMs, deadline, stopIfUnscoped: Boolean(RECEIPT_PATH[kind]),
  });
  const trustworthy = listed.rows.filter((e) => e.company_id === companyId);
  let complete = listed.complete;

  let transactionIds;
  if (trustworthy.length > 0) {
    transactionIds = trustworthy
      .filter((e) => !('party_id' in e && e.party_id == null))
      .filter((e) => changedSinceSaved(e, saved.get(e.transaction_id)))
      .map((e) => e.transaction_id);
  } else if (RECEIPT_PATH[kind]) {
    const receiptPeek = await ornaversePost(RECEIPT_PATH[kind], { Take: 1, company_id: companyId }, session);
    if ((receiptPeek?.TotalCount ?? 0) === 0) return { entities: [], complete };

    const receipts = await listStoreRows(RECEIPT_PATH[kind], companyId, session, { sinceMs, deadline });
    complete = receipts.complete;
    const recentCutoff = sinceMs ?? Date.now() - RECENT_MS;
    transactionIds = groupReceiptsByTransaction(receipts.rows)
      .filter((g) => !saved.has(g.transactionId) || g.documentDateMs >= recentCutoff)
      .map((g) => g.transactionId);
  } else {
    return { entities: [], complete };
  }

  const retrieved = await runWithConcurrency(transactionIds, async (transactionId) => {
    try {
      const data = await ornaversePost(RETRIEVE_PATH[kind], { EntityId: transactionId }, session);
      return data?.Entity ?? null;
    } catch {
      return null;
    }
  }, CONCURRENCY, deadline);

  if (retrieved.length < transactionIds.length) complete = false;
  return { entities: retrieved.filter((e) => e && e.company_id === companyId), complete };
}

/**
 * Refreshes the POS DB copy of one store's documents. With sinceMs only List rows from that date on are
 * read, without it every page is. Stops at budgetMs and reports complete: false so the next run carries on
 * (documents already saved are skipped then, since only new or changed ones are retrieved).
 * @returns {Promise<{
 *   invoicesSynced: number, ordersSynced: number,
 *   returnsSynced: number, exchangesSynced: number, buybacksSynced: number,
 *   categoriesFilled: number, namesFilled: number, complete: boolean,
 * }>}
 */
export function syncStorePurchases({ companyId, session, sinceMs = null, budgetMs = 5 * 60 * 1000, onStart }) {
  return oneStoreAtATime(async () => {
    await onStart?.();
    const deadline = Date.now() + budgetMs;
    const employees = createEmployeeLoader(session);
    const syncedByKind = [];
    let complete = true;
    for (const kind of STORE_SYNC_KINDS) {
      if (Date.now() >= deadline) {
        complete = false;
        syncedByKind.push(0);
        continue;
      }
      const fetched = await fetchStoreDocuments(kind, companyId, session, { sinceMs, deadline });
      if (!fetched.complete) complete = false;
      syncedByKind.push(await upsertEntities(kind, fetched.entities, employees));
    }
    const [invoicesSynced, ordersSynced, returnsSynced, exchangesSynced, buybacksSynced] = syncedByKind;
    const categoriesFilled = Date.now() < deadline ? await refreshMissingCategories(companyId, session, { deadline, employees }) : 0;
    const namesFilled = Date.now() < deadline ? await fillMissingSalesPersonNames(companyId, session, employees) : 0;
    return { invoicesSynced, ordersSynced, returnsSynced, exchangesSynced, buybacksSynced, categoriesFilled, namesFilled, complete };
  });
}

// The store-level discovery can't see some documents (e.g. a ₹0 freebie invoice has no receipt for the
// Receipt-List fallback to find), so records saved before items carried a category are re-read directly.
export async function refreshMissingCategories(companyId, session, { deadline = Infinity, employees = createEmployeeLoader(session) } = {}) {
  try {
    const stale = await recordsMissingCategory(companyId);
    if (!stale.length) return 0;
    let refreshed = 0;
    const checked = [];
    for (const kind of Object.keys(RETRIEVE_PATH)) {
      const rows = stale.filter((r) => r.documentType === kind);
      if (!rows.length || Date.now() >= deadline) continue;
      const entities = await runWithConcurrency(rows, async (row) => {
        try {
          return (await ornaversePost(RETRIEVE_PATH[kind], { EntityId: row.transactionId }, session))?.Entity ?? null;
        } catch {
          return null;
        }
      }, CONCURRENCY, deadline);
      const found = entities.filter((e) => e && e.company_id === companyId);
      refreshed += await upsertEntities(kind, found, employees);
      const foundIds = new Set(found.map((e) => e.transaction_id));
      checked.push(...rows.filter((r) => foundIds.has(r.transactionId)).map((r) => r._id));
    }
    // Only records OrnaVerse actually returned are marked, so a failed fetch is retried next sync.
    await markCategoriesChecked(checked);
    return refreshed;
  } catch (error) {
    console.warn(`[buyerSync] refreshing item categories for company ${companyId} failed`, error.message);
    return 0;
  }
}

/**
 * Re-reads one document from OrnaVerse into the POS DB, right after this POS saved, posted or cancelled it,
 * so the Buyers/Non-Buyers copy carries its real number and status the same day instead of after the next
 * daily sync. Guest sales (no party) are skipped, as in the sync.
 */
export async function refreshDocument({ kind, transactionId, session }) {
  if (!RETRIEVE_PATH[kind] || transactionId == null) return 0;
  const entity = (await ornaversePost(RETRIEVE_PATH[kind], { EntityId: transactionId }, session))?.Entity;
  if (!entity) return 0;
  return upsertEntities(kind, [entity], createEmployeeLoader(session));
}

// Older records the sync doesn't re-fetch would otherwise keep a missing sales person name forever.
export async function fillMissingSalesPersonNames(companyId, session, employees = createEmployeeLoader(session)) {
  try {
    const ids = await unnamedSalesPersonIds(companyId);
    if (!ids.length) return 0;
    const names = await getSalesPersonNames([companyId], new Set(ids), employees);
    return await fillSalesPersonNames(companyId, new Map(ids.map((id) => [id, names.get(id) ?? null])));
  } catch (error) {
    console.warn(`[buyerSync] filling sales person names for company ${companyId} failed`, error.message);
    return 0;
  }
}

// ── Customer-level sync (every purchase for one party, across every store) ─
// GetPartyTransactions (same endpoint useCustomer360.js uses) is PARTY-scoped
// rather than store-scoped, so unlike the store-level path above it only
// ever returns a lean report row — the real record still needs a Retrieve.

function extractTransactionId(row) {
  return row?.transaction_id ?? row?.TransactionId ?? row?.id ?? null;
}

async function syncCustomerKind(kind, rows, session, employees) {
  const entities = await runWithConcurrency(rows, async (row) => {
    const transactionId = extractTransactionId(row);
    if (transactionId == null) return null;
    try {
      const data = await ornaversePost(RETRIEVE_PATH[kind], { EntityId: transactionId }, session);
      return data?.Entity ?? null;
    } catch (err) {
      console.warn(`[buyerSync] ${kind} ${transactionId} failed`, err.message);
      return null;
    }
  }, CONCURRENCY);
  return upsertEntities(kind, entities.filter(Boolean), employees);
}

/**
 * @returns {Promise<{
 *   invoicesSynced: number, ordersSynced: number,
 *   returnsSynced: number, exchangesSynced: number, buybacksSynced: number,
 * }>}
 */
async function partyRowsInSessionStore(kind, partyId, session) {
  const list = await ornaversePost(LIST_PATH[kind], { Take: 0, Skip: 0, EqualityFilter: { party_id: partyId } }, session);
  return (list?.Entities ?? []).filter((e) => e.party_id === partyId);
}

// Store logins are denied GetPartyTransactions, so they refresh only their own store's documents for this
// customer; other stores' documents come from what those stores already synced into buyerPurchases_POS.
async function syncCustomerFromSessionStore(partyId, session) {
  // Retrieve is not store-restricted, so documents already known from other stores are re-read live too.
  const known = await getBuyerHistory(partyId);
  const employees = createEmployeeLoader(session);
  const synced = [];
  for (const kind of STORE_SYNC_KINDS) {
    try {
      const rows = await partyRowsInSessionStore(kind, partyId, session);
      const seen = new Set(rows.map((r) => r.transaction_id));
      for (const p of known) {
        if (p.documentType === kind && !seen.has(p.transactionId)) rows.push({ transaction_id: p.transactionId });
      }
      synced.push(await syncCustomerKind(kind, rows, session, employees));
    } catch (err) {
      console.warn(`[buyerSync] ${kind} list for party ${partyId} failed`, err.message);
      synced.push(0);
    }
  }
  const [invoicesSynced, ordersSynced, returnsSynced, exchangesSynced, buybacksSynced] = synced;
  return { scope: 'store', invoicesSynced, ordersSynced, returnsSynced, exchangesSynced, buybacksSynced };
}

export async function syncCustomerPurchases({ partyId, session }) {
  let tx;
  try {
    tx = await ornaversePost(API.CUSTOMER_HISTORY.PARTY_TRANSACTIONS, { party_id: partyId }, session);
  } catch {
    tx = null;
  }
  if (!tx || tx.Error) return syncCustomerFromSessionStore(partyId, session);

  // tx.Returns also carries this tenant's Credit Notes — confirmed
  // elsewhere (CreditNote/Retrieve on this tenant returns a full Return
  // entity, document_id 55; there is no separate Credit Note document
  // type here) — so no separate credit-note sync is needed.
  const employees = createEmployeeLoader(session);
  const invoicesSynced  = await syncCustomerKind('invoice',  tx?.Invoices  ?? [], session, employees);
  const ordersSynced    = await syncCustomerKind('order',    tx?.Orders    ?? [], session, employees);
  const returnsSynced   = await syncCustomerKind('return',   tx?.Returns   ?? [], session, employees);
  const exchangesSynced = await syncCustomerKind('exchange', tx?.Exchanges ?? [], session, employees);
  const buybacksSynced  = await syncCustomerKind('buyback',  tx?.BuyBacks  ?? [], session, employees);
  return { scope: 'all', invoicesSynced, ordersSynced, returnsSynced, exchangesSynced, buybacksSynced };
}
