// SERVER-ONLY. Stock Transfer Requests: a store finds a piece at another branch and asks for it.
// Flow (POS only — OrnaVerse has no request document): requested → the holding store accepts → HO approves →
// the holding store posts a pre-filled Branch Out → the requesting store receives it (no further HO approval).
import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/mongo/client';
import { ornaverseCall, getApprovalsCollection, APPROVAL_STATUS } from '@/lib/branchTransfer/approvals';
import { getTenantCatalog } from '@/lib/catalog/tenantCatalog';
import API from '@/constants/apiEndpoints';
import APP_CONFIG from '@/constants/appConfig';

const EP = API.BRANCH_TRANSFER;
const COLLECTION = 'stockTransferRequests_POS';
const DAY_MS = 24 * 60 * 60 * 1000;
export const REQUEST_EXPIRY_DAYS = 7;
const FINISH_GOODS_LOCATION = 1;
const COMPANIES_TTL_MS = 30 * 60 * 1000;
const STOCK_TTL_MS = 5 * 60 * 1000;

export const REQUEST_STATUS = {
  REQUESTED: 'requested',
  STORE_ACCEPTED: 'store_accepted',
  STORE_DECLINED: 'store_declined',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  SENT: 'sent',
  RECEIVED: 'received',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
};
export const OPEN_STATUSES = [REQUEST_STATUS.REQUESTED, REQUEST_STATUS.STORE_ACCEPTED, REQUEST_STATUS.APPROVED];

const cache = (globalThis.__stockRequestCache ??= { companies: new Map(), stock: new Map(), inflight: new Map() });

let indexReady = null;
export async function getRequestsCollection() {
  const col = (await getDb()).collection(COLLECTION);
  indexReady ??= Promise.all([
    col.createIndex({ env: 1, request_no: 1 }, { unique: true }),
    col.createIndex({ env: 1, from_company_id: 1, created_at: -1 }),
    col.createIndex({ env: 1, to_company_id: 1, created_at: -1 }),
    col.createIndex({ env: 1, status: 1 }),
    col.createIndex({ env: 1, 'items.sku': 1, status: 1 }),
  ]).catch((err) => {
    indexReady = null;
    throw err;
  });
  await indexReady;
  return col;
}

export const toObjectId = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);
export const toPublicRequest = ({ _id, ...rest }) => ({ id: String(_id), ...rest });

/** Every company with its party id (a Branch Out is addressed to the destination's party). */
export async function getCompanies(session) {
  const hit = cache.companies.get(session.env);
  if (hit && Date.now() - hit.at < COMPANIES_TTL_MS) return hit.rows;
  const rows = ((await ornaverseCall(session, EP.COMPANY_LIST, { Take: 0 }))?.Entities ?? []).map((c) => ({
    company_id: c.company_id, company_code: c.company_code, party_id: c.party_id,
    name: c.mailing_name || c.company_name || c.company_code,
  }));
  cache.companies.set(session.env, { rows, at: Date.now() });
  return rows;
}

/**
 * Every other store, tagged by how its stock reaches this one: 'branch' = OrnaVerse's Transfer To Branch lists it
 * (sent with a pre-filled Branch Out); 'ho' = franchise (FOCO) stores, whose stock HO moves itself in OrnaVerse.
 */
export async function getBranchStores(session, myCompany) {
  const companies = await getCompanies(session);
  const network = await getBranchNetwork(session, companies);
  const iAmBranch = network.has(myCompany.party_id);
  return companies
    .filter((c) => c.company_id !== myCompany.company_id)
    .map((c) => ({ ...c, transfer_mode: iAmBranch && network.has(c.party_id) ? 'branch' : 'ho' }));
}

/** Parties in the Branch Transfer network: HO plus every store HO's own Transfer To Branch lists (franchises are not). */
async function getBranchNetwork(session, companies) {
  const hit = cache.companies.get(`${session.env}|network`);
  if (hit && Date.now() - hit.at < COMPANIES_TTL_MS) return hit.rows;
  const ho = companies.find((c) => c.company_code === 'HO') ?? companies.find((c) => c.company_id === 1);
  const parties = ho ? (await ornaverseCall(session, EP.DESTINATIONS, {
    Sort: ['party_name'], ColumnSelection: 1, IncludeColumns: ['party_id', 'party_name'],
    company_id: ho.company_id, current_company_id: ho.party_id, Skip: 0, Take: 0, party_sub_types: [1, 2],
  }))?.Entities ?? [] : [];
  const companyParties = new Set(companies.map((c) => c.party_id));
  const rows = new Set([ho?.party_id, ...parties.map((p) => p.party_id)].filter((id) => companyParties.has(id)));
  cache.companies.set(`${session.env}|network`, { rows, at: Date.now() });
  return rows;
}

