// "Fulfill from order" — an Order (53) raised earlier, converted into an
// Invoice (54) once the piece is ready to bill.
//
// CONFIRMED 2026-08-19, then the actual Create round trip CONFIRMED WORKING
// 2026-09-08 — see the header comment on API.ORDER_FULFILLMENT
// (apiEndpoints.js) for the full contract: what "Ready To Invoice" depends
// on (a separate ERP-side warehouse pipeline), and — the important part —
// that there is no dedicated fulfillment field on InvoiceRow at all. The
// source order closes out automatically, server-side, the moment the SAME
// physical stock piece it reserved gets invoiced through the normal
// checkout pipeline. That's why mapFulfillmentLineToCartItem below carries
// the piece's own item_line_no through as `fulfillmentItemLineNo` — it's
// what lets checkoutPricingService.claimStockPieces claim that exact piece
// instead of an arbitrary one of the same item_id.

import axiosInstance from '@/lib/axios/axiosInstance';
import API from '@/constants/apiEndpoints';
import APP_CONFIG from '@/constants/appConfig';
import { resolveImageSrc } from '@/lib/resolveImageSrc';

/**
 * Order lines that have passed OrnaVerse's own live stock-allocation check
 * and are ready to be loaded into an Invoice. Powers "Fulfill from order"'s
 * default ("Ready to invoice") tab.
 *
 * Confirmed empty response shape: `{ Entities: [], TotalCount: 0 }` — an
 * empty list here is the NORMAL case (most open orders aren't ready yet),
 * not an error.
 *
 * @param {{ partyId: number }} params
 * @returns {Promise<object[]>}
 */
export async function getReadyToInvoiceLines({ partyId }) {
  if (!partyId) return [];
  const response = await axiosInstance.post(API.ORDER_FULFILLMENT.READY_TO_INVOICE, {
    party_id:               partyId,
    validate_against_stock: true,
    document_id:            APP_CONFIG.DOCUMENT_TYPES.POS_INVOICE,
    document_status:        1,
  });
  return response.data?.Entities ?? [];
}

/** Every ready-to-invoice order line at the store, all customers (same call as above without party_id). */
export async function getStoreReadyToInvoiceLines({ companyId }) {
  if (!companyId) return [];
  const response = await axiosInstance.post(API.ORDER_FULFILLMENT.READY_TO_INVOICE, {
    company_id:             companyId,
    validate_against_stock: true,
    document_id:            APP_CONFIG.DOCUMENT_TYPES.POS_INVOICE,
    document_status:        1,
    Take:                   0,
  });
  return response.data?.Entities ?? [];
}

/**
 * Every open order line for this party, regardless of readiness — each row
 * carries `status_id`/`reason_status_description` ("New", "Ready To
 * Invoice", ...). Powers "Fulfill from order"'s "All open" tab, so staff can
 * see WHY nothing is ready yet rather than just an empty screen.
 *
 * @param {{ partyId: number }} params
 * @returns {Promise<object[]>}
 */
export async function getAllOpenOrderLines({ partyId }) {
  if (!partyId) return [];
  const response = await axiosInstance.post(API.ORDER_FULFILLMENT.ALL_OPEN, {
    document_id: APP_CONFIG.DOCUMENT_TYPES.POS_ORDER,
    party_ids:   [partyId],
    Take:        500,
  });
  return response.data?.Entities ?? [];
}

/**
 * Maps a fulfillment line (from either endpoint above) into the shape
 * cartSlice's CartItem expects.
 *
 * Field names are CONFIRMED for ALL_OPEN (Inventory/OrderItemFulfilment/List)
 * — a real row was captured live: { item_id, item_code, item_name, pieces,
 * net_amount, image, document_no, transaction_id, ... }. READY_TO_INVOICE
 * (POS/OrderItems/List) never returned a non-empty response in testing (see
 * the header comment on API.ORDER_FULFILLMENT for why), so its exact row
 * shape is UNCONFIRMED — assumed to match ALL_OPEN's since both describe the
 * same underlying order line, with fallback field names tried defensively
 * rather than assumed outright.
 *
 * unitPrice here is a display estimate only (net_amount / pieces) —
 * buildPricedLineItems re-prices against today's rates and re-claims a
 * physical stock piece at submission, same as any other cart item — except
 * this one is steered (via fulfillmentItemLineNo below) to re-claim the
 * SAME piece the order already reserved, not just any piece of this item_id.
 *
 * @param {object} line — a row from getReadyToInvoiceLines/getAllOpenOrderLines
 * @returns {object} CartItem
 */
