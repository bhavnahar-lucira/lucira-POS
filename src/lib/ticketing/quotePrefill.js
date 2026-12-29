// Prefilled figures for a ticket product's "Download quote": from the workflow team's final details, else from the
// latest CAD estimate round plus the store's own request (stone rows), else blank for the store to fill in.
// Plain functions, no React, so they can be tested on real tickets.

import { offersFrom } from '@/lib/ticketing/quoteOffers';
import { gemstoneFields, gemstoneOnlyName } from '@/lib/ticketing/quoteGemstones';
import { withoutNA } from '@/lib/ticketing/designSpecs';

export const SHAPES = [
  'Round', 'Princess', 'Oval', 'Cushion', 'Pear', 'Emerald', 'Marquise', 'Heart', 'Radiant', 'Asscher', 'Baguette',
  'Portuguese', 'Rose cut', 'Old mine', 'Old European', 'Trillion', 'Kite', 'Hexagon', 'Octagon', 'Briolette', 'Taper',
];

const numText = (v) => {
  const m = String(v ?? '').match(/\d+(\.\d+)?/);
  return m ? m[0] : '';
};
const karatLabel = (k) => (numText(k) ? `${numText(k)}K` : '');
const estimateValue = (estimate, field) => estimate?.changes?.find((c) => c.field === field)?.to ?? null;