const ageDays = (date) => {
  const t = date ? new Date(date).getTime() : NaN;
  return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / DAY_MS)) : null;
};

const imageIndexes = new WeakMap();

function imageIndex(session, companyId) {
  const { rows } = getTenantCatalog(session, companyId);
  if (!rows) return new Map();
  if (imageIndexes.has(rows)) return imageIndexes.get(rows);
  const map = new Map();
  for (const r of rows) {
    const src = r.image ?? r.image_url ?? r.image_1 ?? null;
    if (r.item_id != null && src && !map.has(r.item_id)) map.set(r.item_id, src);
  }
  imageIndexes.set(rows, map);
  return map;
}

/** Photos come from the shared catalog copy at read time, so they appear as soon as that copy is built. */
export function withImages(session, companyId, pieces) {
  const images = imageIndex(session, companyId);
  return pieces.map((p) => (p.image ? p : { ...p, image: images.get(p.item_id) ?? null }));
}

function toPiece(r) {
  return {
    sku: r.sku, item_id: r.item_id, item_attribute_id: r.item_attribute_id, item_code: r.item_code, item_name: r.item_name,
    item_group_name: r.item_group_name, karat_name: r.karat_name, metal_color_name: r.metal_color_name,
    pieces: r.pieces, weight: r.weight, net_weight: r.net_weight, diamond_weight: r.diamond_weight,
    certificate_no: r.certificate_no || null, company_id: r.company_id,
    since: r.document_date, since_doc: r.document_name, age_days: ageDays(r.document_date),
    image: null,
  };
}

/**
 * Sellable pieces (Finish Goods, not reserved for an order) at `holder`, as the Transfer To Branch picker would list
 * them for a transfer to `requesterPartyId`. Cached per holder + requester + category, shared by every viewer.
 */
export async function getStoreStock(session, holder, requesterPartyId, baseItemId) {
  const key = `${session.env}|${holder.company_id}|${holder.transfer_mode === 'ho' ? 'ho' : requesterPartyId}|${baseItemId}`;
  const hit = cache.stock.get(key);
  if (hit && Date.now() - hit.at < STOCK_TTL_MS) return withImages(session, holder.company_id, hit.rows);
  if (cache.inflight.has(key)) return withImages(session, holder.company_id, await cache.inflight.get(key));
  const run = (async () => {
    const viaBranchOut = holder.transfer_mode !== 'ho';
    const data = await ornaverseCall(session, EP.STOCK, {
      Skip: 0, Take: 0, has_sku: true,
      ...(viaBranchOut ? {
        enforce_huid_sale_policy: true, current_document_id: APP_CONFIG.DOCUMENT_TYPES.BRANCH_OUT, sale_party_id: requesterPartyId,
      } : {}),
      company_id: holder.company_id, EqualityFilter: { base_item_id: null }, base_item_id: String(baseItemId),
    });
    const sellable = (data?.Entities ?? [])
      .filter((r) => r.company_id === holder.company_id && r.location_id === FINISH_GOODS_LOCATION && !r.is_allocated && r.sku);
    // Requests are per tagged piece; bulk lots (gold coins: one SKU, many pieces, several rows) can't be asked for piece by piece.
    const skuRows = new Map();
    for (const r of sellable) skuRows.set(r.sku, (skuRows.get(r.sku) ?? 0) + 1);
    const rows = sellable.filter((r) => (r.pieces ?? 1) === 1 && skuRows.get(r.sku) === 1).map(toPiece);
    cache.stock.set(key, { rows, at: Date.now() });
    return rows;
  })().finally(() => cache.inflight.delete(key));
  cache.inflight.set(key, run);
  return withImages(session, holder.company_id, await run);
}

export function dropStockCache(env, companyId) {
  for (const key of cache.stock.keys()) if (key.startsWith(`${env}|${companyId}|`)) cache.stock.delete(key);
}

export function historyEntry(session, action, extra = {}) {
  return { action, by: session.username, company_id: session.companyId ?? null, at: new Date(), ...extra };
}

