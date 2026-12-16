import { ObjectId } from 'mongodb';
import { getDb } from './client';

// Store feedback on the POS (feature requests, bugs, wrong data), one document per submission.
const FEEDBACK = 'storeFeedback_POS';

let indexesReady = null;

async function collection() {
  const db = await getDb();
  const feedback = db.collection(FEEDBACK);
  indexesReady ??= Promise.all([
    feedback.createIndex({ env: 1, 'store.id': 1, submitted_at: -1 }),
    feedback.createIndex({ env: 1, status: 1, submitted_at: -1 }),
  ]).catch((err) => {
    indexesReady = null;
    throw err;
  });
  await indexesReady;
  return feedback;
}

export const toPublicFeedback = ({ _id, ...rest }) => ({ id: String(_id), ...rest });

export async function insertFeedback(doc) {
  const feedback = await collection();
  const now = new Date();
  const row = { ...doc, status: 'open', replies: [], submitted_at: now, updated_at: now };
  const { insertedId } = await feedback.insertOne(row);
  return { ...row, _id: insertedId };
}

/** storeIds = null: every store (super admin). */
export async function listFeedback({ env, storeIds = null, status = null }, { skip = 0, limit = 50 } = {}) {
  const feedback = await collection();
  const filter = { env, ...(storeIds && { 'store.id': { $in: storeIds } }), ...(status && { status }) };
  const [rows, total, byStatus] = await Promise.all([
    feedback.find(filter).sort({ submitted_at: -1 }).skip(skip).limit(limit).toArray(),
    feedback.countDocuments(filter),
    feedback.aggregate([
      { $match: { env, ...(storeIds && { 'store.id': { $in: storeIds } }) } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]).toArray(),
  ]);
  return { rows, total, counts: Object.fromEntries(byStatus.map((s) => [s._id, s.n])) };
}

/** Status change and an optional reply, kept as a history on the feedback. */
export async function updateFeedback(env, id, { status, reply, by }) {
  if (!ObjectId.isValid(id)) return null;
  const feedback = await collection();
  const now = new Date();
  const entry = { status, reply: reply || '', by, at: now };
  return feedback.findOneAndUpdate(
    { _id: new ObjectId(id), env },
    { $set: { status, updated_at: now }, $push: { replies: entry } },
    { returnDocument: 'after' },
  );
}
