import { listCustomerBuyerCalls, listLoggedFrejunCallIds } from '@/lib/mongo/buyerCalls';
import { listAgentTags } from '@/lib/mongo/frejunAgentTags';
import { callsToNumber, toCallView } from '@/lib/buyers/buyerCallServer';
import { loadBuyerCallContext } from '@/lib/buyers/buyerCallContext';

export const dynamic = 'force-dynamic';

const HISTORY_DAYS = 30;

/** ?company_id&customer_id → this store line's FreJun calls to the buyer, the POS call logs, and the store's JC tags. */
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const companyId = Number(params.get('company_id'));
  const customerId = Number(params.get('customer_id'));
  const ctx = await loadBuyerCallContext(request, { companyId, customerId });
  if (ctx.error) return ctx.error;
  const { session, frejunStore, buyer } = ctx;

  try {
    const [logs, agentTags] = await Promise.all([
      listCustomerBuyerCalls({ environment: session.env, companyId, customerId }),
      frejunStore ? listAgentTags([frejunStore.key]) : [],
    ]);

    let calls = [];
    let frejunError = null;
    if (frejunStore) {
      try {
        const raw = await callsToNumber(frejunStore, buyer.mobile, HISTORY_DAYS);
        const logged = await listLoggedFrejunCallIds(raw.map((c) => c.call_id));
        calls = raw.map((c) => toCallView(c, logged));
      } catch (err) {
        console.error('[api/buyers/calls/history] FreJun', err.message);
        frejunError = 'Could not read FreJun calls right now';
      }
    }

    return Response.json({
      buyerJc: buyer.buyerJc,
      buyerJcId: buyer.buyerJcId,
      hasLine: !!frejunStore,
      lineLabel: frejunStore?.label ?? null,
      historyDays: HISTORY_DAYS,
      frejunError,
      calls,
      logs: logs.map((l) => ({
        id: String(l._id),
        outcome: l.outcome,
        notes: l.notes,
        jcName: l.jcName,
        jcMatchesBuyer: l.jcMatchesBuyer,
        buyerJc: l.buyerJc,
        frejunCallId: l.frejunCallId,
        callStartTime: l.callStartTime,
        callStatus: l.callStatus,
        frejunSynced: l.frejunSync?.ok ?? null,
        followUpAt: l.followUpAt,
        visitAt: l.visitAt,
        doneAt: l.doneAt,
        createdAt: l.createdAt,
        createdBy: l.createdBy,
      })),
      agentTags: agentTags.map((t) => ({ name: t.name, agentName: t.agentName })),
    });
  } catch (err) {
    console.error('[api/buyers/calls/history] GET', err);
    return Response.json({ error: 'Failed to load call history' }, { status: 500 });
  }
}
