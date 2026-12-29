import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getUserStoresCached } from '@/lib/reports/serverAccess';
import { purchasedToday } from '@/lib/voc/server';
import { recordLossOfSaleEvent } from '@/lib/mongo/lossOfSale';
import { lossOfSaleEventSchema } from '@/validators/lossOfSaleSchema';

// Records one "Did the sale happen?" answer. Store, env and login come from the session; whether OrnaVerse has a
// posted bill or order for this customer here today is looked up again HERE, so the admin's "answer differs from
// OrnaVerse" check never trusts the till. Returns the answer's id, which a "No" passes on to the loss of sale form.
export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  if (!session.companyId) return Response.json({ error: 'Switch to a store first.' }, { status: 403 });

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = lossOfSaleEventSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });

  try {
    const store = (await getUserStoresCached(session)).find((s) => s.company_id === session.companyId);
    if (!store) return Response.json({ error: 'Switch to a store first.' }, { status: 403 });
    const posCheck = await purchasedToday(session, parsed.data.customer.party_id).catch((err) => {
      console.error('[api/loss-of-sale/events] purchase lookup', parsed.data.customer.party_id, err?.message);
      return null;
    });
    const { id, mismatch } = await recordLossOfSaleEvent({
      env: session.env,
      store: { id: store.company_id, name: store.mailing_name ?? null, code: store.company_code ?? null },
      ...parsed.data,
      posCheck,
      user: session.username,
    });
    return Response.json({ ok: true, id, posCheck, mismatch }, { status: 201 });
  } catch (err) {
    console.error('[api/loss-of-sale/events] POST', err);
    return Response.json({ error: 'Failed to record the answer' }, { status: 500 });
  }
}
