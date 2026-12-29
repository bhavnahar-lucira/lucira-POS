// src/lib/mongo/lossOfSale.js
//
// Loss of sale, recorded entirely in the POS (no Google Forms). lucira-pos-admin (Loss of Sale page,
// lib/lossOfSale.js) owns the settings and the questions; the POS only READS them, and writes the answers.
//
//   lossOfSaleSettings     { _id: 'master', enabled }
//                          { _id: 'store:<company_id>', companyId, enabled }               — never written here
//                          { _id: 'questions', questions: [...], version }                 — never written here
//   lossOfSaleEvents_POS   one per "Did the sale happen?" answer at the end of a visit:
//                          { env, store: { id, name, code }, customer: { party_id, name, mobile }, jc: { id, name },
//                            saleHappened, posCheck: 'yes'|'no'|null, mismatch, warned, user, at, day, recordId? }
//   lossOfSaleRecords_POS  one per loss of sale form filled in:
//                          { env, store, customer: { party_id, name, mobile, mobileMasked }, jc, answers: [{ id,
//                            question, type, value, otherText }], questionsVersion, source: 'end_visit'|'manual',
//                            eventId, clientId, day, submitted_at, submitted_by }
//
// The POS asks "Did the sale happen?" only when the master switch AND the store's own switch are on. Anything
// else — including these settings failing to load — keeps the usual Voice of Lucira prompt.

import { ObjectId } from 'mongodb';
import { getDb } from './client';
import { istDay } from './vocResponses';
import { DEFAULT_QUESTIONS, CHOICE_TYPES, TYPES } from '@/lib/lossOfSale/questions';

const SETTINGS = 'lossOfSaleSettings'; // owned by lucira-pos-admin
const EVENTS = 'lossOfSaleEvents_POS';
const RECORDS = 'lossOfSaleRecords_POS';

/** @returns {Promise<{ enabled: boolean }>} */
export async function getLossOfSaleConfig(companyId) {
  if (companyId == null) return { enabled: false };
  const db = await getDb();
  const docs = await db.collection(SETTINGS)
    .find({ _id: { $in: ['master', `store:${companyId}`] } }, { projection: { enabled: 1 } })
    .toArray();
  const master = docs.find((d) => d._id === 'master');
  const store = docs.find((d) => d._id !== 'master');
  return { enabled: !!master?.enabled && !!store?.enabled };
}

const ID_RE = /^[a-z0-9_]{1,40}$/;

/** A stored question as the form needs it; anything malformed is dropped rather than breaking the form. */
function cleanQuestion(q) {
  if (!q || !ID_RE.test(q.id ?? '') || !TYPES.includes(q.type) || typeof q.text !== 'string' || !q.text.trim()) return null;
  const options = Array.isArray(q.options) ? q.options.filter((o) => typeof o === 'string' && o.trim()).map((o) => o.trim()) : [];
  if (CHOICE_TYPES.includes(q.type) && !options.length && !q.allowOther) return null;
  return {
    id: q.id,
    text: q.text.trim(),
    type: q.type,
    required: !!q.required,
    allowOther: CHOICE_TYPES.includes(q.type) && !!q.allowOther,
    options: CHOICE_TYPES.includes(q.type) ? options : [],
    hidden: !!q.hidden,
  };
}

/** The questionnaire (all questions, hidden included) and its version. Falls back to the default set. */
export async function getLossOfSaleQuestions() {
  const db = await getDb();
  const doc = await db.collection(SETTINGS).findOne({ _id: 'questions' }, { projection: { questions: 1, version: 1 } });
  const questions = Array.isArray(doc?.questions) ? doc.questions.map(cleanQuestion).filter(Boolean) : [];
  return questions.length ? { questions, version: doc.version ?? 1 } : { questions: DEFAULT_QUESTIONS, version: 0 };
}

const toObjectId = (id) => (typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : null);

let eventIndexReady = null;

/** One "Did the sale happen?" answer. Returns its id. */
export async function recordLossOfSaleEvent({ env, store, customer, jc, saleHappened, posCheck, warned, user }) {
  const db = await getDb();
  eventIndexReady ??= db.collection(EVENTS).createIndex({ env: 1, at: -1, 'store.id': 1 })
    .catch((err) => { eventIndexReady = null; throw err; });
  await eventIndexReady;
  const now = new Date();
  const mismatch = posCheck != null && (saleHappened ? posCheck === 'no' : posCheck === 'yes');
  const { insertedId } = await db.collection(EVENTS).insertOne({
    env, store, customer, jc, saleHappened, posCheck, mismatch, warned, user, at: now, day: istDay(now),
  });
  return { id: String(insertedId), mismatch };
}

