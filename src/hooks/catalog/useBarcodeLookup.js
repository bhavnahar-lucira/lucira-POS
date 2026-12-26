'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { getStockPieceBySku, createItemEnquiry } from '@/services/inventoryService';
import { getStoreReadyToInvoiceLines } from '@/services/orderFulfillmentService';
import tracker from '@/lib/analytics/tracker';
import EVENTS from '@/lib/analytics/events';
import { useCustomerSession } from '@/hooks/customer/useCustomerSession';

/**
 * @param {{ storeId: number|null, partyId?: number|null }} params
 * @returns {{ handleBarcodeDetected: (code: string) => Promise<void> }}
 */
// Scan events also go to WebEngage as POS_Event — under the customer when one is attached, otherwise under the POS
// login (agent_<login>) — where every attribute slot is
// already taken — so only property names that already have a column are used for the scan itself:
//   item_code → s11, item_name → s16, item_id (from itemId) → n9, path → s2; store_id → n4 is added by the tracker.
// A failed scan has no item, so item_code carries the code that was scanned. `code` stays for Google Analytics.
const scanPath = () => (typeof window !== 'undefined' ? window.location.pathname : null);

export function useBarcodeLookup({ storeId, partyId: partyIdOverride = null }) {
  const router = useRouter();
  const { customerId: attachedCustomerId } = useCustomerSession();
  const partyId = partyIdOverride ?? attachedCustomerId ?? null;

  const handleBarcodeDetected = useCallback(async (code) => {
    const trimmed = code.trim();
    if (!trimmed) return;

    try {
      const skuResponse = await getStockPieceBySku({ sku: trimmed, companyId: storeId });
      const skuMatch = skuResponse.data?.Entities?.[0];
      if (skuMatch?.item_id) {
        tracker.track(EVENTS.BARCODE_SCANNED, {
          code:      trimmed,
          itemId:    skuMatch.item_id,
          item_code: skuMatch.item_code ?? trimmed,
          item_name: skuMatch.item_name ?? null,
          path:      scanPath(),
        });
        createItemEnquiry({
          itemId:          skuMatch.item_id,
          itemAttributeId: skuMatch.item_attribute_id,
          companyId:       skuMatch.company_id ?? storeId,
          itemLineNo:      skuMatch.item_line_no,
          sku:             skuMatch.sku,
          partyId,
          image:           skuMatch.image,
        }).catch((err) => {
          console.warn('[BarcodeScanner] item enquiry log failed (non-blocking)', { sku: trimmed, err });
        });

        // A reserved piece belongs to a customer's order — point staff at that order instead of a fresh sale.
        if (skuMatch.is_allocated) {
          const ready = await getStoreReadyToInvoiceLines({ companyId: skuMatch.company_id ?? storeId }).catch(() => []);
          const line = ready.find((l) => l.sku && l.sku === skuMatch.sku);
          toast.warning(
            line
              ? `${skuMatch.sku} is reserved for order ${line.document_no} (${line.party_name ?? 'customer'}).`
              : `${skuMatch.sku} is on hold (allocated) in OrnaVerse and can’t be sold until it is released.`,
            {
              duration: 15000,
              ...(line && { action: { label: 'Bill that order', onClick: () => router.push(`/orders?order=${encodeURIComponent(line.document_no)}`) } }),
              cancel: { label: 'View product', onClick: () => router.push(`/products/${skuMatch.item_id}`) },
            },
          );
          return;
        }

        router.push(`/products/${skuMatch.item_id}`);
        return;
      }

      tracker.track(EVENTS.BARCODE_SCAN_FAILED, { code: trimmed, item_code: trimmed, path: scanPath() });
      toast.error(`No product found for scanned code "${trimmed}".`);
    } catch (err) {
      console.error('[BarcodeScanner] sku lookup request failed', { sku: trimmed, err });
      tracker.track(EVENTS.BARCODE_SCAN_FAILED, { code: trimmed, item_code: trimmed, path: scanPath() });
      toast.error('Could not look up the scanned barcode. Please try again.');
    }
  }, [storeId, partyId, router]);

  return { handleBarcodeDetected };
}
