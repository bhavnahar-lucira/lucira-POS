import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getLossOfSaleConfig } from '@/lib/mongo/lossOfSale';

// Is loss of sale on for the signed-in store, and its Google Form link (see lib/mongo/lossOfSale.js).
// The store comes from the signed session, never from the request.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    return Response.json(await getLossOfSaleConfig(session.companyId ?? null), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/loss-of-sale/config] GET', err);
    return Response.json({ error: 'Failed to load the loss of sale setting' }, { status: 500 });
  }
}
