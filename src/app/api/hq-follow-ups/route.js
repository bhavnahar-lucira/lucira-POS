import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getStoreFollowUps } from '@/lib/hqFollowUps/server';

export const dynamic = 'force-dynamic';

// Head-office follow-up lists for the signed-in store (lib/hqFollowUps/server.js). The store comes from the
// signed session, never from the request.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  if (session.companyId == null) return Response.json({ lists: [], summary: { total: 0, toCall: 0, dueNow: 0, inProgress: 0, converted: 0 } });
  try {
    return Response.json(await getStoreFollowUps(session.env, session.companyId), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/hq-follow-ups] GET', err?.message ?? err);
    return Response.json({ error: 'Failed to load follow-ups' }, { status: 500 });
  }
}
