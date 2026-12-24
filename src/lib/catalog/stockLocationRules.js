// SERVER-ONLY. Which OrnaVerse stock locations count as "in stock" on the catalogue, as set in lucira-pos-admin
// (its Catalogue Stock page, lib/catalogStock.js). OrnaVerse counts every location (Raw Material, Repair, QC,
// Production, …); with the admin's switch on, only the ticked locations count. Applied to what the catalogue
// SHOWS only — the proxy's ProductCatalog/List and GetStockByStores(Batch) replies, and the shared catalogue copy
// behind search. Billing, transfers and repairs read pieces through StockJournal/List, which is never changed.
//
//   catalogStockSettings        { _id: 'master', enabled, locations: string[], exemptCompanyIds: number[], … }
//                               owned by lucira-pos-admin, only READ here
//   catalogStockLocations_POS   { _id: <location name>, name, lastSeenAt } — the location names OrnaVerse sends,
//                               written here so the admin can offer them as choices
//
// Off, no location ticked, or the settings failing to load: every reply passes through exactly as before.
// Anything unclear (a row without a location, an item the stock check didn't answer for) is left as it was.
import { getDb } from '@/lib/mongo/client';
import { postUpstream } from '@/lib/reports/serverAccess';
import API from '@/constants/apiEndpoints';

const SETTINGS = 'catalogStockSettings';
const SEEN = 'catalogStockLocations_POS';
const RULES_TTL_MS = 60 * 1000;
const STOCK_TTL_MS = 2 * 60 * 1000;
const SEEN_WRITE_MS = 60 * 60 * 1000;
const STOCK_BATCH = 200;
const MAX_STOCK_CACHE = 20000;

const state = (globalThis.__catalogStockRules ??= {
  rules: null, rulesAt: 0, stock: new Map(), seenAt: new Map(), filtered: new WeakMap(), filtering: new WeakMap(),
});

const norm = (name) => String(name ?? '').trim().toLowerCase();

/** The admin's rules, or null when the filter is off (or can't be read). Re-read at most once a minute. */
export async function getStockLocationRules() {
  if (Date.now() - state.rulesAt < RULES_TTL_MS) return state.rules;
  let rules = null;
  try {
    const doc = await (await getDb()).collection(SETTINGS).findOne({ _id: 'master' });
    const locations = [...new Set((doc?.locations ?? []).map(norm).filter(Boolean))].sort();
    if (doc?.enabled && locations.length) {
      const exempt = [...new Set((doc.exemptCompanyIds ?? []).map(Number).filter(Number.isInteger))].sort((a, b) => a - b);
      rules = { locations: new Set(locations), exempt: new Set(exempt), version: `${locations.join('|')}#${exempt.join(',')}` };
    }
  } catch (err) {
    console.error('[catalogStock] settings', err?.message);
  }
  state.rules = rules;
  state.rulesAt = Date.now();
  return rules;
}

function noteLocations(rows) {
  const now = Date.now();
  const fresh = [...new Set(rows.map((r) => String(r?.location_name ?? '').trim()).filter(Boolean))]
    .filter((name) => now - (state.seenAt.get(name) ?? 0) > SEEN_WRITE_MS);
  if (!fresh.length) return;
  for (const name of fresh) state.seenAt.set(name, now);
  getDb()
    .then((db) => db.collection(SEEN).bulkWrite(fresh.map((name) => ({
      updateOne: { filter: { _id: name }, update: { $set: { name, lastSeenAt: new Date(now) } }, upsert: true },
    })), { ordered: false }))
    .catch((err) => {
      for (const name of fresh) state.seenAt.delete(name);
      console.error('[catalogStock] note locations', err?.message);
    });
}

/** Does this GetStockByStores row count as stock under the rules? */
const counts = (rules, row) => rules.exempt.has(Number(row.company_id))
  || row.location_name == null
  || rules.locations.has(norm(row.location_name));

/** GetStockByStores / GetStockByStoresBatch reply → only the rows in the ticked locations. */
export function filterStockReply(rules, json) {
  if (!Array.isArray(json?.Entities)) return json;
  noteLocations(json.Entities);
  const Entities = json.Entities.filter((row) => counts(rules, row));
  return { ...json, Entities, ...(typeof json.TotalCount === 'number' && { TotalCount: Entities.length }) };
}

/** item_id → GetStockByStores rows (every location), from a short cache or one batch call per 200 items. */
async function stockRowsFor(session, itemIds) {
  const now = Date.now();
  const result = new Map();
  const missing = [];
  for (const id of itemIds) {
    const hit = state.stock.get(`${session.env}|${id}`);
    if (hit && now - hit.at < STOCK_TTL_MS) result.set(id, hit.rows);
    else missing.push(id);
  }
  for (let i = 0; i < missing.length; i += STOCK_BATCH) {
    const chunk = missing.slice(i, i + STOCK_BATCH);
    const data = await postUpstream(session, API.CATALOG.GET_STOCK_BY_STORES_BATCH, { item_ids: chunk });
    const entities = data?.Entities ?? [];
    noteLocations(entities);
    const byItem = new Map(chunk.map((id) => [id, []]));
    for (const row of entities) byItem.get(row.item_id)?.push(row);
    for (const [id, rows] of byItem) {
      result.set(id, rows);
      if (state.stock.size >= MAX_STOCK_CACHE) state.stock.delete(state.stock.keys().next().value);
      state.stock.set(`${session.env}|${id}`, { rows, at: now });
    }
  }
  return result;
}

