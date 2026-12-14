import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  listFulfilmentLines, getFulfilmentStatusCounts, getFulfilmentLine, getFulfilmentHistory, listFulfilmentReasons,
  addFulfilmentComment, rejectFulfilmentItem, suggestStores, routeToStore,
} from '@/services/orderFulfillmentService';
import { getUserData } from '@/services/settingsService';
import { getErrorMessage } from '@/hooks/branchTransfer/useBranchTransfer';
import APP_CONFIG from '@/constants/appConfig';

const KEY = 'fulfilment';
const PAGE = 50;

export function useFulfilmentLines({ view, bucket, search }) {
  return useInfiniteQuery({
    queryKey: [KEY, 'lines', view, bucket, search],
    queryFn: ({ pageParam = 0 }) => listFulfilmentLines({ view, bucket, search, skip: pageParam, take: PAGE }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.rows.length, 0);
      return last.rows.length === PAGE && loaded < last.totalCount ? loaded : undefined;
    },
    staleTime: 0,
  });
}

export function useFulfilmentStatusCounts() {
  return useQuery({ queryKey: [KEY, 'counts'], queryFn: getFulfilmentStatusCounts, staleTime: 0 });
}

export function useFulfilmentLine(id) {
  return useQuery({ queryKey: [KEY, 'line', id], queryFn: () => getFulfilmentLine(id), enabled: !!id, staleTime: 0, gcTime: 0 });
}

export function useFulfilmentHistory(id) {
  return useQuery({ queryKey: [KEY, 'history', id], queryFn: () => getFulfilmentHistory(id), enabled: !!id, staleTime: 0, gcTime: 0 });
}

export function useFulfilmentReasons(enabled = true) {
  return useQuery({ queryKey: [KEY, 'reasons'], queryFn: listFulfilmentReasons, enabled, staleTime: APP_CONFIG.STALE_TIME.STATIC });
}

export function useSuggestedStores(line, enabled) {
  return useQuery({
    queryKey: [KEY, 'suggest', line?.fulfilment_item_id],
    queryFn: () => suggestStores(line),
    enabled: enabled && !!line?.fulfilment_item_id,
    staleTime: 0,
    gcTime: 0,
  });
}

/** OrnaVerse permission keys behind the console's create buttons. */
export function useFulfilmentPermissions() {
  const query = useQuery({ queryKey: [KEY, 'user-data'], queryFn: getUserData, staleTime: 0 });
  const u = query.data;
  const has = (key) => !!(u?.is_admin || u?.permissions?.[key]);
  return {
    canWorkOrder: has('Production:WorkOrder:Add'),
    canPurchaseOrder: has('Purchase:Order:Add'),
    canAllocate: has('Inventory:StockAllocation:Add'),
    isLoading: query.isLoading,
  };
}

function useFulfilmentAction(fn, success) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      if (success) toast.success(success);
      queryClient.invalidateQueries({ queryKey: [KEY] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export const useAddFulfilmentComment = () => useFulfilmentAction(addFulfilmentComment, 'Comment added.');
export const useRejectFulfilmentItem = () => useFulfilmentAction(rejectFulfilmentItem, 'Item rejected and reopened for fulfilment.');
export const useRouteToStore = () => useFulfilmentAction(routeToStore, 'Order item routed.');
export { useFulfilmentAction };
