'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { deriveSpecFields } from './ProductSpecifications';
import { useProductDetail } from '@/hooks/products/useProductDetail';
import { getStockPieces } from '@/services/inventoryService';
import { priceStockPiecesForSale } from '@/services/pricingService';
import { QUERY_KEYS } from '@/constants/queryKeys';
import APP_CONFIG from '@/constants/appConfig';
import { formatPrice, formatAmountOrNull } from '@/lib/priceUtils';
import { stockAgeDays, formatDays } from '@/lib/inventory/stockAge';
import { AgeBadge } from '@/components/features/branch-transfer/stockRequestUi';

// Every row deriveSpecFields can produce, in display order — the price
// breakup fields are the extra ones (per physical piece, from its own
// priced row, not part of deriveSpecFields since that's shared with the
// single-item PDP view, which shows price separately via PriceBreakdown —
// same field names/grouping as that component, so the two stay consistent).
// A row only renders if at least one piece actually has a value for it (see
// visibleRows below) — most items won't have gemstone fields, for one.
//
// TRANSPOSED layout (rows = attributes, columns = pieces) — reported
// directly (2026-10-12): the original piece-per-row/spec-per-column table
// needed heavy horizontal scrolling to read a single piece's full spec
// (34+ possible columns). Flipping the axes means each attribute reads
// top-to-bottom in one place, and horizontal scroll only ever applies
// across PIECES (typically a handful), not across every possible spec.
const ROW_DEFS = [
  // 'sku' deliberately not a row — it's already each piece's own column
  // header below.
  { key: 'metalAmount',     label: 'Metal Amount' },
  { key: 'diamondAmount',   label: 'Diamond Amount' },
  { key: 'stoneAmount',     label: 'Stone Amount' },
  { key: 'colorStoneAmount', label: 'Colour Stone Amount' },
  { key: 'otherAmount',     label: 'Other Amount' },
  { key: 'makingCharges',   label: 'Making Charges' },
  { key: 'subtotal',        label: 'Subtotal' },
  { key: 'taxableAmount',   label: 'Taxable Amount' },
  { key: 'taxAmount',       label: 'Tax (GST)' },
  { key: 'price',           label: 'Total Price' },
  { key: 'metalPurity',    label: 'Purity' },
  { key: 'metalColor',     label: 'Metal Color' },
  { key: 'metalType',      label: 'Metal Type' },
  { key: 'netWeight',      label: 'Net Wt' },
  { key: 'grossWeight',    label: 'Gross Wt' },
  { key: 'height',         label: 'Height' },
  { key: 'width',          label: 'Width' },
  { key: 'length',         label: 'Length' },
  { key: 'depth',          label: 'Depth' },
  { key: 'stoneWeight',    label: 'Stone Wt' },
  { key: 'diamondWeight',  label: 'Diamond Wt' },
  { key: 'pointerCt',      label: 'Diamond (ct)' },
  { key: 'diamondPieces',  label: 'Diamond Qty' },
  { key: 'diamondCarats',  label: 'Diamond Carat' },
  { key: 'diamondShape',   label: 'Diamond Shape' },
  { key: 'diamondQuality', label: 'Diamond Quality' },
  { key: 'stonePieces',    label: 'Stone Pieces' },
  { key: 'otherPieces',    label: 'Other Pieces' },
  { key: 'otherWeight',    label: 'Other Weight' },
  { key: 'gemstoneType',   label: 'Gemstone Type' },
  { key: 'gemstoneName',   label: 'Gemstone' },
  { key: 'gemstoneShape',  label: 'Gemstone Shape' },
  { key: 'gemstoneColor',  label: 'Gemstone Colour' },
  { key: 'gemstoneSize',   label: 'Gemstone Size' },
  { key: 'gemstonePieces', label: 'Gemstone Qty' },
  { key: 'gemstoneWeight', label: 'Gemstone Wt' },
  { key: 'itemGroup',      label: 'Item Group' },
  { key: 'category',       label: 'Category' },
  { key: 'subCategory',    label: 'Sub-Category' },
  { key: 'collection',     label: 'Collection' },
  { key: 'brand',          label: 'Brand' },
  { key: 'hsn',            label: 'HSN Code' },
  { key: 'itemCode',       label: 'Item Code' },
];

