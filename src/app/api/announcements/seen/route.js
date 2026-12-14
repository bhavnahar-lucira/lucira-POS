import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { markAnnouncementSeen } from '@/lib/mongo/announcements';
import { checkRateLimit, getClientIp } from '@/lib/security/rateLimit';

const RATE_LIMIT = { limit: 60, windowMs: 60 * 1000 };
const ID_RE = /^[a-f0-9]{24}$/i;

// A "show once" pop-up appeared (action: 'shown') or the operator pressed "Got it" (action: 'acknowledged', the
// default) — the admin lists both per store and login as proof of acknowledgement.
export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return Response.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const limit = checkRateLimit(`announcement-seen:${session.cookie}`, RATE_LIMIT);
  if (!limit.allowed) {
    return Response.json(
      { error: 'too_many_requests' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const id = String(body?.id ?? '');
  const revision = Number(body?.revision);
  const action = body?.action === 'shown' ? 'shown' : 'acknowledged';
  if (!ID_RE.test(id) || !Number.isInteger(revision) || revision < 1) {
    return Response.json({ error: 'Invalid announcement' }, { status: 400 });
  }

  try {
    const recorded = await markAnnouncementSeen({
      id, revision, env: session.env, companyId: session.companyId ?? null, username: session.username,
      action, ip: getClientIp(request), userAgent: request.headers.get('user-agent'),
    });
    return Response.json({ ok: true, recorded });
  } catch (err) {
    console.error('[api/announcements/seen] POST', err);
    return Response.json({ error: 'Failed to record' }, { status: 500 });
  }
}
