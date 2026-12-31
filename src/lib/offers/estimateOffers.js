// Works out, in the POS and without calling OrnaVerse, which automatic offers fit one priced piece and what they
// would take off: the figures the product page shows. Checkout still prices the bill with OrnaVerse's own
// calculator (Helper/ApplyPromotions); this is an estimate of the same rules.
//
// Rules as OrnaVerse applies them, checked against Helper/ApplyPromotions on 2026-12-30:
// - discount_calc_on picks the part an offer works on: 3 = diamond value, 6 = making, 8 = the bill incl. GST.
//   A part offer is split over that part's lines (each diamond line × %); a bill offer sits on the bill only.
// - promotion_rules are tiers: every rule in one group_no must hold, and that group's discount_percentage is used.
//   eligibility_calc_on 10 ("GoldToDiamondRatio") with discount_factor 2 (weight) is diamond ct ÷ gold weight (g):
//   0.38 ct on 2.644 g = 0.14 → 20%; 0.551 ct → 0.21 → 25%; 1.368 ct → 0.52 → 30% (pure gold weight does not fit).
// - operator_symbol: 1 >, 2 <, 3 ≥, 4 ≤, 5 =, 6 ≠ (OrnaVerse's RuleOperator enum).
// - A part offer is a % of the part's ORIGINAL value. A bill offer (8) is a % of the bill as it stands when it is applied, so the order matters: here part offers
//   go first and bill offers last (3% after the others: ₹979.31; first: ₹1,112.97 on the same piece).
// - OrnaVerse refuses a second offer on the same part and target (same discount_calc_on and applicable_on)
//   unless the offer is seasonal (promotion_scope 1) or a free product / gift voucher (promotion_type 2, 3).

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round(v * 100) / 100;

const METAL = 12;
const DIAMOND = 13;

export const CALC_ON = { NET: 1, METAL: 2, DIAMOND: 3, COLOR_STONE: 4, STONE: 5, LABOUR: 6, OTHER: 7, GROSS: 8, RATIO: 10, TAXABLE: 12, PIECES: 13 };

/** What an offer works on, in words, for the card. */
export const PART_LABEL = {
  1: 'bill value before GST',
  2: 'metal value',
  3: 'diamond value',
  4: 'colour stone value',
  5: 'stone value',
  6: 'making charges',
  7: 'other value',
  8: 'bill value incl. GST',
  12: 'taxable value',
};

const OPERATORS = {
  1: { test: (a, b) => a > b,  text: '>' },
  2: { test: (a, b) => a < b,  text: '<' },
  3: { test: (a, b) => a >= b, text: '≥' },
  4: { test: (a, b) => a <= b, text: '≤' },
  5: { test: (a, b) => a === b, text: '=' },
  6: { test: (a, b) => a !== b, text: '≠' },
};

const stoneKind = (c) => {
  const t = String(c.type_name ?? '').toLowerCase();
  if (c.base_item_id === DIAMOND || t.includes('diamond')) return 'diamond';
  if (t.includes('colour') || t.includes('color')) return 'color_stone';
  return 'stone';
};

/** The component lines an offer on this part is spread over. */
function linesFor(calcOn, comps) {
  if (calcOn === CALC_ON.METAL) return comps.filter((c) => c.base_item_id === METAL);
  const stones = comps.filter((c) => c.base_item_id !== METAL);
  if (calcOn === CALC_ON.DIAMOND) return stones.filter((c) => stoneKind(c) === 'diamond');
  if (calcOn === CALC_ON.COLOR_STONE) return stones.filter((c) => stoneKind(c) === 'color_stone');
  if (calcOn === CALC_ON.STONE) return stones.filter((c) => stoneKind(c) === 'stone');
  return [];
}

/** A part's original value: OrnaVerse takes a part offer's % of the full amount, even when the line already has
 *  a discount (making 20% = ₹1,057.60 of ₹5,288 on a line already carrying one). */
const partValue = (lines) => lines.reduce((sum, l) => sum + num(l.amount), 0);

