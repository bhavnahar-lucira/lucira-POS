import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getTenantCatalog } from '@/lib/catalog/tenantCatalog';

export const dynamic = 'force-dynamic';

// GET ?seed=<companyId>&oos=0|1 — the tenant-wide catalog for client-side search, from the server's shared
// copy (lib/catalog/tenantCatalog.js) so OrnaVerse is swept once for everyone instead of once per browser.
// Replies 202 { building: true } while the very first copy is still being built; the client checks back.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const seed = Number(params.get('seed'));
  if (!Number.isInteger(seed) || seed <= 0) return Response.json({ error: 'seed is required' }, { status: 400 });

  const { rows, building, failed } = getTenantCatalog(session, seed, params.get('oos') === '1');
  if (failed) return Response.json({ error: 'Could not load the catalog' }, { status: 502 });
  if (building) return Response.json({ building: true }, { status: 202 });
  return Response.json({ Entities: rows });
}
