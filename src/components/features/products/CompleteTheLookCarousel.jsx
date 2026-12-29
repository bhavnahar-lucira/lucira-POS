'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Swiper, SwiperSlide } from 'swiper/react';
import { FreeMode, Navigation, Mousewheel } from 'swiper/modules';
import 'swiper/css';
import 'swiper/css/free-mode';
import ProductCard from '@/components/features/catalog/ProductCard';
import { useLiveCatalogPrices } from '@/hooks/catalog/useLiveCatalogPrices';
import { useCrossStoreStockCodes } from '@/hooks/catalog/useCrossStoreStockCodes';
import { getCompleteTheLook } from '@/services/completeTheLookService';
import { Skeleton } from '@/components/ui/skeleton';
import APP_CONFIG from '@/constants/appConfig';

// Own arrow classes: Swiper finds its arrows by selector, and "Similar Products" on the same page uses the defaults.
const PREV = 'ctl-swiper-prev';
const NEXT = 'ctl-swiper-next';

function NavButton({ direction }) {
  const isPrev = direction === 'prev';
  return (
    <button
      type="button"
      aria-label={isPrev ? 'Previous' : 'Next'}
      className={[
        isPrev ? PREV : NEXT,
        'flex h-9 w-9 items-center justify-center rounded-full border border-border',
        'bg-card text-foreground shadow-sm hover:bg-muted disabled:opacity-0 [&.swiper-button-disabled]:opacity-0',
      ].join(' ')}
    >
      {isPrev ? <ChevronLeft size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
    </button>
  );
}

/**
 * Pieces from other categories that go with this product — the website's "Complete the look" picks, or the rest of
 * its OrnaVerse collection when the website has none. Every pick is shown, marked in stock / not in stock.
 * @param {{ product: object|null, itemCode?: string|null, activeStoreId: number|null, compact?: boolean }} props
 *   compact — sits in the product page's right-hand column: cards sized to that column, not the window
 */
export default function CompleteTheLookCarousel({ product, itemCode = null, activeStoreId, compact = false }) {
  const code = itemCode ?? product?.item_code ?? null;
  const { data, isLoading } = useQuery({
    queryKey: ['complete-the-look', code, product?.item_id, activeStoreId],
    queryFn: ({ signal }) => getCompleteTheLook({ ...product, item_code: code }, activeStoreId, signal),
    enabled: !!product?.item_id && !!code && !!activeStoreId,
    staleTime: APP_CONFIG.STALE_TIME.CATALOG,
  });
  const items = data?.items ?? [];
  const { priceById, settledIds } = useLiveCatalogPrices(items);
  const { stockByItemId, isLoading: stockLoading } = useCrossStoreStockCodes(items.map((i) => i.item_id));

  if (!isLoading && items.length === 0) return null;

  const subtitle = data?.source === 'collection' && data.collectionName
    ? `More from the ${data.collectionName} collection`
    : 'Goes well with this piece';

  return (
    <section className={`relative flex flex-col ${compact ? 'gap-3' : 'gap-4'}`}>
      <div>
        <h2 className={`font-heading text-foreground ${compact ? 'text-base' : 'text-lg'}`}>Complete the Look</h2>
        {items.length > 0 && <p className="text-xs text-muted-foreground">{subtitle}</p>}
      </div>

      {items.length === 0 ? (
        <div className="flex gap-3 overflow-hidden sm:gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex w-32 shrink-0 flex-col gap-2 sm:w-40 md:w-44">
              <Skeleton className="aspect-square w-full rounded-2xl" />
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ))}
        </div>
      ) : (
        <div className={`group/ctl relative ${compact ? '' : '-mx-4 px-4 md:-mx-6 md:px-6'}`}>
          <Swiper
            modules={[FreeMode, Navigation, Mousewheel]}
            freeMode
            navigation={{ prevEl: `.${PREV}`, nextEl: `.${NEXT}` }}
            mousewheel={{ forceToAxis: true }}
            slidesPerView={compact ? 1.6 : 1.5}
            spaceBetween={12}
            {...(compact
              ? {
                // Sized to the column it sits in, not the window.
                breakpointsBase: 'container',
                breakpoints: { 420: { slidesPerView: 2.2, spaceBetween: 12 }, 640: { slidesPerView: 3, spaceBetween: 12 } },
              }
              : {
                breakpoints: {
                  768:  { slidesPerView: 2.5, spaceBetween: 12 },
                  1024: { slidesPerView: 3.5, spaceBetween: 16 },
                  1200: { slidesPerView: 5, spaceBetween: 16 },
                },
              })}
          >
            {items.map((item, itemIndex) => {
              const price = priceById.get(item.item_id) ?? null;
              const isPricing = price == null && !settledIds.has(item.item_id);
              return (
                <SwiperSlide key={item.item_id}>
                  <ProductCard
                    listIndex={itemIndex + 1}
                    product={{ ...item, price, is_pricing: isPricing }}
                    showStockBadge={!stockLoading}
                    realStock={stockByItemId.get(item.item_id) ?? null}
                    similarProductsSurface="pdp_complete_the_look"
                  />
                </SwiperSlide>
              );
            })}
          </Swiper>

          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 hidden items-center pl-1 opacity-0 transition-opacity duration-standard group-hover/ctl:opacity-100 sm:flex [&>button]:pointer-events-auto">
            <NavButton direction="prev" />
          </div>
          <div className="pointer-events-none absolute inset-y-0 right-0 z-10 hidden items-center pr-1 opacity-0 transition-opacity duration-standard group-hover/ctl:opacity-100 sm:flex [&>button]:pointer-events-auto">
            <NavButton direction="next" />
          </div>
        </div>
      )}
    </section>
  );
}
