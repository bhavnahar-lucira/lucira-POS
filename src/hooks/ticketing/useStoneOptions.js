'use client';

import { useQuery } from '@tanstack/react-query';

import { getStoneItems } from '@/services/itemService';
import { useAttributeOptions } from '@/hooks/catalog/useCatalogFilterOptions';
import { stoneOptionsFrom } from '@/lib/ticketing/stoneOptions';
import { QUERY_KEYS } from '@/constants/queryKeys';
import APP_CONFIG from '@/constants/appConfig';

const byId = (options) => new Map(options.map((o) => [o.value, o.label]));

/**
 * Diamond and gemstone dropdown options for a ticket, read from OrnaVerse's raw stone items (see
 * lib/ticketing/stoneOptions). Lists are empty until OrnaVerse answers.
 */
export function useStoneOptions() {
  const baseItemId = APP_CONFIG.CUSTOM_ESTIMATE_STONE_BASE_ITEM_ID;
  const items = useQuery({
    queryKey:  QUERY_KEYS.ITEMS.STONE_ITEMS(baseItemId),
    queryFn:   () => getStoneItems(baseItemId),
    staleTime: APP_CONFIG.STALE_TIME.STATIC,
    select:    (res) => res?.data?.Entities ?? [],
  });
  const { options: shapes } = useAttributeOptions(APP_CONFIG.ATTRIBUTE_TYPES.DIAMOND_SHAPE);
  const { options: qualities } = useAttributeOptions(APP_CONFIG.ATTRIBUTE_TYPES.STONE_QUALITY);
  const { options: colors } = useAttributeOptions(APP_CONFIG.ATTRIBUTE_TYPES.STONE_COLOR);

  const options = stoneOptionsFrom(
    items.data,
    { shapes: byId(shapes), qualities: byId(qualities), colors: byId(colors) },
    { diamondGroupId: APP_CONFIG.TICKET_STONE_GROUPS.DIAMOND, gemstoneGroupId: APP_CONFIG.TICKET_STONE_GROUPS.GEMSTONE },
  );
  return { ...options, isLoading: items.isLoading, isError: items.isError };
}