// Full specifications, grouped. Prices are left out — the comparison above already shows them.
const SPEC_GROUPS = [
  { title: 'Metal', keys: ['metalPurity', 'metalColor', 'metalType', 'netWeight', 'grossWeight'] },
  { title: 'Diamonds', keys: ['diamondPieces', 'diamondCarats', 'diamondWeight', 'pointerCt', 'diamondShape', 'diamondQuality'] },
  { title: 'Gemstones & other stones', keys: ['gemstoneType', 'gemstoneName', 'gemstoneShape', 'gemstoneColor', 'gemstoneSize', 'gemstonePieces', 'gemstoneWeight', 'stonePieces', 'stoneWeight', 'otherPieces', 'otherWeight'] },
  { title: 'Size', keys: ['height', 'width', 'length', 'depth'] },
  { title: 'Product', keys: ['category', 'subCategory', 'collection', 'itemGroup', 'brand', 'hsn', 'itemCode'] },
];
const LABEL_BY_KEY = Object.fromEntries(ROW_DEFS.map((d) => [d.key, d.label]));

function FullSpecs({ rows }) {
  const groups = SPEC_GROUPS
    .map((g) => ({ ...g, keys: g.keys.filter((k) => rows.some((r) => r[k] != null)) }))
    .filter((g) => g.keys.length);
  const multi = rows.length > 1;
  return (
    <div className="flex flex-col gap-3">
      {groups.map((g) => (
        <section key={g.title} className="rounded-xl border border-border">
          <h3 className="border-b border-border bg-muted/40 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.title}</h3>
          {multi ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="sticky left-0 w-36 min-w-36 bg-background px-3 py-1.5 text-left font-medium text-muted-foreground" scope="col">&nbsp;</th>
                    {rows.map((r, i) => <th key={i} scope="col" className="min-w-32 px-3 py-1.5 text-left font-medium text-foreground">{r.sku ?? `Piece ${i + 1}`}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {g.keys.map((k) => (
                    <tr key={k} className="border-b border-border last:border-0">
                      <th scope="row" className="sticky left-0 bg-background px-3 py-1.5 text-left font-medium text-muted-foreground">{LABEL_BY_KEY[k] ?? k}</th>
                      {rows.map((r, i) => <td key={i} className="px-3 py-1.5 text-foreground">{r[k] ?? '—'}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 p-3 text-xs sm:grid-cols-3 lg:grid-cols-5">
              {g.keys.map((k) => (
                <div key={k} className="min-w-0">
                  <dt className="text-muted-foreground">{LABEL_BY_KEY[k] ?? k}</dt>
                  <dd className="truncate font-medium text-foreground" title={String(rows[0][k] ?? '')}>{rows[0][k] ?? '—'}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ))}
    </div>
  );
}

// ── Side-by-side comparison ────────────────────────────────────────────────
// The short list staff actually compare on: each piece at the tapped store next to the product as shown on
// the page (its own price breakdown), with each piece's difference from it. The full spec list stays below.
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const grams = (v) => (num(v) != null && num(v) > 0 ? `${num(v).toFixed(3)} g` : null);
const carats = (v) => (num(v) != null && num(v) > 0 ? `${num(v).toFixed(3)} ct` : null);
const joined = (...parts) => parts.filter(Boolean).join(' · ') || null;

const clean = (v) => (v != null && String(v).trim() && String(v).trim() !== 'NA' ? String(v).trim() : null);
/** The stock-row facts OrnaVerse's Stock tab shows for a piece. */
const pieceInfo = (r) => ({
  sku: clean(r.sku) ?? r.sku,
  location_name: clean(r.location_name),
  huid: clean(r.huid),
  certificate_no: clean(r.certificate_no),
});

const COMPARE_ROWS = [
  { key: 'total', label: 'Total price', strong: true, value: (p) => (num(p.net_amount) > 0 ? formatPrice(p.net_amount) : null), diff: (p) => num(p.net_amount), unit: 'amount' },
  { key: 'netWt', label: 'Net weight', value: (p) => grams(p.net_weight), diff: (p) => num(p.net_weight), unit: 'g' },
  { key: 'grossWt', label: 'Gross weight', value: (p) => grams(p.weight), diff: (p) => num(p.weight), unit: 'g' },
  { key: 'metal', label: 'Metal', value: (p, spec) => joined(spec.metalPurity, spec.metalColor) },
  {
    key: 'diamonds', label: 'Diamonds',
    value: (p, spec) => joined(num(p.diamond_pieces) > 0 ? `${p.diamond_pieces} pcs` : null, carats(p.diamond_weight), spec.diamondQuality),
    diff: (p) => num(p.diamond_weight), unit: 'ct',
  },
  {
    key: 'gemstones', label: 'Gemstones',
    value: (p) => joined(num(p.color_stone_pieces) > 0 ? `${p.color_stone_pieces} pcs` : null, carats(p.color_stone_weight)),
    diff: (p) => num(p.color_stone_weight), unit: 'ct',
  },
  { key: 'metalAmt', label: 'Metal amount', value: (p) => (num(p.metal_amount) > 0 ? formatAmountOrNull(p.metal_amount) : null), diff: (p) => num(p.metal_amount), unit: 'amount' },
  { key: 'diamondAmt', label: 'Diamond amount', value: (p) => (num(p.diamond_amount) > 0 ? formatAmountOrNull(p.diamond_amount) : null), diff: (p) => num(p.diamond_amount), unit: 'amount' },
  { key: 'stoneAmt', label: 'Gemstone amount', value: (p) => (num(p.color_stone_amount) + num(p.stone_amount) > 0 ? formatAmountOrNull((num(p.color_stone_amount) ?? 0) + (num(p.stone_amount) ?? 0)) : null), diff: (p) => (num(p.color_stone_amount) ?? 0) + (num(p.stone_amount) ?? 0), unit: 'amount' },
  { key: 'making', label: 'Making charges', value: (p) => (num(p.item_labour) > 0 ? formatAmountOrNull(p.item_labour) : null), diff: (p) => num(p.item_labour), unit: 'amount' },
  { key: 'gst', label: 'GST', value: (p) => formatAmountOrNull(p.tax_amount), diff: (p) => num(p.tax_amount), unit: 'amount' },
  { key: 'location', label: 'Location', ownOnly: true, value: (p) => p.location_name ?? null },
  { key: 'huid', label: 'HUID', ownOnly: true, value: (p) => p.huid ?? null },
  { key: 'cert', label: 'Certificate', ownOnly: true, value: (p) => p.certificate_no ?? null },
  {
    key: 'age', label: 'In stock for', ownOnly: true,
    value: (p) => (p.stock_age_days != null ? formatDays(p.stock_age_days) : null),
    render: (p) => <AgeBadge days={p.stock_age_days} title="Days in this store's stock" />,
  },
];

function DiffTag({ delta, unit }) {
  if (delta == null || Math.abs(delta) < (unit === 'amount' ? 1 : 0.0005)) {
    return <span className="text-[11px] text-muted-foreground">Same</span>;
  }
  const up = delta > 0;
  const text = unit === 'amount'
    ? `${up ? '+' : '−'}${formatPrice(Math.abs(delta))}`
    : `${up ? '+' : '−'}${Math.abs(delta).toFixed(3)} ${unit}`;
  return (
    <span className={`text-[11px] font-medium ${up ? 'text-red-700 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
      {text} {up ? 'more' : 'less'}
    </span>
  );
}

function CompareTable({ product, reference, referenceLabel, pieces, storeName }) {
  const cols = [
    ...(reference ? [{ id: 'ref', title: referenceLabel, subtitle: 'As shown on this page', priced: reference, isRef: true }] : []),
    // Each piece is headed by the store it is at (the one tapped), with its own code underneath.
    ...pieces.map((p, i) => ({
      id: `p${i}`,
      title: storeName ?? `Piece ${i + 1}`,
      subtitle: [p.item_code ?? p.sku, pieces.length > 1 ? `Piece ${i + 1}` : null].filter(Boolean).join(' · '),
      priced: p,
    })),
  ].map((c) => ({ ...c, spec: deriveSpecFields({ product, pricedItem: c.priced }) }));
  const rows = COMPARE_ROWS.filter((r) => cols.some((c) => r.value(c.priced, c.spec) != null));

  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/40">
            <th className="sticky left-0 z-10 w-36 min-w-36 bg-muted/40 px-3 py-2 text-left text-xs font-medium text-muted-foreground" scope="col">Compare</th>
            {cols.map((c) => (
              <th key={c.id} scope="col" className={`min-w-44 px-3 py-2 text-left align-top ${c.isRef ? 'bg-accent/10' : ''}`}>
                <span className="block truncate font-semibold text-foreground">{c.title}</span>
                <span className="block text-[11px] font-normal text-muted-foreground">{c.subtitle}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-border last:border-0">
              <th scope="row" className="sticky left-0 z-10 bg-background px-3 py-2 text-left text-xs font-medium text-muted-foreground">{r.label}</th>
              {cols.map((c) => {
                const value = r.value(c.priced, c.spec);
                const refValue = reference && r.diff ? r.diff(reference) : null;
                const delta = !c.isRef && r.diff && refValue != null && r.diff(c.priced) != null ? r.diff(c.priced) - refValue : null;
                const textDiffers = !c.isRef && reference && !r.diff && !r.ownOnly && value !== r.value(reference, cols[0].spec);
                return (
                  <td key={c.id} className={`px-3 py-2 align-top ${c.isRef ? 'bg-accent/5' : ''}`}>
                    {r.render && value != null ? r.render(c.priced) : (
                      <span className={`block ${r.strong ? 'text-base font-semibold' : ''} ${textDiffers ? 'font-medium text-amber-700 dark:text-amber-300' : 'text-foreground'}`}>
                        {value ?? '—'}
                      </span>
                    )}
                    {!c.isRef && reference && r.diff && value != null && <DiffTag delta={delta} unit={r.unit} />}
                    {textDiffers && <span className="text-[11px] text-amber-700 dark:text-amber-300">Different</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Pieces at this store held for an order: listed so the count matches OrnaVerse, but not offered for sale. */
function ReservedPieces({ pieces }) {
  return (
    <section className="mx-4 mb-4 overflow-hidden rounded-xl bg-[#FCF6EC] shadow-[inset_0_0_0_1px_#EEDCBC]">
      <h3 className="px-3 pt-2.5 text-xs font-semibold uppercase tracking-wide text-[#6F4A1B]">
        Reserved for orders · {pieces.length}
      </h3>
      <p className="px-3 pb-2 text-[11px] text-[#6F4A1B]/80">Held against a customer order, so they can&apos;t be sold or transferred.</p>
      <ul className="divide-y divide-[#EEDCBC]">
        {pieces.map((p, i) => (
          <li key={`${p.sku}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-xs">
            <span className="font-semibold text-foreground">{p.sku ?? `Piece ${i + 1}`}</span>
            {p.location_name && <span className="text-muted-foreground">{p.location_name}</span>}
            {p.huid && <span className="text-muted-foreground">HUID {p.huid}</span>}
            {p.certificate_no && <span className="text-muted-foreground">Cert {p.certificate_no}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One row per PHYSICAL piece this store actually has, every spec column
 * that applies — only ever mounted once an operator taps a specific store
 * row (see CrossStoreStockPanel), so nothing here fetches before that tap.
 *
 * Reuses the existing stock+pricing pipeline unmodified: getStockPieces for
 * the real rows, priceStockPiecesForSale (already batch-capable — the same
 * call cart/checkout use for N units) to price all of them in ONE round
 * trip, and ProductSpecifications' own deriveSpecFields so every column's
 * value is derived identically to the single-item PDP view, not
 * reimplemented here.
 *
 * @param {{ isOpen: boolean, onClose: () => void, itemId: number,
 *   companyId: number, companyName: string }} props
 */
export default function StoreProductDetailSheet({
  isOpen, onClose, itemId, companyId, companyName, reference = null, referenceLabel = 'This product',
}) {
  const { data: product, isLoading: productLoading } = useProductDetail(itemId);
  const [showAllSpecs, setShowAllSpecs] = useState(false);

  const { data: stock, isLoading: piecesLoading, isError } = useQuery({
    queryKey: [...QUERY_KEYS.ITEMS.STORE_PIECES(itemId, companyId), 'with-reserved'],
    queryFn: async () => {
      const response = await getStockPieces({ itemId, companyId, take: 50 });
      const all = response?.data?.Entities ?? [];
      // Pieces held for an order (is_allocated) can't be sold here, but OrnaVerse's Stock tab still lists them —
      // they're shown apart, unpriced, so the store's count adds up.
      const reserved = all.filter((r) => r.is_allocated).map(pieceInfo);
      const rows = all.filter((r) => !r.is_allocated);
      if (!rows.length) return { pieces: [], reserved };
      const priced = await priceStockPiecesForSale(rows, APP_CONFIG.DOCUMENT_TYPES.POS_INVOICE);
      // Pricing hands back OrnaVerse's own rows, so each piece's stock details (days in stock, location, HUID,
      // certificate) are taken from the stock row and carried across (by stock journal id, then SKU, then
      // position when the counts line up).
      const byId = new Map(rows.map((r) => [r.stock_journal_id, r]));
      const bySku = new Map(rows.map((r) => [r.sku, r]));
      const pieces = (priced ?? []).map((p, i) => {
        const src = byId.get(p.stock_journal_id) ?? bySku.get(p.sku)
          ?? (priced.length === rows.length ? rows[i] : null);
        const info = src ? pieceInfo(src) : {};
        return { ...p, ...info, stock_age_days: src ? stockAgeDays(src) : null };
      });
      return { pieces, reserved };
    },
    enabled:   !!itemId && !!companyId,
    staleTime: APP_CONFIG.STALE_TIME.STOCK,
  });

  const isLoading = productLoading || piecesLoading;
  const pieces = stock?.pieces;
  const reserved = stock?.reserved ?? [];

  const rows = (product && pieces)
    ? pieces.map((piece) => ({
        ...deriveSpecFields({ product, pricedItem: piece }),
        // Material segments: only shown when actually present on this piece
        // (most pieces won't have every component) — same >0 gating
        // PriceBreakdown itself uses for these same fields.
        metalAmount:      piece.metal_amount > 0       ? formatAmountOrNull(piece.metal_amount)       : null,
        diamondAmount:    piece.diamond_amount > 0      ? formatAmountOrNull(piece.diamond_amount)      : null,
        stoneAmount:       piece.stone_amount > 0        ? formatAmountOrNull(piece.stone_amount)        : null,
        colorStoneAmount: piece.color_stone_amount > 0  ? formatAmountOrNull(piece.color_stone_amount)  : null,
        otherAmount:       piece.other_amount > 0        ? formatAmountOrNull(piece.other_amount)        : null,
        makingCharges:     piece.item_labour > 0         ? formatAmountOrNull(piece.item_labour)         : null,
        // Running totals: always shown once a piece is priced at all, same
        // as PriceBreakdown's own Subtotal/Taxable/Tax segments.
        subtotal:      formatAmountOrNull(piece.sub_total),
        taxableAmount: formatAmountOrNull(piece.taxable_amount),
        taxAmount:     formatAmountOrNull(piece.tax_amount),
        price: piece.net_amount > 0 ? formatPrice(piece.net_amount) : null,
      }))
    : [];
  return (
    <Sheet open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl">
        <SheetHeader>
          <SheetTitle>{companyName}</SheetTitle>
          <SheetDescription>
            {!isLoading && !isError && [
              `${rows.length} piece${rows.length === 1 ? '' : 's'} available`,
              reserved.length ? `${reserved.length} reserved for order${reserved.length === 1 ? '' : 's'}` : null,
            ].filter(Boolean).join(' · ')}
          </SheetDescription>
        </SheetHeader>

        {isLoading && (
          <div className="flex flex-col gap-3 px-4 pb-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        )}

        {!isLoading && isError && (
          <p className="px-4 pb-4 text-sm text-status-made-order">
            Couldn&apos;t load pieces for this store.
          </p>
        )}

        {!isLoading && !isError && rows.length === 0 && (
          <p className="px-4 pb-4 text-sm text-muted-foreground">
            No pieces currently available at this store.
          </p>
        )}

        {!isLoading && !isError && rows.length > 0 && (
          <div className="flex flex-col gap-3 px-4 pb-4">
            <CompareTable product={product} reference={reference} referenceLabel={referenceLabel} pieces={pieces} storeName={companyName} />
            {reference && (
              <p className="text-xs text-muted-foreground">
                Differences are each piece against the price shown on this page — <span className="text-red-700 dark:text-red-300">more</span> /
                {' '}<span className="text-emerald-700 dark:text-emerald-300">less</span>.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowAllSpecs((v) => !v)}
              className="flex items-center gap-1 self-start text-xs font-medium text-primary hover:underline"
              aria-expanded={showAllSpecs}
            >
              <ChevronDown size={14} className={`transition-transform ${showAllSpecs ? 'rotate-180' : ''}`} aria-hidden="true" />
              {showAllSpecs ? 'Hide full specifications' : 'Show full specifications'}
            </button>
          </div>
        )}

        {!isLoading && !isError && rows.length > 0 && showAllSpecs && (
          <div className="px-4 pb-4">
            <FullSpecs rows={rows} />
          </div>
        )}

        {!isLoading && !isError && reserved.length > 0 && (
          <ReservedPieces pieces={reserved} />
        )}
      </SheetContent>
    </Sheet>
  );
}
