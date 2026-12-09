import { useMemo } from 'react';
import { useAllOrders } from '@/hooks/orders/useAllOrders';
import APP_CONFIG from '@/constants/appConfig';

/**
 * @param {{ skip?: number }} [options]
 */
export function useOrders({ skip = 0 } = {}) {
  const take = APP_CONFIG.PAGINATION.ORDERS_TAKE;
  const { allOrders: documents, isLoading, isFetching, isError, refetch } = useAllOrders();
  // The Orders tab lists orders only — invoices have their own tab (useAllOrders also returns invoices,
  // which the dashboard needs).
  const allOrders = useMemo(() => documents.filter((o) => o.documentType === 'order'), [documents]);

  const orders = useMemo(
    () => allOrders.slice(skip, skip + take),
    [allOrders, skip, take]
  );

  return {
    orders,
    totalCount: allOrders.length,
    take,
    isLoading,
    isFetching,
    isError,
    refetch,
  };
}
