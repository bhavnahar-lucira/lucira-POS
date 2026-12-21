// Custom Estimate — CONFIRMED LIVE 2026-10-02 (real capture of OrnaVerse's
// own Estimation F1 > Custom tab). Also confirmed end-to-end THROUGH OUR OWN
// APP the same day: metal-only Custom Estimate -> Order HO-RPO-10-26-00002
// (EntityId 311, customer Tahir Kutty), verified against OrnaVerse's own UAT
// client afterward (identical rate/sub_total/tax/net, status Posted). A
// metal+stone(+labour) attempt originally 500'd on Order/Create.
// Root-caused 2026-10-03 via isolation (metal+stone alone, no labour, 500'd
// identically — proving labour was never the cause): the hand-built stone
// item_components row only carried itemGroupId/shapeId/.../amount, while
// OrnaVerse's line validation requires the SAME full field set on every
// item_components row regardless of category (confirmed live by fetching
// Order/Create directly with a fully-fleshed stone row -> EntityId 321
// succeeded). CustomEstimateForm.jsx's handleSubmit now builds the stone row
// with that full shape (rm_id/uoc_id/uom_id/sales_costing_id/etc. at their
// "not applicable" defaults, same as a real stone component would carry).
// The separate applyLabourToLine item_operations/item_taxes-wiping bug
// (still real, see that function's own header) is handled independently.
//
// There is NO separate "Custom Estimate" document. "Custom" is a bespoke
// LINE-ITEM BUILDER (pick a catalog item flagged allow_custom_estimation,
// edit its weight, add stones, optionally apply labour) whose one output is
// a fully-priced line_item fed straight into a normal POS Order/Invoice
// Create — see transactions/page.jsx's SoldItemFlowForm / repairService.js
// for the same "self-contained flow, not the shared cart" pattern already
// used elsewhere in this app.
//
// PRICING MODEL (confirmed): the base metal line is priced ONCE via the
// already-existing pricingService.calculateItemRates() (same SetSalesItems
// call every other catalog-item pricing path in this app already uses —
// party_state/tax_group_id/party_discounting_policy_id seen in OrnaVerse's
// own captured request are NOT required: calculateItemRates already omits
// them and prices correctly). Editing Weight afterward is CLIENT-SIDE ONLY
// (confirmed: no network call fires) — same "server supplies the rate once,
// client recomputes weight-dependent fields" pattern as URD Purchase's
// Metal category (see returnItemsService.js's calculateURDItems header).
//
// KARAT/COLOR ARE DROPDOWNS, NOT FIXED (confirmed live 2026-10-14 against
// OrnaVerse's own Estimation > Custom tab, same tenant): changing Karat
// fires exactly ONE new Services/Helpers/GetMetalRate call (NOT a fresh
// SetSalesItems) — Purity never comes from that call; it's `std_purity` on
// the already-fetched Karat attribute row (Services/Master/Attributes/List,
// attribute_type_id 17), confirmed by the std_purity field reconciling
// exactly against the on-screen Purity for every karat tested (22KT:
// std_purity 0.916 == Purity 0.916). Changing Color fired an identical
// (same karat_id, same rate) GetMetalRate call — proving color never
// affects purity/rate at all; this app skips that redundant call and
// updates metal_color_id/name client-side only. See getMetalRateForItem.

import axiosInstance from '@/lib/axios/axiosInstance';
import API from '@/constants/apiEndpoints';
import APP_CONFIG from '@/constants/appConfig';
import { todayDateString } from '@/lib/dateUtils';

/**
 * Catalog items eligible for Custom Estimate — gated by `allow_custom_estimation`
 * on the item master, not a free search. CONFIRMED LIVE 2026-10-14: 5 such
 * items exist on this tenant (Customised Order, Customized Bracelets,
 * Customized Necklaces, Customized Pendant, Test Order 2).
 * @returns {Promise<object[]>} full item master rows (incl. item_components)
 */
export async function getCustomEstimateItems() {
  const response = await axiosInstance.post(API.ITEMS.LIST, {
    allow_custom_estimation: true,
    Take: 500,
    Sort: ['item_name'],
  });
  return response.data?.Entities ?? [];
}

/**
 * Re-fetches the gold-rate half of the Metal line (Rate only — Purity comes
 * from the Karat attribute row's own std_purity, see useKaratOptions) after
 * the operator switches the Karat dropdown on a priced custom-estimate item.
 * CONFIRMED LIVE 2026-10-14: exact field set/shapes captured from OrnaVerse's
 * own Estimation > Custom tab — every field here is the SAME item_components
 * row already carries (base_item_id/type_id/sub_type_id/metal_id/
 * item_group_id/sales_costing_id/purchase_costing_id), just with karat_id
 * swapped to the newly selected one. `weight: 0` — confirmed live, the rate
 * returned is per-gram and doesn't vary with the line's own weight.
 * @param {{
 *   baseItemId: number, typeId: number, subTypeId: number, karatId: number,
 *   metalId: number, itemGroupId: number, salesCostingId: number, purchaseCostingId: number,
 * }} params
 * @returns {Promise<{ rate: number }>}
 */