export function mapFulfillmentLineToCartItem(line) {
  const pieces = line.pieces ?? line.quantity ?? 1;
  const netAmount = line.net_amount ?? line.sub_total ?? 0;
  return {
    itemId:     line.item_id,
    itemCode:   line.item_code ?? line.code ?? null,
    itemName:   line.item_name ?? line.item_code ?? 'Item',
    sku:        line.sku ?? null,
    quantity:   pieces,
    unitPrice:  pieces > 0 ? +(netAmount / pieces).toFixed(2) : 0,
    styleId:    line.style_id ?? null,
    sizeId:     line.item_size_id ?? null,
    sizeName:   line.size_name ?? null,
    attributes: {},
    image:      resolveImageSrc(line.image),
    // CONFIRMED LIVE 2026-09-08 (see API.ORDER_FULFILLMENT's header comment)
    // — the specific stock piece this order reserved, shared between this
    // row and its Inventory/StockJournal/List row via item_line_no. Tells
    // claimStockPieces to claim exactly this piece rather than an arbitrary
    // one of the same item_id — required for the source order to actually
    // close out, and to avoid two open orders on the same style claiming
    // each other's reserved piece.
    fulfillmentItemLineNo: line.item_line_no ?? null,
    // The order line itself (POS/OrderItems/List row): billed at the order's own rates — its locked gold
    // rate included — via pricingService.priceOrderLinesForInvoice, as OrnaVerse's invoice does.
    fulfillmentOrderLine: line.transaction_item_id != null && line.item_components ? line : null,
    // A piece reserved by Stock Allocation: the invoice line must point at the allocation, as OrnaVerse's own bills do.
    fulfillmentRef: line.ref_document_id === APP_CONFIG.DOCUMENT_TYPES.STOCK_ALLOCATION
      ? {
        ref_document_id:         line.ref_document_id,
        ref_transaction_id:      line.ref_transaction_id,
        ref_transaction_item_id: line.ref_transaction_item_id,
      }
      : null,
  };
}

const ORDER_ADVANCE_MODE_TYPE = 14;

/**
 * The source order's unused advance, as an "Order Advance" credit row for checkout — mirrors OrnaVerse's own
 * set_order_advance: advance = sum of the order's receipts, minus what earlier invoices already adjusted against it.
 * Returns null when nothing is left.
 */
export async function getOrderAdvance({ orderId, orderNo }) {
  if (!orderId) return null;
  const post = (url, body) => axiosInstance.post(url, body).then((r) => r.data?.Entities ?? []);
  const [receipts, used, modes] = await Promise.all([
    post(API.ORDERS.RECEIPT_LIST, { transaction_id: orderId }),
    post(API.INVOICE_RECEIPTS.LIST, { ref_transaction_id: orderId, mode_type: ORDER_ADVANCE_MODE_TYPE, document_status: 1 }),
    post(API.SETTINGS.GET_PAYMENT_MODES, { mode_type: ORDER_ADVANCE_MODE_TYPE }),
  ]);
  const paid = receipts.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const adjusted = used.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const remaining = Math.max(0, Math.round((paid - adjusted) * 100) / 100);
  const mode = modes.find((m) => m.mode_type === ORDER_ADVANCE_MODE_TYPE);
  if (remaining <= 0.01 || !mode) return null;
  const source = receipts[0];
  return {
    amount: remaining,
    row: {
      mode_id:            mode.mode_id,
      mode_code:          mode.mode_code,
      mode_name:          mode.mode_name,
      mode_type:          ORDER_ADVANCE_MODE_TYPE,
      ledger_id:          source?.document_ledger_id ?? mode.ledger_id,
      document_ledger_id: source?.document_ledger_id ?? null,
      document_no:        source?.document_no ?? orderNo,
      document_id:        APP_CONFIG.DOCUMENT_TYPES.POS_ORDER,
      transaction_id:     orderId,
      balance_amount:     remaining,
    },
  };
}

