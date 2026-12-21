import axiosInstance from '@/lib/axios/axiosInstance';
import API from '@/constants/apiEndpoints';
import { finalSku } from '@/lib/ticketing/normalize';

// The OrnaVerse item a ticket product is ordered as is the one the workflow team creates when it sends the final
// details (lucirajewelry.cloud records it as erp_items[] on the ticket and erp_item_id / erp_item_code on the
// product's estimation). "Proceed to checkout" only FETCHES that item — it never creates or updates designs or
// items. It used to create a "Customer Order <code>" design from the POS side; on the same codes that either made
// a second item (MAL-26-0004: LJ-COCAD616-18YGLGD-18 and a new LJ-COCAD616-18YGLGD) or took over the workflow
// team's item and rewrote it — name, description (blanked), image and narration (FCS-26-0021, 2026-12-18).

const toId = (v) => (Number(v) > 0 ? Number(v) : null);

/** The workflow team's item for this product: { id, code } or null. */
export function workflowItemRef(ticket, final, view) {
  const id = toId(final?.erp_item_id);
  if (id) return { id, code: final?.erp_item_code ?? null };
  const lineId = view?.item_id ?? view?.ticket_number ?? null;
  const rows = (ticket?.erp_items ?? []).filter((r) => toId(r?.erp_item_id));
  const row = rows.find((r) => r.line_id === lineId) ?? (rows.length === 1 && !ticket?.items ? rows[0] : null);
  return row ? { id: toId(row.erp_item_id), code: row.item_code ?? null } : null;
}

/**
 * The OrnaVerse item to order a ticket product as — the workflow team's own item, fetched as it is.
 * Throws (nothing is created) when the workflow team has not created it yet or OrnaVerse doesn't have it.
 */
export async function ensureDesignItem({ ticket, final, view }) {
  const ref = workflowItemRef(ticket, final, view);
  const label = view?.item_id ?? view?.ticket_number ?? 'this product';
  if (!ref) {
    const sku = finalSku(final);
    throw new Error(`The workflow team has not created the OrnaVerse item for ${label}${sku ? ` (${sku})` : ''} yet. Ask them to create it, then try again.`);
  }
  const { data } = await axiosInstance.post(API.ITEMS.RETRIEVE, { EntityId: ref.id });
  const item = data?.Entity;
  if (!item?.item_id) throw new Error(`OrnaVerse item ${ref.code ?? ref.id} for ${label} was not found.`);
  if (ref.code && item.item_code && String(item.item_code).toUpperCase() !== String(ref.code).toUpperCase()) {
    throw new Error(`OrnaVerse item ${ref.id} is ${item.item_code}, not ${ref.code} as the workflow team recorded for ${label}.`);
  }
  return item;
}
