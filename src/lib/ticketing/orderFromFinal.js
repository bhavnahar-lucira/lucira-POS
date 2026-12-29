import { calculateItemRates } from '@/services/pricingService';
import { getItemSizesByType, getStoneRate } from '@/services/customEstimateService';
import { matchCustomItem } from '@/lib/estimation/prefillFromTicket';
import {
  DIAMOND_ITEM_GROUP_ID, STONE_UOC_ID, STONE_UOM_ID, norm, matchLabel, resolveStone, findSize, withResolvedAttributes,
  stoneItemChoices,
} from '@/lib/ticketing/attributeMatch';
import { finalSku, findingsLine } from '@/lib/ticketing/normalize';
import APP_CONFIG from '@/constants/appConfig';

// OrnaVerse's "Making Charges" operation (per gram), used when its labour rule returns nothing for a
// plain-gold piece. Same shape GetLabourRate returns for this item once diamonds are present.
const MAKING_CHARGES_OP = {
  operation_id: 1, operation_name: 'Making Charges', uoc_id: 62, labour_rate_type: 1, calculate_to: 1,
  parts: 1, markup: 1, wastage_percent: 0, wastage_weight: 0, discount_percent: 0, discount: 0,
};

const karatNumber = (v) => String(v ?? '').match(/\d+/)?.[0] ?? null;
const round2 = (n) => +(Number(n) || 0).toFixed(2);
const num = (v) => (v == null || v === '' ? null : Number(v));
// Approved-design specs are free text from the CAD panel ("2 ct", "65", or "D w=0.48ct / GS w=0.92ct"): a single
// number (with an optional unit) is compared; anything else is skipped rather than shown as NaN.
const specNumber = (v) => {
  const m = String(v ?? '').match(/^\s*(\d+(?:\.\d+)?)\s*(?:ct|cts|carat|carats|pcs|pc|pieces)?\s*$/i);
  return m ? Number(m[1]) : null;
};

/**
 * Design SKU, findings and image link in the line fields OrnaVerse's Order Fulfilment shows when HO raises the PO.
 * Findings are the workflow's (final details) and the store's remarks, cut short so the line stays readable.
 */
export function ticketLineNotes(final, ticket) {
  const sku = finalSku(final);
  const image = final?.lineItem?.image || null;
  const ref = ticket?.ticket_number ?? ticket?.item_id;
  const findings = findingsLine({ final_details: final, store_findings: ticket?.store_findings });
  const description = [
    sku && `SKU ${sku}`, ref && `Ticket ${ref}`, findings && `Findings: ${findings.length > 200 ? `${findings.slice(0, 199)}…` : findings}`,
  ].filter(Boolean).join(' | ');
  return {
    ...(description && { user_description: description }),
    ...(image && { narration: `Design image: ${image}` }),
  };
}

function check(label, workflow, reference, { unit = '₹', note } = {}) {
  const tolerance = unit === '' ? 0.01 : 1;
  const ok = workflow == null || reference == null || Math.abs(workflow - reference) <= (tolerance + 0.0001);
  return { label, workflow, reference, unit, ok, note };
}

/**
 * Builds the order line from the workflow team's final details — their weights, rates, labour and amounts
 * are what the order carries — and checks each figure against OrnaVerse's own pricing and arithmetic.
 * Mismatches are reported, never corrected. Blockers are data the order cannot be built without;
 * `review` lists values that had to be mapped or defaulted, which staff must confirm before ordering.
 */
