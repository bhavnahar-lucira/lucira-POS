'use client';

import { useId, useState } from 'react';
import { ChevronDown, Receipt } from 'lucide-react';
import { formatAmount as money } from '@/lib/priceUtils';

const pctText = (part, whole) => {
  const pct = whole > 0 ? (part / whole) * 100 : 0;
  return `${Number(pct.toFixed(pct < 10 ? 1 : 0)).toLocaleString('en-IN')}%`;
};

/** One material / making tile. With an offer on it: original struck through, the amount after it, and the %. */
function Segment({ label, value, subtitle, discount = 0 }) {
  const off = num(discount) > 0.009 ? num(discount) : 0;
  return (
    <div className="flex min-w-26 flex-1 basis-24 flex-col justify-between gap-1 rounded-xl bg-muted/70 px-3 py-2.5">
      <span className="flex items-center justify-between gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
        {off > 0 && (
          <span className="rounded-md bg-[#86352E]/10 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#86352E]">
            −{pctText(off, num(value))}
          </span>
        )}
      </span>
      {off > 0 ? (
        <span className="flex flex-col">
          <span className="text-[11px] font-medium tabular-nums text-muted-foreground line-through">{money(value)}</span>
          <span className="text-sm font-bold tabular-nums text-foreground">{money(num(value) - off)}</span>
        </span>
      ) : (
        <span className="text-sm font-bold tabular-nums text-foreground">{money(value)}</span>
      )}
      {subtitle && (
        <span className="text-[10px] font-medium tabular-nums text-muted-foreground">{subtitle}</span>
      )}
    </div>
  );
}

// ── Line detail (display only) ───────────────────────────────────────────────────────────────────────
// The priced row from SetSalesItems carries its own material lines (item_components) and labour lines
// (item_operations), each with the rate and amount OrnaVerse used — the same figures OrnaVerse POS shows in its
// Components / Operations tabs. Only the product page passes such a row; the cart's summed breakdown has no
// lines, so nothing below renders there.
const METAL = 12;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const trimNum = (v, digits = 3) => Number(num(v).toFixed(digits)).toLocaleString('en-IN', { maximumFractionDigits: digits });

/** The unit the rate was charged on, read back from the line itself: amount = rate × weight, × pieces, or flat. */
function rateBasis(line, weightUnit) {
  const rate = num(line.rate);
  const amount = num(line.amount);
  if (!(rate > 0) || !(amount > 0)) return null;
  const near = (x) => x > 0 && Math.abs(x - amount) <= Math.max(1, amount * 0.01);
  if (near(rate * num(line.weight))) return weightUnit;
  if (near(rate * num(line.pieces))) return 'pc';
  return null;
}

function rateText(line, weightUnit) {
  if (!(num(line.rate) > 0)) return null;
  const basis = rateBasis(line, weightUnit);
  return `${money(line.rate)}${basis ? `/${basis}` : ''}`;
}

function materialLine(c) {
  const isMetal = c.base_item_id === METAL;
  const unit = isMetal ? 'g' : 'ct';
  // OrnaVerse often sends metal_name as the text "NA": fall back to the item code ("GOLD" → "Gold").
  const known = (v) => (v && v !== 'NA' ? v : null);
  const titleCase = (v) => (v ? v.charAt(0).toUpperCase() + v.slice(1).toLowerCase() : null);
  const name = isMetal
    ? (known(c.metal_name) || titleCase(known(c.item_code)) || 'Metal')
    : (c.type_name && c.type_name !== 'NA' ? c.type_name : c.item_group_name || 'Stone');
  const qty = [
    !isMetal && num(c.pieces) > 0 ? `${num(c.pieces)} pc${num(c.pieces) > 1 ? 's' : ''}` : null,
    num(c.weight) > 0 ? `${trimNum(c.weight)} ${unit}` : null,
  ].filter(Boolean).join(' · ');
  return {
    title: c.is_center_stone ? `${name} · centre stone` : name,
    detail: [c.attribute, c.item_code].filter((v) => v && v !== 'NA').join(' · '),
    qty,
    rate: rateText(c, unit),
    amount: num(c.amount),
    discount: num(c.discount),
  };
}

