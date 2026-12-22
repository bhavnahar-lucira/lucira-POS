// src/lib/mongo/buyerPurchases.js
//
// Customer purchase history — custom, independent of OrnaVerse (which has
// no cross-store, relationship-oriented view of its own). One document PER
// PURCHASE, not one per customer: keeps the write path a plain idempotent
// upsert (no $push-into-array races between the live checkout hook and the
// backfill script), and makes both real query shapes — "every purchase for
// this customer" and "every purchase at this store" — a plain indexed
// find()/aggregate(), never a nested-array scan.
//
// _id is derived from documentType+transactionId (see upsertPurchase) so a
// backfill re-run, or a retried live-capture POST, always overwrites the
// SAME document instead of creating a duplicate — the one piece of
// idempotency this whole module leans on.
//
// PAN (pan_no/pan_document) is deliberately never part of this record —
// same precedent as customerProfile.js, which already omits these from its
// own Mongo mirror. Not needed for retargeting, reduces exposure.

import { getDb } from './client';
import { normalizeMobileKey } from './normalizeMobile';
import { ACTIVE_ENV } from '@/lib/ornaverse/environment';

const COLLECTION = 'buyerPurchases_POS';

// Confirmed live 2026-10-15: a UAT test order appeared under /buyers while
// running LIVE — this collection is one shared Mongo database across both
// OrnaVerse environments. Every record now carries which one it came from
// (stamped server-side by the route, never client-supplied), and every read
// here scopes to the CURRENT environment only. Records written before this
// fix have no `environment` field at all — those predate UAT/LIVE mixing
// ever being recorded, so they're treated as LIVE (the overwhelmingly
// likely case: real historical sales, not test data) rather than hidden.
function environmentMatch() {
  return ACTIVE_ENV === 'LIVE'
    ? { $or: [{ environment: 'LIVE' }, { environment: { $exists: false } }] }
    : { environment: 'UAT' };
}

function buildId({ documentType, transactionId }) {
  return `${documentType}-${transactionId}`;
}

/**
 * @param {{
 *   customerId: number, customerName?: string, customerMobile?: string,
 *   customerEmail?: string, customerAddress?: object,
 *   transactionId: number, documentType: 'invoice'|'order'|'return'|'exchange'|'buyback',
 *   documentNo?: string, documentDate: string|Date,
 *   companyId: number, storeName?: string,
 *   salesPersonId?: number, salesPersonName?: string,
 *   items: object[], promotions: object[], payments: object[],
 *   totalAmount: number,
 * }} record
 */
