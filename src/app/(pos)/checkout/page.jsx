'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSelector, useDispatch } from 'react-redux';
import { ShieldCheck, Package, Receipt, CreditCard, UserCog, Bookmark } from 'lucide-react';
import ConfirmDialog    from '@/components/shared/ConfirmDialog';
import CheckoutCustomerSummary  from '@/components/features/checkout/CheckoutCustomerSummary';
import CheckoutPanCapture       from '@/components/features/checkout/CheckoutPanCapture';
import DiscountSection          from '@/components/features/checkout/DiscountSection';
import SpecialInstructionsSection, { isoDay } from '@/components/features/checkout/SpecialInstructionsSection';
import CheckoutPaymentSection   from '@/components/features/checkout/CheckoutPaymentSection';
import CheckoutTrustStrip       from '@/components/features/checkout/CheckoutTrustStrip';
import SalesPersonSelect        from '@/components/features/checkout/SalesPersonSelect';
import { useSalesPersonOptions } from '@/hooks/schemes/useSalesPersonOptions';
import CartItemRow              from '@/components/features/cart/CartItemRow';
import DeferredFreeGiftNote     from '@/components/features/cart/DeferredFreeGiftNote';
import CartSummary              from '@/components/features/cart/CartSummary';
import PlaceOrderButton         from '@/components/features/checkout/PlaceOrderButton';
import { useCart }                    from '@/hooks/cart/useCart';
import { useCarryOverOrderPromos }    from '@/hooks/checkout/useCarryOverOrderPromos';
import { useCartTotals }              from '@/hooks/cart/useCartTotals';
import { useCustomerSession }         from '@/hooks/customer/useCustomerSession';
import { useRedirectOnCustomerChange } from '@/hooks/checkout/useRedirectOnCustomerChange';
import { useCreateInvoice }           from '@/hooks/checkout/useCreateInvoice';
import { useCreateOrder }             from '@/hooks/checkout/useCreateOrder';
import { useCreateReserve, reserveBlocker } from '@/hooks/checkout/useCreateReserve';
import { useCheckoutPricing }         from '@/hooks/checkout/useCheckoutPricing';
import { buildCartDisplayRows, getPromoBreakdown } from '@/services/checkoutPricingService';
import { useBackGuard } from '@/contexts/NavigationGuardContext';
import { useSmartBack }  from '@/hooks/navigation/useSmartBack';
import { checkoutSchema }             from '@/validators/checkoutSchema';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import { selectFulfillmentSalesPersonId } from '@/store/slices/cartSlice';
import { setCheckoutInProgress } from '@/store/slices/uiSlice';
import tracker from '@/lib/analytics/tracker';
import EVENTS, { GA_ECOMMERCE_EVENTS, WEBENGAGE_EVENTS } from '@/lib/analytics/events';
import { buildBeginCheckoutData, buildShippingInfoData, buildPaymentFailureData, cartItemsToCheckoutItems } from '@/lib/analytics/webengageEvents';
import { formatAmount } from '@/lib/priceUtils';
import APP_CONFIG from '@/constants/appConfig';
import { useMetalRateGuard } from '@/hooks/checkout/useMetalRateGuard';
import { mightHaveBeenSaved } from '@/lib/checkout/placedDocumentCheck';

const { LOYALTY_MODE_TYPE } = APP_CONFIG.PAYMENT_MODES;