// ── Order Fulfilment console (OrnaVerse Inventory → Order Fulfilment) ──────────────────────────

const FEP = API.ORDER_FULFILLMENT;
const body = (url, req) => axiosInstance.post(url, req).then((r) => r.data);

/** OrnaVerse parent_state buckets, as its console groups them. */
export const FULFILMENT_BUCKETS = [
  { key: 'open',       label: 'Open',              states: [1, 2] },
  { key: 'inprogress', label: 'In progress',       states: [3, 4, 5, 13, 14, 29] },
  { key: 'ready',      label: 'Ready',             states: [6, 27] },
  { key: 'backflow',   label: 'Returns & repairs', states: [7, 8, 10, 11, 12, 15, 17, 18, 19, 21, 22] },
  { key: 'closed',     label: 'Closed',            states: [25, 28, 26, 9, 20, 23, 16, 24] },
];

export const PARENT_STATE_LABELS = {
  1: 'New', 2: 'Confirmed', 3: 'Processing', 4: 'In stock', 5: 'Ready to invoice', 6: 'Ready to ship',
  7: 'Return requested', 8: 'Return accepted', 9: 'Return cancelled', 10: 'Return pickup scheduled',
  11: 'Return picked up', 12: 'Return received', 13: 'QC pending', 14: 'QC completed', 15: 'Refund initiated',
  16: 'Refund completed', 17: 'Repair initiated', 18: 'Repair requested', 19: 'Repair accepted', 20: 'Repair cancelled',
  21: 'Repair estimated', 22: 'Estimate approved', 23: 'Estimate rejected', 24: 'Repair completed', 25: 'Shipped',
  26: 'Rejected', 27: 'Out for delivery', 28: 'Cancelled', 29: 'Received',
};

export const FULFILMENT_ACTION_STATES = { route: [1, 2], workOrder: [1, 2], purchaseOrder: [1, 2], allocate: [1, 2], invoice: [5] };

export function fulfilmentStage(line) {
  return PARENT_STATE_LABELS[line?.parent_state] ?? line?.reason_status_description ?? 'Open';
}

/** The console list: view 'all' | 'routed_in' | 'routed_out', optional bucket, same params OrnaVerse's grid sends. */
export async function listFulfilmentLines({ view = 'all', bucket = null, search = '', skip = 0, take = 50 }) {
  const req = { Skip: skip, Take: take, Sort: ['fulfilment_item_id DESC'] };
  if (search) req.ContainsText = search;
  if (view === 'routed_in') req.is_routed_in = true;
  else if (view === 'routed_out') req.is_routed_out = true;
  else if (bucket) req.EqualityFilter = { parent_state: FULFILMENT_BUCKETS.find((b) => b.key === bucket)?.states ?? [] };
  const data = await body(FEP.ALL_OPEN, req);
  return { rows: data?.Entities ?? [], totalCount: data?.TotalCount ?? 0 };
}

const INVOICED_STATES = [6, 25, 27];
const POS_ORDER = APP_CONFIG.DOCUMENT_TYPES.POS_ORDER;
const STOCK_ALLOCATION = APP_CONFIG.DOCUMENT_TYPES.STOCK_ALLOCATION;
const POSTED = 1;
const ID_CHUNK = 200;

async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

async function listByIds(url, field, ids, extra = {}) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  const chunks = [];
  for (let i = 0; i < unique.length; i += ID_CHUNK) chunks.push(unique.slice(i, i + ID_CHUNK));
  const pages = await Promise.all(chunks.map((chunk) => body(url, { Criteria: [[field], 'in', [chunk]], Take: 0, ...extra }).catch(() => null)));
  return pages.flatMap((data) => data?.Entities ?? []);
}

const LINK_COLUMNS = ['transaction_id', 'transaction_item_id', 'document_status', 'ref_document_id', 'ref_transaction_id', 'ref_transaction_item_id'];
const slim = (extra = []) => ({ ColumnSelection: 'KeyOnly', IncludeColumns: [...LINK_COLUMNS, ...extra] });