export async function buildOrderFromFinal(final, ticket, lookups, overrides = {}, { item: designItem = null } = {}) {
  const { items, karatOptions, metalColorOptions, stoneItemGroups, shapeOptions, colorOptions, qualityOptions } = lookups;
  const warnings = [];
  const blockers = [];
  const review = [];
  const unresolved = [];
  const lineItem = final.lineItem ?? {};
  const metal = final.metal ?? {};

  const selectedItem = designItem ?? matchCustomItem(items, lineItem.category ?? lineItem.item_name);
  if (!selectedItem) {
    return { blockers: [`No OrnaVerse custom order item matches "${lineItem.category ?? lineItem.item_name}".`], warnings, review, checks: [] };
  }

  const weight = num(metal.weight) ?? num(lineItem.weight) ?? 0;
  if (!(weight > 0)) blockers.push('The final details have no metal weight.');

  const karatOpt = karatOptions.find((o) => karatNumber(o.label) === karatNumber(metal.karat));
  if (!karatOpt) blockers.push(`Karat "${metal.karat ?? '—'}" was not found in OrnaVerse.`);

  const { match: colorOpt, exact: colorExact } = matchLabel(metalColorOptions, metal.color);
  if (colorOpt && !colorExact) review.push(`Metal colour "${metal.color}" mapped to "${colorOpt.label}".`);
  if (!colorOpt && metal.color) review.push(`Metal colour "${metal.color}" was not found — the item's default colour is used.`);

  let sizeId = null;
  let sizeName = null;
  let sizeCode = null;
  const wantedSize = lineItem.item_size_name;
  if (wantedSize && wantedSize.trim() !== '-') {
    const size = findSize(await getItemSizesByType(selectedItem.type_id), wantedSize);
    if (size) ({ item_size_id: sizeId, item_size_name: sizeName, item_size_code: sizeCode = sizeName } = size);
    else warnings.push(`Size "${wantedSize}" was not found in OrnaVerse — the order goes without a size.`);
  }
  if (blockers.length) return { blockers, warnings, review, checks: [] };

  // OrnaVerse's own price for the same metal, karat and weight — the reference the workflow rate is checked against.
  const [defaultRow] = await calculateItemRates([selectedItem], APP_CONFIG.DOCUMENT_TYPES.POS_ORDER);
  if (!defaultRow) throw new Error('OrnaVerse could not price the custom order item.');
  const metalPatch = {
    karat_id: karatOpt.value, karat_name: karatOpt.label, purity: karatOpt.purity, weight,
    ...(colorOpt && { metal_color_id: colorOpt.value, metal_color_name: colorOpt.label }),
  };
  const [refRow] = await calculateItemRates([{
    ...selectedItem, weight, net_weight: weight,
    ...(karatOpt && { karat_id: karatOpt.value, karat_name: karatOpt.label }),
    ...(colorOpt && { metal_color_id: colorOpt.value, metal_color_name: colorOpt.label }),
    item_components: [{ ...defaultRow.item_components[0], ...metalPatch }],
  }], APP_CONFIG.DOCUMENT_TYPES.POS_ORDER);
  const refMetal = refRow?.item_components?.[0];
  const ovRate = refMetal?.rate ?? null;
  const ovMetalAmount = ovRate != null ? round2(weight * ovRate) : null;

  const metalRate = num(metal.rate) ?? 0;
  const metalAmount = round2(num(metal.amount) ?? weight * metalRate);
  const purity = karatOpt.purity || num(metal.purity) || 0;
  const pureWeight = +(weight * purity).toFixed(3);

  const checks = [
    check(`Gold rate ₹/g (${karatOpt.label}) vs OrnaVerse today`, metalRate, ovRate),
    ...(ticket.order_details?.gold_rate ? [check('Gold rate ₹/g vs rate locked at order confirmation', metalRate, ticket.order_details.gold_rate)] : []),
    check('Metal amount vs OrnaVerse (weight × today’s rate)', metalAmount, ovMetalAmount),
    check('Metal amount = weight × workflow rate', metalAmount, round2(weight * metalRate)),
    ...(metal.purity != null && karatOpt.purity ? [check('Purity vs OrnaVerse', num(metal.purity), karatOpt.purity, { unit: '' })] : []),
  ];

  const workflowStones = (final.stones ?? []).filter((s) => (num(s.weight) ?? 0) > 0 || (num(s.amount) ?? 0) > 0);
  const workflowStonesTotal = round2(workflowStones.reduce((t, s) => t + (num(s.amount) ?? 0), 0));
  const specs = ticket.specs ?? {};
  const workflowDiamonds = workflowStones.filter((s) => s.groupId === DIAMOND_ITEM_GROUP_ID || norm(s.group) === 'diamond');
  if (specNumber(specs.diamond_weight) != null && workflowDiamonds.length) {
    checks.push(check('Diamond weight (ct) vs approved design', +workflowDiamonds.reduce((t, s) => t + (num(s.weight) ?? 0), 0).toFixed(3), specNumber(specs.diamond_weight), { unit: '' }));
  }
  if (specNumber(specs.diamond_pieces) != null && workflowDiamonds.length) {
    checks.push(check('Diamond pieces vs approved design', workflowDiamonds.reduce((t, s) => t + (num(s.pieces) ?? 0), 0), specNumber(specs.diamond_pieces), { unit: '' }));
  }

  const stones = [];
  for (const s of workflowStones) {
    const stoneWeight = num(s.weight) ?? 0;
    const stoneAmount = num(s.amount) ?? 0;
    const desc = `${s.type ?? s.group ?? 'Stone'} · ${s.color ?? '—'} · ${s.quality ?? '—'} (${s.pieces ?? 0} pcs / ${stoneWeight} ct)`;
    // One staff choice per distinct workflow value (e.g. every "DF" colour), not per stone.
    // Stone types are listed per stone group, so a type choice is also keyed by the group.
    const overrideKey = (field) => (field === 'type' ? `type:${norm(s.group)}:${norm(s.type)}` : `${field}:${norm(s[field])}`);
    const stoneOverrides = Object.fromEntries(
      ['shape', 'color', 'quality', 'type'].map((f) => [f, overrides[overrideKey(f)]]).filter(([, v]) => v != null),
    );
    const { group, costing: defaults, shape, color, quality, type, notes, unresolved: open, complete } = await resolveStone(s, {
      stoneItemGroups, shapeOptions, colorOptions, qualityOptions,
    }, stoneOverrides);
    if (!group) {
      blockers.push(`${desc}: stone group "${s.group ?? '—'}" was not found in OrnaVerse.`);
      continue;
    }
    review.push(...notes);

    // The raw-material item this stone is booked against. With no exact match, staff pick the actual OrnaVerse
    // stone item (same group/type/shape) instead of colour and quality values that may not exist on any item.
    let pickedItem = null;
    let stoneOpen = open;
    if (type?.type_id) {
      const ids = {
        base_item_id: defaults.baseItemId, item_group_id: group.item_group_id, type_id: type.type_id,
        shape_id: shape.value, stone_color_id: color.value, quality_id: quality.value,
      };
      const { exact, candidates } = await stoneItemChoices(ids).catch(() => ({ exact: null, candidates: [] }));
      if (!exact && candidates.length) {
        const key = `item:${norm(group.item_group_name)}:${norm(s.type)}:${norm(s.shape)}:${norm(s.color)}:${norm(s.quality)}`;
        pickedItem = overrides[key] != null ? candidates.find((i) => i.item_id === overrides[key]) ?? null : null;
        stoneOpen = open.filter((u) => u.field === 'type');
        const existing = unresolved.find((x) => x.key === key);
        if (existing) existing.stones += 1;
        else {
          unresolved.push({
            key, field: 'item', name: 'item', stones: 1, desc,
            raw: [s.shape, s.color, s.quality].filter(Boolean).join(' · '),
            chosen: pickedItem?.item_id ?? null,
            options: candidates.map((i) => ({ value: i.item_id, label: [i.item_code, i.item_name !== i.item_code ? i.item_name : null].filter(Boolean).join(' · ') })),
          });
        }
        if (pickedItem) review.push(`${desc}: booked as OrnaVerse stone ${pickedItem.item_code} (chosen by staff).`);
      }
    }
    for (const u of stoneOpen) {
      const key = overrideKey(u.field);
      const existing = unresolved.find((x) => x.key === key);
      if (existing) existing.stones += 1;
      else unresolved.push({ ...u, key, stones: 1 });
    }

    const rate = num(s.rate) ?? 0;
    if (!(rate > 0)) review.push(`${desc}: the workflow team sent no rate — the stone is ordered at ₹0.`);
    let ovStoneRate = 0;
    if (complete) {
      try {
        const res = await getStoneRate({
          baseItemId: defaults.baseItemId, itemGroupId: group.item_group_id, typeId: type.type_id, shapeId: shape.value,
          stoneColorId: color.value, qualityId: quality.value, weight: stoneWeight,
          salesCostingId: defaults.salesCostingId, purchaseCostingId: defaults.purchaseCostingId,
        });
        ovStoneRate = res?.rate ?? 0;
      } catch {
        ovStoneRate = 0;
      }
    }

    checks.push(check(`${desc} rate ₹/ct vs OrnaVerse`, rate, ovStoneRate > 0 ? ovStoneRate : null, {
      note: ovStoneRate > 0 ? undefined : 'OrnaVerse has no rate for this stone',
    }));
    checks.push(check(`${desc} amount = weight × rate`, stoneAmount, round2(stoneWeight * rate)));

    stones.push({
      item_id: selectedItem.item_id, rm_id: 0, rm_attribute_id: 0, setting_id: 0,
      stone_status_id: 1, certificate_no: '', pieces: num(s.pieces) || 1, weight: stoneWeight,
      uoc_id: STONE_UOC_ID, uom_id: STONE_UOM_ID, purity: 0, pure_weight: stoneWeight,
      rate, amount: stoneAmount, base_amount: stoneAmount,
      markup: 0, pointer_weight: 0, parts: 0, discount: 0, discount_percent: 0,
      is_center_stone: false, base_item_id: defaults.baseItemId,
      metal_id: 0, metal_name: 'NA', metal_code: 'NA', karat_id: 0,
      item_group_id: group.item_group_id,
      type_id: type.type_id, sub_type_id: 0, metal_color_id: 0,
      attribute: '', item_code: '', is_customer_item: false,
      sales_costing_id: defaults.salesCostingId, purchase_costing_id: defaults.purchaseCostingId,
      is_configurable: false, shape_id: shape.value, stone_color_id: color.value, quality_id: quality.value,
      ...(pickedItem && {
        rm_id: pickedItem.item_id, rm_attribute_id: pickedItem.item_attribute_id ?? 0,
        shape_id: pickedItem.shape_id ?? 0, stone_color_id: pickedItem.stone_color_id ?? 0, quality_id: pickedItem.quality_id ?? 0,
      }),
    });
  }

  if (blockers.length) return { blockers, warnings, review, unresolved, checks: [] };

  const labour = final.labour ?? null;
  const labourAmount = round2(labour?.amount ?? 0);
  const labourRate = labour?.type === 'per_gram' && labour.ratePerGram != null
    ? Number(labour.ratePerGram)
    : weight > 0 ? round2(labourAmount / weight) : 0;
  if (labour?.type === 'per_gram' && labour.ratePerGram != null) {
    checks.push(check('Labour amount = rate/g × weight', labourAmount, round2(weight * Number(labour.ratePerGram))));
  }
  const template = refRow?.item_operations?.[0] ?? defaultRow.item_operations?.[0] ?? {};
  const operations = labourAmount > 0 ? [{
    ...MAKING_CHARGES_OP,
    item_attribute_id: template.item_attribute_id ?? selectedItem.item_attribute_id,
    base_item_id: template.base_item_id ?? 11,
    item_group_id: template.item_group_id ?? selectedItem.item_group_id,
    item_group_name: template.item_group_name,
    pieces: 1, weight, rate: labourRate, amount: labourAmount, base_amount: labourRate,
  }] : [];

  const diamonds = stones.filter((s) => s.item_group_id === DIAMOND_ITEM_GROUP_ID);
  const others = stones.filter((s) => s.item_group_id !== DIAMOND_ITEM_GROUP_ID);
  const sumOf = (rows, key) => rows.reduce((t, r) => t + (r[key] || 0), 0);
  // Totals use every stone the workflow team sent, so a stone that couldn't be matched still counts in the summary.
  const stonesTotal = workflowStonesTotal;
  const subTotal = round2(metalAmount + stonesTotal + labourAmount);
  const taxAmount = round2(subTotal * APP_CONFIG.TAX.GST_RATE);
  const netAmount = round2(subTotal + taxAmount);

  checks.push(
    check('Sub total = metal + stones + labour', num(final.subTotal), subTotal),
    check(`Tax = ${APP_CONFIG.TAX.GST_RATE * 100}% of sub total`, num(final.taxAmount), taxAmount),
    check('Net amount = sub total + tax', num(final.netAmount), netAmount),
  );

  // OrnaVerse never moves a temporary upload on an order line to permanent storage. The workflow team's item already
  // has its image in OrnaVerse's own storage (ProductImage/…), which is what its screens (Order Fulfilment) show — a
  // CDN link on the line shows blank there. The CDN link stays in the line's narration ("Design image: …").
  const ownImage = typeof selectedItem.image === 'string' && /^ProductImage\//i.test(selectedItem.image) ? selectedItem.image : null;
  const imagePath = ownImage || lineItem.image || null;
  if (!imagePath) warnings.push('The workflow team sent no final design image for this product.');

  const taxTemplate = refRow?.item_taxes?.length ? refRow.item_taxes : defaultRow.item_taxes ?? [];
  const rowTax = taxTemplate.length ? round2(taxAmount / taxTemplate.length) : 0;
  const builtLine = {
    ...(refRow ?? defaultRow),
    ...(karatOpt && { karat_id: karatOpt.value, karat_name: karatOpt.label }),
    ...(colorOpt && { metal_color_id: colorOpt.value, metal_color_name: colorOpt.label }),
    weight, net_weight: weight, pure_weight: pureWeight,
    karat_id: metalPatch.karat_id, karat_name: metalPatch.karat_name, purity: metalPatch.purity,
    ...(colorOpt && { metal_color_id: colorOpt.value, metal_color_name: colorOpt.label }),
    sub_total: subTotal, taxable_amount: subTotal, tax_amount: taxAmount, net_amount: netAmount,
    base_sub_total: subTotal, base_tax_amount: taxAmount, base_net_amount: netAmount,
    item_size_id: sizeId, item_size_name: sizeName, item_size_code: sizeCode,
    item_components: [
      { ...defaultRow.item_components[0], ...metalPatch, pure_weight: pureWeight, rate: metalRate, amount: metalAmount, base_amount: metalAmount },
      ...stones,
    ],
    item_operations: operations,
    item_taxes: taxTemplate.map((t) => ({ ...t, taxable_amount: subTotal, tax_amount: rowTax, base_tax_amount: rowTax })),
    metal_amount: metalAmount,
    diamond_amount: round2(sumOf(diamonds, 'amount')), diamond_pieces: sumOf(diamonds, 'pieces'), diamond_weight: +sumOf(diamonds, 'weight').toFixed(3),
    stone_amount: round2(sumOf(others, 'amount')), stone_pieces: sumOf(others, 'pieces'), stone_weight: +sumOf(others, 'weight').toFixed(3),
    item_labour: labourAmount,
    ...(imagePath && { image: imagePath }),
    ...ticketLineNotes(final, ticket),
  };

  let line;
  // While staff still have a value (or a stone item) to choose, the line can't be resolved yet — show the choices
  // rather than the "not found" error those very choices fix.
  if (!unresolved.some((u) => u.chosen == null)) {
    try {
      line = await withResolvedAttributes(builtLine);
    } catch (err) {
      return { blockers: [err.message], warnings, review, unresolved, checks };
    }
  }

  return {
    blockers,
    warnings,
    review,
    unresolved,
    checks,
    line,
    item: selectedItem,
    summary: {
      itemName: selectedItem.item_name, sku: finalSku(final), sizeName, karat: karatOpt.label, color: colorOpt?.label ?? null, weight, purity,
      metalRate, metalAmount, stonesTotal, labourRate, labourAmount, subTotal, taxAmount, netAmount, imagePath,
    },
  };
}
