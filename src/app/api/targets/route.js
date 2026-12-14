import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getStoreTargetProgress } from '@/lib/targets/progress';
import { istMonth } from '@/constants/storeTargets';

export const dynamic = 'force-dynamic';

// This month's store targets and progress for the dashboard (lib/targets/progress.js). The store comes from
// the signed session (set when the operator switches store), never from the request, so a terminal can only
// see its own store's targets.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });

  const companyId = session.companyId ?? null;
  if (companyId == null) {
    const { month, day, daysInMonth } = istMonth();
    return Response.json({ month, day, daysInMonth, metrics: [], computedAt: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  }

  try {
    const progress = await getStoreTargetProgress(session, companyId);
    return Response.json(progress, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/targets] GET', companyId, err?.message ?? err);
    return Response.json({ error: 'Failed to load targets' }, { status: 500 });
  }
}