const listInvoiceLines = (field, ids) =>
  listByIds(API.INVOICES.ITEMS_LIST, field, ids, slim(['party_id', 'order_transaction_id', 'order_transaction_item_id']))
    .then((lines) => lines.filter((l) => l.document_status === POSTED));

/**
 * Invoice lines, billed to the order's own customer, that OrnaVerse ties to an order line even when the fulfilment
 * line never moved: A) the line names the order line, B) it billed the exact piece on the fulfilment line,
 * C) it billed a posted allocation made for the order line. A reserved piece sold to someone else does not count.
 * @returns {Promise<Set<number>>} billed order transaction_item_ids
 */
async function findLinkedBilledItems(itemsByOrder) {
  const pending = new Map();
  for (const [orderId, items] of itemsByOrder) {
    for (const [itemId, item] of items) if (!item.billed) pending.set(itemId, { orderId, item });
  }
  const billed = new Set();
  if (!pending.size) return billed;

  const orderIds = [...new Set([...pending.values()].map((p) => p.orderId))];
  const pieceKeys = new Map();
  for (const [itemId, { item }] of pending) {
    for (const c of item.currents) pieceKeys.set(`${c.doc}:${c.tid}:${c.tiid}`, itemId);
  }
  const mark = (itemId, line) => {
    const p = pending.get(itemId);
    if (p && line.party_id === p.item.partyId) billed.add(itemId);
  };

  const [byOrder, byPiece, allocLines] = await Promise.all([
    listInvoiceLines('order_transaction_id', orderIds),
    listInvoiceLines('ref_transaction_item_id', [...pieceKeys.keys()].map((k) => Number(k.split(':')[2]))),
    listByIds(API.STOCK_ALLOCATION.ITEMS_LIST, 'ref_transaction_id', orderIds, slim()),
  ]);

  for (const l of byOrder) {
    if (pending.get(l.order_transaction_item_id)?.orderId === l.order_transaction_id) mark(l.order_transaction_item_id, l);
  }
  for (const l of byPiece) {
    const itemId = pieceKeys.get(`${l.ref_document_id}:${l.ref_transaction_id}:${l.ref_transaction_item_id}`);
    if (itemId) mark(itemId, l);
  }

  const allocToItem = new Map();
  for (const a of allocLines) {
    if (a.document_status !== POSTED || a.ref_document_id !== POS_ORDER) continue;
    if (pending.get(a.ref_transaction_item_id)?.orderId !== a.ref_transaction_id) continue;
    allocToItem.set(`${a.transaction_id}:${a.transaction_item_id}`, a.ref_transaction_item_id);
  }
  if (allocToItem.size) {
    const byAlloc = await listInvoiceLines('ref_transaction_item_id', [...allocToItem.keys()].map((k) => Number(k.split(':')[1])));
    for (const l of byAlloc) {
      if (l.ref_document_id !== STOCK_ALLOCATION) continue;
      const itemId = allocToItem.get(`${l.ref_transaction_id}:${l.ref_transaction_item_id}`);
      if (itemId) mark(itemId, l);
    }
  }
  return billed;
}

/**
 * OrnaVerse never updates an order's own balance/status once it is billed. An order item counts as billed when its
 * fulfilment line reached Shipped, when an invoice line is linked to it (see findLinkedBilledItems), or when it
 * appears on a posted invoice that consumed this order's advance (matched by item code and pieces).
 * @param {object[]} orders POS order rows (document 53)
 * @param {object[]} invoices POS invoice rows of the same store, with receipt_details
 * @returns {Promise<Map<number, 'invoiced'|'part_invoiced'>>}
 */
