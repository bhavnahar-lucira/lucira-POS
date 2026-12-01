// SERVER-ONLY. Loads what every buyer-call route needs: the store, the FreJun line, and the buyer as this store knows them.
import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getBuyerHistory } from '@/lib/mongo/buyerPurchases';
import { resolveBuyerStore } from './buyerCallServer';

const isSale = (p) => p.documentType === 'invoice' || p.documentType === 'order';

export function buyerFromHistory(purchases, companyId) {
  const atStore = purchases.filter((p) => p.companyId === companyId);
  if (!atStore.length) return null;
  const withMobile = purchases.find((p) => p.customerMobile);
  const lastSale = atStore.find((p) => isSale(p) && p.salesPersonName);
  return {
    customerName: atStore[0].customerName ?? withMobile?.customerName ?? null,
    mobile: withMobile?.customerMobile ?? null,
    buyerJc: lastSale?.salesPersonName ?? null,
    buyerJcId: Number.isInteger(lastSale?.salesPersonId) ? lastSale.salesPersonId : null,
  };
}

/** { error: Response } when the request can't go on; otherwise the session, store, FreJun line and (optionally) buyer. */
export async function loadBuyerCallContext(request, { companyId, customerId }) {
  const session = await getSessionFromRequest(request);
  if (!session) return { error: Response.json({ error: 'Not authenticated' }, { status: 401 }) };

  const store = await resolveBuyerStore(session, companyId).catch(() => null);
  if (!store) return { error: Response.json({ error: 'Not authorized for this store' }, { status: 403 }) };

  if (customerId === undefined) return { session, ...store };

  if (!Number.isInteger(customerId)) return { error: Response.json({ error: 'customer_id is required' }, { status: 400 }) };
  const buyer = buyerFromHistory(await getBuyerHistory(customerId), companyId);
  if (!buyer) return { error: Response.json({ error: 'This customer has no purchases at this store' }, { status: 404 }) };
  return { session, ...store, buyer };
}
