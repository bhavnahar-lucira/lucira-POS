// POS DB copy of OrnaVerse CRM walk-in visits (CRM/CustomerVisits/List), one document per visit, kept fresh
// by lib/nonBuyers/visitSync.js so Non-Buyers reads visits from here instead of OrnaVerse on every load.
import { getDb } from './client';
import { isMaskedValue } from '@/lib/normalizers/customer';

const COLLECTION = 'crmVisits_POS';

let indexReady = null;

async function collection() {
  const col = (await getDb()).collection(COLLECTION);
  indexReady ??= col.createIndex({ environment: 1, companyId: 1, day: -1 }).catch((err) => {
    indexReady = null;
    throw err;
  });
  await indexReady;
  return col;
}

const dayOf = (value) => (value ? String(value).slice(0, 10) : null);

/** Upserts raw visit rows. A masked mobile (store login) never replaces a full one saved from an admin login. */
export async function upsertVisits(env, companyId, rows) {
  if (!rows.length) return 0;
  const now = new Date();
  const ops = rows.filter((r) => r?.id != null).map((row) => {
    const { mobile, ...rest } = row;
    const masked = mobile == null || isMaskedValue(mobile);
    return {
      updateOne: {
        filter: { _id: `${env}|${row.id}` },
        update: {
          $set: { environment: env, companyId, visitId: row.id, day: dayOf(row.date), row: rest, updatedAt: now, ...(!masked && { mobile }) },
          $setOnInsert: { createdAt: now, ...(masked && { mobile: mobile ?? null }) },
        },
        upsert: true,
      },
    };
  });
  if (!ops.length) return 0;
  const res = await (await collection()).bulkWrite(ops, { ordered: false });
  return (res.upsertedCount ?? 0) + (res.modifiedCount ?? 0);
}

/** Raw visit rows for a store, newest first, from fromDay on (every visit when fromDay is empty). */
export async function listStoreVisits(env, companyId, fromDay = '') {
  const docs = await (await collection())
    .find({ environment: env, companyId, ...(fromDay && { day: { $gte: fromDay } }) }, { projection: { row: 1, mobile: 1 } })
    .sort({ day: -1, 'row.date': -1 })
    .toArray();
  return docs.map((d) => ({ ...d.row, mobile: d.mobile ?? null }));
}

/** After a complete full pass: drops visits OrnaVerse no longer returns for the store. */
export async function deleteVisitsNotIn(env, companyId, keepIds) {
  const res = await (await collection()).deleteMany({ environment: env, companyId, visitId: { $nin: [...keepIds] } });
  return res.deletedCount ?? 0;
}
