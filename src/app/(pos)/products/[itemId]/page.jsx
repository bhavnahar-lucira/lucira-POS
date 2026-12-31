'use client';

import { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams } from 'next/navigation';
import { useSelector } from 'react-redux';
import { toast }     from 'sonner';
import { useReducedMotion } from 'motion/react';

import { useProductDetail }     from '@/hooks/products/useProductDetail';
import { useStockByStores }     from '@/hooks/products/useStockByStores';
import { useStorePieces }       from '@/hooks/products/useStorePieces';
import StorePiecePicker         from '@/components/features/products/StorePiecePicker';
import { useDesignVariants }    from '@/hooks/products/useDesignVariants';
import { useShopifyProductImages } from '@/hooks/products/useShopifyProductImages';
import { useVariantPricing }    from '@/hooks/products/useVariantPricing';
import { useMasterPricing }     from '@/hooks/products/useMasterPricing';
import { useClaimableStock }    from '@/hooks/products/useClaimableStock';

import ProductImageGallery   from '@/components/features/products/ProductImageGallery';
import ProductSpecifications from '@/components/features/products/ProductSpecifications';
import ProductBreadcrumb     from '@/components/features/products/ProductBreadcrumb';
import ProductDetailSkeleton from '@/components/features/products/ProductDetailSkeleton';
import CrossStoreStockPanel  from '@/components/features/products/CrossStoreStockPanel';
import ProductTrustBadge     from '@/components/features/products/ProductTrustBadge';
import ProductStorySection   from '@/components/features/products/ProductStorySection';
import CustomizeSheet        from '@/components/features/products/CustomizeSheet';
import PriceBreakdown        from '@/components/features/products/PriceBreakdown';
import ProductOffersCard     from '@/components/features/products/ProductOffersCard';
import { useProductOffers }  from '@/hooks/products/useProductOffers';
import TodaysRateStrip       from '@/components/features/products/TodaysRateStrip';
import ProductStickyActionBar from '@/components/features/products/ProductStickyActionBar';
import ProductTrustSection   from '@/components/features/products/ProductTrustSection';
import ProductReviewsList    from '@/components/features/products/ProductReviewsList';
import ProductReviewSummaryLink from '@/components/features/products/ProductReviewSummaryLink';
import RecentlyViewedCarousel from '@/components/features/products/RecentlyViewedCarousel';
import SimilarProductsCarousel from '@/components/features/products/SimilarProductsCarousel';
import CompleteTheLookCarousel from '@/components/features/products/CompleteTheLookCarousel';
import WishlistButton         from '@/components/features/products/WishlistButton';
import ReservedForNote        from '@/components/features/reserves/ReservedForNote';
import { useRecordProductView } from '@/hooks/products/useRecentlyViewed';
import { deriveKaratCode } from '@/lib/karat';
import { resolveImageSrc } from '@/lib/resolveImageSrc';
import { resolveActiveProductImage } from '@/lib/productImages';

import TOAST      from '@/constants/toastMessages';
import tracker from '@/lib/analytics/tracker';
import EVENTS, { GA_ECOMMERCE_EVENTS, WEBENGAGE_EVENTS } from '@/lib/analytics/events';
import { buildProductViewData, resolveShopifyIds } from '@/lib/analytics/webengageEvents';
import { buildProductAttributes } from '@/lib/analytics/productAttributes';
import { formatPrice } from '@/lib/priceUtils';
import { Settings2, CheckCircle2, Copy, Check, Info } from 'lucide-react';

const selectActiveStoreId   = (s) => s.store.activeStoreId;
const selectActiveStoreName = (s) => s.store.activeStoreName;

// ── Not found ─────────────────────────────────────────────────────────────────

function ProductNotFound() {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-20 px-6 text-center">
      <p className="text-lg font-semibold text-foreground">Product not found</p>
      <p className="text-sm text-muted-foreground">
        This product may have been removed or the link is invalid.
      </p>
    </div>
  );
}

// ── ProductDetailScreen ───────────────────────────────────────────────────────

