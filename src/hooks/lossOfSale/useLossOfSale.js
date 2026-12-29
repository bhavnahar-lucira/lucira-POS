import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLossOfSaleRecord, getLossOfSaleQuestions, listLossOfSaleRecords } from '@/services/lossOfSaleService';
import { QUERY_KEYS } from '@/constants/queryKeys';

const STALE_MS = 60 * 1000;
export const LOSS_OF_SALE_PAGE_SIZE = 50;

/** The questionnaire (hidden questions included, for old records). */
export function useLossOfSaleQuestions() {
  return useQuery({
    queryKey: QUERY_KEYS.LOSS_OF_SALE.QUESTIONS(),
    queryFn: getLossOfSaleQuestions,
    staleTime: STALE_MS,
  });
}

/** Records for the filters, one page at a time; the answer counts come with the first page. */
export function useLossOfSaleRecords(filters, { enabled = true } = {}) {
  const query = useInfiniteQuery({
    queryKey: QUERY_KEYS.LOSS_OF_SALE.LIST(filters),
    queryFn: ({ pageParam }) => listLossOfSaleRecords(filters, { skip: pageParam, limit: LOSS_OF_SALE_PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextSkip ?? undefined,
    enabled,
    staleTime: STALE_MS,
  });
  const firstPage = query.data?.pages[0];
  return {
    records: query.data?.pages.flatMap((p) => p.rows) ?? [],
    total: firstPage?.total ?? 0,
    summary: firstPage?.summary ?? null,
    hasMore: !!query.hasNextPage,
    loadMore: query.fetchNextPage,
    isLoadingMore: query.isFetchingNextPage,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    refetch: query.refetch,
  };
}

export function useCreateLossOfSaleRecord() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createLossOfSaleRecord,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.LOSS_OF_SALE.ALL() }),
  });
}
