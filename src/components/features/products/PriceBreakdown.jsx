'use client';

import { Receipt } from 'lucide-react';
import { formatAmount as money } from '@/lib/priceUtils';

function Segment({ label, value, muted = false, subtitle, negative = false }) {
  return (
    <div
      className={[
        'flex min-w-26 flex-1 justify-between basis-24 flex-col gap-1 rounded-xl px-3 py-2.5',
        muted ? 'bg-muted/40' : 'bg-muted/70',
      ].join(' ')}
    >
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className="text-sm font-bold tabular-nums text-foreground">
        {negative && num(value) > 0 ? `−${money(value)}` : money(value)}
      </span>
      {subtitle && (
        <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
          {subtitle}
        </span>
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
  const name = isMetal
    ? (c.metal_name || 'Metal')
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
              <p className="text-sm font-bold tabular-nums text-foreground">{money(l.amount)}</p>
              {l.discount > 0 && (
                <p className="text-[11px] font-semibold tabular-nums text-[#86352E]">−{money(l.discount)}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * @param {{ priced: object|null, showComponents?: boolean }} props
 */
export default function PriceBreakdown({ priced, showComponents = false }) {
  if (!priced) return null;
  const materials = showComponents && Array.isArray(priced.item_components)
    ? priced.item_components.filter((c) => num(c.amount) > 0 || num(c.weight) > 0).map(materialLine)
    : [];
  const labour = showComponents && Array.isArray(priced.item_operations)
    ? priced.item_operations.filter((o) => num(o.amount) > 0).map(labourLine)
    : [];
  const hasLines = materials.length > 0 || labour.length > 0;
  const discount = num(priced.discount);
  const materialSegments = [
    { label: 'Metal',        value: priced.metal_amount,       subtitle: priced.net_weight > 0 ? `${priced.net_weight} g` : null },
    { label: 'Diamond',      value: priced.diamond_amount,      subtitle: priced.diamond_pieces > 0 ? `${priced.diamond_pieces} pcs · ${priced.diamond_weight} ct` : null },
    { label: 'Stone',        value: priced.stone_amount,        subtitle: priced.stone_pieces > 0 ? `${priced.stone_pieces} pcs · ${priced.stone_weight} ct` : null },
    { label: 'Colour Stone', value: priced.color_stone_amount,  subtitle: priced.color_stone_pieces > 0 ? `${priced.color_stone_pieces} pcs · ${priced.color_stone_weight} ct` : null },
    { label: 'Other',        value: priced.other_amount,        subtitle: priced.other_pieces > 0 ? `${priced.other_pieces} pcs · ${priced.other_weight} ct` : null },
  ].filter((s) => s.value > 0);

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
          <Segment key={s.label} label={s.label} value={s.value} subtitle={showComponents ? s.subtitle : null} />
        ))}
        {priced.item_labour > 0 && (
          <Segment label="Making Charges" value={priced.item_labour} />
        )}
        <Segment label="Subtotal" value={priced.sub_total} muted />
        {hasLines && <Segment label="Discount" value={discount} muted negative />}
        <Segment label="Taxable Amount" value={priced.taxable_amount} muted />
        <Segment label="Tax (GST)" value={priced.tax_amount} muted />
      </div>

      {hasLines && (
        <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:px-5 sm:py-4">
          <LineList title="Materials · rate used" lines={materials} />
          <LineList title="Labour" lines={labour} />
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