function ProductDetailScreen() {
  const { itemId } = useParams();
  const activeStoreId   = useSelector(selectActiveStoreId);
  const activeStoreName = useSelector(selectActiveStoreName);

  // ── Server state ──────────────────────────────────────────────────────────
  const {
    data:      product,
    isLoading: detailLoading,
    isError:   detailError,
  } = useProductDetail(itemId);
  
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const reduceMotion = useReducedMotion();
  const {
    data: storeStocks = [],
    isLoading: storeStocksLoading,
    isError: storeStocksError,
    refetch: refetchStoreStocks,
  } = useStockByStores(selectedVariant?.item_id ?? product?.item_id);
  const currentStoreStock = useMemo(
    () => storeStocks.find((s) => s.company_id === activeStoreId) ?? null,
    [storeStocks, activeStoreId]
  );
  const summaryStock = currentStoreStock?.pieces > 0 ? currentStoreStock.pieces : 0;
  const { claimablePieces, isLoading: claimableLoading } = useClaimableStock(
    selectedVariant?.item_id ?? product?.item_id,
    activeStoreId,
  );
  // Checkout sells only unreserved stock-journal pieces, so that count — not the stock summary, which also
  // counts reserved pieces and can lag — decides what this page promises.
  const availableStock = claimablePieces ?? summaryStock;

  // The pieces at this store: when there is more than one (single pieces, not bulk rows like gold coins) and at
  // least one is free, staff pick the exact piece to bill — allocated ones are shown but can't be chosen.
  const { pieces: storePieces } = useStorePieces(selectedVariant?.item_id ?? product?.item_id, activeStoreId);
  const freePieces = storePieces.filter((p) => !p.is_allocated);
  const showPiecePicker = storePieces.length > 1 && freePieces.length > 0
    && storePieces.every((p) => !(p.pieces > 1));
  const [chosenPieceId, setChosenPieceId] = useState(null);
  const selectedPieceId = showPiecePicker
    ? (freePieces.some((p) => p.stock_journal_id === chosenPieceId) ? chosenPieceId : freePieces[0].stock_journal_id)
    : null;
  const hasUnclaimableStock = claimablePieces != null && claimablePieces < summaryStock;
  const unclaimablePieces = hasUnclaimableStock ? summaryStock - claimablePieces : 0;

  // ── Variants ──────────────────────────────────────────────────────────────
  const {
    variants,
    externalProductId,
    metalColors,
    storesByItemId,
    karats,
    sizes,
    findVariant,
    hasVariants,
    isLoading: variantsLoading,
  } = useDesignVariants(product?.style_id ?? null, activeStoreId);

  const {
    images: shopifyImages, videos: shopifyVideos,
    description: shopifyDescription, isLoading: shopifyImagesLoading,
    handle: shopifyHandle, variants: shopifyVariants,
  } = useShopifyProductImages(externalProductId);
  
  const imagesLoading = variantsLoading || shopifyImagesLoading;

  useEffect(() => {
    if (detailError) toast.error(TOAST.GENERIC.SOMETHING_WRONG);
  }, [detailError]);
  
  const baseStockStatus = storeStocksLoading || claimableLoading
    ? null
    : storeStocksError && claimablePieces == null
      ? 'error'
      : availableStock > 0 ? 'in_stock' : 'out_stock';
      
  const activeItem = selectedVariant ?? product;
  
  const activePrimaryImage = useMemo(
    () => resolveActiveProductImage(shopifyImages, activeItem?.metal_color_name ?? null, activeItem, resolveImageSrc),
    [shopifyImages, activeItem]
  );
  
  const isSelectedVariantMTO = !!selectedVariant &&
    (selectedVariant._isMTO || selectedVariant.pieces === 0);
    
  // A selected variant's stock is checked by its own item_id above; only a combination with no item at all is MTO outright.
  const stockStatus = selectedVariant?._isMTO ? 'out_stock' : baseStockStatus;
  const otherStoreStocks = useMemo(
    () => storeStocks.filter((s) => s.company_id !== activeStoreId && s.pieces > 0),
    [storeStocks, activeStoreId]
  );
  const displayStockStatus = stockStatus === 'out_stock' && !selectedVariant?._isMTO && otherStoreStocks.length > 0
    ? 'other_store'
    : stockStatus;
    
  const na = (v) => (v && v !== 'NA' ? v : null);
  const activeKarat = na(activeItem?.karat_name);
  const activeColor = na(activeItem?.metal_color_name);
  const activeSize  = na(activeItem?.item_size_name);
  const activeDetailsLine =
    [activeKarat, activeColor].filter(Boolean).join(' · ') +
    (activeSize ? ` · Size ${activeSize}` : '');
  const activeCode = activeItem?.item_code ?? null;
  const [skuCopied, setSkuCopied] = useState(false);
  const skuCopyTimeoutRef = useRef(null);
  useEffect(() => () => clearTimeout(skuCopyTimeoutRef.current), []);

  const handleCopySku = useCallback(async (sku) => {
    if (!sku) return;
    try {
      await navigator.clipboard.writeText(sku);
      toast.success(TOAST.CATALOG.ITEM_CODE_COPIED(sku));
      setSkuCopied(true);
      clearTimeout(skuCopyTimeoutRef.current);
      skuCopyTimeoutRef.current = setTimeout(() => setSkuCopied(false), 1500);
    } catch {
      toast.error(TOAST.CATALOG.COPY_FAILED);
    }
  }, []);
  
  const {
    data:      livePricing,
    isLoading: pricingLoading,
    isError:   pricingError,
    refetch:   refetchPricing,
  } = useVariantPricing(activeItem ?? null, { pieceId: selectedPieceId });

  // Today's automatic offers on this piece, worked out locally; "Show in breakdown" prices the breakdown with them.
  const productOffers = useProductOffers((livePricing?.sub_total ?? 0) > 0 ? livePricing : null, {
    itemGroupId: activeItem?.item_group_id ?? product?.item_group_id,
  });
  const [offersInBreakdown, setOffersInBreakdown] = useState(false);
  const breakdownPriced = offersInBreakdown && productOffers.withOffers ? productOffers.withOffers : livePricing;

  const numericUnitPrice = (livePricing?.sub_total ?? 0) > 0
    ? livePricing.sub_total
    : null;

  const price = numericUnitPrice != null
    ? formatPrice(livePricing.net_amount)
    : null;
    
  const activeSku = livePricing?.sku && livePricing.sku.trim() ? livePricing.sku : null;
  // The physical piece this page is pricing (the picked one, else the one the price came from, else the only
  // free piece) — its HUID and certificate, as OrnaVerse POS shows in its product header.
  const shownPiece = useMemo(() => {
    const byId = (id) => (id != null ? storePieces.find((pc) => pc.stock_journal_id === id) : null);
    return byId(selectedPieceId)
      ?? byId(livePricing?.stock_journal_id)
      ?? (activeSku ? storePieces.find((pc) => pc.sku === activeSku) : null)
      ?? (freePieces.length === 1 ? freePieces[0] : null);
  }, [storePieces, freePieces, selectedPieceId, livePricing, activeSku]);
  const pieceText = (v) => (v != null && String(v).trim() && String(v).trim() !== 'NA' ? String(v).trim() : null);
  const shownHuid = pieceText(shownPiece?.huid);
  const shownCert = pieceText(shownPiece?.certificate_no);
  const shopifyIds = useMemo(() => resolveShopifyIds({
    externalProductId,
    handle:   shopifyHandle,
    variants: shopifyVariants,
    itemCode: activeItem?.item_code ?? product?.item_code,
  }), [externalProductId, shopifyHandle, shopifyVariants, activeItem?.item_code, product?.item_code]);

  const trackedItemIdRef = useRef(null);
  useEffect(() => {
    if (!product || numericUnitPrice == null) return;
    if (externalProductId && shopifyImagesLoading) return;
    if (trackedItemIdRef.current === product.item_id) return;
    trackedItemIdRef.current = product.item_id;

    tracker.trackEcommerce(GA_ECOMMERCE_EVENTS.VIEW_ITEM, EVENTS.PRODUCT_VIEWED, {
      currency: 'INR',
      value:    numericUnitPrice,
      items: [{
        item_id:   String(product.item_id),
        item_name: product.item_name ?? 'Unknown Product',
        item_sku:  product.item_code ?? '',
        price:     numericUnitPrice,
      }],
    });

    tracker.trackWebEngage(WEBENGAGE_EVENTS.PRODUCT_VIEW, buildProductViewData(
      {
        ...buildProductAttributes({
          product,
          activeItem,
          pricedItem: livePricing,
          image: activePrimaryImage?.src ?? null,
        }),
        ...shopifyIds,
      },
      livePricing?.net_amount ?? numericUnitPrice,
    ));
  }, [product, numericUnitPrice, activeItem, livePricing, activePrimaryImage, shopifyIds, externalProductId, shopifyImagesLoading]);
  
  const madeToOrderQty = Math.max(0, quantity - availableStock);
  const { data: masterPricing } = useMasterPricing(activeItem ?? null, madeToOrderQty > 0 && !claimableLoading);
  const masterUnitPrice        = (masterPricing?.sub_total ?? 0) > 0 ? masterPricing.sub_total : null;
  const masterDisplayUnitPrice = (masterPricing?.sub_total ?? 0) > 0 ? masterPricing.net_amount : null;

  const hasCustomization = !!product?.style_id;
  useRecordProductView(product, stockStatus);
  const wishlistProduct = useMemo(() => {
    if (!activeItem?.item_id) return null;
    return {
      item_id:    activeItem.item_id,
      item_code:  activeItem.item_code  ?? product.item_code  ?? null,
      item_name:  activeItem.item_name  ?? product.item_name  ?? null,
      image:      activeItem.image      ?? product.image      ?? null,
      image_url:  activeItem.image_url  ?? product.image_url  ?? null,
      image_1:    activeItem.image_1    ?? product.image_1    ?? null,
      metal_id:   activeItem.metal_id   ?? product.metal_id   ?? null,
      karat_code: deriveKaratCode(activeItem.karat_name ?? product.karat_name),
      metal_color_code: activeItem.metal_color_code ?? product.metal_color_code ?? null,
      metal_color_name: activeItem.metal_color_name ?? product.metal_color_name ?? null,
      has_stock:  stockStatus === 'in_stock' ? true : stockStatus === 'out_stock' ? false : null,
      net_weight: activeItem.net_weight ?? product.net_weight ?? null,
      weight:     activeItem.weight     ?? product.weight     ?? null,
      style_id:   product.style_id ?? null,
      item_size_id:   selectedVariant?.item_size_id   ?? null,
      item_size_name: selectedVariant?.item_size_name ?? null,
    };
  }, [activeItem, product, selectedVariant, stockStatus]);

  // ── Callbacks ─────────────────────────────────────────────────────────────
  const handleCustomizeConfirm = useCallback((variant) => {
    if (variant) setSelectedVariant(variant);
  }, []);

  // ── Loading / error ───────────────────────────────────────────────────────
  if (detailLoading) return <ProductDetailSkeleton />;
  if (detailError || !product) return <ProductNotFound />;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col min-h-full">

      <div className="flex flex-col gap-8 pb-6 px-4 pt-4 md:gap-10 md:px-6 md:pt-5">

        <ProductBreadcrumb product={product} />

        <div className="flex flex-col xl:flex-row gap-6 md:gap-8">

          <div className="w-full xl:w-[45%] shrink-0">
            <ProductImageGallery product={activeItem} shopifyImages={shopifyImages} shopifyVideos={shopifyVideos} activeColorName={activeItem?.metal_color_name ?? null} isLoading={imagesLoading} stockStatus={displayStockStatus} />
          </div>

          <div className="flex flex-col gap-4 flex-1 min-w-0">

            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-4 min-w-0">
                {product.item_code && (
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      {product.item_code}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopySku(product.item_code)}
                      aria-label={`Copy item code ${product.item_code}`}
                      title="Copy item code"
                      className="flex items-center justify-center w-5 h-5 shrink-0 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    >
                      {skuCopied
                        ? <Check size={12} className="text-status-in-stock" aria-hidden="true" />
                        : <Copy size={12} aria-hidden="true" />}
                    </button>
                  </div>
                )}

                <h1 className="font-heading text-xl text-foreground leading-snug md:text-3xl">
                  {product.item_name ?? 'Product'}
                </h1>
                
                <ProductReviewSummaryLink shopifyProductId={externalProductId} />
              </div>

              {wishlistProduct && (
                <WishlistButton
                  product={wishlistProduct}
                  reduceMotion={reduceMotion}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-card shadow-sm transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              )}
            </div>
            
            <div>
              <div className="flex items-baseline gap-2">
                {pricingLoading ? (
                  <p className="text-sm font-medium text-muted-foreground">Calculating live price…</p>
                ) : price ? (
                  <p className="font-heading text-3xl text-primary">{price}</p>
                ) : pricingError ? (
                  <p className="flex items-center gap-2 text-sm font-medium text-status-made-order">
                    Could not calculate live price
                    <button
                      type="button"
                      onClick={() => refetchPricing()}
                      className="font-semibold underline underline-offset-2 hover:text-status-made-order/80"
                    >
                      Retry
                    </button>
                  </p>
                ) : (
                  <p className="text-sm font-medium text-status-made-order">
                    Price not available for this option — needs costing before it can be sold
                  </p>
                )}
              </div>
            </div>

            {stockStatus === 'in_stock' && activeStoreName && (
              <div className="flex items-center gap-2.5 rounded-xl bg-status-in-stock/10 border border-status-in-stock/20 px-4 py-3">
                <CheckCircle2 size={18} className="shrink-0 text-status-in-stock" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium text-status-in-stock">
                    In stock at {activeStoreName}
                  </p>
                  <p className="text-xs text-status-in-stock/70">
                    Ready to bill · take home today
                  </p>
                </div>
              </div>
            )}
            
            <ReservedForNote itemId={activeItem?.item_id} itemCode={activeItem?.item_code} />

            {showPiecePicker && (
              <StorePiecePicker
                pieces={storePieces}
                selectedId={selectedPieceId}
                onSelect={setChosenPieceId}
                storeName={activeStoreName}
              />
            )}

            {hasUnclaimableStock && (
              <div className="flex items-center gap-2.5 rounded-xl bg-status-made-order/10 border border-status-made-order/20 px-4 py-3">
                <Info size={18} className="shrink-0 text-status-made-order" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium text-status-made-order">
                    {claimablePieces === 0
                      ? `Not actually billable today`
                      : `${unclaimablePieces} of ${summaryStock} shown here ${unclaimablePieces === 1 ? "isn't" : "aren't"} billable today`}
                  </p>
                  <p className="text-xs text-status-made-order/70">
                    {claimablePieces === 0
                      ? `This piece can't be billed today — it is on hold (allocated) in OrnaVerse, or not yet tagged for sale. It will book as Made to Order until that clears.`
                      : `Only ${claimablePieces} of ${summaryStock} can actually be billed today — the rest will book as Made to Order.`}
                  </p>
                </div>
              </div>
            )}
            
            {(activeDetailsLine || activeCode) && (
              <div className="rounded-xl bg-secondary/40 px-4 py-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  {activeDetailsLine && (
                    <p className="font-medium text-foreground">{activeDetailsLine}</p>
                  )}
                  {displayStockStatus && (
                    <span
                      className={`flex shrink-0 items-center gap-1.5 text-xs font-semibold ${
                        displayStockStatus === 'error' || displayStockStatus === 'other_store' ? 'text-status-made-order'
                        : displayStockStatus === 'out_stock' ? 'text-status-error'
                        : 'text-status-in-stock'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          displayStockStatus === 'error' || displayStockStatus === 'other_store' ? 'bg-status-made-order'
                          : displayStockStatus === 'out_stock' ? 'bg-status-error'
                          : 'bg-status-in-stock'
                        }`}
                        aria-hidden="true"
                      />
                      {displayStockStatus === 'error' ? 'Stock Unknown'
                        : displayStockStatus === 'other_store' ? 'Other Store'
                        : displayStockStatus === 'out_stock' ? 'Made to Order'
                        : 'In Stock'}
                    </span>
                  )}
                </div>
                {activeCode && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Item Code: {activeCode}
                    {activeSku && <> · SKU: {activeSku}</>}
                    {shownHuid && <> · HUID: {shownHuid}</>}
                    {shownCert && <> · Cert: {shownCert}</>}
                  </p>
                )}
              </div>
            )}

            {hasCustomization && (
              <button
                type="button"
                onClick={() => setCustomizeOpen(true)}
                className="
                  flex items-center justify-between w-full
                  px-4 py-3 rounded-xl min-h-[48px]
                  border border-accent/40 bg-accent/5
                  hover:border-accent hover:bg-accent/10 active:bg-accent/15
                  transition-colors
                "
              >
                <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Settings2 size={16} className="text-accent shrink-0" />
                  {selectedVariant ? 'Change Customization' : 'Customize this piece'}
                </span>
                <span className="text-xs text-muted-foreground">
                  {selectedVariant
                    ? `${selectedVariant.karat_name} · ${selectedVariant.metal_color_name}`
                    : 'Metal · Size'
                  }
                </span>
              </button>
            )}

            {displayStockStatus === 'other_store' && (
              <p className="text-sm text-status-made-order">
                Not at {activeStoreName ?? 'this store'} — available at {otherStoreStocks[0].companyname}
                {otherStoreStocks.length > 1 && ` and ${otherStoreStocks.length - 1} more`} (see Stock Across Stores). Request a transfer, or book it here as Made to Order.
              </p>
            )}
            {displayStockStatus === 'out_stock' && (
              <p className="text-sm text-primary">
                This item is currently out of stock — can be ordered as Made to Order.
              </p>
            )}
            
            {stockStatus === 'error' && (
              <p className="flex items-center gap-2 text-sm font-medium text-status-made-order">
                Couldn&apos;t check stock for this item
                <button
                  type="button"
                  onClick={() => refetchStoreStocks()}
                  className="font-semibold underline underline-offset-2 hover:text-status-made-order/80"
                >
                  Retry
                </button>
              </p>
            )}
            
            {!isSelectedVariantMTO && (
              <CrossStoreStockPanel
                storeStocks={storeStocks}
                isLoading={storeStocksLoading}
                isError={storeStocksError}
                onRetry={refetchStoreStocks}
                itemId={activeItem?.item_id}
                currentStoreSellable={claimablePieces}
                reference={numericUnitPrice != null ? livePricing : null}
                referenceLabel={activeStoreName ? `This product · ${activeStoreName}` : 'This product'}
              />
            )}
            
            <TodaysRateStrip />
            
            {numericUnitPrice != null && (
              <ProductOffersCard
                priced={livePricing}
                offers={productOffers.offers}
                withOffers={productOffers.withOffers}
                saving={productOffers.saving}
                isLoading={productOffers.isLoading}
                isError={productOffers.isError}
                onRetry={productOffers.refetch}
                showInBreakdown={offersInBreakdown && Boolean(productOffers.withOffers)}
                onToggleBreakdown={() => setOffersInBreakdown((v) => !v)}
              />
            )}

            {numericUnitPrice != null && <PriceBreakdown priced={breakdownPriced} showComponents />}

            <CompleteTheLookCarousel compact product={product} itemCode={activeItem?.item_code ?? product.item_code} activeStoreId={activeStoreId} />

          </div>
        </div>

        <ProductTrustBadge />

        <ProductStorySection body={shopifyDescription} isLoading={imagesLoading} product={product} />

        <ProductSpecifications product={activeItem} pricedItem={livePricing} />
        
        <ProductReviewsList shopifyProductId={externalProductId} />
        
        <SimilarProductsCarousel product={product} activeStoreId={activeStoreId} />

        <ProductTrustSection /> 
        
        <RecentlyViewedCarousel excludeItemId={product.item_id} />

      </div>

      <ProductStickyActionBar
        unitPrice={numericUnitPrice}
        displayUnitPrice={numericUnitPrice != null ? livePricing.net_amount : null}
        quantity={quantity}
        onQuantityChange={setQuantity}
        availableStock={availableStock}
        madeToOrderQty={madeToOrderQty}
        masterUnitPrice={masterUnitPrice}
        masterDisplayUnitPrice={masterDisplayUnitPrice}
        product={activeItem}
        selectedSizeId={selectedVariant?.item_size_id ?? null}
        selectedSizeName={selectedVariant?.item_size_name ?? null}
        stockStatus={stockStatus}
        primaryImage={activePrimaryImage}
        pricedItem={livePricing}
        shopifyIds={shopifyIds}
        preferredPieceId={selectedPieceId}
      />

      <CustomizeSheet
        isOpen={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        product={product}
        selectedVariant={selectedVariant}
        variants={variants}
        metalColors={metalColors}
        karats={karats}
        sizes={sizes}
        storesByItemId={storesByItemId}
        findVariant={findVariant}
        onConfirm={handleCustomizeConfirm}
        isLoading={variantsLoading}
        activeStoreId={activeStoreId}
        activeStoreName={activeStoreName}
      />

    </div>
  );
}

// ── Page export ───────────────────────────────────────────────────────────────

export default function ProductDetailPage() {
  return (
    <Suspense fallback={<ProductDetailSkeleton />}>
      <ProductDetailScreen />
    </Suspense>
  );
}