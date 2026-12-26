// SERVER-ONLY. Where POS CAD tickets live: the website MongoDB collection `pos_cad_tickets` (today), or the
// Postgres table `pos_cad_tickets` shared with the CAD dashboard (app/shopify-app, src/lib/posCadTicketPg.js),
// chosen by POS_CAD_TICKETS_DB ("postgres" | anything else = MongoDB). Both apps must switch on the same day.
//
// The Postgres side offers the small part of the MongoDB collection API the ticketing code uses — find /
// findOne / updateOne, plus createTicket — so the routes stay the same for both stores:
//  - A ticket is `{ _id: row.id, ...row.doc }`; `doc` holds the whole ticket as JSON (dates as ISO text).
//  - Filters and updates are the same MongoDB documents as before ($set / $push / $[x] arrayFilters / $ne …),
//    evaluated on the JSON by `mingo`. Dates in filters are compared as ISO text.
//  - Every update locks the row (SELECT … FOR UPDATE), checks the filter (the "nobody changed it meanwhile"
//    conditions), applies the update and writes the doc back in one transaction.
//  - New tickets take their number from pos_cad_next_ticket_seq() in the same transaction as the INSERT.
//  - The POS login (pos_app) may only read, insert (doc) and update doc — never delete.
import pg from 'pg';
import { find as mingoFind, updateOne as mingoUpdateOne } from 'mingo';

import { getWebsiteDb } from '@/lib/mongo/websiteClient';

const TABLE = 'pos_cad_tickets';

export const ticketsOnPostgres = () => String(process.env.POS_CAD_TICKETS_DB || '').toLowerCase() === 'postgres';

// ── MongoDB (unchanged behaviour) ────────────────────────────────────────────

let indexesReady = null;

async function mongoCollection() {
  const col = (await getWebsiteDb()).collection(TABLE);
  indexesReady ??= Promise.all([
    col.createIndex({ env: 1, ticket_number: 1 }, { unique: true }),
    col.createIndex({ env: 1, store_id: 1, created_at: -1 }),
    col.createIndex({ env: 1, customer_party_id: 1 }),
    col.createIndex({ env: 1, status: 1 }),
    col.createIndex({ env: 1, store_code: 1, ticket_year: 1, ticket_seq: -1 }),
  ]).catch((err) => {
    indexesReady = null;
    throw err;
  });
  await indexesReady;
  return col;
}

// ── Postgres ─────────────────────────────────────────────────────────────────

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

/** One `SELECT 1` on the ticket database, for the admin's System Health page (lib/health/posHealth.js). */
export async function pingTicketDb() {
  await pool().query('SELECT 1');
}

const toTicket =(row) => ({ _id: row.id, ...row.doc });

/** The ticket as stored in `doc`: no _id, dates (and anything else) as plain JSON. */
const toDoc = (ticket) => {
  const { _id, ...rest } = ticket;
  return JSON.parse(JSON.stringify(rest));
};

/** Dates inside a filter become ISO text, the form they have in the stored JSON. */
function jsonDates(value) {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(jsonDates);
  if (value && typeof value === 'object' && !(value instanceof RegExp)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonDates(v)]));
  }
  return value;
}

const plainValues = (v) => (Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number') ? v.map(String) : null);

/**
 * Narrows the rows read from Postgres using the trigger-filled columns (env, ticket_number, pos_document_no, id).
 * Only an exact narrowing — the full filter is always applied to the JSON afterwards.
 */
function prefilter(filter) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (typeof filter._id === 'string') add('id = ?', filter._id);
  if (typeof filter.env === 'string') add('env = ?', filter.env);
  if (typeof filter.ticket_number === 'string') add('ticket_number = ?', filter.ticket_number);
  const numbers = plainValues(filter.ticket_number?.$in);
  if (numbers) add('ticket_number = ANY(?)', numbers);
  const docNos = plainValues(filter['pos_order.document_no']?.$in);
  if (docNos) add('pos_document_no = ANY(?)', docNos);
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params, keyed: !!(filter._id || filter.ticket_number) };
}

async function pgRows(filter, client = pool(), { lock = false } = {}) {
  const { sql, params } = prefilter(filter);
  const { rows } = await client.query(`SELECT id, doc FROM ${TABLE} ${sql}${lock ? ' FOR UPDATE' : ''}`, params);
  return rows.map(toTicket);
}