function CheckoutScreen() {
  const router  = useRouter();
  const dispatch = useDispatch();
  const { items, appliedPromos, isEmpty, clearCartKeepCustomer, removeItem, setMakeToOrder, fulfillmentOrderId, fulfillmentOrderNo } = useCart();
  // Billing an order ("Bill now"): the pieces and offers are the order's own and can't be changed here.
  const isBillingOrder = !!fulfillmentOrderId;
  const orderSalesPersonId = useSelector(selectFulfillmentSalesPersonId);
  const { total }          = useCartTotals();
  const { customerId, customerName, customerMobile } = useCustomerSession();
  const activeStoreId      = useSelector(selectActiveStoreId);
  const customerAddress    = useSelector((s) => s.cart.customerAddress);
  const { goBack, clearGuard } = useSmartBack();

  const {
    placeInvoice,
    isPlacingInvoice,
  } = useCreateInvoice();

  const {
    placeOrder,
    isPlacingOrder,
  } = useCreateOrder();

  const {
    invoice, order,
    isLoading: isPricing,
    error: pricingError,
  } = useCheckoutPricing({ refetchOnWindowFocus: true });
  useCarryOverOrderPromos({ invoice, order, isPricing });
  const doc = invoice ?? order;
  const hasDoc = !!doc;
  const [saleMode, setSaleMode] = useState(useSearchParams().get('mode') === 'reserve' ? 'reserve' : 'sale');
  const canReserve = !!invoice && !order && !isBillingOrder;
  const isReserve = canReserve && saleMode === 'reserve';
  const documentType = isReserve ? 'reserve' : invoice ? 'invoice' : 'order';
  const { placeReserve, isPlacingReserve } = useCreateReserve();
  const reserveIssue = isReserve
    ? reserveBlocker(invoice?.lineItems, { customerId, hasPromos: appliedPromos.length > 0 })
    : null;
  const discountBreakdown = getPromoBreakdown(appliedPromos, doc?.promotionDetails ?? []);

  const [payments, setPayments] = useState([]);
  const [chosenSalesPersonId, setSalesPersonId] = useState(null);
  const { salesPersons } = useSalesPersonOptions(activeStoreId);
  // Billing an order defaults to the consultant who booked it, when they are on this store's list; still changeable.
  const orderSalesPersonListed = orderSalesPersonId != null
    && salesPersons.some((p) => p.employee_id === orderSalesPersonId);
  const salesPersonId = chosenSalesPersonId ?? (orderSalesPersonListed ? orderSalesPersonId : null);
  const salesPersonName = salesPersons.find((p) => p.employee_id === salesPersonId)?.employee_name ?? null;
  const [panNumber, setPanNumber]     = useState(null);
  const [panDocument, setPanDocument] = useState(null);
  const [specialInstructions, setSpecialInstructions] = useState('');
  // Expected delivery (Order only). OrnaVerse fills each order line's
  // delivery_date itself when none is sent, so the date is only sent when the
  // consultant actually changes it. The default shown is the priced lines' own
  // delivery_date when SetSalesItems returns one, else OrnaVerse's observed
  // default (document date + ORDER_DEFAULT_DELIVERY_DAYS).
  const [deliveryDateOverride, setDeliveryDateOverride] = useState(null);
  const defaultDeliveryDate = useMemo(() => {
    const fromLines = order?.lineItems?.find((l) => l.delivery_date)?.delivery_date;
    if (fromLines) return String(fromLines).slice(0, 10);
    const d = new Date();
    d.setDate(d.getDate() + APP_CONFIG.ORDER_DEFAULT_DELIVERY_DAYS);
    return isoDay(d);
  }, [order]);
  const deliveryDate = deliveryDateOverride || defaultDeliveryDate;
  const changedDeliveryDate = deliveryDateOverride && deliveryDateOverride !== defaultDeliveryDate
    ? deliveryDateOverride
    : null;
  const [isBackConfirmOpen, setIsBackConfirmOpen] = useState(false);
  const [isPaymentConfirmOpen, setIsPaymentConfirmOpen] = useState(false);
  // OrnaVerse's "eligible for Gold Rate Lock" question, asked while an order is being saved (useCreateOrder).
  const [goldLockPrompt, setGoldLockPrompt] = useState(null);
  const askGoldLock = () => new Promise((resolve) => setGoldLockPrompt({ resolve }));
  const answerGoldLock = (lock) => {
    goldLockPrompt?.resolve(lock);
    setGoldLockPrompt(null);
  };

  const displayRows = useMemo(
    () => buildCartDisplayRows(items, { invoice, order }),
    [items, invoice, order]
  );

  const amountCollected = payments.reduce((sum, p) => sum + (p.amount ?? 0), 0);
  const isSubmitting = isPlacingInvoice || isPlacingOrder || isPlacingReserve;
  const payableTotal = doc?.amountDue ?? 0;
  const creditApplied = payments.find((p) => p.modeType === LOYALTY_MODE_TYPE)?.amount ?? 0;
  // Loyalty coins and applied balances (return/advance credits) are never taken on the terminal.
  const terminalAmount = payments
    .filter((p) => !p.nectorPromotion && !p.creditRef)
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const noTerminalPayment = terminalAmount <= 0;
  const [isConfirmed, setIsConfirmed] = useState(false);

  const backGuard = useCallback(() => {
    if (items.length > 0 && !isConfirmed) {
      setIsBackConfirmOpen(true);
      return false;
    }
    return true;
  }, [items.length, isConfirmed]);
  useBackGuard(backGuard);

  const handleConfirmLeave = () => {
    clearGuard();
    setIsBackConfirmOpen(false);
    goBack();
  };
  useRedirectOnCustomerChange(!isConfirmed);

  useEffect(() => {
    if (isEmpty && !isConfirmed) {
      router.replace('/cart');
    }
  }, [isEmpty, isConfirmed, router]);

  useEffect(() => {
    if (isEmpty) return;
    tracker.trackEcommerce(GA_ECOMMERCE_EVENTS.BEGIN_CHECKOUT, EVENTS.CHECKOUT_STARTED, {
      value:    total,
      currency: 'INR',
      items:    items.map((item) => ({
        item_id:           String(item.itemId),
        item_name:         item.itemName,
        item_sku:          item.sku,
        item_category:     item.attributes?.category ?? null,
        item_sub_category: item.attributes?.sub_category ?? null,
        item_brand:        item.attributes?.brand ?? null,
        item_collection:   item.attributes?.collection ?? null,
        item_karat:        item.attributes?.karat ?? null,
        item_metal:        item.attributes?.metal ?? null,
        item_color:        item.attributes?.metal_color ?? null,
        item_size:         item.sizeName ?? item.attributes?.size_name ?? null,
        item_weight:       item.attributes?.net_weight ?? item.attributes?.gross_weight ?? null,
        gemstone_type:     item.attributes?.gemstone_type ?? null,
        gemstone_color:    item.attributes?.gemstone_color ?? null,
        price:     item.unitPrice,
        quantity:  item.quantity,
      })),
    });
    const checkoutKey = `${items.map((i) => `${i.itemId}:${i.sizeId ?? ''}:${i.quantity}`).join(',')}|${total}`;
    tracker.trackWebEngage(WEBENGAGE_EVENTS.BEGIN_CHECKOUT, buildBeginCheckoutData({
      value:       total,
      items:       cartItemsToCheckoutItems(items),
      couponCodes: appliedPromos.map((p) => p.promoCode),
    }), { onceKey: checkoutKey });
    if (customerAddress) {
      tracker.trackWebEngage(WEBENGAGE_EVENTS.ADD_SHIPPING_INFO, buildShippingInfoData({
        value:       total,
        items:       cartItemsToCheckoutItems(items),
        couponCodes: appliedPromos.map((p) => p.promoCode),
      }), { onceKey: checkoutKey });
    }
  }, []);

  useEffect(() => {
    if (isConfirmed) return;
    const handleBeforeUnload = (e) => {
      if (items.length > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [items.length, isConfirmed]);
  const validation = hasDoc ? checkoutSchema.safeParse({
    customerId, salesPersonId,
    paymentModes: payments,
    totalAmount:  doc.amountDue,
    cartTotal:    doc.amountDue,
    panNumber,
    panDocument,
    allowPartialPayment: documentType !== 'invoice',
  }) : { success: true };

  const isValid = validation.success && hasDoc && !isPricing && !pricingError && !reserveIssue;
  const metalRateGuard = useMetalRateGuard();

  const handlePlaceOrderClick = () => {
    if (!isValid || isSubmitting) return;
    setIsPaymentConfirmOpen(true);
  };
  const handlePaymentConfirmed = async () => {
    dispatch(setCheckoutInProgress(true));

    if (isReserve) {
      try {
        const outcome = await placeReserve({ paymentModes: payments, salesPersonId, pricedLineItems: invoice.lineItems, panNumber });
        setIsConfirmed(true);
        if (!isEmpty) clearCartKeepCustomer();
        router.replace(`/reservations?created=${outcome.transactionId}`);
      } catch {
        // toast already shown by useCreateReserve
      } finally {
        dispatch(setCheckoutInProgress(false));
      }
      return;
    }

    try {
      const outcome = documentType === 'invoice'
        ? await placeInvoice({
            paymentModes: payments, salesPersonId, salesPersonName,
            pricedLineItems: invoice.lineItems, promotionDetails: invoice.promotionDetails,
            panNumber,
          })
        : await placeOrder({
            paymentModes: payments, salesPersonId, salesPersonName,
            pricedLineItems: order.lineItems, promotionDetails: order.promotionDetails,
            panNumber, specialInstructions,
            deliveryDate: changedDeliveryDate,
            confirmGoldLock: askGoldLock,
          });

      dispatch(setCheckoutInProgress(false));
      setIsConfirmed(true);
      if (!isEmpty) clearCartKeepCustomer();
      router.replace(`/order-success?transactionId=${outcome.transactionId}&documentType=${documentType}`);
    } catch (error) {
      dispatch(setCheckoutInProgress(false));
      const message = error?.serverMessage ?? error?.message ?? null;
      const params = new URLSearchParams({ reason: 'error' });
      if (message) params.set('message', message);
      if (mightHaveBeenSaved(error)) {
        params.set('verify', documentType);
        params.set('party', String(error.attempt.partyId));
        params.set('amount', String(error.attempt.netAmount));
      }
      router.push(`/order-failed?${params}`);
    }
  };

  const handlePaymentDeclined = () => {
    tracker.track(EVENTS.PAYMENT_DECLINED, {
      documentType,
      value: amountCollected,
    });
    tracker.trackWebEngage(WEBENGAGE_EVENTS.PAYMENT_FAILURE, buildPaymentFailureData({
      value:  amountCollected,
      items:  cartItemsToCheckoutItems(items),
    }));
    router.push('/order-failed?reason=declined');
  };

  if (isConfirmed) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />
      </div>
    );
  }

  // ── Checkout form ──────────────────────────────────────────────────────────
  return (
    <>
    <div className="flex flex-col gap-6 max-w-6xl mx-auto w-full p-4 md:p-6">
      <p className="text-sm text-muted-foreground -mb-2">Review your order and complete the payment</p>

      <div className='grid grid-cols-1 items-start gap-5 lg:grid-cols-2'>
        <div className="flex flex-col gap-5 w-full">
          <CheckoutCustomerSummary />
          <CheckoutPanCapture
            key={customerId}
            totalAmount={payableTotal}
            onPanResolved={setPanNumber}
            onPanDocumentResolved={setPanDocument}
          />
          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h2 className="text-sm font-bold text-foreground mb-2 flex items-center gap-1.5">
              <UserCog size={16} className="text-accent shrink-0" aria-hidden="true" />
              Jewelry Consultant <span className="text-destructive">*</span>
            </h2>
            <SalesPersonSelect
              companyId={activeStoreId}
              value={salesPersonId}
              onChange={setSalesPersonId}
            />
            {isBillingOrder && orderSalesPersonListed && salesPersonId === orderSalesPersonId && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                From order {fulfillmentOrderNo}. Change it if someone else is billing.
              </p>
            )}
          </section>
          <DiscountSection />
          {/* Instructions are for the making of an order; an invoice bills a finished piece, so none are taken. */}
          {!isPricing && documentType === 'order' && hasDoc && (
            <SpecialInstructionsSection
              value={specialInstructions}
              onChange={setSpecialInstructions}
              showDeliveryDate={documentType === 'order'}
              deliveryDate={deliveryDate}
              onDeliveryDateChange={setDeliveryDateOverride}
              isDeliveryDateDefault={!changedDeliveryDate}
              disabled={isSubmitting}
            />
          )}
        </div>
        <div className="flex flex-col gap-5 w-full lg:sticky lg:top-6 lg:self-start lg:max-h-[calc(100vh-12.5rem)] lg:overflow-y-auto">
          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h2 className="text-sm font-bold text-foreground mb-1 flex items-center gap-1.5">
              <Package size={16} className="text-accent shrink-0" aria-hidden="true" />
              Order Items <span className="text-muted-foreground font-normal text-xs">({displayRows.length} item{displayRows.length !== 1 ? 's' : ''})</span>
            </h2>
            {/* While a change re-prices, the last prices stay on screen, dimmed (useCheckoutPricing). */}
            <div aria-busy={isPricing} className={`transition-opacity duration-200 ${isPricing && hasDoc ? 'opacity-60' : ''}`}>
              {displayRows.map((row) => (
                <CartItemRow
                  key={row.key}
                  item={row.item}
                  displayQuantity={row.displayQuantity}
                  readOnly
                  onRemove={isBillingOrder ? undefined : removeItem}
                  onToggleMakeToOrder={fulfillmentOrderId || isSubmitting ? undefined : setMakeToOrder}
                  priced={row.priced}
                  showPriceBreakdown
                  showComponentDetails
                  showStockAcrossStores
                />
              ))}
            </div>
            <DeferredFreeGiftNote items={items} invoice={invoice} order={order} className="mt-3" />
          </section>

          {hasDoc && (
            <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
              <h2 className="text-sm font-bold text-foreground mb-1 flex items-center gap-1.5">
                <Receipt size={16} className="text-accent shrink-0" aria-hidden="true" />
                Order Summary
              </h2>
              <CartSummary
                totals={doc.totals}
                isPricing={isPricing}
                creditApplied={creditApplied}
                discountBreakdown={discountBreakdown}
              />
            </section>
          )}

          {isReserve && (
            <section className="flex items-start gap-3 rounded-xl border border-status-made-order/20 bg-status-made-order/10 p-4">
              <Bookmark size={18} className="mt-0.5 shrink-0 text-status-made-order" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-status-made-order">
                  Reserving{customerName ? ` for ${customerName}` : ''}
                </p>
                <p className={`text-xs ${reserveIssue ? 'text-status-error' : 'text-status-made-order/70'}`}>
                  {reserveIssue ?? 'Holds these pieces for the customer.'}
                </p>
              </div>
              <button type="button" onClick={() => setSaleMode('sale')} className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline">
                Sell instead
              </button>
            </section>
          )}

          {hasDoc && (
            <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm">
              <h2 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <CreditCard size={16} className="text-accent shrink-0" aria-hidden="true" />
                Payment
              </h2>
              <CheckoutPaymentSection
                key={`payment-${customerId}-${documentType}`}
                bare
                amountDue={payableTotal}
                allowPartial={documentType !== 'invoice'}
                lineItems={doc.lineItems ?? []}
                onChange={setPayments}
              />
            </section>
          )}

          {!isPricing && documentType === 'order' && hasDoc && (
            <p className="rounded-lg border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
              {items.some((i) => i.makeToOrder)
                ? 'Made to order on request — this will be booked as an order and billed when the new piece is ready.'
                : 'Not in stock at this store — this will be booked as an order and billed when the piece arrives.'}
            </p>
          )}

          {isPricing && (
            <p className="text-xs text-muted-foreground">
              Pricing items against today&apos;s rates…
            </p>
          )}
          {pricingError && (
            <p className="text-sm text-status-error">
              {pricingError.serverMessage ?? pricingError.message}
            </p>
          )}
        </div>
      </div>
      
      <CheckoutTrustStrip />
    </div>

    {/* sticky (not fixed) so this bar stays bounded to <main>'s own width —
        a fixed bar spans the full viewport and overlapped the sidebar. */}
    <div className="sticky bottom-0 z-20 border-t border-border bg-card p-4 shadow-lg md:px-6">
      <div className="max-w-6xl mx-auto w-full flex flex-col items-center gap-2">
        {metalRateGuard.message && (
          <p role="alert" className="text-sm font-medium text-destructive">{metalRateGuard.message}</p>
        )}
        <PlaceOrderButton
          isValid={isValid && !metalRateGuard.rateMissing}
          isPlacingOrder={isSubmitting}
          onPlaceOrder={handlePlaceOrderClick}
          amountDue={payableTotal}
          amountCollected={amountCollected}
          creditApplied={creditApplied}
          isPricing={isPricing}
          documentType={documentType}
        />
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck size={13} className="text-accent" aria-hidden="true" />
          Secure checkout · Your data is safe with us
        </p>
      </div>
    </div>

    <ConfirmDialog
      isOpen={isBackConfirmOpen}
      onOpenChange={setIsBackConfirmOpen}
      title="Leave checkout?"
      description="Your cart items will be kept, but any payment selections you've made here will be lost."
      confirmLabel="Leave"
      cancelLabel="Stay"
      confirmVariant="destructive"
      onConfirm={handleConfirmLeave}
    />

    <ConfirmDialog
      isOpen={isPaymentConfirmOpen}
      onOpenChange={setIsPaymentConfirmOpen}
      title={noTerminalPayment
        ? documentType === 'reserve' ? 'Reserve without advance?'
          : documentType === 'order' ? 'Place order without advance?'
          : 'Generate invoice?'
        : 'Confirm payment on terminal'}
      description={
        noTerminalPayment
          ? documentType === 'invoice'
            ? 'Nothing is being collected on the payment terminal — the bill is covered by the customer\'s balances. Confirming will generate the invoice.'
            : `No payment is being collected on the terminal. Confirming will ${documentType === 'reserve' ? 'reserve the stock' : 'place the order'} — cancelling will not save anything.`
          : documentType === 'reserve'
          ? `Has the advance of ${formatAmount(terminalAmount)} been completed on the payment terminal? Confirming will reserve the stock — declining will not save anything.`
          : documentType === 'order'
          ? `Has the advance of ${formatAmount(terminalAmount)} been completed on the payment terminal? Confirming will place the order — declining will not save anything.`
          : `Has the payment of ${formatAmount(terminalAmount)} been completed on the payment terminal? Confirming will generate the invoice — declining will not save anything.`
      }
      confirmLabel={noTerminalPayment
        ? documentType === 'reserve' ? 'Reserve' : documentType === 'order' ? 'Place Order' : 'Generate Invoice'
        : 'Yes, Payment Received'}
      cancelLabel={noTerminalPayment ? 'Cancel' : 'No, Declined'}
      confirmVariant="default"
      onConfirm={handlePaymentConfirmed}
      onCancel={noTerminalPayment ? undefined : handlePaymentDeclined}
    />

    {/* Same question, same answers as OrnaVerse's counter. Closing it any other way is ignored: the order is
        mid-save, so staff must pick one. */}
    <ConfirmDialog
      isOpen={!!goldLockPrompt}
      onOpenChange={() => {}}
      title="Gold Rate Lock"
      description="This Order is eligible for Gold Rate Lock. Do you want to proceed? Yes locks today's gold rate for this order, so it is billed at this rate when the piece is ready. No books it unlocked, billed at the gold rate on the billing day."
      confirmLabel="Yes, lock gold rate"
      cancelLabel="No"
      confirmVariant="default"
      showCloseButton={false}
      onConfirm={() => answerGoldLock(true)}
      onCancel={() => answerGoldLock(false)}
    />
    </>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={null}>
      <CheckoutScreen />
    </Suspense>
  );
}