export async function getOrderBillingStates(orders, invoices = []) {
  const ids = [...new Set(orders.map((o) => o.transaction_id).filter(Boolean))];
  const result = new Map();
  if (!ids.length) return result;

  const rows = await listByIds(FEP.ALL_OPEN, 'transaction_id', ids, { EqualityFilter: { document_id: POS_ORDER } });
  const itemsByOrder = new Map();
  for (const row of rows) {
    if (row.document_id !== POS_ORDER) continue;
    const items = itemsByOrder.get(row.transaction_id) ?? new Map();
    const item = items.get(row.transaction_item_id) ?? { code: row.item_code, pieces: Number(row.pieces) || 1, billed: false, currents: [], partyId: row.party_id };
    if (INVOICED_STATES.includes(row.parent_state)) item.billed = true;
    if (row.current_document_id && row.current_document_id !== POS_ORDER && row.current_transaction_item_id) {
      item.currents.push({ doc: row.current_document_id, tid: row.current_transaction_id, tiid: row.current_transaction_item_id });
    }
    items.set(row.transaction_item_id, item);
    itemsByOrder.set(row.transaction_id, items);
  }

  const linked = await findLinkedBilledItems(itemsByOrder).catch(() => new Set());
  for (const items of itemsByOrder.values()) {
    for (const [itemId, item] of items) if (linked.has(itemId)) item.billed = true;
  }

  const idSet = new Set(ids);
  const invoicesByOrder = new Map();
  for (const inv of invoices) {
    if (inv.document_status !== 1) continue;
    for (const r of inv.receipt_details ?? []) {
      if (r.ref_document_id !== POS_ORDER || !idSet.has(r.ref_transaction_id)) continue;
      const items = [...(itemsByOrder.get(r.ref_transaction_id)?.values() ?? [])];
      if (!items.length || items.every((i) => i.billed)) continue;
      const list = invoicesByOrder.get(r.ref_transaction_id) ?? new Set();
      list.add(inv.transaction_id);
      invoicesByOrder.set(r.ref_transaction_id, list);
    }
  }

  const invoiceIds = [...new Set([...invoicesByOrder.values()].flatMap((s) => [...s]))];
  const pools = new Map();
  await inBatches(invoiceIds, 6, async (id) => {
    const entity = (await body(API.INVOICES.RETRIEVE, { EntityId: id }).catch(() => null))?.Entity;
    const pool = new Map();
    for (const line of entity?.line_items ?? []) {
      if (!line.item_code) continue;
      pool.set(line.item_code, (pool.get(line.item_code) ?? 0) + (Number(line.pieces) || 1));
    }
    pools.set(id, pool);
  });

  for (const order of orders) {
    const items = [...(itemsByOrder.get(order.transaction_id)?.values() ?? [])];
    if (!items.length) continue;
    const orderPools = [...(invoicesByOrder.get(order.transaction_id) ?? [])].map((id) => pools.get(id)).filter(Boolean);
    const take = (code, pieces) => {
      for (const pool of orderPools) {
        if ((pool.get(code) ?? 0) >= pieces) { pool.set(code, pool.get(code) - pieces); return true; }
      }
      return false;
    };
    for (const item of items) if (item.billed) take(item.code, item.pieces);
    for (const item of items) if (!item.billed && take(item.code, item.pieces)) item.billed = true;
    const billed = items.filter((i) => i.billed);
    const billedPieces = billed.reduce((sum, i) => sum + i.pieces, 0);
    if (billed.length === items.length && (!order.pieces || billedPieces >= Number(order.pieces))) result.set(order.transaction_id, 'invoiced');
    else if (billed.length) result.set(order.transaction_id, 'part_invoiced');
  }
  return result;
}

export async function getFulfilmentStatusCounts() {
  return (await body(FEP.STATUS_COUNTS, { is_my_stages: false })) ?? {};
}

export async function getFulfilmentLine(id) {
  return (await body(FEP.RETRIEVE, { EntityId: id }))?.Entity ?? null;
}

export async function getFulfilmentHistory(fulfilmentItemId) {
  const rows = (await body(FEP.HISTORY_LIST, { fulfilment_item_id: fulfilmentItemId }))?.Entities ?? [];
  return rows.sort((a, b) => (a.fulfilment_item_history_id ?? 0) - (b.fulfilment_item_history_id ?? 0));
}

export async function listFulfilmentReasons() {
  return (await body(FEP.REASONS, { Take: 0 }))?.Entities ?? [];
}

