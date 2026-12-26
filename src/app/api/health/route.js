import { accessFor, fullReport } from '@/lib/health/posHealth';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

// GET → {status:'ok'} for anyone (the server is up). With the admin's signature header and the System Health
// switch on in lucira-pos-admin, the full report from lib/health/posHealth.js instead.
export async function GET(request) {
  const signature = request.headers.get('x-pos-health-signature');
  if (!signature) return Response.json({ status: 'ok' }, { headers: noStore });

  const access = await accessFor(signature);
  if (access === 'unavailable') return Response.json({ status: 'degraded', reason: 'settings-unreachable' }, { status: 503, headers: noStore });
  if (access === 'denied') return Response.json({ error: 'Not authorised' }, { status: 401, headers: noStore });
  if (access === 'off') return Response.json({ status: 'ok', reason: 'switched-off' }, { headers: noStore });
  return Response.json(await fullReport(), { headers: noStore });
}