const idList = (row) => (Array.isArray(row.company_ids)
  ? row.company_ids.map(Number)
  : typeof row.available_company_ids_raw === 'string' && row.available_company_ids_raw.trim()
    ? row.available_company_ids_raw.split(',').map((id) => Number(id.trim()))
    : null);

/** One ProductCatalog/List row with its stores and piece counts recounted from the ticked locations only. */
function recountRow(rules, row, stockRows, currentCompanyId) {
  if (!stockRows?.length) return row; // the stock check has nothing for it — leave OrnaVerse's own answer
  const answered = new Set(stockRows.map((r) => Number(r.company_id)));
  const pieces = new Map();
  for (const r of stockRows) {
    if (!(r.pieces > 0) || !counts(rules, r)) continue;
    const c = Number(r.company_id);
    pieces.set(c, (pieces.get(c) ?? 0) + r.pieces);
  }
  const keepCompany = (id) => !answered.has(id) || (pieces.get(id) ?? 0) > 0;

  const ids = idList(row);
  const next = { ...row };
  if (ids) {
    const codes = Array.isArray(row.company_codes) && row.company_codes.length === ids.length
      ? row.company_codes
      : typeof row.available_company_codes_raw === 'string' ? row.available_company_codes_raw.split(',').map((c) => c.trim()) : [];
    const keptIdx = ids.map((id, i) => (keepCompany(id) ? i : -1)).filter((i) => i >= 0);
    const keptIds = keptIdx.map((i) => ids[i]);
    const keptCodes = keptIdx.map((i) => codes[i]).filter(Boolean);
    const droppedCodes = new Set(codes.filter((c, i) => c && !keptIdx.includes(i)));
    const keepLabel = (label) => !droppedCodes.has(String(label).split('/')[0].trim());
    if (Array.isArray(row.company_ids)) next.company_ids = keptIds;
    if (Array.isArray(row.company_codes)) next.company_codes = keptCodes;
    if (Array.isArray(row.company_labels)) next.company_labels = row.company_labels.filter(keepLabel);
    if (typeof row.available_company_ids_raw === 'string') next.available_company_ids_raw = keptIds.join(',');
    if (typeof row.available_company_codes_raw === 'string') next.available_company_codes_raw = keptCodes.join(',');
    if (typeof row.available_company_skus_raw === 'string') {
      next.available_company_skus_raw = row.available_company_skus_raw.split(',').map((s) => s.trim()).filter(Boolean).filter(keepLabel).join(',');
    }
    next.has_stock = keptIds.length > 0;
  } else {
    next.has_stock = [...pieces.values()].some((p) => p > 0);
  }
  if (currentCompanyId != null && answered.has(Number(currentCompanyId))) {
    next.current_company_pieces = pieces.get(Number(currentCompanyId)) ?? 0;
  }
  next.total_pieces = [...pieces.values()].reduce((sum, p) => sum + p, 0);
  return next;
}

const hasAnyStock = (row) => row?.item_id != null
  && (row.has_stock === true || (idList(row)?.length ?? 0) > 0 || Number(row.total_pieces) > 0);

/**
 * Catalogue rows (ProductCatalog/List shape) recounted from the ticked locations. Only rows OrnaVerse says have
 * stock are checked. If the stock check fails, the rows come back unchanged.
 */
export async function recountCatalogRows(session, rules, rows, currentCompanyId) {
  try {
    return await recountOrThrow(session, rules, rows, currentCompanyId);
  } catch (err) {
    console.error('[catalogStock] stock check', err?.message);
    return rows;
  }
}

async function recountOrThrow(session, rules, rows, currentCompanyId) {
  const ids = [...new Set(rows.filter(hasAnyStock).map((r) => r.item_id))];
  if (!ids.length) return rows;
  const stock = await stockRowsFor(session, ids);
  return rows.map((row) => (hasAnyStock(row) ? recountRow(rules, row, stock.get(row.item_id), currentCompanyId) : row));
}

/**
 * The shared catalogue copy (lib/catalog/tenantCatalog.js) recounted for the current rules, kept per copy so
 * it's worked out once. Returns null while the first recount for this copy is running (after a rules change,
 * the previous recount is served until the new one is ready). A failed recount is tried again on the next call.
 */
export function recountedTenantRows(session, rules, rows, seedCompanyId, copyKey) {
  state.lastRecount ??= new Map(); // copyKey → the latest finished recount, served while a refreshed copy is recounted
  const done = state.filtered.get(rows);
  if (done?.version === rules.version) return done.rows;
  if (state.filtering.get(rows) !== rules.version) {
    state.filtering.set(rows, rules.version);
    recountOrThrow(session, rules, rows, seedCompanyId)
      .then((recounted) => {
        state.filtered.set(rows, { version: rules.version, rows: recounted });
        state.lastRecount.set(copyKey, recounted);
      })
      .catch((err) => console.error('[catalogStock] recount copy', err?.message))
      .finally(() => state.filtering.delete(rows));
  }
  return done?.rows ?? state.lastRecount.get(copyKey) ?? null;
}
