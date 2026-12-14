import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { fetchStoreScopedDocuments } from '@/services/crossStoreDocuments';
import { normalizeCustomerOrder } from '@/hooks/customer/useCustomerOrders';
import { getOrderBillingStates } from '@/services/orderFulfillmentService';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import { QUERY_KEYS } from '@/constants/queryKeys';
import APP_CONFIG from '@/constants/appConfig';

const BILLING_STATUS = {
  invoiced: APP_CONFIG.ORDER_STATUS.INVOICED,
  part_invoiced: APP_CONFIG.ORDER_STATUS.PART_INVOICED,
};

/**
 * @param {{ enabled?: boolean, staleTime?: number, refetchOnWindowFocus?: boolean, withBilling?: boolean }} [options]
 */
export function useAllOrders({ enabled = true, staleTime, refetchOnWindowFocus, take = 0, sort, fallbackTake = take, withBilling = true } = {}) {
  const activeStoreId = useSelector(selectActiveStoreId);

  const query = useQuery({
    queryKey: QUERY_KEYS.ORDERS.LIST({ skip: 0, take, companyId: activeStoreId, ...(sort && { sort }) }),
    queryFn: async () => {
      const [ordersRes, invoicesRes] = await Promise.all([
        fetchStoreScopedDocuments({ kind: 'order',   companyId: activeStoreId, take, sort, fallbackTake }),
        fetchStoreScopedDocuments({ kind: 'invoice', companyId: activeStoreId, take, sort, fallbackTake }),
      ]);
      const orderEntities   = ordersRes.entities;
      const invoiceEntities = invoicesRes.entities;

      const orders   = orderEntities.map((e) => normalizeCustomerOrder(e, 'order')).filter(Boolean);
      const invoices = invoiceEntities.map((e) => normalizeCustomerOrder(e, 'invoice')).filter(Boolean);
      const merged = [...orders, ...invoices].sort(
        (a, b) => new Date(b.orderDate ?? 0) - new Date(a.orderDate ?? 0)
      );

      return merged.filter((o) => o.companyId === activeStoreId);
    },
    enabled: enabled && !!activeStoreId,
    staleTime: staleTime ?? APP_CONFIG.STALE_TIME.ORDERS,
    ...(refetchOnWindowFocus != null ? { refetchOnWindowFocus } : {}),
  });

  const documents = query.data;
  const billingQuery = useQuery({
    queryKey: QUERY_KEYS.ORDERS.BILLING(activeStoreId, `${take}:${query.dataUpdatedAt}`),
    queryFn: () => {
      const posted = documents
        .filter((d) => d.documentType === 'order' && d.raw?.document_status === 1)
        .map((d) => d.raw);
      const invoices = documents.filter((d) => d.documentType === 'invoice').map((d) => d.raw);
      return getOrderBillingStates(posted, invoices);
    },
    enabled: withBilling && !!documents?.length,
    staleTime: staleTime ?? APP_CONFIG.STALE_TIME.ORDERS,
  });

  const billing = billingQuery.data;
  const allOrders = (documents ?? []).map((d) => {
    const state = d.documentType === 'order' ? billing?.get(d.orderId) : null;
    return state ? { ...d, status: BILLING_STATUS[state] } : d;
  });

  return {
    allOrders,
    isLoading:  query.isLoading,
    isFetching: query.isFetching,
    isError:    query.isError,
    refetch:    query.refetch,
  };
}