export async function getMetalRateForItem({
  baseItemId, typeId, subTypeId, karatId, metalId, itemGroupId,
  salesCostingId, purchaseCostingId, companyId,
}) {
  const today = todayDateString();
  const response = await axiosInstance.post(API.HELPERS.GET_METAL_RATE, {
    base_item_id:        baseItemId,
    type_id:             typeId,
    sub_type_id:         subTypeId,
    karat_id:            karatId,
    metal_id:            metalId,
    item_group_id:       itemGroupId,
    weight:              0,
    from_date:           today,
    to_date:             today,
    sales_costing_id:    salesCostingId,
    purchase_costing_id: purchaseCostingId,
    is_purchase:         false,
    company_id:          companyId,
    use_karat_rate:      true,
  });
  return response.data ?? { rate: 0 };
}

/**
 * Item sizes scoped to one item TYPE (e.g. Ring) — CONFIRMED LIVE: a
 * DIFFERENT call shape than itemService.getItemSizes() (which fetches the
 * full unfiltered list for the Catalog Filters panel). `type_id` is the
 * chosen item's own `type_id`.
 * @param {number} typeId
 * @returns {Promise<object[]>}
 */
export async function getItemSizesByType(typeId) {
  if (!typeId) return [];
  const response = await axiosInstance.post(API.ITEMS.SIZES, {
    type_id: typeId,
    Take: 500,
  });
  return response.data?.Entities ?? [];
}

/**
 * Per-stone rate lookup, fired once per "Add" in the Diamonds/stones table.
 * CONFIRMED LIVE field list — every field below was present in the real
 * captured request; `is_purchase` always false here (this is a sale, not a
 * purchase). A rate of 0 came back on the live tenant for the one
 * combination tested (no costing rule configured there) — that's a
 * tenant-data gap, not a sign this call is wrong.
 * @param {{
 *   baseItemId: number, itemGroupId: number, typeId: number, shapeId: number,
 *   stoneColorId: number, qualityId: number, weight: number,
 *   salesCostingId: number, purchaseCostingId: number,
 * }} params
 * @returns {Promise<{ rate: number, is_cutomer_item: boolean }>}
 */
export async function getStoneRate({
  baseItemId, itemGroupId, typeId, shapeId, stoneColorId, qualityId, weight,
  salesCostingId, purchaseCostingId,
}) {
  const today = new Date();
  const response = await axiosInstance.post(API.HELPERS.GET_RATE, {
    base_item_id:       baseItemId,
    item_group_id:      itemGroupId,
    type_id:            typeId,
    shape_id:           shapeId,
    stone_color_id:     stoneColorId,
    quality_id:         qualityId,
    weight,
    sales_costing_id:   salesCostingId,
    purchase_costing_id: purchaseCostingId,
    from_date: today.toISOString(),
    to_date:   today.toISOString(),
    is_purchase: false,
  });
  return response.data ?? { rate: 0 };
}

/**
 * "Type" dropdown options for the Diamonds/stones table, scoped to the
 * chosen Item Group (e.g. 112 = Diamond) — CONFIRMED LIVE.
 * @param {number} itemGroupId
 * @returns {Promise<object[]>}
 */
export async function getStoneTypeDetails(itemGroupId) {
  if (!itemGroupId) return [];
  const response = await axiosInstance.post(API.CUSTOM.TYPE_DETAILS_LIST, {
    item_group_id: itemGroupId,
    Take: 500,
  });
  return response.data?.Entities ?? [];
}

const ATTRIBUTE_ID_FIELDS = [
  'base_item_id', 'item_group_id', 'type_id', 'sub_type_id', 'metal_color_id', 'karat_id', 'shape_id', 'quality_id',
  'stone_size_id', 'sieve_id', 'group_sieve_id', 'stone_color_id', 'cut_id', 'polish_id', 'symmetry_id',
  'fluorescence_id', 'culet_id', 'girdle_id',
];

/** OrnaVerse's attribute ({ attribute_id, attribute_code }) for a component's or line's karat/colour/shape/quality ids. */
export async function getComponentAttribute(component) {
  const body = Object.fromEntries(ATTRIBUTE_ID_FIELDS.map((k) => [k, Number(component[k]) || 0]));
  for (const k of ['collection_id', 'brand_id', 'super_type_id']) if (component[k] != null) body[k] = Number(component[k]) || 0;
  // A finished item's metal (e.g. 106 Gold) is part of its attribute: without it OrnaVerse returns a metal-less
  // attribute (LGD/MG/MANGALSUTRA-NECKLACES → 11449 instead of the item's own 6418), and the order line then has no
  // metal ("Metal --select--" at Order Fulfilment). Sent only when known — stones and raw metal rows have none.
  if (Number(component.metal_id) > 0) body.metal_id = Number(component.metal_id);
  body.table = component.table ?? '';
  body.depth = component.depth ?? '';
  const response = await axiosInstance.post(API.HELPERS.GET_ATTRIBUTE, body);
  return response.data ?? null;
}

