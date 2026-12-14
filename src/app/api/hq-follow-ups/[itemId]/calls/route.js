import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getStoreFollowUpItem } from '@/lib/mongo/hqFollowUps';
import { listLoggedFrejunCallIds } from '@/lib/mongo/buyerCalls';
import { resolveBuyerStore, callsToNumber, toCallView } from '@/lib/buyers/buyerCallServer';
import { logCall } from '@/lib/buyers/logCall';
import { forgetStoreFollowUps } from '@/lib/hqFollowUps/server';

export const dynamic = 'force-dynamic';

const HISTORY_DAYS = 30;

// One head-office follow-up customer: GET this store line's recent FreJun calls to them (to attach one to the
// log); POST logs the call with the same call log as the Buyers page (lib/buyers/logCall.js). Only the store
// the item was sent to can read or log it, and only while its list is active.
async function load(request, params) {
  const session = await getSessionFromRequest(request);
  if (!session) return { error: Response.json({ error: 'Not authenticated' }, { status: 401 }) };
  const companyId = session.companyId;
  if (companyId == null) return { error: Response.json({ error: 'Switch to a store first' }, { status: 403 }) };
  const { itemId } = await params;
  const found = await getStoreFollowUpItem(itemId, companyId);
  if (!found) return { error: Response.json({ error: 'This follow-up is not on an open list for this store' }, { status: 404 }) };
  const store = await resolveBuyerStore(session, companyId).catch(() => null);
  if (!store) return { error: Response.json({ error: 'Not authorized for this store' }, { status: 403 }) };
  return { session, companyId, ...found, ...store };
}

export async function GET(request, { params }) {
  const ctx = await load(request, params);
  if (ctx.error) return ctx.error;
  const { frejunStore, item } = ctx;

  let calls = [];
  let frejunError = null;
  if (frejunStore) {
    try {
      const raw = await callsToNumber(frejunStore, item.mobileKey, HISTORY_DAYS);
      const logged = await listLoggedFrejunCallIds(raw.map((c) => c.call_id));
      calls = raw.map((c) => toCallView(c, logged));
    } catch (err) {
      console.error('[api/hq-follow-ups/calls] FreJun', err?.message);
      frejunError = 'Could not read FreJun calls right now';
    }
  }
  return Response.json({ hasLine: !!frejunStore, lineLabel: frejunStore?.label ?? null, historyDays: HISTORY_DAYS, frejunError, calls });
}

export async function POST(request, { params }) {
  const ctx = await load(request, params);
  if (ctx.error) return ctx.error;
  const { session, companyId, ovStore, frejunStore, item } = ctx;
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ error: 'Invalid request' }, { status: 400 });

  try {
    let call = null;
    if (body.frejunCallId) {
      if (!frejunStore) return Response.json({ error: 'This store has no FreJun line' }, { status: 400 });
      call = (await callsToNumber(frejunStore, item.mobileKey, HISTORY_DAYS)).find((c) => c.call_id === body.frejunCallId) ?? null;
      if (!call) return Response.json({ error: "That FreJun call isn't from this store's line to this customer" }, { status: 400 });
    }
    const result = await logCall({
      session, ovStore, frejunStore, companyId,
      customerId: Number.isInteger(item.customerId) ? item.customerId : null,
      person: { customerName: item.customerName ?? null, mobile: item.mobileKey, buyerJc: null, buyerJcId: null },
      call,
      input: body,
    });
    if (result.error) return Response.json({ error: result.error }, { status: result.status });
    forgetStoreFollowUps(session.env, companyId);
    return Response.json({ ok: true, frejunError: result.frejunError ?? null }, { status: 201 });
  } catch (err) {
    console.error('[api/hq-follow-ups/calls] POST', err);
    return Response.json({ error: 'Failed to save the call' }, { status: 500 });
  }
}
