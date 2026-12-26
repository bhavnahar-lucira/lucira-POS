import { useQueries } from '@tanstack/react-query';
import { useSelector } from 'react-redux';

import { selectCartItems } from '@/store/slices/cartSlice';
import { getTicket } from '@/services/ticketingService';

/**
 * The advances recorded on the tickets whose order lines are in the cart — an existing credit (credit note,
 * exchange/buyback, old gold, scheme balance) or a booked advance receipt. Checkout applies them to the bill
 * (CheckoutPaymentSection), so staff don't have to find and tap the right balance by hand.
 * @param {{ enabled?: boolean, partyId?: number|null }} options — only the attached customer's own tickets count
 * @returns {{ advances: { ticketNumber: string, transactionId: number, documentId: number|null, amount: number,
 *   documentNo: string|null }[], isLoading: boolean }}
 */
export function useTicketAdvances({ enabled = true, partyId = null } = {}) {
  const items = useSelector(selectCartItems);
  const ticketNumbers = enabled && partyId
    ? [...new Set((items ?? []).map((i) => i.ticketNumber).filter(Boolean))].sort()
    : [];

  const results = useQueries({
    queries: ticketNumbers.map((ticketNumber) => ({
      queryKey: ['checkout-ticket-advances', ticketNumber, partyId],
      queryFn: () => getTicket(ticketNumber, { partyId }),
      staleTime: 0,
      gcTime: 0,
      retry: false,
    })),
  });

  const advances = [];
  results.forEach((result, i) => {
    const ticket = result.data;
    // A ticket that already has its order (a cart left over from it) has had its advance used — don't apply it again.
    if (!ticket || ticket.pos_order?.transaction_id || Number(ticket.customer_party_id) !== Number(partyId)) return;
    // Multi-product tickets list theirs in `advances`; a single-product ticket keeps its one advance on
    // `order_details.advance_receipt` (same shape: a credit, or a booked advance receipt).
    const recorded = [...(ticket.advances ?? [])];
    const single = ticket.order_details?.advance_receipt;
    if (single && !recorded.some((a) => a.transaction_id === single.transaction_id)) recorded.push(single);
    for (const a of recorded) {
      const amount = Number(a.amount) || 0;
      if (!a.transaction_id || amount <= 0) continue;
      advances.push({
        ticketNumber: ticketNumbers[i],
        transactionId: a.transaction_id,
        documentId: a.document_id ?? null,
        amount,
        documentNo: a.document_no ?? null,
      });
    }
  });
  return { advances, isLoading: results.some((r) => r.isLoading) };
}
