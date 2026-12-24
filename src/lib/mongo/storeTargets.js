// src/lib/mongo/storeTargets.js
//
// Store targets (see constants/storeTargets.js).
//
//   storeTargets               OWNED BY lucira-pos-admin — only read here.
//                              { _id: "<YYYY-MM>|<companyId>", month, companyId, targets: { <metric>: number }, version, ... }
//   schemeEnrollments_POS      this POS's copy of each store's OrnaVerse scheme enrolments, kept by
//                              lib/targets/schemeSync.js so the dashboard never reads OrnaVerse. Also the
//                              source of other stores' Schemes figure in Reports → Sales Summary, since
//                              OrnaVerse only reports it for the store a login is in.
//   storeTargetProgress_POS    the last progress the POS worked out per store and month; the admin's
//                              Targets page reads it, so both apps show the same numbers.

import { getDb } from './client';

const TARGETS = 'storeTargets'; // owned by lucira-pos-admin — never written here
const SCHEMES = 'schemeEnrollments_POS';
const PROGRESS = 'storeTargetProgress_POS';

let schemeIndexReady = null;
async function schemes() {
  const col = (await getDb()).collection(SCHEMES);
  schemeIndexReady ??= col.createIndex({ environment: 1, companyId: 1, day: 1 }).catch((err) => {
    schemeIndexReady = null;
    console.error('[storeTargets] scheme index', err?.message);
  });
  await schemeIndexReady;
  return col;
}

/** This store's targets for the month, or null when head office set none. */
export async function getStoreTargets(month, companyId) {
  const db = await getDb();
  const doc = await db.collection(TARGETS).findOne({ _id: `${month}|${companyId}` }, { projection: { targets: 1 } });
  return doc?.targets ?? null;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** YYYY-MM-DD in India time. OrnaVerse sends UTC ("2026-12-17T18:30:00.000Z" is 18 Dec in India). */
function istDay(value) {
  if (!value) return null;
  const s = String(value);
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(s)) return s.slice(0, 10);
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? s.slice(0, 10) : new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Replaces a store's copy of its scheme enrolments with OrnaVerse's current list.
 * @param {object[]} rows SchemeEnrollment/List entities for this store
 * @returns {Promise<number>} rows written
 */
export async function replaceStoreSchemeEnrollments(env, companyId, rows) {
  const col = await schemes();
  const now = new Date();
  const docs = rows
    .filter((r) => r?.scheme_enrollment_id != null)
    .map((r) => ({
      _id: `${env}|${companyId}|${r.scheme_enrollment_id}`,
      environment: env,
      companyId,
      enrollmentId: r.scheme_enrollment_id,
      day: istDay(r.document_date),
      schemeAmount: Number(r.scheme_amount) || 0,
      // The booked value (instalment × tenure): what OrnaVerse's POS Dashboard reports as "Schemes".
      totalAmount: Number(r.total_amount) || 0,
      cancelled: r.scheme_status === 0,
      updatedAt: now,
    }));
  if (docs.length) {
    await col.bulkWrite(
      docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })),
      { ordered: false },
    );
  }
  // Enrolments OrnaVerse no longer lists are dropped, so a deleted one stops counting.
  await col.deleteMany({ environment: env, companyId, _id: { $nin: docs.map((d) => d._id) } });
  return docs.length;
}

/** New (not cancelled) scheme enrolments at a store between two YYYY-MM-DD days, inclusive. */
export async function sumStoreSchemeEnrollments(env, companyId, firstDay, lastDay) {
  const col = await schemes();
  const [row] = await col.aggregate([
    { $match: { environment: env, companyId, cancelled: false, day: { $gte: firstDay, $lte: lastDay } } },
    { $group: { _id: null, count: { $sum: 1 }, value: { $sum: '$schemeAmount' } } },
  ]).toArray();
  return { count: row?.count ?? 0, value: row?.value ?? 0 };
}

/**
 * Booked value and number of new (not cancelled) scheme enrolments per store between two YYYY-MM-DD days,
 * inclusive — the value is the same figure as OrnaVerse's POS Dashboard "Schemes", for any store.
 * @returns {Promise<Map<number, {value: number, count: number}>>} companyId → totals (stores with none are absent)
 */
export async function sumSchemesByStore(env, companyIds, firstDay, lastDay) {
  const col = await schemes();
  const rows = await col.aggregate([
    { $match: { environment: env, companyId: { $in: companyIds }, cancelled: false, day: { $gte: firstDay, $lte: lastDay } } },
    { $group: { _id: '$companyId', value: { $sum: '$totalAmount' }, count: { $sum: 1 } } },
  ]).toArray();
  return new Map(rows.map((r) => [r._id, { value: r.value, count: r.count }]));
}

/**
 * Scheme enrolments from a live SchemeEnrollment/List that count for a store and date range: the same rule
 * replaceStoreSchemeEnrollments + sumSchemesByStore apply to the copy (India-time enrolment day, cancelled
 * ones left out), so a live figure and a copied one always agree.
 */
export function countSchemeEnrollments(rows, companyId, firstDay, lastDay) {
  let count = 0;
  let value = 0;
  for (const r of rows ?? []) {
    if (r?.scheme_enrollment_id == null || (r.company_id != null && r.company_id !== companyId)) continue;
    if (r.scheme_status === 0) continue;
    const day = istDay(r.document_date);
    if (!day || day < firstDay || day > lastDay) continue;
    count += 1;
    value += Number(r.total_amount) || 0;
  }
  return { count, value };
}

/** Walk-ins at a store between two YYYY-MM-DD days, inclusive, from the crmVisits_POS copy. */
export async function countStoreWalkIns(env, companyId, firstDay, lastDay) {
  const db = await getDb();
  return db.collection('crmVisits_POS').countDocuments({ environment: env, companyId, day: { $gte: firstDay, $lte: lastDay } });
}

/** Stores the latest progress for the admin's Targets page. */
export async function saveTargetProgress({ env, month, companyId, metrics, computedAt }) {
  const db = await getDb();
  await db.collection(PROGRESS).updateOne(
    { _id: `${env}|${month}|${companyId}` },
    { $set: { environment: env, month, companyId, metrics, computedAt } },
    { upsert: true },
  );
}
