import { useMemo } from 'react';
import { useActivePromotions } from '@/hooks/checkout/useActivePromotions';
import { estimateOffers } from '@/lib/offers/estimateOffers';

/**
 * Today's automatic offers for one priced piece, worked out in the POS (see estimateOffers): one Promotion/List
 * read, the same one checkout uses, and no pricing calls. Checkout still confirms the final price.
 * @param {object|null} priced  the piece's priced row (useVariantPricing)
 * @param {{ itemGroupId?: number }} [opts]
 */
export function useProductOffers(priced, { itemGroupId } = {}) {
  const { data: promotions, isLoading, isError, refetch } = useActivePromotions({ enabled: Boolean(priced) });
  const estimate = useMemo(
    () => estimateOffers(priced, promotions ?? [], { itemGroupId }),
    [priced, promotions, itemGroupId],
  );
  return { ...estimate, isLoading, isError, refetch };
}