/** A measure a tier rule compares; null when this POS cannot work it out (checkout will). */
function measure(calcOn, factor, state) {
  switch (calcOn) {
    case CALC_ON.RATIO: {
      if (factor !== 2) return null;
      const gold = num(state.priced.net_weight);
      return gold > 0 ? num(state.priced.diamond_weight) / gold : null;
    }
    case CALC_ON.GROSS:   return state.taxable * (1 + state.taxRate);
    case CALC_ON.NET:
    case CALC_ON.TAXABLE: return state.taxable;
    case CALC_ON.LABOUR:  return partValue(state.ops);
    case CALC_ON.PIECES:  return 1;
    case CALC_ON.METAL:
    case CALC_ON.DIAMOND:
    case CALC_ON.COLOR_STONE:
    case CALC_ON.STONE:   return partValue(linesFor(calcOn, state.comps));
    default:              return null;
  }
}

/** The tier groups of an offer, in order, each with its conditions and the % it gives. */
export function tiersOf(promo) {
  const groups = new Map();
  for (const r of promo.promotion_rules ?? []) {
    const g = groups.get(r.group_no) ?? { group: r.group_no, rules: [], pct: num(r.discount_percentage), amount: num(r.discount_amount) };
    g.rules.push(r);
    groups.set(r.group_no, g);
  }
  return [...groups.values()].sort((a, b) => a.group - b.group);
}

/** Short text of a tier's range for a ratio, e.g. "under 0.20", "0.20 – 0.50", "0.50 and above". */
export function tierRangeText(tier) {
  const lows = tier.rules.filter((r) => r.operator_symbol === 1 || r.operator_symbol === 3).map((r) => num(r.value));
  const highs = tier.rules.filter((r) => r.operator_symbol === 2 || r.operator_symbol === 4).map((r) => num(r.value));
  const low = lows.length ? Math.max(...lows) : null;
  const high = highs.length ? Math.min(...highs) : null;
  const upTo = tier.rules.some((r) => r.operator_symbol === 4 && num(r.value) === high);
  const f = (v) => v.toFixed(2);
  if (low && high != null) return `${f(low)} – ${f(high)}`;
  if (high != null) return `${upTo ? 'up to' : 'under'} ${f(high)}`;
  if (low != null) return `${f(low)} and above`;
  return '';
}

function canStack(promo, chosen) {
  const exempt = (p) => num(p.promotion_scope) === 1 || [2, 3].includes(num(p.promotion_type));
  if (exempt(promo)) return null;
  return chosen.find((p) => !exempt(p)
    && num(p.discount_calc_on) === num(promo.discount_calc_on)
    && num(p.applicable_on) === num(promo.applicable_on)) ?? null;
}

const PART_FIRST = (p) => (num(p.discount_calc_on) === CALC_ON.GROSS || num(p.discount_calc_on) === CALC_ON.NET || num(p.discount_calc_on) === CALC_ON.TAXABLE ? 1 : 0);

/**
 * @param {object} priced  one priced piece (SetSalesItems row: item_components, item_operations, sub_total …)
 * @param {object[]} promotions  active automatic offers (Promotion/List rows, code_required false)
 * @param {{ itemGroupId?: number }} [opts]  item group, when the row has none of its own
 * @returns {{ offers: object[], withOffers: object|null, saving: number }}
 *   offers[].status: 'applies' | 'min_bill' (fits once the bill reaches the minimum) | 'no_tier' | 'blocked' | 'unknown'
 */
