import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getFrejunCalls } from '@/lib/frejun/frejunClient';
import { identifyStoreForCall } from '@/lib/frejun/storeMapping';
import { getBuyerHistory, findStoreCustomerIdsByMobile } from '@/lib/mongo/buyerPurchases';
import { normalizeMobileKey } from '@/lib/mongo/normalizeMobile';
import { getDb } from '@/lib/mongo/client';
import { resolveBuyerStore, toCallView } from '@/lib/buyers/buyerCallServer';
import { buyerFromHistory } from '@/lib/buyers/buyerCallContext';
import { logCall, toLogView } from '@/lib/buyers/logCall';

export const dynamic = 'force-dynamic';

/** The call, the store whose line made it, and who was called (a buyer of that store, or a lead). */
async function loadCallContext(request, companyId, callId) {
  const session = await getSessionFromRequest(request);
  if (!session) return { error: Response.json({ error: 'Not authenticated' }, { status: 401 }) };
  const store = await resolveBuyerStore(session, companyId).catch(() => null);
  if (!store) return { error: Response.json({ error: 'Not authorized for this store' }, { status: 403 }) };
  if (!callId) return { error: Response.json({ error: 'call_id is required' }, { status: 400 }) };

  const call = (await getFrejunCalls({ callId })).results?.[0] ?? null;
  if (!call) return { error: Response.json({ error: 'Call not found in FreJun' }, { status: 404 }) };

  const callStore = identifyStoreForCall(call);
  if (!store.frejunStore || callStore?.key !== store.frejunStore.key) {
    return {
      session, ...store, call, blocked: callStore
        ? `This call was made from the ${callStore.label} line. Switch to that store to add notes.`
        : 'This call was not made from a store line, so notes for it are added in FreJun itself.',
    };
  }

  const mobileKey = normalizeMobileKey(call.candidate_number);
  const [customerId] = await findStoreCustomerIdsByMobile(companyId, mobileKey);
  const buyer = customerId != null ? buyerFromHistory(await getBuyerHistory(customerId), companyId) : null;
  const person = buyer
    ? { ...buyer, mobile: buyer.mobile ?? call.candidate_number }
    : { customerName: call.candidate_name?.trim() || null, mobile: call.candidate_number, buyerJc: null, buyerJcId: null };
  return { session, ...store, call, customerId: buyer ? customerId : null, person };
}

/** ?company_id&call_id → who was called, and the notes already logged on this call. */
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const companyId = Number(params.get('company_id'));
  try {
    const ctx = await loadCallContext(request, companyId, params.get('call_id'));
    if (ctx.error) return ctx.error;
    if (ctx.blocked) return Response.json({ canLog: false, reason: ctx.blocked });

    const logs = await (await getDb()).collection('buyerCalls_POS')
      .find({ frejunCallId: ctx.call.call_id }).sort({ createdAt: -1 }).toArray();
    return Response.json({
      canLog: logs.length === 0,
      reason: logs.length ? 'This call already has a note from the POS.' : null,
      isBuyer: ctx.customerId != null,
      customerId: ctx.customerId,
      customerName: ctx.person.customerName,
      buyerJc: ctx.person.buyerJc,
      buyerJcId: ctx.person.buyerJcId,
      call: toCallView(ctx.call, new Set()),
      logs: logs.map(toLogView),
    });
  } catch (err) {
    console.error('[api/frejun/calls/log] GET', err);
    return Response.json({ error: 'Failed to load the call' }, { status: 500 });
  }
}

/** { companyId, callId, jcEmployeeId, outcome, notes, followUpAt, visitAt } → saves the note in the POS and in FreJun. */
export async function POST(request) {
  const body = await request.json().catch(() => null);
  const companyId = Number(body?.companyId);
  try {
    const ctx = await loadCallContext(request, companyId, body?.callId);
    if (ctx.error) return ctx.error;
    if (ctx.blocked) return Response.json({ error: ctx.blocked }, { status: 400 });

    const result = await logCall({
      session: ctx.session, ovStore: ctx.ovStore, frejunStore: ctx.frejunStore, companyId,
      customerId: ctx.customerId, person: ctx.person, call: ctx.call, input: body,
    });
    if (result.error) return Response.json({ error: result.error }, { status: result.status });
    return Response.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    console.error('[api/frejun/calls/log] POST', err);
    return Response.json({ error: 'Failed to save the note' }, { status: 500 });
  }
}
