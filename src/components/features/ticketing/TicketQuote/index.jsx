'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FileDown, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useMetalRates } from '@/hooks/settings/useMetalRates';
import { goldKarat } from '@/lib/ticketing/constants';
import { buildQuoteHtml, computeQuote } from '@/lib/ticketing/quoteDocument';
import { formatAmountOrDash } from '@/lib/priceUtils';

// "Download quote" for a ticket product once the CAD team has shared an estimate: prefilled from the latest
// estimate round (weights, pieces, colour/clarity), today's OrnaVerse metal rate and the offer written in the
// ticket description; staff check the rates and discounts, then the quote opens as a printable page
// (Print → Save as PDF) in Lucira's quote-sheet layout.

const RATES_KEY = 'pos.quoteRates';
const SHAPES = [
  'Round', 'Princess', 'Oval', 'Cushion', 'Pear', 'Emerald', 'Marquise', 'Heart', 'Radiant', 'Asscher', 'Baguette',
  'Portuguese', 'Rose cut', 'Old mine', 'Old European', 'Trillion', 'Kite', 'Hexagon', 'Octagon', 'Briolette', 'Taper',
];

function readRates() {
  try {
    return JSON.parse(localStorage.getItem(RATES_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
function writeRates(rates) {
  try {
    localStorage.setItem(RATES_KEY, JSON.stringify(rates));
  } catch {}
}

const numText = (v) => {
  const m = String(v ?? '').match(/\d+(\.\d+)?/);
  return m ? m[0] : '';
};
const karatLabel = (k) => (numText(k) ? `${numText(k)}K` : '');
const estimateValue = (estimate, field) => estimate?.changes?.find((c) => c.field === field)?.to ?? null;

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

/**
 * Offer % written in the ticket description, either way round and one line at a time:
 * "25% discount on diamond, upto 50% on making" or "DIAMOND VALUE 25% OFF \n MAKING 50% OFF".
 */
function offerFrom(text, word) {
  for (const line of String(text ?? '').split(/[\n;]+/)) {
    const after = line.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*%[^,.]*?${word}`, 'i'));
    if (after) return after[1];
    const before = line.match(new RegExp(`${word}[^%\\d,]*?(\\d+(?:\\.\\d+)?)\\s*%`, 'i'));
    if (before) return before[1];
  }
  return '';
}

function absoluteUrl(file) {
  if (!file) return null;
  const src = file.id ? `/api/ticketing/files/${file.id}` : file.url;
  if (!src) return null;
  try {
    return new URL(src, window.location.origin).href;
  } catch {
    return null;
  }
}

/** Latest CAD design first, then the estimate images, then the store's reference images. */
function imageChoices(product) {
  const files = [
    ...(product.designs ?? []).flatMap((d) => d.files ?? []),
    ...(product.g2d_estimates ?? []).flatMap((e) => e.files ?? []),
    ...(product.reference_images ?? []),
  ].filter((f) => f && f.type !== 'application/pdf' && !/\.pdf($|\?)/i.test(f.url ?? ''));
  const seen = new Set();
  return files.filter((f) => {
    const key = f.id ?? f.url;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const offersFrom = (description) => ({
  diamond: offerFrom(description, 'diamond'),
  metal: offerFrom(description, '(?:gold|metal)'),
  gemstone: offerFrom(description, '(?:gem|stone)'),
  making: offerFrom(description, '(?:making|labou?r)'),
});

/**
 * The product's size for the quote (rings, bangles, bracelets…): the workflow team's Item Size from its final
 * details first, then the size agreed on the order, then the size the store asked for. "-" means no size.
 */
function sizeFrom(product) {
  const specs = { ...(product.requested_specs ?? {}), ...(product.specs ?? {}) };
  const candidates = [
    product.final_details?.lineItem?.item_size_name,
    product.final_details?.item_size_name,
    product.order_details?.size,
    specs.size,
  ];
  const size = candidates.map((v) => String(v ?? '').trim()).find((v) => v && v !== '-');
  return size ?? '';
}

const isDiamond = (stone) => /diamond|lgd|solitaire/i.test(`${stone.group ?? ''} ${stone.type ?? ''}`) || stone.groupId === 112;
const stoneQuality = (stone) => [stone.color, stone.quality].filter(Boolean).join('-');

/**
 * Figures in order of authority:
 *  1. the workflow team's final details (its own weights, rates, stones and labour — exactly what it quoted);
 *  2. otherwise the latest estimate round's weights, with the gold rate locked when the order was confirmed;
 *  3. otherwise today's OrnaVerse metal rate (filled in by the dialog).
 */
function initialQuote(product, ticket) {
  const est = product.g2d_estimates?.[0];
  const specs = { ...(product.requested_specs ?? {}), ...(product.specs ?? {}) };
  const description = specs.description ?? product.order_details?.description ?? '';
  const saved = readRates();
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
  const shape = SHAPES.find((sh) => new RegExp(`\\b${sh}\\b`, 'i').test(text)) ?? '';
  const stones = stonesFrom(
    estimateValue(est, 'Diamond weight (ct)') ?? specs.diamond_weight,
    estimateValue(est, 'Diamond pieces') ?? specs.diamond_pieces,
  );
  const weight = gramsFrom(estimateValue(est, 'Gold weight (g)') ?? specs.gold_weight);
  const lockedRate = product.order_details?.gold_rate ?? ticket?.order_details?.gold_rate ?? null;
  const quality = estimateValue(est, 'Colour / clarity') ?? specs.color_clarity ?? '';
  return {
    source: lockedRate ? 'confirmed' : 'estimate',
    // The customer sent the latest estimate back: its figures may change in the next round.
    rejectedRound: est?.customer_decision === 'rejected' ? est.round ?? null : null,
    diamonds: stones.diamonds.map((d, i) => ({ shape: i === 0 ? shape : '', quality: i === 0 ? quality : '', carat: d.carat, pieces: d.pieces, rate: saved.diamond ?? '' })),
    metal: { karat: karatLabel(specs.karat), weight, color: specs.metal ?? '', rate: lockedRate ? String(lockedRate) : '' },
    gemstones: stones.gemstones,
    making: { weight, rate: saved.making ?? '' },
    discounts: offersFrom(description),
  };
}

function Field({ label, children, className = '' }) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <Label className="text-[11px] font-medium text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function Section({ title, discount, onDiscount, children, action }) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <div className="flex items-center gap-2">
          {action}
          {onDiscount && (
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              Offer %
              <Input className="h-8 w-16 text-right" inputMode="decimal" placeholder="0" value={discount} onChange={(e) => onDiscount(e.target.value)} />
            </label>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

function QuoteDialog({ product, ticket, productId, isOpen, onOpenChange }) {
  const [q, setQ] = useState(() => initialQuote(product, ticket));
  const [size, setSize] = useState(() => sizeFrom(product));
  const images = useMemo(() => imageChoices(product), [product]);
  const [imageKey, setImageKey] = useState(() => images[0]?.id ?? images[0]?.url ?? null);
  const rateCode = goldKarat(q.metal.karat)?.rateCode;
  const { rates } = useMetalRates(rateCode ? [rateCode] : []);
  const todayRate = rateCode ? rates[0]?.rate ?? null : null;
  const metalRate = q.metal.rate !== '' ? q.metal.rate : (todayRate ?? '');
  const quote = { ...q, metal: { ...q.metal, rate: metalRate } };
  const result = computeQuote(quote);

  const setPart = (part, key) => (e) => setQ((s) => ({ ...s, [part]: { ...s[part], [key]: e.target.value } }));
  const setRow = (part, i, key) => (e) => setQ((s) => ({ ...s, [part]: s[part].map((r, n) => (n === i ? { ...r, [key]: e.target.value } : r)) }));
  const addRow = (part, row) => setQ((s) => ({ ...s, [part]: [...s[part], row] }));
  const removeRow = (part, i) => setQ((s) => ({ ...s, [part]: s[part].filter((_, n) => n !== i) }));
  const setDiscount = (key) => (value) => setQ((s) => ({ ...s, discounts: { ...s.discounts, [key]: value } }));

  const download = () => {
    if (!(Number(quote.metal.weight) > 0) || !(Number(quote.metal.rate) > 0)) {
      toast.error('Enter the metal weight and rate before downloading the quote.');
      return;
    }
    writeRates({ diamond: quote.diamonds[0]?.rate || readRates().diamond, making: quote.making.rate || readRates().making });
    const image = images.find((f) => (f.id ?? f.url) === imageKey);
    const html = buildQuoteHtml({
      q: quote,
      result,
      productId,
      category: product.requested_specs?.category ?? product.specs?.category ?? '',
      size: size.trim(),
      imageUrl: absoluteUrl(image),
      dateLabel: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      customer: ticket?.customer_name ?? product.customer_name ?? '',
      consultant: ticket?.sales_person_name ?? product.sales_person_name ?? '',
      store: ticket?.store_name ?? product.store_name ?? '',
    });
    // Opened as its own page (blob URL + noopener), not a window this tab writes into: a window sharing this
    // tab's event loop froze the POS while its print dialog was open.
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    toast.success('Quote opened in a new tab — use Print / Save as PDF there.');
    onOpenChange(false);
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Quote for {productId}</DialogTitle>
          <DialogDescription>
            Prefilled from the latest estimate and today&apos;s metal rate. Check the rates and the offer, then download —
            the quote opens ready to print or save as PDF.
          </DialogDescription>
        </DialogHeader>

        <p className={`rounded-lg p-2.5 text-xs ${q.source === 'final' ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'}`}>
          {q.source === 'final'
            ? 'Figures are the workflow team’s final details for this product — weights, rates, stones and making as they quoted.'
            : q.source === 'confirmed'
              ? 'Weights from the latest CAD estimate; gold rate as locked when the order was confirmed. Diamond and making rates are not set by the CAD team yet — enter the agreed rates.'
              : 'Weights from the latest CAD estimate and today’s gold rate. Diamond and making rates are not set by the CAD team yet — enter the agreed rates.'}
        </p>
        {q.rejectedRound != null && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            The customer sent estimate round {q.rejectedRound} back for changes, and the CAD team has not shared a new one yet.
            These figures come from that round and may change.
          </p>
        )}

        <div className="flex flex-col gap-3">
          <Field label="Size (printed on the quote; leave blank if the product has no size)">
            <Input className="h-10 max-w-48" placeholder="e.g. 14" value={size} onChange={(e) => setSize(e.target.value)} />
          </Field>
          {images.length > 0 && (
            <Field label="Image on the quote">
              <div className="flex flex-wrap gap-2">
                {images.slice(0, 8).map((f) => {
                  const key = f.id ?? f.url;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setImageKey(key)}
                      className={`size-16 overflow-hidden rounded-md border-2 ${imageKey === key ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100'}`}
                      aria-pressed={imageKey === key}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- ticket/CAD file, not a configured remote host */}
                      <img src={f.id ? `/api/ticketing/files/${f.id}` : f.url} alt={f.file_name ?? 'Design'} className="size-full object-cover" />
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setImageKey(null)}
                  className={`flex size-16 items-center justify-center rounded-md border-2 text-[11px] text-muted-foreground ${imageKey == null ? 'border-primary' : 'border-dashed border-border'}`}
                >
                  No image
                </button>
              </div>
            </Field>
          )}

          <Section
            title="Diamond"
            discount={q.discounts.diamond}
            onDiscount={setDiscount('diamond')}
            action={(
              <Button type="button" variant="ghost" size="sm" className="h-8 gap-1" onClick={() => addRow('diamonds', { shape: '', quality: '', carat: '', pieces: '', rate: q.diamonds[0]?.rate ?? '' })}>
                <Plus size={14} aria-hidden="true" /> Row
              </Button>
            )}
          >
            {q.diamonds.length === 0 && <p className="text-xs text-muted-foreground">No diamonds — add a row if needed.</p>}
            {q.diamonds.map((d, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_5rem_4.5rem_6.5rem_auto]">
                <Field label="Shape"><Input className="h-9" value={d.shape} onChange={setRow('diamonds', i, 'shape')} list="quote-shapes" /></Field>
                <Field label="Color / clarity"><Input className="h-9" value={d.quality} onChange={setRow('diamonds', i, 'quality')} /></Field>
                <Field label="Carat"><Input className="h-9" inputMode="decimal" value={d.carat} onChange={setRow('diamonds', i, 'carat')} /></Field>
                <Field label="Pieces"><Input className="h-9" inputMode="numeric" value={d.pieces} onChange={setRow('diamonds', i, 'pieces')} /></Field>
                <Field label="Price / carat"><Input className="h-9" inputMode="decimal" value={d.rate} onChange={setRow('diamonds', i, 'rate')} /></Field>
                <Button type="button" variant="ghost" size="icon" className="self-end" aria-label="Remove diamond row" onClick={() => removeRow('diamonds', i)}>
                  <Trash2 size={14} aria-hidden="true" />
                </Button>
              </div>
            ))}
            <datalist id="quote-shapes">{SHAPES.map((s) => <option key={s} value={s} />)}</datalist>
          </Section>

          <Section title="Metal" discount={q.discounts.metal} onDiscount={setDiscount('metal')}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field label="Karat"><Input className="h-9" value={q.metal.karat} onChange={setPart('metal', 'karat')} /></Field>
              <Field label="Weight (g)"><Input className="h-9" inputMode="decimal" value={q.metal.weight} onChange={setPart('metal', 'weight')} /></Field>
              <Field label="Colour"><Input className="h-9" value={q.metal.color} onChange={setPart('metal', 'color')} /></Field>
              <Field label={`Price / gram${todayRate && q.metal.rate === '' ? ' (today)' : ''}`}>
                <Input className="h-9" inputMode="decimal" value={metalRate} onChange={setPart('metal', 'rate')} placeholder={rateCode ? 'Loading…' : 'Enter rate'} />
              </Field>
            </div>
          </Section>

          <Section
            title="Gemstone"
            discount={q.discounts.gemstone}
            onDiscount={q.gemstones.length ? setDiscount('gemstone') : null}
            action={(
              <Button type="button" variant="ghost" size="sm" className="h-8 gap-1" onClick={() => addRow('gemstones', { shape: '', weight: '', color: '', rate: '' })}>
                <Plus size={14} aria-hidden="true" /> Row
              </Button>
            )}
          >
            {q.gemstones.length === 0 && <p className="text-xs text-muted-foreground">No gemstones.</p>}
            {q.gemstones.map((g, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_6rem_1fr_6.5rem_auto]">
                <Field label="Shape, gemstone"><Input className="h-9" value={g.shape} onChange={setRow('gemstones', i, 'shape')} /></Field>
                <Field label="Weight"><Input className="h-9" inputMode="decimal" value={g.weight} onChange={setRow('gemstones', i, 'weight')} /></Field>
                <Field label="Colour"><Input className="h-9" value={g.color} onChange={setRow('gemstones', i, 'color')} /></Field>
                <Field label="Price / gram"><Input className="h-9" inputMode="decimal" value={g.rate} onChange={setRow('gemstones', i, 'rate')} /></Field>
                <Button type="button" variant="ghost" size="icon" className="self-end" aria-label="Remove gemstone row" onClick={() => removeRow('gemstones', i)}>
                  <Trash2 size={14} aria-hidden="true" />
                </Button>
              </div>
            ))}
          </Section>

          <Section title="Making charges" discount={q.discounts.making} onDiscount={setDiscount('making')}>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Metal weight (g)"><Input className="h-9" inputMode="decimal" value={q.making.weight} onChange={setPart('making', 'weight')} /></Field>
              <Field label="Price / gram"><Input className="h-9" inputMode="decimal" value={q.making.rate} onChange={setPart('making', 'rate')} /></Field>
            </div>
          </Section>

          <dl className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1 rounded-lg bg-muted/40 p-3 text-sm">
            <span />
            <span className="text-right text-xs text-muted-foreground">Price</span>
            <span className="text-right text-xs text-muted-foreground">After offer</span>
            <dt className="text-muted-foreground">Before GST</dt>
            <dd className="text-right tabular-nums">{formatAmountOrDash(result.before)}</dd>
            <dd className="text-right tabular-nums">{formatAmountOrDash(result.netBefore)}</dd>
            <dt className="text-muted-foreground">GST @ 3%</dt>
            <dd className="text-right tabular-nums">{formatAmountOrDash(result.gst)}</dd>
            <dd className="text-right tabular-nums">{formatAmountOrDash(result.netGst)}</dd>
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-semibold tabular-nums">{formatAmountOrDash(result.total)}</dd>
            <dd className="text-right font-semibold tabular-nums text-primary">{formatAmountOrDash(result.netTotal)}</dd>
          </dl>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button type="button" className="gap-1.5" onClick={download}>
            <FileDown size={16} aria-hidden="true" /> Download quote
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * @param {{ product: object, productId: string, className?: string }} props
 *   product: the single-product ticket itself, or one product of a multi-product ticket
 *   (requested_specs, specs, g2d_estimates, designs, reference_images).
 */
export default function QuoteButton({ product, ticket = null, productId, className = '' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" className={`h-9 gap-1.5 ${className}`} onClick={() => setOpen(true)}>
        <FileDown size={14} aria-hidden="true" /> Download quote
      </Button>
      {open && <QuoteDialog product={product} ticket={ticket} productId={productId} isOpen onOpenChange={setOpen} />}
    </>
  );
}