export async function upsertPurchase(record) {
  const db = await getDb();
  const _id = buildId(record);
  const documentDate = record.documentDate ? new Date(record.documentDate) : new Date();

  await db.collection(COLLECTION).updateOne(
    { _id },
    {
      $set: {
        customerId:      record.customerId,
        customerName:    record.customerName    ?? null,
        customerMobile:  record.customerMobile  ?? null,
        customerEmail:   record.customerEmail   ?? null,
        customerAddress: record.customerAddress ?? null,
        transactionId:   record.transactionId,
        documentType:    record.documentType,
        documentNo:      record.documentNo ?? null,
        documentDate,
        companyId:       record.companyId,
        environment:     record.environment ?? ACTIVE_ENV,
        storeName:       record.storeName ?? null,
        salesPersonId:   record.salesPersonId   ?? null,
        // Only written when known, so a sync without the name never wipes one saved at checkout.
        ...(record.salesPersonName != null && { salesPersonName: record.salesPersonName }),
        items:          record.items       ?? [],
        promotions:      record.promotions  ?? [],
        payments:        record.payments    ?? [],
        totalAmount:     record.totalAmount ?? 0,
        // documentStatus: 0 Draft / 1 Posted / 2 Cancelled — same raw
        // document_status every other list in this app already reads (see
        // deriveDocumentStatus, useCustomerOrders.js). balance/receipt are
        // stored alongside it so the UI can reuse that SAME shared precedence
        // helper instead of re-deriving "cancelled" with its own logic.
        // Lets the Buyers module flag "this lead cancelled/returned/
        // exchanged their purchase" — a signal for who's worth a follow-up
        // call and who isn't — without a second write path.
        documentStatus:  record.documentStatus ?? null,
        balanceAmount:   record.balanceAmount  ?? null,
        receiptAmount:   record.receiptAmount  ?? null,
        updatedAt:       new Date(),
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true },
  );
}

/**
 * Every raw purchase document for a scope, newest first — powers the
 * /buyers list page. Returned UNGROUPED (not one row per customer) so the
 * page can apply its date-range/document-type filters against the real
 * purchase-level data first, then group into buyer summary rows — grouping
 * ahead of time (e.g. a `$group` aggregation here) would bake in "lifetime"
 * totals that can't be re-sliced by a filter without a round trip per filter
 * combination.
 * @param {{ companyId?: number }} params — omit for every store (admin only;
 *   callers are responsible for only omitting this for an admin session).
 */
export async function listPurchases({ companyId } = {}) {
  const db = await getDb();
  const match = { ...environmentMatch(), ...(companyId != null ? { companyId } : {}) };
  return db.collection(COLLECTION).find(match).sort({ documentDate: -1 }).toArray();
}

export async function listStoreBuyerMobiles(companyId) {
  const db = await getDb();
  return db.collection(COLLECTION)
    .find({ ...environmentMatch(), companyId, customerMobile: { $nin: [null, ''] } }, { projection: { _id: 0, customerId: 1, customerMobile: 1 } })
    .toArray();
}

/** One store's invoices and orders, only the fields the Non-Buyers matching needs. */
/** Map(transactionId → saved status/amounts) for one store and document type, to skip unchanged documents on sync. */
export async function storeDocumentFingerprints(companyId, documentType) {
  const db = await getDb();
  const rows = await db.collection(COLLECTION)
    .find(
      { ...environmentMatch(), companyId, documentType },
      { projection: { transactionId: 1, documentDate: 1, documentStatus: 1, balanceAmount: 1, receiptAmount: 1, totalAmount: 1 } },
    )
    .toArray();
  return new Map(rows.map((r) => [r.transactionId, r]));
}

const SYNC_STATE = 'buyerSyncState_POS';

/**
 * Claims a sync slot when no run is in progress and the last claim is older than `cutoff` (or minIntervalMs
 * ago), or when the last run went stale (the server died mid-run, so it is redone), and any retryAt has
 * passed; with onlyIfDirty, only when markSyncDirty has
 * flagged new data (the flag is cleared by the claim). Shared by every server instance. Returns the slot
 * document when claimed, else null.
 */
export async function claimSyncSlot(id, { minIntervalMs = 0, cutoff, staleRunMs, onlyIfDirty = false }) {
  const col = (await getDb()).collection(SYNC_STATE);
  const now = Date.now();
  const claimedBefore = cutoff ?? new Date(now - minIntervalMs);
  try {
    return await col.findOneAndUpdate(
      {
        _id: id,
        $and: [
          { $or: [{ runningSince: null }, { runningSince: { $lt: new Date(now - staleRunMs) } }] },
          {
            $or: [
              { lastSyncAt: { $exists: false } },
              { lastSyncAt: { $lt: claimedBefore } },
              { runningSince: { $lt: new Date(now - staleRunMs) } },
            ],
          },
          { $or: [{ retryAt: null }, { retryAt: { $lt: new Date(now) } }] },
          ...(onlyIfDirty ? [{ dirty: true }] : []),
        ],
      },
      { $set: { lastSyncAt: new Date(now), runningSince: new Date(now), retryAt: null, ...(onlyIfDirty && { dirty: false }) } },
      { upsert: !onlyIfDirty, returnDocument: 'after' },
    );
  } catch (err) {
    if (err?.code === 11000) return null;
    throw err;
  }
}

/** Flags that OrnaVerse has new data for this slot, so the next onlyIfDirty claim runs a top-up. */
export async function markSyncDirty(id) {
  await (await getDb()).collection(SYNC_STATE).updateOne({ _id: id }, { $set: { dirty: true } });
}

export async function heartbeatSyncSlot(id) {
  await (await getDb()).collection(SYNC_STATE).updateOne({ _id: id }, { $set: { runningSince: new Date() } });
}

export async function finishSyncSlot(id, fields) {
  await (await getDb()).collection(SYNC_STATE).updateOne(
    { _id: id },
    { $set: { ...fields, runningSince: null, lastFinishedAt: new Date() } },
  );
}

export async function readSyncSlot(id) {
  return (await getDb()).collection(SYNC_STATE).findOne({ _id: id });
}

/** Several sync slots in one read. @returns {Promise<Map<string, object>>} id → slot */
export async function readSyncSlots(ids) {
  const docs = await (await getDb()).collection(SYNC_STATE).find({ _id: { $in: ids } }).toArray();
  return new Map(docs.map((d) => [d._id, d]));
}

// A bill saved at checkout can carry documentDate = IST wall-clock time written as UTC (5h30m late)
// until the OrnaVerse sync rewrites it; such a bill's documentDate sits exactly 5h30m after createdAt.
// Same rule as lucira-pos-admin's lib/sales.js billTime().
const BILL_SHIFT_MS = 330 * 60 * 1000;
const SHIFT_SLACK_MS = 2 * 60 * 1000;
const billTime = (d) => {
  const doc = new Date(d.documentDate);
  const created = d.createdAt ? new Date(d.createdAt) : null;
  return created && Math.abs(doc - created - BILL_SHIFT_MS) <= SHIFT_SLACK_MS ? created : doc;
};

/**
 * Gross sales at a store in [from, to): posted invoices and orders, drafts (0) and cancelled (2) left out —
 * the same rule as the dashboard's Today's Revenue. For store targets.
 * @returns {Promise<{ total: number, bills: number }>}
 */
export async function sumStoreSales(companyId, from, to) {
  const db = await getDb();
  const docs = await db.collection(COLLECTION)
    .find(
      {
        ...environmentMatch(),
        companyId,
        documentType: { $in: ['invoice', 'order'] },
        documentStatus: { $nin: [0, 2] },
        documentDate: { $gte: from, $lt: new Date(to.getTime() + BILL_SHIFT_MS) },
      },
      { projection: { _id: 0, documentDate: 1, createdAt: 1, totalAmount: 1 } },
    )
    .toArray();
  let total = 0;
  let bills = 0;
  for (const d of docs) {
    const at = billTime(d);
    if (at < from || at >= to) continue;
    total += Number(d.totalAmount) || 0;
    bills += 1;
  }
  return { total: Math.round(total), bills };
}

/**
 * Posted invoices and orders at ANY store since `since`, grouped by 10-digit mobile, oldest first — for
 * head-office follow-ups ("did the customer buy?").
 * @returns {Promise<Map<string, { at: Date, amount: number }[]>>}
 */
export async function listSalesByMobileSince(since) {
  const db = await getDb();
  const docs = await db.collection(COLLECTION)
    .find(
      { ...environmentMatch(), documentType: { $in: ['invoice', 'order'] }, documentStatus: { $nin: [0, 2] }, documentDate: { $gte: since } },
      { projection: { _id: 0, customerMobile: 1, documentDate: 1, createdAt: 1, totalAmount: 1 } },
    )
    .toArray();
  const byKey = new Map();
  for (const d of docs) {
    const key = normalizeMobileKey(d.customerMobile);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ at: billTime(d), amount: Number(d.totalAmount) || 0 });
  }
  for (const list of byKey.values()) list.sort((a, b) => a.at - b.at);
  return byKey;
}

