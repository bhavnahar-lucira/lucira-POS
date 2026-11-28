import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getAuthorizedCompanyIds } from '@/lib/ornaverse/authorizedStores';
import { startStoreSync, getStoreSyncStatus } from '@/lib/buyers/storeSync';

// Keeps the /buyers list's POS DB copy (buyerPurchases_POS) of one store's Invoice/Order/Return/Exchange/
// BuyBack documents fresh. POST starts the store's once-a-day background sync if it hasn't run today (see
// lib/buyers/storeSync.js) and replies at once; GET reports its state so the page knows when to reload.
async function authorize(request, params) {
  const session = await getSessionFromRequest(request);
  if (!session) return { error: Response.json({ error: 'Not authenticated' }, { status: 401 }) };

  const { companyId } = await params;
  const id = Number(companyId);
  if (!Number.isInteger(id) || id <= 0) {
    return { error: Response.json({ error: 'Invalid companyId' }, { status: 400 }) };
  }

  if (!session.isSuperAdmin) {
    try {
      const authorized = await getAuthorizedCompanyIds(session);
      if (!authorized.has(id)) {
        return { error: Response.json({ error: 'Not authorized for this store' }, { status: 403 }) };
      }
    } catch (err) {
      console.error('[api/buyers/sync-store] store authorization check failed', err);
      return { error: Response.json({ error: 'Could not verify store access' }, { status: 502 }) };
    }
  }
  return { session, id };
}

export async function POST(request, { params }) {
  const { session, id, error } = await authorize(request, params);
  if (error) return error;

  try {
    const result = await startStoreSync(session, id);
    return Response.json({ ok: true, ...result }, { status: result.status === 'started' ? 202 : 200 });
  } catch (err) {
    console.error('[api/buyers/sync-store] could not start sync', err);
    return Response.json({ error: 'Could not start the sync' }, { status: 502 });
  }
}

export async function GET(request, { params }) {
  const { session, id, error } = await authorize(request, params);
  if (error) return error;

  try {
    return Response.json({ ok: true, ...(await getStoreSyncStatus(session.env, id)) });
  } catch (err) {
    console.error('[api/buyers/sync-store] status failed', err);
    return Response.json({ error: 'Could not read sync status' }, { status: 502 });
  }
}
