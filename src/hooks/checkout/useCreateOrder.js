import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { toast } from 'sonner';
import { createOrder, postOrder } from '@/services/orderService';
import {
  buildPricedLineItems,
  applyPromotionsToLines,
  summarizeLineItems,
  isFreeGiftRow,
} from '@/services/checkoutPricingService';
import { localDocumentDate, buildReceiptDetails } from '@/lib/checkout/documentFields';
import { useCart } from '@/hooks/cart/useCart';
import { useCartTotals } from '@/hooks/cart/useCartTotals';
import { useCustomerSession } from '@/hooks/customer/useCustomerSession';
import { useExchangeRate } from '@/hooks/checkout/useExchangeRate';
import { useOrderHeaderConfig } from '@/hooks/checkout/useOrderHeaderConfig';
import { roundToNearestRupee } from '@/lib/priceUtils';
import { selectActiveStoreId, selectActiveStoreCode, selectActiveStoreName } from '@/store/slices/storeSlice';
import { selectCartCustomerAddress } from '@/store/slices/cartSlice';
import APP_CONFIG from '@/constants/appConfig';
import TOAST from '@/constants/toastMessages';
import { trackDocumentPlaced, trackDocumentFailed } from '@/lib/analytics/orderTracking';
import { recordBuyerPurchase } from '@/lib/checkout/recordBuyerPurchase';
import { runTicketAction } from '@/services/ticketingService';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { withResolvedAttributes } from '@/lib/ticketing/attributeMatch';
import { getGoldRateLockPercent, isGoldRateLockEligible, lockGoldRateOnLines } from '@/lib/checkout/goldRateLock';

function buildOrderEntity({
  lineItems, promotionDetails,
  customerId, customerName, customerMobile,
  activeStoreId, paymentModes, narration,
  salesPersonId, exchangeRate, headerConfig,
  fulfillmentOrderNo,
  panNumber,
}) {
  const today = localDocumentDate();
  const {
    subTotal, discount, taxableAmount, taxAmount, netAmount,
    pieces, weight, netWeight,
  } = summarizeLineItems(lineItems);
  const roundedNet = roundToNearestRupee(netAmount);
  const round_off  = +(roundedNet - netAmount).toFixed(2);

  const receipt_details = buildReceiptDetails({
    paymentModes, customerId, activeStoreId, exchangeRate, headerConfig,
  });
  const receiptAmount = +receipt_details.reduce((s, r) => s + (r.amount ?? 0), 0).toFixed(2);
  const fulfillmentNote = fulfillmentOrderNo ? `Fulfilled from Order ${fulfillmentOrderNo}` : null;
  const combinedNarration = [fulfillmentNote, narration].filter(Boolean).join(' — ') || undefined;

  return {
    party_id:      customerId,
    party_name:    customerName ?? undefined,
    mobile:        customerMobile ?? undefined,
    // See useCreateInvoice.js's identical field — same OrnaVerse requirement,
    // same checkout-level gate (checkoutSchema.js), same missing-field bug.
    pan_no:        panNumber ?? undefined,
    user_id:       null,
    company_id:    activeStoreId,
    document_date: today,
    currency_id:   APP_CONFIG.CURRENCY.INR_ID,
    exchange_rate: exchangeRate,
    employee_id:      salesPersonId,
    sales_person_id:  salesPersonId,
    pieces, weight, net_weight: netWeight,
    sub_total:      subTotal,
    discount:       discount ?? 0,
    taxable_amount: taxableAmount,
    tax_amount:     taxAmount,
    net_amount:     roundedNet,
    base_sub_total: subTotal,
    base_net_amount: roundedNet,
    base_tax_amount: taxAmount,
    round_off,
    receipt_amount: receiptAmount,
    balance_amount: +(roundedNet - receiptAmount).toFixed(2),
    narration:     combinedNarration,
    document_id:                 APP_CONFIG.DOCUMENT_TYPES.POS_ORDER,
    financial_year_id:           headerConfig.financialYearId,
    ledger_id:                   headerConfig.ledgerId,
    is_tax_applicable:           headerConfig.isTaxApplicable,
    auto_posting:                headerConfig.autoPosting,
    is_document_number_editable: headerConfig.isDocumentNumberEditable,
    allow_backdated_entry:       false,
    number_of_backdated_days:    headerConfig.numberOfBackdatedDays ?? 0,
    is_einvoice:                 false,
    line_items: lineItems,
    receipt_details,
    promotion_details: promotionDetails ?? [],
  };
}

