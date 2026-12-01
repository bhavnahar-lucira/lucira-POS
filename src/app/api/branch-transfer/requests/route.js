import { z } from 'zod';

import { getSessionFromRequest } from '@/lib/ornaverse/session';
import {
  getCompanies, getBranchStores, getStoreStock, getRequestsCollection, insertWithNumber, reconcileRequests,
  historyEntry, toPublicRequest, OPEN_STATUSES, REQUEST_STATUS,
} from '@/lib/branchTransfer/stockRequests';

export const dynamic = 'force-dynamic';

const LIST_LIMIT = 300;

const createSchema = z.object({
  to_company_id: z.number().int().positive(),
  category: z.number().int().refine((n) => [11, 12, 13, 14].includes(n)).default(11),
  skus: z.array(z.string().trim().min(1).max(60)).min(1, 'Pick at least one piece.').max(25, 'Request at most 25 pieces at a time.'),
  reason: z.string().trim().min(3, 'Add a reason (e.g. customer waiting, order number).').max(500),
  prices: z.record(z.string(), z.number().nonnegative()).optional(),
});

/** Requests this store raised (outgoing), requests other stores raised for its stock (incoming) and, for HO, the approval queue. */
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    const col = await getRequestsCollection();
    const or = [];
    if (session.companyId) or.push({ from_company_id: session.companyId }, { to_company_id: session.companyId });
    if (session.isSuperAdmin) or.push({ status: { $in: [REQUEST_STATUS.STORE_ACCEPTED, REQUEST_STATUS.APPROVED, REQUEST_STATUS.SENT] } });
    if (!or.length) return Response.json({ requests: [], isApprover: false });
    const rows = await col.find({ env: session.env, $or: or }).sort({ created_at: -1 }).limit(LIST_LIMIT).toArray();
    await reconcileRequests(session, col, rows);
    return Response.json({ requests: rows.map(toPublicRequest), isApprover: !!session.isSuperAdmin, companyId: session.companyId ?? null });
  } catch (err) {
    console.error('[api/branch-transfer/requests] GET', err);
    return Response.json({ error: 'Failed to load requests' }, { status: 500 });
  }
}

export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  if (!session.companyId) return Response.json({ error: 'Switch to a store first.' }, { status: 403 });
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
  const body = parsed.data;

  try {
    const companies = await getCompanies(session);
    const me = companies.find((c) => c.company_id === session.companyId);
    if (!me) return Response.json({ error: 'This store is not set up for branch transfers.' }, { status: 403 });
    const holder = (await getBranchStores(session, me)).find((s) => s.company_id === body.to_company_id);
    if (!holder) return Response.json({ error: 'This store cannot transfer to yours.' }, { status: 403 });

    const stock = await getStoreStock(session, holder, me.party_id, body.category);
    const bySku = new Map(stock.map((p) => [p.sku, p]));
    const skus = [...new Set(body.skus)];
    const missing = skus.filter((s) => !bySku.has(s));
    if (missing.length) {
      return Response.json({ error: `No longer available at ${holder.company_code}: ${missing.join(', ')}. Refresh and pick again.` }, { status: 409 });
    }

    const col = await getRequestsCollection();
    const clash = await col.findOne({ env: session.env, 'items.sku': { $in: skus }, status: { $in: [...OPEN_STATUSES, REQUEST_STATUS.SENT] } });
    if (clash) {
      const taken = clash.items.map((i) => i.sku).filter((s) => skus.includes(s));
      return Response.json({ error: `${taken.join(', ')} already requested in ${clash.request_no} (${clash.from_company_code}).` }, { status: 409 });
    }

    const now = new Date();
    const doc = await insertWithNumber(col, {
      env: session.env,
      from_company_id: me.company_id, from_company_code: me.company_code, from_company_name: me.name, from_party_id: me.party_id,
      to_company_id: holder.company_id, to_company_code: holder.company_code, to_company_name: holder.name, to_party_id: holder.party_id,
      transfer_mode: holder.transfer_mode,
      category: body.category,
      items: skus.map((sku) => {
        const p = bySku.get(sku);
        return {
          sku, item_id: p.item_id, item_code: p.item_code, item_name: p.item_name, karat_name: p.karat_name,
          weight: p.weight, image: p.image, age_days: p.age_days, price: body.prices?.[sku] ?? null,
        };
      }),
      reason: body.reason,
      status: REQUEST_STATUS.REQUESTED,
      created_by: session.username, created_at: now, updated_at: now,
      history: [historyEntry(session, 'requested')],
    });
    return Response.json({ request: toPublicRequest(doc) }, { status: 201 });
  } catch (err) {
    console.error('[api/branch-transfer/requests] POST', err);
    return Response.json({ error: err.message || 'Failed to raise the request' }, { status: 500 });
  }
}