export async function listStoreSales(companyId) {
  const db = await getDb();
  return db.collection(COLLECTION)
    .find(
      { ...environmentMatch(), companyId, documentType: { $in: ['invoice', 'order'] } },
      {
        projection: {
          documentType: 1, documentNo: 1, documentDate: 1, documentStatus: 1,
          balanceAmount: 1, receiptAmount: 1, totalAmount: 1, customerName: 1, customerMobile: 1,
        },
      },
    )
    .toArray();
}

/** Every store's invoices and orders, only the fields the Repeat Customers report needs. */
export async function listAllSalesForRepeatReport() {
  const db = await getDb();
  return db.collection(COLLECTION)
    .find(
      { ...environmentMatch(), documentType: { $in: ['invoice', 'order'] } },
      {
        projection: {
          _id: 0, customerId: 1, customerName: 1, customerMobile: 1, companyId: 1, documentType: 1,
          documentNo: 1, documentDate: 1, documentStatus: 1, totalAmount: 1, payments: 1, 'items.item_name': 1,
        },
      },
    )
    .toArray();
}

const missingName ={ $or: [{ salesPersonName: null }, { salesPersonName: { $exists: false } }] };

/** Sales person ids at a store that still have records without a name. */
export async function unnamedSalesPersonIds(companyId) {
  const db = await getDb();
  return db.collection(COLLECTION).distinct('salesPersonId', {
    ...environmentMatch(), companyId, salesPersonId: { $gt: 0 }, ...missingName,
  });
}

const missingCategory = {
  items: { $elemMatch: { $or: [{ item_category: { $exists: false } }, { item_category: null }, { item_category: '' }] } },
  categoriesChecked: { $ne: true },
};

/** Records of one store with an item that has no category and haven't been re-checked yet (oldest sync first). */
export async function recordsMissingCategory(companyId, limit = 300) {
  const db = await getDb();
  return db.collection(COLLECTION)
    .find({ ...environmentMatch(), companyId, ...missingCategory }, { projection: { documentType: 1, transactionId: 1 } })
    .sort({ updatedAt: 1 })
    .limit(limit)
    .toArray();
}

/** Marks records as re-checked so items OrnaVerse itself leaves uncategorised aren't re-fetched on every sync. */
export async function markCategoriesChecked(ids) {
  if (!ids.length) return;
  const db = await getDb();
  await db.collection(COLLECTION).updateMany({ _id: { $in: ids } }, { $set: { categoriesChecked: true } });
}