function labourLine(o) {
  return {
    title: o.operation_name || 'Labour',
    detail: o.item_group_name && o.item_group_name !== 'NA' ? o.item_group_name : null,
    qty: num(o.weight) > 0 && rateBasis(o, 'g') === 'g' ? `${trimNum(o.weight)} g` : null,
    rate: rateText(o, 'g'),
    amount: num(o.amount),
    discount: num(o.discount),
  };
}

function LineList({ title, lines }) {
  if (!lines.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</p>
      <ul className="flex flex-col divide-y divide-border/70 overflow-hidden rounded-xl bg-muted/40">
        {lines.map((l, i) => (
          <li key={i} className="flex items-start justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">{l.title}</p>
              {l.detail && <p className="wrap-break-word text-[11px] text-muted-foreground">{l.detail}</p>}
              {(l.qty || l.rate) && (
                <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                  {[l.qty, l.rate && `@ ${l.rate}`].filter(Boolean).join(' ')}
                </p>
              )}
            </div>
            <div className="shrink-0 text-right">
              {l.discount > 0.009 ? (
                <>
                  <p className="text-[11px] font-medium tabular-nums text-muted-foreground line-through">{money(l.amount)}</p>
                  <p className="text-[11px] font-semibold tabular-nums text-[#86352E]">
                    −{money(l.discount)} ({pctText(l.discount, l.amount)})
                  </p>
                  <p className="text-sm font-bold tabular-nums text-foreground">{money(l.amount - l.discount)}</p>
                </>
              ) : (
                <p className="text-sm font-bold tabular-nums text-foreground">{money(l.amount)}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Offers (display only) ────────────────────────────────────────────────────────────────────────────
// After an offer, OrnaVerse keeps every material and labour line at its ORIGINAL amount and puts the offer's
// share next to it (`discount`); the row's own `discount` is the total, so whatever is not on a line was given
// on the bill value. Each offer applied also comes back as one row (invoice_promotions) with the % it used and
// the price part it works on (discount_calc_on: 3 diamond / stone value, 6 making, 8 bill value) — that is how
// an offer is named against a line here. (Read live 2026-12-30: DIADIS30 / DiamondMG2D / Additional3.)
const STONE_TILES = ['diamond_amount', 'stone_amount', 'color_stone_amount', 'other_amount'];
const CALC_ON_PART = { 3: 'stones', 6: 'making', 8: 'bill' };

/** The discount on each tile (metal, each stone kind, making) and on the bill value, from the priced row. */
function offerSplit(priced) {
  const comps = Array.isArray(priced.item_components) ? priced.item_components : [];
  const ops = Array.isArray(priced.item_operations) ? priced.item_operations : [];
  const byTile = { metal_amount: 0, item_labour: 0 };
  let unplaced = 0;

  for (const c of comps) if (c.base_item_id === METAL) byTile.metal_amount += num(c.discount);
  for (const o of ops) byTile.item_labour += num(o.discount);

  // Stones: one stone tile takes all of it; several are matched by amount (a kind's lines add up to its tile).
  const stoneTiles = STONE_TILES.filter((k) => num(priced[k]) > 0);
  const stones = comps.filter((c) => c.base_item_id !== METAL);
  if (stoneTiles.length === 1) {
    byTile[stoneTiles[0]] = stones.reduce((sum, c) => sum + num(c.discount), 0);
  } else if (stoneTiles.length > 1) {
    const groups = new Map();
    for (const c of stones) {
      const key = c.type_name || c.item_group_id || 'stone';
      const g = groups.get(key) ?? { amount: 0, discount: 0 };
      g.amount += num(c.amount);
      g.discount += num(c.discount);
      groups.set(key, g);
    }
    for (const g of groups.values()) {
      const tile = stoneTiles.find((k) => Math.abs(num(priced[k]) - g.amount) <= 1);
      if (tile) byTile[tile] = (byTile[tile] ?? 0) + g.discount;
      else unplaced += g.discount;
    }
  }

  const onLines = Object.values(byTile).reduce((a, b) => a + b, 0) + unplaced;
  const bill = Math.max(0, num(priced.discount) - onLines);
  return { byTile, unplaced, bill: bill > 0.009 ? bill : 0 };
}

/** The applied offers on one price part, with the % OrnaVerse used and their amount (whole document). */
function partOffers(promotions, part) {
  const rows = (promotions ?? []).filter((p) => CALC_ON_PART[p.discount_calc_on] === part && num(p.promotion_amount) > 0);
  const label = rows
    .map((p) => [p.promotion_code || p.promotion_name, num(p.promotion_percent) > 0 ? `${num(p.promotion_percent)}%` : null].filter(Boolean).join(' · '))
    .filter(Boolean);
  return { label: [...new Set(label)].join(' + '), amount: rows.reduce((sum, p) => sum + num(p.promotion_amount), 0) };
}

/**
 * The offer rows for one price part: the share the applied offers account for, named with their own %, and any
 * discount left over (e.g. carried from the booked order) as "Other discount". The offers' amounts are for the
 * whole document, so on a multi-line cart the line's discount is simply named after them.
 */
function partRows(key, label, lineDiscount, offers) {
  if (!(lineDiscount > 0.009)) return [];
  if (!offers.label) return [{ key, label, note: null, value: lineDiscount }];
  const named = Math.min(lineDiscount, offers.amount);
  const rest = lineDiscount - named;
  return [
    { key, label, note: offers.label, value: named },
    rest > 0.009 && { key: `${key}-other`, label: `Other discount${label.startsWith('Offer on') ? ' on bill' : ` · ${label.replace(' offer', '').toLowerCase()}`}`, note: null, value: rest },
  ].filter(Boolean);
}

function BillRow({ label, note, value, tone = 'default' }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <span className="min-w-0">
        <span className={`block text-sm ${tone === 'offer' ? 'font-medium text-[#86352E]' : tone === 'strong' ? 'font-semibold text-foreground' : 'text-foreground'}`}>
          {label}
        </span>
        {note && <span className="block truncate text-[11px] text-muted-foreground">{note}</span>}
      </span>
      <span className={`shrink-0 text-sm tabular-nums ${tone === 'offer' ? 'font-semibold text-[#86352E]' : tone === 'strong' ? 'font-bold text-foreground' : 'font-medium text-foreground'}`}>
        {tone === 'offer' ? `−${money(value)}` : money(value)}
      </span>
    </div>
  );
}

/**
 * @param {{ priced: object|null, showComponents?: boolean }} props
 *   priced.promotions (optional): the offers applied (invoice_promotions rows), to name each discount.
 */
export default function PriceBreakdown({ priced, showComponents = false }) {
  // The material and labour lines (rate used) start hidden; tapping the row shows or hides them.
  const [showRates, setShowRates] = useState(false);
  const ratesId = useId();
  if (!priced) return null;
  const materials = showComponents && Array.isArray(priced.item_components)
    ? priced.item_components.filter((c) => num(c.amount) > 0 || num(c.weight) > 0).map(materialLine)
    : [];
  const labour = showComponents && Array.isArray(priced.item_operations)
    ? priced.item_operations.filter((o) => num(o.amount) > 0).map(labourLine)
    : [];
  const hasLines = materials.length > 0 || labour.length > 0;
  const split = offerSplit(priced);
  const materialSegments = [
    { key: 'metal_amount',       label: 'Metal',        value: priced.metal_amount,       subtitle: priced.net_weight > 0 ? `${priced.net_weight} g` : null },
    { key: 'diamond_amount',     label: 'Diamond',      value: priced.diamond_amount,      subtitle: priced.diamond_pieces > 0 ? `${priced.diamond_pieces} pcs · ${priced.diamond_weight} ct` : null },
    { key: 'stone_amount',       label: 'Stone',        value: priced.stone_amount,        subtitle: priced.stone_pieces > 0 ? `${priced.stone_pieces} pcs · ${priced.stone_weight} ct` : null },
    { key: 'color_stone_amount', label: 'Colour Stone', value: priced.color_stone_amount,  subtitle: priced.color_stone_pieces > 0 ? `${priced.color_stone_pieces} pcs · ${priced.color_stone_weight} ct` : null },
    { key: 'other_amount',       label: 'Other',        value: priced.other_amount,        subtitle: priced.other_pieces > 0 ? `${priced.other_pieces} pcs · ${priced.other_weight} ct` : null },
  ].filter((s) => s.value > 0);

  // The bill, top to bottom: original subtotal, each offer (which part, which offer and its %), then what is taxed.
  const stoneTileKeys = materialSegments.filter((s) => s.key !== 'metal_amount');
  const offerRows = [
    ...(split.byTile.metal_amount > 0.009
      ? [{ key: 'metal', label: 'Metal offer', note: null, value: split.byTile.metal_amount }]
      : []),
    // One stone kind (the usual case): named and checked against the offers; several kinds: one row each.
    ...(stoneTileKeys.length === 1
      ? partRows('stones', `${stoneTileKeys[0].label} offer`, (split.byTile[stoneTileKeys[0].key] ?? 0) + split.unplaced, partOffers(priced.promotions, 'stones'))
      : [
        ...stoneTileKeys.map((s) => ({ key: s.key, label: `${s.label} offer`, note: partOffers(priced.promotions, 'stones').label || null, value: split.byTile[s.key] ?? 0 })),
        { key: 'stones', label: 'Stone offer', note: null, value: split.unplaced },
      ]),
    ...partRows('making', 'Making charges offer', split.byTile.item_labour, partOffers(priced.promotions, 'making')),
    ...partRows('bill', 'Offer on bill value', split.bill, partOffers(priced.promotions, 'bill')),
  ].filter((r) => r && r.value > 0.009);
  const totalOff = offerRows.reduce((sum, r) => sum + r.value, 0);

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex items-center gap-2.5 border-b border-border bg-accent/5 px-4 py-3 sm:px-5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent">
          <Receipt size={14} aria-hidden="true" />
        </span>
        <h3 className="text-xs font-bold uppercase tracking-wide text-foreground sm:text-sm">
          Price Breakdown
        </h3>
      </div>

      <div className="flex flex-wrap gap-2 px-4 py-3 sm:gap-2.5 sm:px-5 sm:py-4">
        {materialSegments.map((s) => (
          <Segment key={s.label} label={s.label} value={s.value} discount={split.byTile[s.key]} subtitle={showComponents ? s.subtitle : null} />
        ))}
        {priced.item_labour > 0 && (
          <Segment label="Making Charges" value={priced.item_labour} discount={split.byTile.item_labour} />
        )}
      </div>

      <div className="mx-4 mb-3 rounded-xl bg-muted/40 px-3.5 py-1.5 sm:mx-5 sm:mb-4">
        <BillRow label={totalOff > 0 ? 'Subtotal (before offers)' : 'Subtotal'} value={priced.sub_total} />
        {offerRows.map((r) => (
          <BillRow key={r.key} label={r.label} note={r.note} value={r.value} tone="offer" />
        ))}
        {totalOff > 0 && (
          <div className="border-t border-border/70">
            <BillRow label={`After offers · you save ${money(totalOff)}`} value={priced.taxable_amount} tone="strong" />
          </div>
        )}
        <BillRow label="Tax (GST)" value={priced.tax_amount} />
      </div>

      {hasLines && (
        <div className="border-t border-border">
          <button
            type="button"
            onClick={() => setShowRates((v) => !v)}
            aria-expanded={showRates}
            aria-controls={ratesId}
            className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5"
          >
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Materials · rate used
            </span>
            <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
              {showRates ? 'Hide' : 'Show'}
              <ChevronDown
                size={14}
                aria-hidden="true"
                className={`transition-transform duration-200 ${showRates ? 'rotate-180' : ''}`}
              />
            </span>
          </button>
          {showRates && (
            <div id={ratesId} className="flex flex-col gap-3 px-4 pb-3 sm:px-5 sm:pb-4">
              <LineList title="Materials" lines={materials} />
              <LineList title="Labour" lines={labour} />
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-border bg-accent/5 px-4 py-3 sm:px-5">
        <span className="text-xs font-bold text-foreground sm:text-sm">Total (incl. GST)</span>
        <span className="text-base font-bold tabular-nums text-accent sm:text-lg">
          {money(priced.net_amount)}
        </span>
      </div>
    </div>
  );
}
