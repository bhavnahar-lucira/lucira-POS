import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { postUpstream } from '@/lib/reports/serverAccess';
import { backgroundCall } from '@/lib/ornaverse/backgroundLimiter';
import { getTicketsCollection } from '@/lib/ticketing/server';
import { createdAtFilter } from '@/lib/ticketing/dateRange';

export const dynamic = 'force-dynamic';

const LIST_LIMIT = 1000;
const ORDER_CANCELLED = 2;
const ORDER_TTL_MS = 5 * 60 * 1000;

const orderCache = (globalThis.__ticketOrderStatus ??= new Map());

async function liveOrder(session, transactionId) {
  const key = `${session.env}|${transactionId}`;
  const hit = orderCache.get(key);
  if (hit && (hit.status === ORDER_CANCELLED || Date.now() - hit.at < ORDER_TTL_MS)) return hit;
  const entity = (await backgroundCall(() => postUpstream(session, 'Services/POS/Order/Retrieve', { EntityId: transactionId })))?.Entity;
  if (!entity) return null;
  const entry = { status: entity.document_status, net: Number(entity.net_amount) || 0, at: Date.now() };
  orderCache.set(key, entry);
  return entry;
}

/** OrnaVerse's current state of each order placed from a ticket: { [ticket_number]: { state: 'active'|'cancelled'|'unverified', net } }. */
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });

  let filter;
  if (session.isSuperAdmin) filter = { env: session.env };
  else if (session.companyId) filter = { env: session.env, store_id: session.companyId };
  else return Response.json({ error: 'Switch to a store to view tickets.' }, { status: 403 });
  try {
    const createdAt = createdAtFilter(new URL(request.url).searchParams);
    if (createdAt) filter.created_at = createdAt;
  } catch (err) {
    return Response.json({ error: err.message }, { status: 400 });
  }
  filter['pos_order.transaction_id'] = { $exists: true, $ne: null };

  let tickets;
  try {
    tickets = await (await getTicketsCollection())
      .find(filter, { projection: { ticket_number: 1, pos_order: 1 } })
      .sort({ created_at: -1 })
      .limit(LIST_LIMIT)
      .toArray();
  } catch (err) {
    console.error('[api/ticketing/summary] GET', err);
    return Response.json({ error: 'Failed to load tickets' }, { status: 500 });
  }

  const orders = {};
  await Promise.all(tickets.map(async (t) => {
    let order = null;
    try {
      order = await liveOrder(session, t.pos_order.transaction_id);
    } catch (err) {
      console.error('[api/ticketing/summary] order retrieve', t.pos_order.document_no, err?.message);
    }
    orders[t.ticket_number] = !order
      ? { state: 'unverified', net: Number(t.pos_order.net_amount) || 0 }
      : { state: order.status === ORDER_CANCELLED ? 'cancelled' : 'active', net: order.net };
  }));

  return Response.json({ orders });
}
