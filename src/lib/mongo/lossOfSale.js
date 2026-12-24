// src/lib/mongo/lossOfSale.js
//
// Loss of sale. lucira-pos-admin (its Loss of Sale page, lib/lossOfSale.js) owns the settings; the POS only READS
// them, and writes its own record of every "Did the sale happen?" answer.
//
//   lossOfSaleSettings    { _id: 'master', enabled }
//                         { _id: 'store:<company_id>', companyId, enabled, formUrl, … }   — never written here
//   lossOfSaleEvents_POS  { env, store: { id, name, code }, customer: { party_id, name, mobile }, jc: { id, name },
//                           saleHappened, posCheck: 'yes'|'no'|null, mismatch, warned, formOpened, user, at, day }
//
// The POS asks only when the master switch AND the store's own switch are on AND the store has a form link.
// Anything else — including these settings failing to load — keeps the usual Voice of Lucira prompt.

import { getDb } from './client';
import { istDay } from './vocResponses';

const SETTINGS = 'lossOfSaleSettings'; // owned by lucira-pos-admin
const EVENTS = 'lossOfSaleEvents_POS';

const isGoogleFormUrl = (value) => {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && ((host === 'docs.google.com' && url.pathname.startsWith('/forms/')) || host === 'forms.gle');
  } catch {
    return false;
  }
};

/** @returns {Promise<{ enabled: boolean, formUrl: string|null }>} */
export async function getLossOfSaleConfig(companyId) {
  if (companyId == null) return { enabled: false, formUrl: null };
  const db = await getDb();
  const docs = await db.collection(SETTINGS)
    .find({ _id: { $in: ['master', `store:${companyId}`] } }, { projection: { enabled: 1, formUrl: 1 } })
    .toArray();
  const master = docs.find((d) => d._id === 'master');
  const store = docs.find((d) => d._id !== 'master');
  const formUrl = store?.formUrl && isGoogleFormUrl(store.formUrl) ? store.formUrl : null;
  const enabled = !!master?.enabled && !!store?.enabled && !!formUrl;
  return { enabled, formUrl: enabled ? formUrl : null };
}

let indexReady = null;

/** One "Did the sale happen?" answer. */
export async function recordLossOfSaleEvent({ env, store, customer, jc, saleHappened, posCheck, warned, formOpened, user }) {
  const db = await getDb();
  indexReady ??= db.collection(EVENTS).createIndex({ env: 1, at: -1, 'store.id': 1 })
    .catch((err) => { indexReady = null; throw err; });
  await indexReady;
  const now = new Date();
  const mismatch = posCheck != null && (saleHappened ? posCheck === 'no' : posCheck === 'yes');
  await db.collection(EVENTS).insertOne({
    env, store, customer, jc, saleHappened, posCheck, mismatch, warned, formOpened, user, at: now, day: istDay(now),
  });
  return { mismatch };
}
