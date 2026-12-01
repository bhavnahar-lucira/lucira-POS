import { getSessionFromRequest } from '@/lib/ornaverse/session';
import {
  getCompanies, getBranchStores, getStoreStock, getRequestsCollection, OPEN_STATUSES, REQUEST_STATUS,
} from '@/lib/branchTransfer/stockRequests';

export const dynamic = 'force-dynamic';

const CATEGORIES = new Set([11, 12, 13, 14]);
const STORE_CONCURRENCY = 3;

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * No ?store → the branches this store can request from.
 * ?store=<company_id>|all&category=11 → sellable pieces at that branch, or at every branch (each tagged with its store).
 */
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  if (!session.companyId) return Response.json({ error: 'Switch to a store first.' }, { status: 403 });
  const params = new URL(request.url).searchParams;

  try {
    const companies = await getCompanies(session);
    const me = companies.find((c) => c.company_id === session.companyId);
    if (!me) return Response.json({ error: 'This store is not set up for branch transfers.' }, { status: 403 });
    const stores = await getBranchStores(session, me);

    const storeParam = params.get('store');
    if (!storeParam) return Response.json({ stores });
    const holders = storeParam === 'all' ? stores : stores.filter((s) => s.company_id === Number(storeParam));
    if (!holders.length) return Response.json({ error: 'This store cannot transfer to yours.' }, { status: 403 });
    const category = Number(params.get('category')) || 11;
    if (!CATEGORIES.has(category)) return Response.json({ error: 'Invalid category' }, { status: 400 });

    const failed = [];
    const perStore = await mapLimit(holders, STORE_CONCURRENCY, async (holder) => {
      try {
        const pieces = await getStoreStock(session, holder, me.party_id, category);
        return pieces.map((p) => ({ ...p, company_code: holder.company_code, company_label: holder.name, transfer_mode: holder.transfer_mode }));
      } catch (err) {
        console.error('[api/branch-transfer/find-stock] store', holder.company_code, err.message);
        failed.push(holder.company_code);
        return [];
      }
    });
    if (failed.length === holders.length) return Response.json({ error: 'OrnaVerse did not return stock — try again in a moment.' }, { status: 502 });

    const open = await (await getRequestsCollection())
      .find({
        env: session.env, to_company_id: { $in: holders.map((h) => h.company_id) },
        status: { $in: [...OPEN_STATUSES, REQUEST_STATUS.SENT] },
      }, { projection: { request_no: 1, from_company_code: 1, 'items.sku': 1 } })
      .toArray();
    const requestedBy = new Map();
    for (const r of open) for (const i of r.items) requestedBy.set(i.sku, `${r.request_no} (${r.from_company_code})`);
    return Response.json({
      failed,
      pieces: perStore.flat().map((p) => (requestedBy.has(p.sku) ? { ...p, requested_in: requestedBy.get(p.sku) } : p)),
    });
  } catch (err) {
    console.error('[api/branch-transfer/find-stock] GET', err);
    return Response.json({ error: err.message || 'Failed to load stock' }, { status: 502 });
  }
}