export function estimateOffers(priced, promotions, { itemGroupId } = {}) {
  if (!priced || !(num(priced.sub_total) > 0)) return { offers: [], withOffers: null, saving: 0 };
  const group = num(priced.item_group_id) || num(itemGroupId)
    || num((priced.item_operations ?? []).find((o) => o.item_group_id)?.item_group_id);

  const fits = (promotions ?? []).filter((p) => {
    if (num(p.promotion_type) !== 1) return false; // only plain discounts can be worked out here
    const details = p.promotion_details ?? [];
    return details.length === 0 || details.some((d) => num(d.item_group_id) === group);
  }).sort((a, b) => PART_FIRST(a) - PART_FIRST(b));

  const baseTaxable = num(priced.taxable_amount) || num(priced.sub_total) - num(priced.discount);
  const taxRate = baseTaxable > 0 ? num(priced.tax_amount) / baseTaxable : 0;
  const state = {
    priced,
    taxRate,
    taxable: baseTaxable,
    comps: (priced.item_components ?? []).map((c) => ({ ...c, discount: num(c.discount) })),
    ops: (priced.item_operations ?? []).map((o) => ({ ...o, discount: num(o.discount) })),
    headerExtra: 0,
  };
  const billBefore = r2(baseTaxable * (1 + taxRate));
  const chosen = [];
  const applied = [];

  const offers = fits.map((promo) => {
    const calcOn = num(promo.discount_calc_on);
    const out = {
      id: promo.promotion_id,
      code: promo.promotion_code,
      name: promo.promotion_name,
      calcOn,
      part: PART_LABEL[calcOn] ?? 'value',
      pct: null,
      amount: 0,
      base: null,
      tiers: [],
      ratio: null,
      minBill: num(promo.minimum_sales_amount),
      status: 'applies',
      blockedBy: null,
    };

    const clash = canStack(promo, chosen);
    if (clash) return { ...out, status: 'blocked', blockedBy: clash.promotion_code };

    // Tiered offers: the first group whose every rule holds.
    let pct = num(promo.discount_percentage);
    let flat = num(promo.discount_on) === 1 ? num(promo.discount_amount) : 0;
    const tiers = tiersOf(promo);
    if (tiers.length) {
      let unknown = false;
      const hit = tiers.find((t) => t.rules.every((r) => {
        const v = measure(num(r.eligibility_calc_on), num(r.discount_factor), state);
        if (v == null || !OPERATORS[r.operator_symbol]) { unknown = true; return false; }
        return OPERATORS[r.operator_symbol].test(v, num(r.value));
      }));
      const ratioRule = tiers[0].rules.find((r) => num(r.eligibility_calc_on) === CALC_ON.RATIO);
      out.ratio = ratioRule ? measure(CALC_ON.RATIO, num(ratioRule.discount_factor), state) : null;
      out.tiers = tiers.map((t) => ({ group: t.group, pct: t.pct, amount: t.amount, range: tierRangeText(t), current: t === hit }));
      if (!hit) return { ...out, status: unknown ? 'unknown' : 'no_tier' };
      pct = hit.pct;
      if (num(promo.discount_on) === 1) flat = hit.amount;
    }

    // Base: a part's original value; the bill as it stands after the offers before it.
    const lines = calcOn === CALC_ON.LABOUR ? state.ops : linesFor(calcOn, state.comps);
    const isBill = [CALC_ON.GROSS, CALC_ON.NET, CALC_ON.TAXABLE].includes(calcOn);
    const base = isBill
      ? (calcOn === CALC_ON.GROSS ? state.taxable * (1 + taxRate) : state.taxable)
      : partValue(lines);
    if (!isBill && !lines.length) return { ...out, status: 'unknown' };
    if (!(base > 0)) return { ...out, status: 'no_tier' };

    let amount = flat > 0 ? Math.min(flat, base) : base * (pct / 100);
    if (num(promo.discount_on) === 3 && num(promo.discount_amount) > 0) amount = Math.min(amount, num(promo.discount_amount));
    amount = r2(amount);
    Object.assign(out, { pct: flat > 0 ? null : pct, amount, base: r2(base) });

    // Minimum bill (incl. GST, before offers): this piece alone may fall short; the rest of the bill can make it up.
    if (out.minBill > 0 && billBefore < out.minBill) return { ...out, status: 'min_bill' };

    if (isBill) {
      state.headerExtra += amount;
    } else {
      for (const l of lines) l.discount = r2(l.discount + amount * (num(l.amount) / base));
    }
    state.taxable = r2(state.taxable - amount);
    chosen.push(promo);
    applied.push({ promotion_code: promo.promotion_code, promotion_name: promo.promotion_name, promotion_amount: amount, promotion_percent: out.pct ?? 0, discount_calc_on: calcOn });
    return out;
  });

  const saving = r2(applied.reduce((sum, a) => sum + a.promotion_amount, 0));
  if (!(saving > 0)) return { offers, withOffers: null, saving: 0 };

  const taxable = r2(state.taxable);
  const tax = r2(taxable * taxRate);
  const withOffers = {
    ...priced,
    item_components: state.comps,
    item_operations: state.ops,
    discount: r2(num(priced.discount) + saving),
    taxable_amount: taxable,
    tax_amount: tax,
    net_amount: r2(taxable + tax),
    promotions: applied,
  };
  return { offers, withOffers, saving };
}
