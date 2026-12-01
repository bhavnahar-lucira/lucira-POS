// SERVER-ONLY. Calls a JC logged against a buyer from the POS (outcome, notes, follow-up / store visit).
// The FreJun call itself stays in FreJun; frejunCallId links the two.
import { ObjectId } from 'mongodb';
import { getDb } from './client';

const COLLECTION = 'buyerCalls_POS';

let indexReady = null;

async function collection() {
  const col = (await getDb()).collection(COLLECTION);
  indexReady ??= Promise.all([
    col.createIndex({ environment: 1, companyId: 1, createdAt: -1 }),
    col.createIndex({ environment: 1, customerId: 1, createdAt: -1 }),
    col.createIndex({ frejunCallId: 1 }, { sparse: true }),
  ]).catch((err) => {
    indexReady = null;
    throw err;
  });
  await indexReady;
  return col;
}

const isOpenFollowUp = { doneAt: null, $or: [{ followUpAt: { $ne: null } }, { visitAt: { $ne: null } }] };

/** Saves a call log and closes the customer's earlier open follow-ups at this store (the new call is the follow-up). */
export async function insertBuyerCall(doc) {
  const col = await collection();
  const now = new Date();
  const row = { ...doc, doneAt: null, doneBy: null, createdAt: now };
  const { insertedId } = await col.insertOne(row);
  const samePerson = doc.customerId != null ? { customerId: doc.customerId } : { customerId: null, mobileKey: doc.mobileKey };
  if (doc.customerId == null && !doc.mobileKey) return { ...row, _id: insertedId };
  await col.updateMany(
    { environment: doc.environment, companyId: doc.companyId, ...samePerson, _id: { $ne: insertedId }, ...isOpenFollowUp },
    { $set: { doneAt: now, doneBy: doc.createdBy, closedByCallLog: insertedId } },
  );
  return { ...row, _id: insertedId };
}

export async function setBuyerCallFrejunSync(id, frejunSync) {
  await (await collection()).updateOne({ _id: id }, { $set: { frejunSync } });
}

export async function listStoreBuyerCalls({ environment, companyId, since }) {
  return (await collection())
    .find({ environment, companyId, $or: [{ createdAt: { $gte: since } }, isOpenFollowUp] })
    .sort({ createdAt: -1 })
    .limit(5000)
    .toArray();
}

export async function listCustomerBuyerCalls({ environment, companyId, customerId }) {
  return (await collection())
    .find({ environment, companyId, customerId })
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();
}

export async function listLoggedFrejunCallIds(callIds) {
  if (!callIds.length) return new Set();
  const rows = await (await collection())
    .find({ frejunCallId: { $in: callIds } }, { projection: { frejunCallId: 1 } })
    .toArray();
  return new Set(rows.map((r) => r.frejunCallId));
}

/** Open follow-ups and store visits at a store due on or before `until`. */
export async function listDueFollowUps({ environment, companyId, until }) {
  return (await collection())
    .find({
      environment, companyId, doneAt: null,
      $or: [{ followUpAt: { $ne: null, $lte: until } }, { visitAt: { $ne: null, $lte: until } }],
    })
    .sort({ followUpAt: 1, visitAt: 1 })
    .limit(500)
    .toArray();
}

export async function markFollowUpDone({ environment, companyId, id, user }) {
  if (!ObjectId.isValid(id)) return false;
  const res = await (await collection()).updateOne(
    { _id: new ObjectId(id), environment, companyId, doneAt: null },
    { $set: { doneAt: new Date(), doneBy: user } },
  );
  return res.modifiedCount === 1;
}