/** Raw-material item master rows (e.g. every diamond item: LRDVVSEF, LEMVVSEF, …) for one base item. */
export async function getRawMaterialItems(baseItemId) {
  const response = await axiosInstance.post(API.ITEMS.URD_LIST, { base_item_id: baseItemId, Take: 0 });
  return response.data?.Entities ?? [];
}

/**
 * Proposes a labour/making-charge line for the "Apply labour" step —
 * CONFIRMED LIVE (this call itself succeeds; see applyLabourToLine's own
 * header for the step that's confirmed broken server-side on this tenant).
 * @param {{
 *   itemId: number, itemAttributeId: number, itemGroupId: number, typeId: number,
 *   karatId: number, pieces: number, weight: number, netWeight: number,
 *   diamondWeight: number, stoneWeight: number, parts: number, companyId: number,
 *   purity: number, baseItemId: number,
 * }} params
 * @returns {Promise<object[]>} proposed operation rows (operation_id, rate,
 *   rate_percentage, amount, base_amount, operation_name, ...)
 */
export async function getLabourRate({
  itemId, itemAttributeId, itemGroupId, typeId, karatId, pieces, weight,
  netWeight, diamondWeight = 0, stoneWeight = 0, parts = 1, companyId,
  purity, baseItemId,
}) {
  const today = new Date();
  const response = await axiosInstance.post(API.HELPERS.GET_LABOUR_RATE, {
    item_id: itemId,
    item_attribute_id: itemAttributeId,
    item_group_id: itemGroupId,
    type_id: typeId,
    karat_id: karatId,
    pieces,
    weight,
    net_weight: netWeight,
    diamond_weight: diamondWeight,
    stone_weight: stoneWeight,
    parts,
    company_id: companyId,
    is_purchase: false,
    exchange_rate: 1,
    purity,
    base_item_id: baseItemId,
    from_date: today.toISOString(),
    to_date:   today.toISOString(),
  });
  return response.data?.Entities ?? [];
}

/**
 * Re-prices the line WITH labour operations attached — CONFIRMED LIVE
 * 2026-10-02/03: this call itself always succeeds (200), but its response is
 * NOT trustworthy as the final line: in different live captures it has come
 * back with the operation row's own `amount`/`base_amount` not reconciling
 * for a 1x exchange rate (e.g. 6250 vs 2500), AND/OR with `item_operations`
 * and `item_taxes` both wiped to `[]` entirely, including the tax breakdown
 * that was correctly populated before labour was ever attached. Either
 * shape, submitted as-is to Order/Create, 500s generically
 * (`{"Error":{"Code":"Exception","Message":"An error occurred while
 * processing your request."}}`) because the line then declares a non-zero
 * tax_amount/labour amount with nothing in item_taxes/item_operations to
 * back it up — a real OrnaVerse-side data-loss bug in this specific
 * endpoint's labour path, not something wrong with the submitted payload.
 * CustomEstimateForm.jsx's handleSubmit works around BOTH by rebuilding
 * item_operations (from the original labour proposal) and item_taxes (from
 * the pre-labour pricing response, rescaled) itself rather than trusting
 * whatever this call returns.
 * @param {{ item: object, operations: object[], documentDate: Date, documentId: number }} params
 * @returns {Promise<object[]>} re-priced line — use for its rate/amount
 *   fields only; item_operations/item_taxes are unreliable, see above.
 */
/**
 * Creates an ephemeral, unsaved "voucher" for the current custom-estimate
 * line — CONFIRMED LIVE 2026-10-14 against OrnaVerse's own Estimation >
 * Custom tab: this is exactly what its "Print Estimate" button calls before
 * opening the report picker. It does NOT create a real, listed Estimation
 * document (nothing shows up in Estimation/List afterward) — its only
 * purpose is to hand the report engine a transaction_id to render against.
 * The line's own document_id is forced to ESTIMATION here regardless of
 * what it was priced under (Custom Estimate items are always priced via
 * POS_ORDER — see this file's own header), matching the real captured
 * payload exactly.
 * @param {object} lineItem — same shape handleSubmit already builds
 * @returns {Promise<number|null>} the temp voucher's transaction id
 */
export async function createEstimationTempVoucher(lineItem) {
  const response = await axiosInstance.post(API.CUSTOM.CREATE_TEMP_VOUCHER, {
    Entity: { ...lineItem, document_id: APP_CONFIG.DOCUMENT_TYPES.ESTIMATION },
  });
  return response.data?.EntityId ?? null;
}

export async function applyLabourToLine({ item, operations, documentDate = new Date(), documentId }) {
  const response = await axiosInstance.post(API.HELPERS.SET_SALES_ITEMS, {
    selected_products: [{ ...item, item_operations: operations }],
    price_list_id: 0,
    calculate_rates: false,
    document_date: documentDate.toUTCString(),
    document_id: documentId,
    exchange_rate: 1,
    generate_line_no: false,
    generate_lot_no: false,
    is_labour_applicable: true,
    is_purchase: false,
    is_tax_applicable: true,
    is_gold_lock: true,
  });
  return response.data?.Entities ?? [];
}
