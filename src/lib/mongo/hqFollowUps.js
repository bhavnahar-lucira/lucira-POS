// src/lib/mongo/hqFollowUps.js
//
// Head-office follow-up lists, written by lucira-pos-admin (its Follow-ups page) — ONLY READ here:
//   hqFollowUpLists  { _id, title, reason, note, dueDate, status: 'active'|'closed', storeIds, createdAt, createdBy }
//   hqFollowUpItems  { _id, listId, companyId, mobileKey, customerName, customerId, reasonText, value, activityAt, sentAt }
//
// Progress is never written back: staff log calls with the normal call log (buyerCalls_POS), and each item's
// status is worked out from those logs and bills (lib/hqFollowUps/status.js) — the admin does the same.

import { ObjectId } from 'mongodb';
import { getDb } from './client';

const LISTS = 'hqFollowUpLists';
const ITEMS = 'hqFollowUpItems';
const CALLS = 'buyerCalls_POS';

/** Active lists that include this store, newest first, with this store's items. */
export async function listStoreFollowUps(companyId) {
  const db = await getDb();
  const lists = await db.collection(LISTS)
    .find({ status: 'active', storeIds: companyId }, { projection: { title: 1, reason: 1, note: 1, dueDate: 1, createdAt: 1, createdBy: 1 } })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray();
  if (!lists.length) return { lists, items: [] };
  const items = await db.collection(ITEMS)
    .find({ listId: { $in: lists.map((l) => l._id) }, companyId })
    .limit(5000)
    .toArray();
  return { lists, items };
}

/** One item with its list, only when the list is active and the item belongs to this store. */
export async function getStoreFollowUpItem(id, companyId) {
  if (!ObjectId.isValid(id) || String(new ObjectId(id)) !== String(id)) return null;
  const db = await getDb();
  const item = await db.collection(ITEMS).findOne({ _id: new ObjectId(id), companyId });
  if (!item) return null;
  const list = await db.collection(LISTS).findOne({ _id: item.listId, status: 'active' }, { projection: { title: 1, note: 1, dueDate: 1 } });
  return list ? { item, list } : null;
}

/** Call logs at this store for these mobiles since `since`, oldest first. */
export async function listStoreCallsForMobiles({ environment, companyId, mobileKeys, since }) {
  if (!mobileKeys.length) return [];
  const db = await getDb();
  return db.collection(CALLS)
    .find(
      { environment, companyId, mobileKey: { $in: mobileKeys }, createdAt: { $gte: since } },
      { projection: { mobileKey: 1, outcome: 1, notes: 1, createdAt: 1, followUpAt: 1, visitAt: 1, jcName: 1 } },
    )
    .sort({ createdAt: 1 })
    .toArray();
}