let recordIndexesReady = null;

async function records() {
  const db = await getDb();
  const col = db.collection(RECORDS);
  recordIndexesReady ??= Promise.all([
    col.createIndex({ env: 1, clientId: 1 }, { unique: true }),
    col.createIndex({ env: 1, eventId: 1 }, { unique: true, partialFilterExpression: { eventId: { $type: 'objectId' } } }),
    col.createIndex({ env: 1, 'store.id': 1, day: -1 }),
    col.createIndex({ env: 1, day: -1 }),
  ]).catch((err) => { recordIndexesReady = null; throw err; });
  await recordIndexesReady;
  return { db, col };
}

/**
 * The end-of-visit "No" this record answers, when it belongs to the same login's store and customer and has no
 * record yet. Returns its ObjectId or null.
 */
async function matchingEvent(db, { env, storeId, partyId, eventId }) {
  const _id = toObjectId(eventId);
  if (!_id) return null;
  const event = await db.collection(EVENTS).findOne(
    { _id, env, 'store.id': storeId, 'customer.party_id': partyId, saleHappened: false },
    { projection: { recordId: 1 } },
  );
  return event && !event.recordId ? _id : null;
}

/**
 * Saves one loss of sale form. The same clientId twice (a retry after a slow network) returns the first record
 * instead of saving another. Returns { record, created }.
 */
export async function insertLossOfSaleRecord({ env, store, customer, jc, answers, questionsVersion, source, eventId, clientId, user }) {
  const { db, col } = await records();
  const existing = await col.findOne({ env, clientId });
  if (existing) return { record: existing, created: false };

  const event = eventId ? await matchingEvent(db, { env, storeId: store.id, partyId: customer.party_id, eventId }) : null;
  const now = new Date();
  const doc = {
    env, store, customer, jc, answers, questionsVersion,
    source: event ? 'end_visit' : source === 'end_visit' ? 'end_visit' : 'manual',
    eventId: event, clientId, day: istDay(now), submitted_at: now, submitted_by: user,
  };
  try {
    const { insertedId } = await col.insertOne(doc);
    if (event) await db.collection(EVENTS).updateOne({ _id: event }, { $set: { recordId: insertedId } });
    return { record: { ...doc, _id: insertedId }, created: true };
  } catch (err) {
    if (err?.code !== 11000) throw err;
    // Saved a moment ago by the same click (clientId) or the same visit (eventId) — return that one.
    const again = await col.findOne({ env, $or: [{ clientId }, ...(event ? [{ eventId: event }] : [])] });
    if (again) return { record: again, created: false };
    throw err;
  }
}

/** The Mongo filter for the list, summary and export. storeIds = null means every store (super admin). */
export function buildRecordFilter({ env, storeIds = null, fromDay, toDay, jcId, answers = {} }) {
  const answerMatches = Object.entries(answers).map(([id, value]) => ({ answers: { $elemMatch: { id, value } } }));
  return {
    env,
    ...(storeIds && { 'store.id': { $in: storeIds } }),
    ...((fromDay || toDay) && { day: { ...(fromDay && { $gte: fromDay }), ...(toDay && { $lte: toDay }) } }),
    ...(jcId && { 'jc.id': jcId }),
    ...(answerMatches.length && { $and: answerMatches }),
  };
}

export async function listLossOfSaleRecords(filter, { skip = 0, limit = 50 } = {}) {
  const { col } = await records();
  const [rows, total] = await Promise.all([
    col.find(filter, { projection: { clientId: 0 } }).sort({ submitted_at: -1 }).skip(skip).limit(limit).toArray(),
    col.countDocuments(filter),
  ]);
  return { rows, total };
}

/** How often each choice was picked: { total, counts: { product: { Ring: 4, Other: 1 } } }. */
export async function countLossOfSaleAnswers(filter) {
  const { col } = await records();
  const [groups, total] = await Promise.all([
    col.aggregate([
      { $match: filter },
      { $unwind: '$answers' },
      { $match: { 'answers.type': { $in: CHOICE_TYPES }, 'answers.value': { $ne: null } } },
      { $unwind: '$answers.value' }, // a single choice is unwound as itself
      { $group: { _id: { q: '$answers.id', v: '$answers.value' }, count: { $sum: 1 } } },
    ]).toArray(),
    col.countDocuments(filter),
  ]);
  const counts = {};
  for (const { _id, count } of groups) (counts[_id.q] ??= {})[_id.v] = count;
  return { total, counts };
}
