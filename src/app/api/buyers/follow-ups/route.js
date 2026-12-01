import { listDueFollowUps, markFollowUpDone } from '@/lib/mongo/buyerCalls';
import { loadBuyerCallContext } from '@/lib/buyers/buyerCallContext';
import { istDay } from '@/lib/buyers/buyerCallServer';

export const dynamic = 'force-dynamic';

const endOfIstToday = () => new Date(`${istDay(Date.now())}T23:59:59.999+05:30`);

/** ?company_id → open follow-up calls and store visits due today or overdue. */
export async function GET(request) {
  const companyId = Number(new URL(request.url).searchParams.get('company_id'));
  const ctx = await loadBuyerCallContext(request, { companyId });
  if (ctx.error) return ctx.error;

  try {
    const rows = await listDueFollowUps({ environment: ctx.session.env, companyId, until: endOfIstToday() });
    const startOfToday = new Date(`${istDay(Date.now())}T00:00:00+05:30`);
    const followUps = rows
      .filter((r) => r.followUpAt || r.visitAt >= startOfToday)
      .map((r) => ({
        id: String(r._id),
        customerId: r.customerId,
        customerName: r.customerName,
        jcName: r.jcName,
        outcome: r.outcome,
        notes: r.notes,
        followUpAt: r.followUpAt,
        visitAt: r.visitAt,
        createdAt: r.createdAt,
      }));
    return Response.json({ followUps });
  } catch (err) {
    console.error('[api/buyers/follow-ups] GET', err);
    return Response.json({ error: 'Failed to load follow-ups' }, { status: 500 });
  }
}

/** { companyId, id } → marks a follow-up or store visit as done. */
export async function PATCH(request) {
  const body = await request.json().catch(() => null);
  const companyId = Number(body?.companyId);
  const ctx = await loadBuyerCallContext(request, { companyId });
  if (ctx.error) return ctx.error;

  try {
    const ok = await markFollowUpDone({ environment: ctx.session.env, companyId, id: body?.id, user: ctx.session.username });
    if (!ok) return Response.json({ error: 'Follow-up not found or already done' }, { status: 404 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('[api/buyers/follow-ups] PATCH', err);
    return Response.json({ error: 'Failed to update the follow-up' }, { status: 500 });
  }
}
