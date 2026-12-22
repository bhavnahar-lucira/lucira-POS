import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { listAnnouncementsForUser } from '@/lib/mongo/announcements';

// Announcements for the signed-in operator's store (see lib/mongo/announcements.js).
// Store and user come from the signed session — never from the request — so
// a client can't read another store's announcements.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return Response.json({ error: 'Not authenticated' }, { status: 401 });
  }

  try {
    const result = await listAnnouncementsForUser({
      env: session.env,
      companyId: session.companyId ?? null,
      username: session.username,
    });
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } }); // { items, nextStartAt, serverTime }
  } catch (err) {
    console.error('[api/announcements] GET', err);
    return Response.json({ error: 'Failed to load announcements' }, { status: 500 });
  }
}