/** Rupees from an estimate amount ("₹17,000", "₹1,23,000.50", 17000); null when there is none. */
function amountFrom(v) {
  if (typeof v === 'number') return v > 0 ? v : null;
  const n = Number(String(v ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}
const rateText = (amount, quantity) => String(+(amount / quantity).toFixed(2));

// The CAD team types estimate figures as free text, e.g. "14kt-4.00gm", "18KT-0.750gm", "0.399cts& Evil Eye -0.69cts",
// "46 Diamond & Evil Eye 1 pc". Taking the first number read the karat (14, 18) as the weight and dropped extra stones.

/** Grams from a weight text: the number marked g/gm/gram; else the first number that is not a karat ("14kt"). */
function gramsFrom(v) {
  const s = String(v ?? '');
  const g = s.match(/(\d+(?:\.\d+)?)\s*(?:g|gm|gms|grams?)\b/i);
  if (g) return g[1];
  return numText(s.replace(/\d+(?:\.\d+)?\s*(?:k|kt|karat)\b/gi, ' '));
}

/** "0.399cts& Evil Eye -0.69cts" → ["0.399cts", "Evil Eye -0.69cts"]: one part per stone, in the order CAD wrote them. */
const stoneParts = (v) => String(v ?? '').split(/\s*(?:&|\+|,|\band\b)\s*/i).map((p) => p.trim()).filter(Boolean);
/** The stone's name in a part ("Evil Eye"), without numbers and units. */
const stoneLabel = (p) => String(p ?? '')
  .replace(/\d+(?:\.\d+)?/g, ' ')
  .replace(/\b(?:cts?|carats?|pcs?|pieces?|nos?)\b\.?/gi, ' ')
  .replace(/[^a-z ]/gi, ' ')
  .replace(/\s+/g, ' ')
  .trim();
const isDiamondLabel = (label) => !label || /diamond|lgd|solitaire/i.test(label);

/**
 * Stones of an estimate: carat and pieces texts are paired part by part. Diamond parts (or unnamed ones) are diamond
 * rows; other named stones (evil eye, ruby…) are gemstone rows, with their pieces and carat in the name.
 */
function stonesFrom(caratText, piecesText) {
  const carats = stoneParts(caratText);
  const pieces = stoneParts(piecesText);
  const diamonds = [];
  const gemstones = [];
  for (let i = 0; i < Math.max(carats.length, pieces.length); i++) {
    const label = stoneLabel(carats[i]) || stoneLabel(pieces[i]);
    const carat = numText(carats[i]);
    const count = numText(pieces[i]);
    if (!carat && !count) continue;
    if (isDiamondLabel(label) || /diamond/i.test(label)) diamonds.push({ carat, pieces: count });
    else gemstones.push({ shape: [label, count && `${count} pc`, carat && `${carat} ct`].filter(Boolean).join(' · '), weight: carat, color: '', rate: '' });
  }
  return { diamonds, gemstones };
}

/** A Gemstone-panel row from CAD figures; the rate is the CAD price over the weight, so the total matches it. */
function gemRow(name, carat, pieces, price) {
  return {
    shape: [name, pieces && `${pieces} pc`].filter(Boolean).join(' · '),
    weight: carat,
    color: '',
    rate: price && Number(carat) > 0 ? rateText(price, Number(carat)) : '',
  };
}

/** Gemstone-panel rows from the request's gemstone rows ("NA" parts left out). */
function requestedGemstones(specs) {
  return (withoutNA('gemstone_details', specs.gemstone_details) ?? []).map((g) => ({
    shape: [[g.type, g.shape].filter(Boolean).join(', '), g.pieces != null && `${g.pieces} pc`].filter(Boolean).join(' · '),
    weight: g.weight == null ? '' : String(g.weight),
    color: [g.color, g.clarity].filter(Boolean).join(' / '),
    rate: '',
  }));
}

const isDiamond = (stone) => /diamond|lgd|solitaire/i.test(`${stone.group ?? ''} ${stone.type ?? ''}`) || stone.groupId === 112;
const stoneQuality = (stone) => [stone.color, stone.quality].filter(Boolean).join('-');

/**
 * Figures in order of authority:
 *  1. the workflow team's final details (its own weights, rates, stones and labour — exactly what it quoted);
 *  2. otherwise the latest estimate round's weights, with the gold rate locked when the order was confirmed;
 *  3. otherwise today's OrnaVerse metal rate (filled in by the dialog).
 */
export function initialQuote(product, ticket, saved = {}) {
  const est = product.g2d_estimates?.[0];
  const specs = { ...(product.requested_specs ?? {}), ...(product.specs ?? {}) };
  const description = specs.description ?? product.order_details?.description ?? '';
  const final = product.final_details;

  if (final?.metal || final?.stones?.length) {
    const metal = final.metal ?? {};
    const stones = final.stones ?? [];
    const labour = final.labour ?? {};
    const metalWeight = metal.weight ?? final.lineItem?.weight ?? '';
    const labourRate = labour.ratePerGram ?? labour.rate ?? '';
    const labourWeight = labour.applied === false ? ''
      : (labour.type === 'per_gram' || !labour.amount ? metalWeight : (Number(labourRate) ? Number(labour.amount) / Number(labourRate) : metalWeight));
    return {
      source: 'final',
      diamonds: stones.filter(isDiamond).map((st) => ({
        shape: st.shape ?? '', quality: stoneQuality(st), carat: String(st.weight ?? st.weight_ct ?? ''),
        pieces: String(st.pieces ?? ''), rate: String(st.rate ?? ''),
      })),
      gemstones: stones.filter((st) => !isDiamond(st)).map((st) => ({
        shape: [st.shape, st.type ?? st.group].filter(Boolean).join(', '), weight: String(st.weight ?? st.weight_ct ?? ''),
        color: stoneQuality(st), rate: String(st.rate ?? ''),
      })),
      metal: {
        karat: karatLabel(metal.karat ?? specs.karat), weight: String(metalWeight),
        color: metal.color ?? specs.metal ?? '', rate: String(metal.rate ?? ''),
      },
      making: { weight: labourWeight === '' ? '' : String(+Number(labourWeight).toFixed(3)), rate: String(labourRate) },
      discounts: offersFrom(description),
    };
  }

  const text = [specs.requirement_notes, specs.description].filter(Boolean).join(' ');
  const textShape = SHAPES.find((sh) => new RegExp(`\\b${sh}\\b`, 'i').test(text)) ?? '';
  const stones = stonesFrom(
    estimateValue(est, 'Diamond weight (ct)') ?? specs.diamond_weight,
    estimateValue(est, 'Diamond pieces') ?? specs.diamond_pieces,
  );
  const weight = gramsFrom(estimateValue(est, 'Gold weight (g)') ?? specs.gold_weight);
  const lockedRate = product.order_details?.gold_rate ?? ticket?.order_details?.gold_rate ?? null;
  // The store's own stone rows from the request, for what the CAD estimate leaves out (shape, colour, clarity, names).
  const requestDiamonds = withoutNA('diamond_details', specs.diamond_details) ?? [];
  const requestGems = withoutNA('gemstone_details', specs.gemstone_details) ?? [];
  const distinct = (values) => [...new Set(values.filter(Boolean))].join(' / ');
  const shape = textShape || distinct(requestDiamonds.map((d) => d.shape));
  const quality = estimateValue(est, 'Colour / clarity') ?? specs.color_clarity
    ?? distinct(requestDiamonds.map((d) => [d.color, d.clarity].filter(Boolean).join('-')));
  // Other stones CAD typed into the Diamond fields ("46 Diamond & Evil Eye 1 pc") share the diamond price.
  const sharesDiamondPrice = stones.gemstones.length > 0;

  // The CAD team quotes the diamond and making as amounts ("Diamond price ₹17,000", "Making charge ₹5,000"); the
  // quote works in weight × rate, so the rate is the amount over the weight and the quote's totals match the
  // estimate. A diamond price is only spread over the diamonds when no other stone shares it.
  const diamondPrice = amountFrom(estimateValue(est, 'Diamond price') ?? specs.diamond_price);
  const makingCharge = amountFrom(estimateValue(est, 'Making charge') ?? specs.making_charge);
  const goldPrice = amountFrom(estimateValue(est, 'Gold price') ?? specs.gold_price);
  // Gemstones: the workflow's own gemstone fields if it sends any; otherwise, when the request names a gemstone
  // and no diamond (e.g. "0.50CT NATURAL EMERALD STONE IN CENTRE"), the figures typed into the Diamond fields are
  // that gemstone and move to the Gemstone panel.
  const gemFields = gemstoneFields(est, specs);
  const gemName = gemstoneOnlyName(specs.requirement_notes, specs.description, specs.remarks, est?.note);
  let gemFromCad = null;
  if (gemFields) {
    const asked = requestGems[0];
    const name = gemFields.name ?? (asked ? [asked.type, asked.shape].filter(Boolean).join(', ') : null) ?? gemName ?? 'Gemstone';
    stones.gemstones.push({
      ...gemRow(name, numText(gemFields.weight), numText(gemFields.pieces), amountFrom(gemFields.price)),
      color: asked ? [asked.color, asked.clarity].filter(Boolean).join(' / ') : '',
    });
    gemFromCad = 'workflow';
  } else if (gemName && stones.diamonds.length) {
    const carat = stones.diamonds.reduce((t, d) => t + (Number(d.carat) || 0), 0);
    const pieces = stones.diamonds.reduce((t, d) => t + (Number(d.pieces) || 0), 0);
    stones.gemstones.unshift(gemRow(gemName, carat ? String(+carat.toFixed(3)) : '', pieces ? String(pieces) : '', amountFrom(estimateValue(est, 'Diamond price') ?? specs.diamond_price)));
    stones.diamonds.length = 0;
    gemFromCad = 'diamond-fields';
  }

  // Gemstones the store asked for on the request (gemstone / shape / weight / clarity) fill the Gemstone panel when
  // the CAD estimate has none; the rate is left for the store to enter.
  if (!stones.gemstones.length) stones.gemstones.push(...requestedGemstones(specs));

  const diamondCarat = stones.diamonds.reduce((t, d) => t + (Number(d.carat) || 0), 0);
  const cad = {
    diamond: diamondPrice && diamondCarat > 0 && !sharesDiamondPrice ? rateText(diamondPrice, diamondCarat) : null,
    gemstone: gemFromCad,
    making: makingCharge && Number(weight) > 0 ? rateText(makingCharge, Number(weight)) : null,
    // The gold price CAD quoted, as a rate per gram — used unless the order already locked a gold rate.
    metal: !lockedRate && goldPrice && Number(weight) > 0 ? rateText(goldPrice, Number(weight)) : null,
  };
  return {
    source: lockedRate ? 'confirmed' : 'estimate',
    cad,
    // The customer sent the latest estimate back: its figures may change in the next round.
    rejectedRound: est?.customer_decision === 'rejected' ? est.round ?? null : null,
    diamonds: stones.diamonds.map((d, i) => ({
      shape: i === 0 ? shape : '', quality: i === 0 ? quality : '', carat: d.carat, pieces: d.pieces, rate: cad.diamond ?? saved.diamond ?? '',
    })),
    metal: { karat: karatLabel(specs.karat), weight, color: specs.metal ?? '', rate: lockedRate ? String(lockedRate) : (cad.metal ?? '') },
    gemstones: stones.gemstones,
    making: { weight, rate: cad.making ?? saved.making ?? '' },
    discounts: offersFrom(description),
  };
}

const ESTIMATE_PRICE_FIELDS = [
  ['Gold price', 'gold_price'], ['Diamond price', 'diamond_price'], ['Gemstone price', 'gemstone_price'],
  ['Making charge', 'making_charge'],
];

/** The sum of the prices in one estimate round (all GST-exclusive), rounded to the rupee; null when it has none. */
export function roundTotal(estimate, fallback = {}) {
  const amounts = ESTIMATE_PRICE_FIELDS.map(([field, key]) => amountFrom(estimateValue(estimate, field) ?? fallback[key])).filter((n) => n != null);
  return amounts.length ? Math.round(amounts.reduce((t, n) => t + n, 0)) : null;
}

/**
 * The total the CAD team quoted for a product, excluding GST: the latest estimate round's gold + diamond + gemstone +
 * making prices (the panel's specs as fallback); null when the estimate has no prices.
 */
export function estimateTotal(product) {
  return roundTotal(product?.g2d_estimates?.[0], product?.specs ?? {});
}

/**
 * The workflow's total for a product, excluding GST. Once the panel has saved the final details its own sub total
 * (`estimation.sub_total`) is the figure; before that it is the latest estimate's total. Null when neither exists.
 */
export function workflowTotal(product) {
  const est = product?.estimation;
  const final = amountFrom(product?.final_details?.subTotal ?? est?.sub_total ?? est?.subTotal);
  if (final != null) return { amount: Math.round(final * 100) / 100, source: 'final' };
  const estimate = estimateTotal(product);
  return estimate != null ? { amount: estimate, source: 'estimate' } : null;
}

export const WORKFLOW_TOTAL_LABELS = {
  final: 'Workflow total from final details (excl. GST)',
  estimate: 'Workflow estimate total (excl. GST)',
};
