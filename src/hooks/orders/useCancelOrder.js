import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cancelOrder } from '@/services/orderService';
import { useSessionTrackingContext } from '@/hooks/analytics/useSessionTrackingContext';
import { QUERY_KEYS } from '@/constants/queryKeys';
import TOAST from '@/constants/toastMessages';
import tracker from '@/lib/analytics/tracker';
import EVENTS from '@/lib/analytics/events';

export function useCancelOrder() {
  const queryClient = useQueryClient();
  const sessionCtx = useSessionTrackingContext();

  return useMutation({
    // Accepts a transaction id, or { transactionId, advanceChoice } when the order has unused advance.
    mutationFn: (arg) => {
      const { transactionId, advanceChoice } = typeof arg === 'object' && arg !== null ? arg : { transactionId: arg };
      return cancelOrder(transactionId, { advanceChoice });
    },

    onSuccess: (_data, arg) => {
      const transactionId = arg?.transactionId ?? arg;
      toast.success(TOAST.ORDERS.CANCELLED);
      tracker.track(EVENTS.ORDER_CANCELLED, { transactionId, ...sessionCtx });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },

    onError: (error, arg) => {
      const transactionId = arg?.transactionId ?? arg;
      // Show OrnaVerse's reason (e.g. a ledger or permission problem), not only the generic line.
      toast.error(TOAST.ORDERS.CANCEL_FAILED, { description: error?.serverMessage ?? error?.message ?? undefined });
      tracker.track(EVENTS.ORDER_CANCEL_FAILED, {
        transactionId,
        error: error?.message ?? 'unknown',
        ...sessionCtx,
      });
    },
  });
}