/** OrnaVerse's OrderCommentDialog: set current_comment, then copy the latest history row for this status with the reason + comment. */
export async function addFulfilmentComment({ line, reasonStatusId, comment }) {
  const res = await body(FEP.UPDATE, {
    EntityId: line.fulfilment_item_id,
    Entity: { fulfilment_item_id: line.fulfilment_item_id, current_comment: comment },
  });
  const rows = (await body(FEP.HISTORY_LIST, { fulfilment_item_id: res?.EntityId ?? line.fulfilment_item_id, status_id: line.status_id }))?.Entities ?? [];
  const latest = rows.sort((a, b) => (b.fulfilment_item_history_id ?? 0) - (a.fulfilment_item_history_id ?? 0))[0];
  if (latest) {
    await body(FEP.HISTORY_CREATE, {
      Entity: { ...latest, fulfilment_item_history_id: null, reason_status_id: Number(reasonStatusId), comment },
    });
  }
  return res;
}

export async function rejectFulfilmentItem({ fulfilmentItemId, reasonStatusId, comment }) {
  return body(FEP.REJECT_ITEM, { fulfilment_item_id: fulfilmentItemId, reason_status_id: Number(reasonStatusId), comment });
}

/** Stores holding this item + specification (excluding the store already fulfilling it). */
export async function suggestStores(line) {
  const res = await body(FEP.SUGGEST_STORE, {
    fulfilment_item_id: line.fulfilment_item_id,
    exclude_company_id: line.fulfilment_company_id,
  });
  return (res?.stores ?? []).filter((s) => s.available_pieces > 0 && s.available_weight > 0);
}

export async function routeToStore({ fulfilmentItemIds, targetCompanyId, notes }) {
  return body(FEP.ROUTE_TO_STORE, {
    fulfilment_item_ids: fulfilmentItemIds,
    target_company_id: targetCompanyId,
    routing_notes: notes ?? '',
  });
}

/** The order line behind a fulfilment line (POS order 53, sales order 25), as OrnaVerse's retrieveSourceOrderItem. */
export async function getSourceOrderItem(line) {
  const url = line.document_id === APP_CONFIG.DOCUMENT_TYPES.POS_ORDER ? FEP.POS_ORDER_ITEM
    : line.document_id === 25 ? FEP.SALES_ORDER_ITEM : null;
  if (!url) throw new Error('This order type can’t be fulfilled from the POS.');
  const item = (await body(url, { EntityId: line.transaction_item_id }))?.Entity;
  if (!item) throw new Error('Order item could not be loaded.');
  if (!item.document_id) item.document_id = line.document_id;
  return item;
}

