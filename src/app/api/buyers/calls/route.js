import { listStoreBuyerMobiles } from '@/lib/mongo/buyerPurchases';
import { normalizeMobileKey } from '@/lib/mongo/normalizeMobile';
import { listStoreBuyerCalls } from '@/lib/mongo/buyerCalls';
import { isIncomingCall } from '@/lib/frejun/agentInfo';
import { scanStoreLine, callsToNumber, callAgents } from '@/lib/buyers/buyerCallServer';
import { logCall, toLogView } from '@/lib/buyers/logCall';
import { loadBuyerCallContext } from '@/lib/buyers/buyerCallContext';
import { RECENTLY_CALLED_DAYS } from '@/constants/buyerCalls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** ?company_id → per-buyer call status at this store: last FreJun call, last POS log, open follow-up. */
export async function GET(request) {
  const companyId = Number(new URL(request.url).searchParams.get('company_id'));
  const ctx = await loadBuyerCallContext(request, { companyId });
  if (ctx.error) return ctx.error;
  const { session, frejunStore } = ctx;

  try {
    const since = new Date(Date.now() - RECENTLY_CALLED_DAYS * 86400000);
    const [purchases, logs] = await Promise.all([
      listStoreBuyerMobiles(companyId),
      listStoreBuyerCalls({ environment: session.env, companyId, since }),
    ]);

    const customersByMobile = new Map();
    for (const p of purchases) {
      const key = normalizeMobileKey(p.customerMobile);
      if (!key) continue;
      if (!customersByMobile.has(key)) customersByMobile.set(key, new Set());
      customersByMobile.get(key).add(p.customerId);
    }

    const byCustomer = {};
    const entry = (id) => (byCustomer[id] ??= { callCount: 0, lastCall: null, lastLog: null, openFollowUp: null });

    let frejunError = null;
    if (frejunStore) {
      try {
        const calls = await scanStoreLine(frejunStore, RECENTLY_CALLED_DAYS);
        for (const call of calls) {
          if (isIncomingCall(call.call_type)) continue;
          for (const customerId of customersByMobile.get(normalizeMobileKey(call.candidate_number)) ?? []) {
            const e = entry(customerId);
            e.callCount += 1;
            if (!e.lastCall || new Date(call.call_start_time) > new Date(e.lastCall.startTime)) {
              const agents = callAgents(call);
              e.lastCall = {
                callId: call.call_id,
                startTime: call.call_start_time,
                status: call.status,
                agentName: agents.map((a) => a.agentName).join(', ') || null,
                frejunNotes: call.recruiter_notes || '',
              };
            }
          }
        }
      } catch (err) {
        console.error('[api/buyers/calls] FreJun scan failed', err.message);
        frejunError = 'Could not read FreJun calls right now';
      }
    }

    for (const log of logs) {
      if (log.customerId == null) continue;
      const e = entry(log.customerId);
      if (log.createdAt >= since && (!e.lastLog || log.createdAt > new Date(e.lastLog.createdAt))) e.lastLog = toLogView(log);
      if (!log.doneAt && (log.followUpAt || log.visitAt)) {
        const due = log.followUpAt ?? log.visitAt;
        const cur = e.openFollowUp ? new Date(e.openFollowUp.followUpAt ?? e.openFollowUp.visitAt) : null;
        if (!cur || due < cur) e.openFollowUp = toLogView(log);
      }
    }

    return Response.json({ byCustomer, hasLine: !!frejunStore, frejunError });
  } catch (err) {
    console.error('[api/buyers/calls] GET', err);
    return Response.json({ error: 'Failed to load buyer calls' }, { status: 500 });
  }
}

/** Logs a call to a buyer, then writes the same note, JC tag, customer id and name onto the FreJun call. */
export async function POST(request) {
  const body = await request.json().catch(() => null);
  const companyId = Number(body?.companyId);
  const customerId = Number(body?.customerId);
  const ctx = await loadBuyerCallContext(request, { companyId, customerId });
  if (ctx.error) return ctx.error;
  const { session, ovStore, frejunStore, buyer } = ctx;

  try {
    let call = null;
    if (body.frejunCallId) {
      if (!frejunStore) return Response.json({ error: 'This store has no FreJun line' }, { status: 400 });
      const calls = await callsToNumber(frejunStore, buyer.mobile, 30);
      call = calls.find((c) => c.call_id === body.frejunCallId) ?? null;
      if (!call) return Response.json({ error: "That FreJun call isn't from this store's line to this customer" }, { status: 400 });
    }
    const result = await logCall({ session, ovStore, frejunStore, companyId, customerId, person: buyer, call, input: body });
    if (result.error) return Response.json({ error: result.error }, { status: result.status });
    return Response.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    console.error('[api/buyers/calls] POST', err);
    return Response.json({ error: 'Failed to save the call' }, { status: 500 });
  }
}