function pgCursor(filter, options = {}) {
  let sortSpec = null;
  let limitN = null;
  const cursor = {
    sort(spec) { sortSpec = spec; return cursor; },
    limit(n) { limitN = n; return cursor; },
    async toArray() {
      const docs = await pgRows(filter);
      let c = mingoFind(docs, jsonDates(filter), options.projection);
      if (sortSpec) c = c.sort(sortSpec);
      if (limitN) c = c.limit(limitN);
      return c.all();
    },
  };
  return cursor;
}

const pgCollection = {
  find(filter = {}, options = {}) {
    return pgCursor(filter, options);
  },

  async findOne(filter = {}, options = {}) {
    let cursor = pgCursor(filter, options);
    if (options.sort) cursor = cursor.sort(options.sort);
    const [doc] = await cursor.limit(1).toArray();
    return doc ?? null;
  },

  /** Locked read-modify-write of the one ticket the filter names (by _id or env + ticket_number). */
  async updateOne(filter, update, options = {}) {
    if (!prefilter(filter).keyed) throw new Error('Ticket updates must name the ticket (_id or ticket_number).');
    const client = await pool().connect();
    try {
      await client.query('BEGIN');
      const docs = await pgRows(filter, client, { lock: true });
      const result = mingoUpdateOne(docs, jsonDates(filter), update, {
        ...(options.arrayFilters && { arrayFilters: jsonDates(options.arrayFilters) }),
      });
      if (result.modifiedCount) {
        const changed = docs[result.modifiedIndex];
        await client.query(`UPDATE ${TABLE} SET doc = $2::json WHERE id = $1`, [changed._id, JSON.stringify(toDoc(changed))]);
      }
      await client.query('COMMIT');
      return { matchedCount: result.matchedCount, modifiedCount: result.modifiedCount };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  },
};

// ── Shared entry points ──────────────────────────────────────────────────────

/** The tickets "collection": MongoDB's own, or the Postgres-backed equivalent above. */
export async function getTicketsCollection() {
  return ticketsOnPostgres() ? pgCollection : mongoCollection();
}

const ticketYear = () => {
  const yy = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', year: '2-digit' }).format(new Date());
  return { yy, year: Number(yy) };
};

/**
 * Saves a new ticket under the next number for its env + store + year (e.g. FCS-26-0007).
 * `prepare(ticket)` runs once the number is known (e.g. to claim uploaded files under it) and returns
 * fields to add, or null to abandon the ticket — then nothing is saved and this returns null.
 */
export async function createTicket(ticket, prepare = null) {
  const { yy, year } = ticketYear();
  const numbered = (seq) => ({
    ...ticket,
    ticket_number: `${ticket.store_code}-${yy}-${String(seq).padStart(4, '0')}`,
    ticket_year: year,
    ticket_seq: seq,
  });

  if (ticketsOnPostgres()) {
    const client = await pool().connect();
    try {
      await client.query('BEGIN');
      // Holds a lock for this env + store + year until COMMIT, so two tickets never get the same number.
      const { rows: [{ seq }] } = await client.query('SELECT pos_cad_next_ticket_seq($1, $2, $3) AS seq', [ticket.env, ticket.store_code, year]);
      let doc = numbered(seq);
      if (prepare) {
        const extra = await prepare(doc);
        if (!extra) {
          await client.query('ROLLBACK');
          return null;
        }
        doc = { ...doc, ...extra };
      }
      const { rows: [row] } = await client.query(`INSERT INTO ${TABLE} (doc) VALUES ($1::json) RETURNING id`, [JSON.stringify(toDoc(doc))]);
      await client.query('COMMIT');
      return { _id: row.id, ...doc };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // MongoDB, as before: highest ticket_seq + 1, retried on a duplicate number; then `prepare`.
  const col = await mongoCollection();
  const [last] = await col
    .find({ env: ticket.env, store_code: ticket.store_code, ticket_year: year }, { projection: { ticket_seq: 1 } })
    .sort({ ticket_seq: -1 })
    .limit(1)
    .toArray();
  let seq = last?.ticket_seq ?? 0;
  for (let attempt = 0; attempt < 50; attempt++) {
    seq += 1;
    const doc = numbered(seq);
    try {
      await col.insertOne(doc);
    } catch (err) {
      if (err?.code === 11000) continue;
      throw err;
    }
    if (!prepare) return doc;
    const extra = await prepare(doc);
    if (!extra) {
      await col.deleteOne({ _id: doc._id });
      return null;
    }
    await col.updateOne({ _id: doc._id }, { $set: extra });
    return { ...doc, ...extra };
  }
  throw new Error('Could not allocate a ticket number');
}
