'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useDispatch, useSelector } from 'react-redux';
import { toast } from 'sonner';
import { Bookmark, ShoppingCart } from 'lucide-react';
import { useCustomerSession } from '@/hooks/customer/useCustomerSession';
import { Button } from '@/components/ui/button';
import { addItem, selectFulfillmentOrderNo } from '@/store/slices/cartSlice';
import { orderBillingAddBlockedMessage } from '@/lib/checkout/orderBillingLock';
import { openCart } from '@/store/slices/uiSlice';
import { resolveImageSrc } from '@/lib/resolveImageSrc';
import { cn } from '@/lib/utils';
import TOAST from '@/constants/toastMessages';
import tracker from '@/lib/analytics/tracker';
import EVENTS, { GA_ECOMMERCE_EVENTS, WEBENGAGE_EVENTS } from '@/lib/analytics/events';
import { buildCartItemData } from '@/lib/analytics/webengageEvents';
import { buildProductAttributes } from '@/lib/analytics/productAttributes';

/**
 * @param {{
 *   product:          object,
 *   quantity:         number,
 *   unitPrice:        number | null,
 *   selectedSizeId:   number | null,
 *   selectedSizeName: string | null,
 *   primaryImage:     { src: string, alt: string|null } | null,
 *   stockStatus?:     'in_stock' | 'out_stock' | 'error' | null,
 *   pricedItem?:      object|null, — live-priced SetSalesItems row: the
 *     real price breakup, per-piece sku, and component weights, none of
 *     which live on `product`.
 *   disabled?:        boolean,
 * }} props
 */
export default function AddToCartButton({
  product,
  quantity,
  unitPrice = null,
  selectedSizeId,
  selectedSizeName,
  primaryImage = null,
  stockStatus = null,
  pricedItem = null,
  shopifyIds = null,
  preferredPieceId = null,
  disabled = false,
  className,
  mode = 'cart',
}) {
  const dispatch = useDispatch();
  const router = useRouter();
  const { customerId } = useCustomerSession();
  const fulfillmentOrderNo = useSelector(selectFulfillmentOrderNo);
  const isReserve = mode === 'reserve';
  const isDisabled = !product || disabled || unitPrice == null;
  const isAddingRef = useRef(false);
  const resolvedImage =
    primaryImage?.src ??
    resolveImageSrc(product?.image_url ?? product?.image) ??
    null;    
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const productUrl = product?.item_id != null ? `${origin}/products/${product.item_id}` : null;
  const hasStockBool = stockStatus === 'in_stock' ? true : stockStatus === 'out_stock' ? false : null;
  const fullAttributes = {
    ...buildProductAttributes({
      product,
      pricedItem: pricedItem,
      image: resolvedImage,
      productUrl,
      selectedSizeId,
      selectedSizeName,
      hasStock: hasStockBool,
    }),
    ...shopifyIds,
  };

  const handleAddToCart = () => {
    if (isDisabled || isAddingRef.current) return;
    if (fulfillmentOrderNo) {
      toast.error(orderBillingAddBlockedMessage(fulfillmentOrderNo));
      return;
    }
    if (isReserve && !customerId) {
      toast.error('Attach the customer first — the piece is reserved against them.');
      return;
    }
    isAddingRef.current = true;
    setTimeout(() => { isAddingRef.current = false; }, 700);

    dispatch(addItem({
      itemId:     product.item_id,
      itemCode:   product.item_code        ?? '',
      itemName:   product.item_name        ?? 'Unknown Product',
      sku:        product.item_code        ?? '',
      quantity,
      unitPrice,
      totalPrice: unitPrice * quantity,
      sizeId:     selectedSizeId           ?? product.item_size_id   ?? null,
      sizeName:   selectedSizeName         ?? product.item_size_name ?? null,
      image:      resolvedImage,
      hasStock:   hasStockBool,
      styleId:    product.style_id         ?? null,
      productUrl,
      attributes: fullAttributes,
      // The exact piece picked on the product page — checkout bills it first (claimStockPieces).
      ...(preferredPieceId != null && { preferredPieceIds: [preferredPieceId] }),
    }));
    tracker.trackEcommerce(GA_ECOMMERCE_EVENTS.ADD_TO_CART, EVENTS.CART_ITEM_ADDED, {
      currency: 'INR',
      value:    unitPrice * quantity,
      items: [{
        item_id:       String(product.item_id),
        item_name:     product.item_name ?? 'Unknown Product',
        item_sku:      product.item_code ?? '',
        item_category: product.type_name ?? product.item_group_name ?? undefined,
        item_brand:    product.brand_name ?? undefined,
        item_variant:  [product.karat_name, product.metal_color_name].filter(Boolean).join(' ') || undefined,
        price:         unitPrice,
        quantity,
      }],
    });
    tracker.trackWebEngage(
      WEBENGAGE_EVENTS.ADD_TO_CART,
      buildCartItemData(fullAttributes, { price: unitPrice, quantity }),
    );

    if (isReserve) {
      router.push('/checkout?mode=reserve');
      return;
    }
    toast.success(TOAST.CART.ITEM_ADDED(product.item_name ?? 'Item'));
    dispatch(openCart());
  };

  return (
    isReserve ? (
      <Button
        type="button"
        variant="outline"
        onClick={handleAddToCart}
        disabled={isDisabled}
        aria-label="Reserve for customer"
        className={cn('min-h-10 px-4 text-sm font-semibold sm:min-h-12 sm:px-5 sm:text-base', className)}
      >
        <Bookmark size={18} aria-hidden="true" className="shrink-0" />
        Reserve
      </Button>
    ) : (
    <Button
      type="button"
      variant="premium"
      onClick={handleAddToCart}
      disabled={isDisabled}
      aria-label="Add to Cart"
      className={cn('flex-1 min-h-10 px-4 text-sm font-semibold sm:min-h-12 sm:px-6 sm:text-base', className)}
    >
      <ShoppingCart size={20} aria-hidden="true" className="shrink-0" />
      <span className="sm:hidden">Add</span>
      <span className="hidden sm:inline">Add to Cart</span>
    </Button>
    )
  );
}