function ovDateTime(d = new Date()) {
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

export async function listKarigars({ companyId, locationId }) {
  return (await body(FEP.KARIGARS, { company_id: companyId, location_id: locationId, Take: 0, Sort: ['employee_name'] }))?.Entities ?? [];
}

const splitPieces = (total, bags) => {
  const n = Math.floor(bags);
  if (n <= 0) return [];
  const t = Math.max(0, Number(total) || 0);
  const base = Math.floor(t / n);
  const out = new Array(n).fill(base);
  const rest = t - base * n;
  for (let i = 0; i < Math.floor(rest); i += 1) out[i] += 1;
  if (rest - Math.floor(rest) > 0) out[n - 1] += rest - Math.floor(rest);
  return out;
};
const share = (value, part, whole) => (Number(whole) > 0 ? (Number(value) || 0) * part / Number(whole) : 0);

/** OrnaVerse's "Generate all bags": one bag per piece of every work-order item, at the chosen location + karigar. */
function buildBags(items, { locationId, employeeId, bagNo }) {
  return items.flatMap((item) => {
    const total = Number(item.pieces) || 0;
    return splitPieces(total, total).map((pcs) => ({
      ...structuredClone(item),
      location_id: locationId,
      employee_id: employeeId,
      pieces: pcs,
      weight: share(item.weight, pcs, total),
      other_pieces: share(item.other_pieces, pcs, total),
      other_weight: share(item.other_weight, pcs, total),
      stone_pieces: share(item.stone_pieces, pcs, total),
      stone_weight: share(item.stone_weight, pcs, total),
      net_weight: share(item.net_weight, pcs, total),
      diamond_pieces: share(item.diamond_pieces, pcs, total),
      diamond_weight: share(item.diamond_weight, pcs, total),
      bag_status_id: 1,
      bag_no: bagNo,
      sub_bag_no: 0,
      item_components: (item.item_components ?? []).map((c) => ({
        ...structuredClone(c),
        pieces: share(c.pieces, pcs, total),
        weight: share(c.weight, pcs, total),
        bag_no: bagNo,
      })),
    }));
  });
}

/** Work Order (doc 61) for one fulfilment line, built the way OrnaVerse's fulfilment Work Order button + WO editor do. */
export async function createWorkOrderForLine({ line, companyId, companyCode, financialYearId, locationId, employeeId, nextDocumentNo }) {
  const source = await getSourceOrderItem(line);
  const items = (await body(FEP.WO_GET_ITEMS, { selected_products: [source] }))?.Entities ?? [];
  if (!items.length) throw new Error('No work order items were generated for this line.');
  const bagNo = (await body(FEP.BAG_FORMAT, { format_type: 5 }))?.format ?? '';
  const entity = {
    document_no: await nextDocumentNo({ documentId: 61, companyId, companyCode }),
    company_id: companyId,
    financial_year_id: financialYearId,
    document_id: 61,
    document_date: ovDateTime(),
    location_id: locationId,
    employee_id: employeeId,
    items,
    line_items: buildBags(items, { locationId, employeeId, bagNo }),
  };
  return body(FEP.WO_CREATE, { Entity: entity });
}

export async function listPreferredSuppliers({ itemId, companyId }) {
  return (await body(FEP.SUPPLIERS, { item_id: itemId, company_id: companyId, Take: 0 }))?.Entities ?? [];
}

/** Purchase Order (doc 17) to the chosen supplier for one fulfilment line, as OrnaVerse's fulfilment Purchase Order button. */
export async function createPurchaseOrderForLine({ line, supplier, companyId, companyCode, financialYearId, isTaxApplicable, autoPosting, ledgerId, nextDocumentNo }) {
  const source = await getSourceOrderItem(line);
  const priced = (await body(FEP.SET_PURCHASE_ITEMS, {
    selected_products: [source], generate_line_no: false, price_list_id: supplier.price_list_id, calculate_rates: true,
    is_purchase: true, generate_lot_no: true, document_date: new Date().toUTCString(), exchange_rate: 1,
    document_id: 17, party_id: supplier.party_id,
  }))?.Entities ?? [];
  if (!priced.length) throw new Error('No purchase items were generated for this line.');
  const lineItems = priced.map(({ item_taxes: _t, ...l }) => ({
    ...l,
    location_id: null,
    style_id: null,
    item_components: l.base_item_id === 11 && l.is_bom
      ? (l.item_components ?? []).map((c) => ({ ...c, lab_id: null }))
      : l.item_components,
  }));
  const total = (key) => +lineItems.reduce((sum, l) => sum + (Number(l[key]) || 0), 0).toFixed(3);
  const entity = {
    document_no: await nextDocumentNo({ documentId: 17, companyId, companyCode }),
    document_id: 17,
    financial_year_id: financialYearId,
    company_id: companyId,
    currency_id: 103,
    exchange_rate: 1,
    document_date: ovDateTime(),
    auto_posting: autoPosting,
    is_tax_applicable: isTaxApplicable,
    party_id: supplier.party_id,
    ledger_id: ledgerId,
    payable_ledger_id: supplier.payable_ledger_id,
    receivable_ledger_id: supplier.receivable_ledger_id,
    price_list_id: supplier.price_list_id,
    coef: supplier.coef,
    markup_policy_id: supplier.markup_policy_id,
    stone_markup: supplier.stone_markup,
    labour_markup: supplier.labour_markup,
    pieces: total('pieces'),
    weight: total('weight'),
    net_weight: total('net_weight'),
    line_items: lineItems,
  };
  return body(FEP.PO_CREATE, { Entity: entity });
}