/** Next number for the requesting store: STR-<code>-<yy>-0001. */
export async function insertWithNumber(col, doc) {
  const yy = String(new Date().getFullYear()).slice(-2);
  const prefix = `STR-${doc.from_company_code}-${yy}-`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const last = await col.find({ env: doc.env, request_no: { $regex: `^${prefix}` } }).sort({ request_no: -1 }).limit(1).next();
    const seq = (Number(last?.request_no?.slice(prefix.length)) || 0) + 1;
    const request_no = `${prefix}${String(seq).padStart(4, '0')}`;
    try {
      const { insertedId } = await col.insertOne({ ...doc, request_no });
      return { ...doc, request_no, _id: insertedId };
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }
  throw new Error('Could not number the request — please try again.');
}

/**
 * Moves requests on from what OrnaVerse shows: open ones past their expiry expire; sent ones become received once
 * the Branch In is authorised, and their Branch In gets an automatic HO receive approval (HO approved the request).
 */
export async function reconcileRequests(session, col, requests) {
  const now = Date.now();
  for (const r of requests) {
    if (OPEN_STATUSES.includes(r.status) && now - new Date(r.created_at).getTime() > REQUEST_EXPIRY_DAYS * DAY_MS) {
      const update = { status: REQUEST_STATUS.EXPIRED, updated_at: new Date() };
      const res = await col.updateOne({ _id: r._id, status: r.status }, {
        $set: update, $push: { history: { action: 'expired', by: 'system', at: new Date() } },
      });
      if (res.modifiedCount) Object.assign(r, update);
    }
  }
  const sent = requests.filter((r) => r.status === REQUEST_STATUS.SENT && r.transfer_mode !== 'ho' && r.branch_out?.transaction_id
    && (session.isSuperAdmin || session.companyId === r.from_company_id)
    && !(r.checked_at && now - new Date(r.checked_at).getTime() < 5 * 60 * 1000)).slice(0, 6);
  for (const r of sent) {
    await col.updateOne({ _id: r._id }, { $set: { checked_at: new Date() } });
    let receipt = null;
    try {
      receipt = (await ornaverseCall(session, EP.IN_LIST, {
        ref_transaction_id: r.branch_out.transaction_id, ref_document_id: APP_CONFIG.DOCUMENT_TYPES.BRANCH_OUT, Take: 1,
      }))?.Entities?.[0] ?? null;
    } catch (err) {
      console.warn('[stockRequests] receipt lookup failed', r.request_no, err.message);
    }
    if (!receipt) continue;
    if (!r.branch_in) {
      const branchIn = { transaction_id: receipt.transaction_id, document_no: receipt.document_no ?? null };
      await col.updateOne({ _id: r._id }, { $set: { branch_in: branchIn } });
      r.branch_in = branchIn;
      await autoApproveReceive(session, r, receipt);
    }
    if (receipt.authorize) {
      const update = { status: REQUEST_STATUS.RECEIVED, updated_at: new Date() };
      await col.updateOne({ _id: r._id, status: REQUEST_STATUS.SENT }, {
        $set: update, $push: { history: { action: 'received', by: receipt.authorized_by_name ?? null, at: new Date() } },
      });
      Object.assign(r, update);
    }
  }
  return requests;
}

async function autoApproveReceive(session, r, receipt) {
  const approvals = await getApprovalsCollection();
  const existing = await approvals.findOne({
    env: session.env, kind: 'receive', transaction_id: receipt.transaction_id,
    status: { $in: [APPROVAL_STATUS.PENDING, APPROVAL_STATUS.APPROVED] },
  });
  if (existing?.status === APPROVAL_STATUS.APPROVED) return;
  const decided = { status: APPROVAL_STATUS.APPROVED, decided_by: r.approved_by ?? 'HO', decided_at: new Date(), reason: `Approved via stock request ${r.request_no}` };
  if (existing) {
    await approvals.updateOne({ _id: existing._id }, { $set: decided });
    return;
  }
  await approvals.insertOne({
    env: session.env, kind: 'receive', transaction_id: receipt.transaction_id, document_no: receipt.document_no ?? null,
    counterparty: r.to_company_name, pieces: r.items.length, net_amount: null, note: `Stock request ${r.request_no}`,
    store_id: r.from_company_id, store_code: r.from_company_code, store_name: r.from_company_name,
    requested_by: r.created_by, requested_at: new Date(), stock_request_no: r.request_no, ...decided,
  });
}
