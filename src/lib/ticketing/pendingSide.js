// Whose move a ticket is waiting on: the store or the CAD team. Worked out from the POS statuses, not the
// panel's team_label (the panel keeps "with CAD" after it has shared an estimate back to the store).
import { TICKET_STATUS } from './constants';

export const TICKET_SIDE = {
  STORE: 'store',
  CAD: 'cad',
  ORDER_PLACED: 'order_placed',
  CANCELLED: 'cancelled',
};

export const TICKET_SIDE_LABELS = {
  store: 'Pending at store',
  cad: 'Pending at CAD',
  order_placed: 'Order placed',
  cancelled: 'Cancelled',
};

// A product waiting on the CAD team (estimate, CAD design or final details).
const WITH_CAD = new Set([TICKET_STATUS.AWAITING_G2D, TICKET_STATUS.AWAITING_CAD, TICKET_STATUS.AWAITING_FINAL]);

// On a multi-product ticket the order is confirmed and placed once for the whole ticket, so an approved product
// is only the store's move when the ticket itself is ready (ready_to_confirm / final_received). These are the
// product steps the store can act on by themselves.
const PRODUCT_WITH_STORE = new Set([
  TICKET_STATUS.G2D_NOT_POSSIBLE, TICKET_STATUS.G2D_RETURNED, TICKET_STATUS.G2D_SHARED, TICKET_STATUS.AWAITING_CUSTOMER_FEEDBACK,
]);

/** 'store' | 'cad' | 'order_placed' | 'cancelled' for a public ticket (as the ticket list receives it). */
export function ticketPendingSide(ticket) {
  if (ticket.status === TICKET_STATUS.ORDER_PLACED) return TICKET_SIDE.ORDER_PLACED;
  if (ticket.status === TICKET_STATUS.CANCELLED) return TICKET_SIDE.CANCELLED;

  // Single-product ticket: every open step that isn't the CAD team's is the store's (revise & resubmit, customer
  // to confirm the estimate or design, confirm the order & advance, place the order).
  if (!Array.isArray(ticket.items)) return WITH_CAD.has(ticket.status) ? TICKET_SIDE.CAD : TICKET_SIDE.STORE;

  if (ticket.status === TICKET_STATUS.READY_TO_CONFIRM || ticket.status === TICKET_STATUS.FINAL_RECEIVED) return TICKET_SIDE.STORE;
  const active = ticket.items.map((i) => i.status).filter((s) => s !== TICKET_STATUS.CANCELLED);
  if (active.some((s) => PRODUCT_WITH_STORE.has(s))) return TICKET_SIDE.STORE;
  if (active.some((s) => WITH_CAD.has(s))) return TICKET_SIDE.CAD;
  return TICKET_SIDE.STORE;
}
