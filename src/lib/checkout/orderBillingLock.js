// While a cart is billing an order ("Bill now" on an order that is ready to invoice), it holds exactly that
// order's pieces: cartSlice.addItem ignores new lines, and these callers tell the operator why.
export function orderBillingAddBlockedMessage(fulfillmentOrderNo) {
  return `The cart is billing order ${fulfillmentOrderNo}. Complete that invoice, or remove the customer to start a new sale, before adding other items.`;
}