/** Fills in missing sales person names only; never changes a name that is already set. Returns records updated. */
export async function fillSalesPersonNames(companyId, namesById) {
  const ops = [...namesById].filter(([, name]) => name).map(([salesPersonId, name]) => ({
    updateMany: {
      filter: { ...environmentMatch(), companyId, salesPersonId, ...missingName },
      update: { $set: { salesPersonName: name } },
    },
  }));
  if (!ops.length) return 0;
  const db = await getDb();
  const result = await db.collection(COLLECTION).bulkWrite(ops, { ordered: false });
  return result.modifiedCount;
}

/**
 * Posted invoices and orders per store + sales person in a date range (IST days, inclusive):
 * [{ companyId, salesPersonId, salesPersonName, invoices, invoiceValue, orders, orderValue }].
 */
export async function salesPersonDocumentTotals({ companyIds, fromDate, toDate }) {
  const db = await getDb();
  const sum = (type, field) => ({ $sum: { $cond: [{ $eq: ['$documentType', type] }, field, 0] } });
  const rows = await db.collection(COLLECTION).aggregate([
    {
      $match: {
        ...environmentMatch(),
        companyId: { $in: companyIds },
        documentType: { $in: ['invoice', 'order'] },
        documentStatus: { $nin: [0, 2] },
        documentDate: { $gte: new Date(`${fromDate}T00:00:00+05:30`), $lte: new Date(`${toDate}T23:59:59.999+05:30`) },
      },
    },
    {
      $group: {
        _id: { companyId: '$companyId', salesPersonId: '$salesPersonId' },
        salesPersonName: { $max: '$salesPersonName' },
        invoices: sum('invoice', 1),
        invoiceValue: sum('invoice', '$totalAmount'),
        orders: sum('order', 1),
        orderValue: sum('order', '$totalAmount'),
      },
    },
  ]).toArray();
  return rows.map(({ _id, ...rest }) => ({ ..._id, ...rest }));
}

/**
 * Detailed sales documents per store + sales person in a date range (IST days, inclusive).
 */
export async function salesPersonSalesDetails({ companyIds, fromDate, toDate }) {
  const db = await getDb();
  return db.collection(COLLECTION).find({
    ...environmentMatch(),
    companyId: { $in: companyIds },
    documentType: { $in: ['invoice', 'order'] },
    documentStatus: { $nin: [0, 2] },
    documentDate: {
      $gte: new Date(`${fromDate}T00:00:00+05:30`),
      $lte: new Date(`${toDate}T23:59:59.999+05:30`),
    },
  }).sort({ documentDate: -1 }).toArray();
}

/**
 * Every purchase for one customer, newest first — powers the
 * /buyers/[customerId] detail page.
 */
export async function getBuyerHistory(customerId) {
  const db = await getDb();
  const col = db.collection(COLLECTION);
  const purchases = await col.find({ customerId, ...environmentMatch() }).sort({ documentDate: -1 }).toArray();

  // Exchange/BuyBack documents come back from OrnaVerse without company_name; name them from the same store's other documents.
  const unnamed = [...new Set(purchases.filter((p) => !p.storeName && p.companyId != null).map((p) => p.companyId))];
  if (unnamed.length) {
    const names = await col.aggregate([
      { $match: { companyId: { $in: unnamed }, storeName: { $nin: [null, ''] }, ...environmentMatch() } },
      { $sort: { updatedAt: -1 } },
      { $group: { _id: '$companyId', storeName: { $first: '$storeName' } } },
    ]).toArray();
    const byCompany = new Map(names.map((n) => [n._id, n.storeName]));
    for (const p of purchases) if (!p.storeName) p.storeName = byCompany.get(p.companyId) ?? null;
  }
  return purchases;
}

/** The customer's full 10-digit mobile from their purchases (never a masked one), or null. */
export async function findFullMobileForCustomer(customerId) {
  const db = await getDb();
  const rows = await db.collection(COLLECTION)
    .find({ ...environmentMatch(), customerId, customerMobile: { $regex: /^\+?\d{10,13}$/ } }, { projection: { customerMobile: 1 } })
    .sort({ documentDate: -1 })
    .limit(1)
    .toArray();
  const digits = String(rows[0]?.customerMobile ?? '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? digits : null;
}

/** Customer ids at a store whose purchases carry this mobile (last 10 digits), newest purchase first. */
export async function findStoreCustomerIdsByMobile(companyId, mobileKey) {
  if (!mobileKey) return [];
  const db = await getDb();
  const rows = await db.collection(COLLECTION)
    .find({ ...environmentMatch(), companyId, customerMobile: new RegExp(`${mobileKey}$`) }, { projection: { customerId: 1 } })
    .sort({ documentDate: -1 })
    .limit(50)
    .toArray();
  return [...new Set(rows.map((r) => r.customerId))];
}