export function useCreateOrder() {
  const queryClient = useQueryClient();
  const { items, appliedPromos, fulfillmentOrderNo } = useCart();
  // Fallback for analytics only on a failed order — see useCreateInvoice.js.
  const { total: cartTotal } = useCartTotals();
  const { customerId, customerName, customerMobile } = useCustomerSession();
  const customerAddress = useSelector(selectCartCustomerAddress);
  const activeStoreId   = useSelector(selectActiveStoreId);
  const activeStoreCode = useSelector(selectActiveStoreCode);
  const activeStoreName = useSelector(selectActiveStoreName);
  const { exchangeRate } = useExchangeRate();
  const headerConfig = useOrderHeaderConfig(APP_CONFIG.DOCUMENT_TYPES.POS_ORDER);

  const mutation = useMutation({
    /**
     * @param {{
     *   paymentModes:  {modeId, modeCode, modeName, amount, ledgerId?, raw?}[],
     *   salesPersonId: number,
     *   pricedLineItems?:  object[],  // post-promotion lines from useCheckoutPricing
     *   promotionDetails?: object[],  // its invoice_promotions rows
     *   narration?:    string,
     *   specialInstructions?: string, // saved on every order line (OrderItemsRow.special_instructions)
     *   deliveryDate?: string|null,   // YYYY-MM-DD; only when changed from OrnaVerse's default (OrderItemsRow.delivery_date)
     *   confirmGoldLock?: () => Promise<boolean>, // asked when the order is eligible for a gold rate lock; true = lock
     * }} params
     */
    mutationFn: async ({
      paymentModes, salesPersonId, pricedLineItems,
      promotionDetails: promotionDetailsArg, narration, panNumber,
      specialInstructions, deliveryDate, confirmGoldLock,
    }) => {
      if (!headerConfig.isReady) {
        if (headerConfig.isError) headerConfig.refetch();
        throw new Error(
          headerConfig.isConfigMissing
            ? "This document type isn't set up for your store yet — contact OrnaVerse support"
            : headerConfig.isError
              ? 'Store configuration failed to load — retrying now, please try again in a moment'
              : 'Store configuration is still loading — please try again in a moment'
        );
      }

      const documentId = APP_CONFIG.DOCUMENT_TYPES.POS_ORDER;
      let lineItems;
      let promotionDetails;

      if (pricedLineItems) {
        lineItems = pricedLineItems.map((row) => ({ ...row, sales_person_id: salesPersonId }));
        promotionDetails = promotionDetailsArg ?? [];
      } else {
        const split = await buildPricedLineItems({ items, activeStoreId, salesPersonId });
        if (!split.order) {
          throw new Error('Every item in this cart is in stock — this should be raised as an invoice, not an order.');
        }
        const promoted = await applyPromotionsToLines({
          lineItems: split.order.lineItems, appliedPromos, documentId, exchangeRate,
        });
        lineItems = promoted.lineItems;
        promotionDetails = promoted.promotionDetails;
      }

      // Free-gift items (the gold coin) are not booked on an order: OrnaVerse keeps only the promotion, with the
      // coin count in gift_qty, and adds the coins from stock when the order is invoiced (as its own orders do).
      const freeGiftPieces = new Map();
      for (const row of lineItems.filter(isFreeGiftRow)) {
        freeGiftPieces.set(row.item_id, (freeGiftPieces.get(row.item_id) ?? 0) + (Number(row.pieces) || 1));
      }
      if (freeGiftPieces.size) {
        lineItems = lineItems.filter((row) => !isFreeGiftRow(row));
        const onlyGiftItemId = freeGiftPieces.size === 1 ? [...freeGiftPieces.keys()][0] : null;
        promotionDetails = promotionDetails.map((p) => {
          const giftItemId = p.free_item_id ?? (p.promotion_type === 6 ? onlyGiftItemId : null);
          return giftItemId != null && freeGiftPieces.has(giftItemId)
            ? { ...p, gift_qty: freeGiftPieces.get(giftItemId), amount: 0 }
            : p;
        });
      }

      const customItemIds = new Set(items.filter((i) => i.customLine).map((i) => i.itemId));
      if (customItemIds.size) {
        lineItems = await Promise.all(
          lineItems.map((row) => (customItemIds.has(row.item_id) ? withResolvedAttributes(row) : row)),
        );
      }

      // OrnaVerse has no header-level field for this — it's per line (the
      // "Special Instruction" column on its own order screen), so the one note
      // the consultant typed goes on every line of the order.
      const instructions = specialInstructions?.trim();
      if (instructions) {
        lineItems = lineItems.map((row) => ({ ...row, special_instructions: instructions }));
      }
      // Same per-line shape for the expected delivery date. Left unset when the
      // consultant kept the default, so OrnaVerse applies its own.
      if (deliveryDate) {
        lineItems = lineItems.map((row) => ({ ...row, delivery_date: `${deliveryDate}T00:00:00` }));
      }

      const entityFor = (rows) => buildOrderEntity({
        lineItems: rows, promotionDetails,
        customerId, customerName, customerMobile,
        activeStoreId, paymentModes, narration,
        salesPersonId, exchangeRate, headerConfig,
        fulfillmentOrderNo,
        panNumber,
      });
      let entity = entityFor(lineItems);

      // Gold rate lock, as OrnaVerse's counter asks it (lib/checkout/goldRateLock.js): on the order's own
      // receipt and net amounts, against the store's live policy. Unreadable policy → not asked, as in OrnaVerse.
      if (confirmGoldLock) {
        const percent = await getGoldRateLockPercent().catch((err) => {
          console.warn('[useCreateOrder] gold rate lock policy could not be read', err);
          return 0;
        });
        if (isGoldRateLockEligible({ receiptAmount: entity.receipt_amount, netAmount: entity.net_amount, percent })
          && await confirmGoldLock()) {
          lineItems = lockGoldRateOnLines(lineItems);
          entity = entityFor(lineItems);
        }
      }

      // Step 1: Create draft order. `stage` is stamped on the error so the
      // handler can tell create from post without sniffing the message.
      let createResponse;
      try {
        createResponse = await createOrder(entity);
      } catch (err) {
        err.stage = 'create';
        err.attempt = { partyId: entity.party_id, netAmount: entity.net_amount };
        throw err;
      }
      const transactionId = createResponse?.EntityId;

      if (!transactionId) {
        const err = new Error('Order creation failed — no EntityId returned');
        err.stage = 'create';
        throw err;
      }

      // Step 2: Post (finalise) — skipped when the document type auto-posts.
      // With auto_posting:true, Create already posts and a follow-up Post
      // returns {"Code":"AlreadyPosted"}, which would surface as a failed order.
      let postResponse = null;
      if (!headerConfig.autoPosting) {
        try {
          postResponse = await postOrder(transactionId);
        } catch (err) {
          err.stage = 'post';
          err.transactionId = transactionId;
          throw err;
        }
      }
      // entity + lineItems travel back so onSuccess can report the full
      // order — price breakup, per-item detail — not just the total.
      return { transactionId, createResponse, postResponse, entity, lineItems };
    },

    onSuccess: ({ transactionId, entity, lineItems }, variables) => {
      toast.success(TOAST.ORDERS.CREATED(transactionId));

      // An Order is a real completed step in the funnel (a deposit/reserve
      // taken), just not a fully-paid sale, so it's tagged document_type:
      // 'order' to stay distinguishable from useCreateInvoice.js's immediate sales.
      trackDocumentPlaced({
        documentType: 'order',
        transactionId, entity, lineItems,
        customerId, customerName, customerMobile, customerAddress,
        activeStoreId, activeStoreCode, activeStoreName,
        paymentModes:    variables?.paymentModes,
        salesPersonId:   variables?.salesPersonId,
        salesPersonName: variables?.salesPersonName,
      });

      recordBuyerPurchase({
        documentType: 'order',
        transactionId, entity, lineItems,
        customerId, customerName, customerMobile, customerEmail: null, customerAddress,
        activeStoreId, activeStoreName,
        paymentModes:    variables?.paymentModes,
        salesPersonId:   variables?.salesPersonId,
        salesPersonName: variables?.salesPersonName,
      });

      // An order raised from a ticket's estimate is recorded back on that ticket.
      for (const ticketNumber of new Set(items.map((i) => i.ticketNumber).filter(Boolean))) {
        runTicketAction(ticketNumber, { action: 'order_placed', transaction_id: transactionId })
          .then(() => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETING.ALL() }))
          .catch((err) => toast.error(`Order placed, but ticket ${ticketNumber} could not be updated: ${err.message}`));
      }

      // Not clearing the cart here — same reason as useCreateInvoice.js.
      // The screen clears it once the confirmation is on screen.
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['buyers'] });
      queryClient.invalidateQueries({ queryKey: ['nector'] });
    },

    onError: (error, variables) => {
      console.error('[useCreateOrder]', error);

      const failedAtPost = error?.stage === 'post';
      // Nothing was saved, so report what the counter was trying to
      // collect/reserve rather than the cart's unrelated estimate.
      const attemptedValue = variables?.paymentModes
        ?.reduce((sum, p) => sum + (p.amount ?? 0), 0) ?? cartTotal;
      const reason = error?.serverMessage ?? error?.message ?? null;

      trackDocumentFailed({
        documentType: 'order',
        stage: failedAtPost ? 'post' : 'create',
        value: attemptedValue,
        error: reason ?? 'unknown',
      });

      // A post-stage failure means Create already succeeded — a real draft
      // order sits server-side under error.transactionId, which matters more
      // than the raw Post error, so it wins here.
      if (failedAtPost && error?.transactionId) {
        toast.error(TOAST.ORDERS.POST_FAILED(error.transactionId));
        return;
      }

      toast.error(reason ?? TOAST.ORDERS.CREATE_FAILED);
    },
  });

  return {
    placeOrder:    mutation.mutateAsync,
    isPlacingOrder:mutation.isPending,
    orderResult:   mutation.data,
    error:         mutation.error,
    reset:         mutation.reset,
  };
}