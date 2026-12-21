import { useQuery } from '@tanstack/react-query';
import { getStockPieces } from '@/services/inventoryService';
import { QUERY_KEYS } from '@/constants/queryKeys';
import APP_CONFIG from '@/constants/appConfig';
import { stockQueryOptions } from '@/lib/stockQueryOptions';

/**
 * The physical pieces of an item at a store (OrnaVerse's stock journal, the same list its Invoice "Stock"
 * button shows) — shares useClaimableStock's request, so no extra call.
 * @returns {{ pieces: object[], isLoading: boolean }}
 */
export function useStorePieces(itemId, companyId, { enabled = true } = {}) {
  const query = useQuery({
    queryKey: QUERY_KEYS.CATALOG.CLAIMABLE_STOCK(itemId, companyId),
    queryFn:  () => getStockPieces({ itemId, companyId, take: 0 }),
    enabled:  enabled && !!itemId && !!companyId,
    staleTime: APP_CONFIG.STALE_TIME.STOCK,
    ...stockQueryOptions,
    select: (response) => response?.data?.Entities ?? [],
  });
  return { pieces: query.data ?? [], isLoading: query.isLoading };
}
