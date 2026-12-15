'use client';

// Slide-in cart panel, opened from the header cart badge.
// Uses the shared BottomSheet primitive (bottom sheet on mobile,
// right side sheet on tablet).

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import BottomSheet from '@/components/shared/BottomSheet';
import CartItemRow from '@/components/features/cart/CartItemRow';
import DeferredFreeGiftNote from '@/components/features/cart/DeferredFreeGiftNote';
import CartEmptyState from '@/components/features/cart/CartEmptyState';
import CartSummary from '@/components/features/cart/CartSummary';
import CartCustomerTag from '@/components/features/cart/CartCustomerTag';
import DiscountSection from '@/components/features/checkout/DiscountSection';
import ProceedToCheckoutButton from '@/components/features/cart/ProceedToCheckoutButton';
import { useCart } from '@/hooks/cart/useCart';
import { useCheckoutPricing } from '@/hooks/checkout/useCheckoutPricing';
import { buildCartDisplayRows, combineGroupTotals, getPromoBreakdown } from '@/services/checkoutPricingService';

/**
 * @param {{
 *   isOpen: boolean,
 *   onClose: () => void,
 * }} props
 */
export default function CartDrawer({ isOpen, onClose }) {
  const router = useRouter();
  const {
    items,
    appliedPromos,
    customerName,
    customerMobile,
    isEmpty,
    removeItem,
    updateQuantity,
    setMakeToOrder,
    fulfillmentOrderId,
    detachCustomer,
  } = useCart();
  const { invoice, order, isLoading: isPricing, error: pricingError } = useCheckoutPricing();
  const displayRows = useMemo(
    () => buildCartDisplayRows(items, { invoice, order }),
    [items, invoice, order]
  );
  const pricedTotals = (invoice || order)
    ? combineGroupTotals(invoice?.totals ?? null, order?.totals ?? null)
    : null;
  const discountBreakdown = getPromoBreakdown(appliedPromos, [
    ...(invoice?.promotionDetails ?? []),
    ...(order?.promotionDetails ?? []),
  ]);

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Cart"
      footer={
        !isEmpty && (
          <div className="flex flex-col gap-3">
            <CartSummary
              totals={pricedTotals}
              isPricing={isPricing}
              collapsible
              discountBreakdown={discountBreakdown}
            />
            <ProceedToCheckoutButton onNavigate={onClose} />
          </div>
        )
      }
    >
      {isEmpty ? (
        <CartEmptyState onNavigate={onClose} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <CartCustomerTag
              customerName={customerName}
              customerMobile={customerMobile}
              onDetach={detachCustomer}
            />
            <DiscountSection
              compact
              onViewCart={() => {
                onClose();
                router.push('/cart');
              }}
            />
            {pricingError && (
              <p className="text-sm text-status-error">
                {pricingError.serverMessage ?? pricingError.message}
              </p>
            )}
          </div>

          <div className="flex flex-col">
            {displayRows.map((row) => (
              <CartItemRow
                key={row.key}
                item={row.item}
                displayQuantity={row.displayQuantity}
                // Billing an order: its pieces are fixed (remove the customer to start a different sale).
                readOnly={!!fulfillmentOrderId}
                onUpdateQuantity={updateQuantity}
                onRemove={fulfillmentOrderId ? undefined : removeItem}
                onToggleMakeToOrder={fulfillmentOrderId ? undefined : setMakeToOrder}
                priced={row.priced}
              />
            ))}
            <DeferredFreeGiftNote items={items} invoice={invoice} order={order} className="mt-2" />
          </div>
        </div>
      )}
    </BottomSheet>
  );
}