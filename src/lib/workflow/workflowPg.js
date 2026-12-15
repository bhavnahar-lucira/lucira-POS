// SERVER-ONLY. The workflow panel's LIVE orders: Postgres table `workflow_orders` (same database as the CAD
// tickets, POS_CAD_PG_*). The panel moved here from the website MongoDB `order_workflows`, which is no longer
// kept in step (checked 2026-12-15: 1,016 live orders vs 724 in Mongo, no cancelled / Vendor Ops / QC /
// completed orders there, 180 of 400 shared orders on an older stage). Read-only from the POS.
//
// Rows are turned into the same camelCase document shape the Mongo collection had, so the API mapping
// (workflowOrdersClient.toApiOrder) and sub-stages (subStage.js) work unchanged.
//
// The panel sometimes keeps several rows for one order (one per order line, e.g. #PV1-RPO-11-26-00016 has 4):
// the POS shows ONE order per order number — the most recently updated row for its stage, with the fullest
// item list and the order's real total (the extra rows carry ₹0 or a single line's amount).
import pg from 'pg';

const TABLE = 'workflow_orders';

export const workflowOnPostgres = () => !!process.env.POS_CAD_PG_HOST;

function pool() {
  globalThis.__posCadTicketPool ??= new pg.Pool({
    host: process.env.POS_CAD_PG_HOST,
    port: Number(process.env.POS_CAD_PG_PORT || 5432),
    database: process.env.POS_CAD_PG_DATABASE,
    user: process.env.POS_CAD_PG_USER,
    password: process.env.POS_CAD_PG_PASSWORD,
    ssl: process.env.POS_CAD_PG_SSL === 'true' ? { rejectUnauthorized: false } : false,
    max: Number(process.env.POS_CAD_PG_POOL_MAX || 10),
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  return globalThis.__posCadTicketPool;
}

const query = async (sql, params = []) => (await pool().query(sql, params)).rows;

const num = (v) => (v == null || v === '' ? null : Number(v));
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

/** OrnaVerse order no. carried in the order number itself — store orders are "#PN1-RPO-11-26-00013". */
const DOC_IN_ORDER_NUMBER = /^#([A-Z0-9]+-[A-Z]+-\d{2}-\d{2}-\d+)$/i;
export const documentNoOf = (row) =>
  obj(row.erp_sync)?.documentNo || obj(row.stock_allocation)?.documentNo
  || String(row.order_number ?? '').match(DOC_IN_ORDER_NUMBER)?.[1] || null;

const itemsTotal = (items) => arr(items)
  .reduce((sum, it) => sum + (Number(it?.price) || 0) * (Number(it?.quantity) || 1), 0);

/** The order's value: the website's own total, else its items, else the row's amount. */
function orderTotal(row, items) {
  const fin = Number(obj(row.financials)?.totalPrice);
  if (fin > 0) return fin;
  const fromItems = Math.round(itemsTotal(items) * 100) / 100;
  if (fromItems > 0) return fromItems;
  return num(row.total_amount) ?? 0;
}

/**
 * The same order line listed twice (same OrnaVerse line no. and SKU) is kept once — the panel stored
 * #KON-RPO-11-26-00002's two lines twice, which doubled its total. Lines without a line no. are all kept.
 */
function uniqueItems(items) {
  const seen = new Set();
  return items.filter((it) => {
    const line = it?.lineNo ?? it?.itemLineNo;
    if (line == null || line === '') return true;
    const key = `${line}|${it?.sku ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** A Postgres row (+ its sibling rows for the same order) → the panel's document shape. */
function toDoc(row, siblings = []) {
  const all = [row, ...siblings];
  const items = uniqueItems(all.map((r) => arr(r.items)).sort((a, b) => b.length - a.length)[0] ?? []);
  const documentNo = all.map(documentNoOf).find(Boolean) ?? null;
  return {
    _id: String(row.id),
    orderId: row.order_id,
    orderNumber: row.order_number,
    channel: row.channel,
    sourceName: row.source_name,
    currentStep: row.current_step,
    status: row.status,
    priority: row.priority,
    assignedTo: row.assigned_to,
    totalAmount: orderTotal(row, items),
    paymentMode: row.payment_mode,
    customer: obj(row.customer) ?? {},
    shippingAddress: obj(row.shipping_address) && Object.keys(row.shipping_address).length ? row.shipping_address : null,
    items,
    financials: obj(row.financials) ?? {},
    salesReview: obj(row.sales_review),
    cadTeam: obj(row.cad_team),
    yogiAction: obj(row.yogi_action),
    poFulfillment: obj(row.po_fulfillment),
    vendorOps: obj(row.vendor_ops),
    inwardQc: obj(row.inward_qc),
    certificateTeam: obj(row.certificate_team),
    invoicingHuid: obj(row.invoicing_huid),
    purchaseInvoice: obj(row.purchase_invoice),
    packaging: obj(row.packaging),
    shipping: obj(row.shipping),
    stockAllocation: obj(row.stock_allocation),
    erpSync: obj(row.erp_sync),
    documentNo,
    logs: arr(row.logs),
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Columns read for list views (raw_payload and the ERP's raw responses are large and never shown).
const COLUMNS = `id, order_id, order_number, channel, source_name, current_step, status, priority, assigned_to,
  total_amount, payment_mode, customer, shipping_address, items, financials, sales_review, cad_team, yogi_action,
  po_fulfillment, vendor_ops, inward_qc, certificate_team, invoicing_huid, purchase_invoice, packaging, shipping,
  stock_allocation, erp_sync - 'rawResponse' - 'payload' AS erp_sync, logs, cancelled_at, created_at, updated_at`;

/** Store codes: the order's OrnaVerse no. starts with the store code ("PN1-…"), in any of the places it is kept. */
function storeClause(codes, params) {
  if (!codes.length) return 'FALSE';
  params.push(codes.map((c) => `${String(c).toUpperCase()}-%`));
  const p = `$${params.length}`;
  params.push(codes.map((c) => `#${String(c).toUpperCase()}-%`));
  const h = `$${params.length}`;
  return `(upper(coalesce(erp_sync->>'documentNo','')) LIKE ANY(${p})
    OR upper(coalesce(stock_allocation->>'documentNo','')) LIKE ANY(${p})
    OR upper(order_number) LIKE ANY(${h}))`;
}

const likeEscape = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);

const STEP_GROUPS = {
  vendor_ops: ['vendor_ops', 'vendor_assignment'],
  vendor_assignment: ['vendor_ops', 'vendor_assignment'],
  completed: ['completed', 'archived'],
};

function whereClause(params_, { ignoreStep = false } = {}) {
  const params = [];
  const and = [];
  if (Array.isArray(params_.store_codes)) and.push(storeClause(params_.store_codes, params));

  const contains = (value) => {
    params.push(`%${likeEscape(String(value).trim())}%`);
    return `$${params.length}`;
  };
  const search = String(params_.search || params_.query || '').trim();
  if (search) {
    const p = contains(search);
    const or = [
      `order_number ILIKE ${p}`,
      `po_fulfillment->>'poNumber' ILIKE ${p}`,
      `erp_sync->>'documentNo' ILIKE ${p}`,
      `stock_allocation->>'documentNo' ILIKE ${p}`,
      `customer->>'name' ILIKE ${p}`,
      `EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(items)='array' THEN items ELSE '[]'::jsonb END) it
               WHERE it->>'sku' ILIKE ${p} OR it->>'title' ILIKE ${p})`,
    ];
    const digits = search.replace(/\D/g, '');
    if (digits.length >= 4) or.push(`customer->>'phone' ILIKE ${contains(digits.slice(-10))}`);
    and.push(`(${or.join(' OR ')})`);
  }
  if (params_.order_number) and.push(`order_number ILIKE ${contains(params_.order_number)}`);
  if (params_.po_number) and.push(`po_fulfillment->>'poNumber' ILIKE ${contains(params_.po_number)}`);
  if (params_.document_no) {
    const p = contains(params_.document_no);
    and.push(`(erp_sync->>'documentNo' ILIKE ${p} OR stock_allocation->>'documentNo' ILIKE ${p} OR order_number ILIKE ${p})`);
  }

  const step = String(params_.step || 'all').trim().toLowerCase();
  if (!ignoreStep && step && step !== 'all') {
    if (step === 'cancelled') {
      and.push(`(status = 'cancelled' OR current_step = 'cancelled')`);
    } else {
      params.push(STEP_GROUPS[step] ?? [step]);
      and.push(`current_step = ANY($${params.length})`);
    }
  }
  const status = String(params_.status || '').trim().toLowerCase();
  if (status && status !== 'all') {
    if (status === 'cancelled') and.push(`(status = 'cancelled' OR current_step = 'cancelled')`);
    else {
      params.push(status);
      and.push(`status = $${params.length}`);
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(params_.from_date || '')) {
    params.push(`${params_.from_date}T00:00:00+05:30`);
    and.push(`created_at >= $${params.length}`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(params_.to_date || '')) {
    params.push(`${params_.to_date}T23:59:59.999+05:30`);
    and.push(`created_at <= $${params.length}`);
  }
  return { where: and.length ? `WHERE ${and.join(' AND ')}` : '', params };
}

/** One row per order number: the most recently updated one (its stage and status are the order's latest). */
const latestPerOrder = (where) => `SELECT DISTINCT ON (order_number) ${COLUMNS} FROM ${TABLE} ${where}
  ORDER BY order_number, updated_at DESC, id DESC`;

/** Attach the other rows of the same orders, so items and totals come from the fullest one. */
async function withSiblings(rows) {
  if (!rows.length) return [];
  const numbers = [...new Set(rows.map((r) => r.order_number))];
  const ids = rows.map((r) => r.id);
  const others = await query(
    `SELECT id, order_number, items, total_amount, erp_sync - 'rawResponse' - 'payload' AS erp_sync, stock_allocation
       FROM ${TABLE} WHERE order_number = ANY($1) AND NOT (id = ANY($2))`,
    [numbers, ids],
  );
  const byNumber = new Map();
  for (const o of others) {
    if (!byNumber.has(o.order_number)) byNumber.set(o.order_number, []);
    byNumber.get(o.order_number).push(o);
  }
  return rows.map((r) => toDoc(r, byNumber.get(r.order_number) ?? []));
}

const STEP_COUNT_KEY = { vendor_assignment: 'vendor_ops', archived: 'completed' };

export async function listWorkflowDocs(params, { limit, offset }) {
  const { where, params: values } = whereClause(params);
  const counted = whereClause(params, { ignoreStep: true });
  const [rows, [{ total }], stageRows, [{ cancelled }]] = await Promise.all([
    query(`SELECT * FROM (${latestPerOrder(where)}) o ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, values),
    query(`SELECT count(DISTINCT order_number)::int AS total FROM ${TABLE} ${where}`, values),
    query(`SELECT current_step, count(*)::int AS n FROM (${latestPerOrder(counted.where)}) o GROUP BY current_step`, counted.params),
    query(`SELECT count(*)::int AS cancelled FROM (${latestPerOrder(counted.where)}) o
           WHERE status = 'cancelled' OR current_step = 'cancelled'`, counted.params),
  ]);
  const stage_counts = {};
  for (const r of stageRows) {
    if (!r.current_step) continue;
    const key = STEP_COUNT_KEY[r.current_step] ?? r.current_step;
    stage_counts[key] = (stage_counts[key] ?? 0) + r.n;
  }
  stage_counts.cancelled = cancelled;
  return { docs: await withSiblings(rows), total, stage_counts };
}

/** Latest change + number of orders visible to these store codes (cheap change check). */
export async function workflowVersionPg(storeCodes) {
  const { where, params } = whereClause(storeCodes ? { store_codes: storeCodes } : {}, { ignoreStep: true });
  const [r] = await query(`SELECT max(updated_at) AS at, count(*)::int AS n FROM ${TABLE} ${where}`, params);
  return `${r?.at ? new Date(r.at).getTime() : 0}:${r?.n ?? 0}`;
}

/** Map(documentNo → panel document) for these OrnaVerse order nos. — latest row per order. */
export async function workflowDocsByDocumentNos(docNos) {
  if (!docNos.length) return new Map();
  const rows = await query(
    `SELECT * FROM (
       SELECT DISTINCT ON (order_number) ${COLUMNS} FROM ${TABLE}
        WHERE erp_sync->>'documentNo' = ANY($1) OR stock_allocation->>'documentNo' = ANY($1) OR order_number = ANY($2)
        ORDER BY order_number, updated_at DESC, id DESC
     ) o ORDER BY updated_at ASC`,
    [docNos, docNos.map((d) => `#${d}`)],
  );
  const docs = await withSiblings(rows);
  const wanted = new Set(docNos);
  const out = new Map();
  for (const d of docs) if (d.documentNo && wanted.has(d.documentNo)) out.set(d.documentNo, d);
  return out;
}
