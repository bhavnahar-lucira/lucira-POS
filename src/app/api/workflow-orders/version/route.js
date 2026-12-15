// A fingerprint of the workflow orders this login can see; changes whenever the workflow panel moves one.
import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getWorkflowVersion } from '@/lib/workflow/workflowOrdersClient';
import { getWorkflowStoreCodes } from '@/lib/workflow/access';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    const codes = await getWorkflowStoreCodes(session);
    const version = await getWorkflowVersion(codes === null ? {} : { store_codes: codes });
    return Response.json({ version }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/workflow-orders/version]', err);
    return Response.json({ error: 'Could not check for workflow updates' }, { status: 500 });
  }
}
