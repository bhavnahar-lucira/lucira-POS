'use client';

import { Check, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';

const grams = (w) => (Number(w) > 0 ? `${Number(w).toFixed(3)} g` : null);

/**
 * The individual pieces of this product at the active store, so staff can bill the exact piece the customer
 * chose. Pieces OrnaVerse has allocated (held for an order / reservation) are shown but can't be picked.
 * @param {{ pieces: object[], selectedId: number|null, onSelect: (id: number) => void, storeName?: string }} props
 */
export default function StorePiecePicker({ pieces, selectedId, onSelect, storeName }) {
  const freeCount = pieces.filter((p) => !p.is_allocated).length;
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">Pieces at {storeName || 'this store'}</p>
        <p className="text-xs text-muted-foreground">
          {freeCount} of {pieces.length} can be billed · pick the one the customer wants
        </p>
      </div>
      <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto" role="radiogroup" aria-label="Choose the piece to bill">
        {pieces.map((p) => {
          const held = !!p.is_allocated;
          const selected = !held && p.stock_journal_id === selectedId;
          const details = [grams(p.weight), p.location_name].filter(Boolean).join(' · ');
          return (
            <li key={p.stock_journal_id}>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={held}
                onClick={() => onSelect(p.stock_journal_id)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                  selected ? 'border-primary bg-primary/5' : 'border-border',
                  held ? 'cursor-not-allowed bg-muted/40 opacity-70' : 'hover:bg-muted/50',
                )}
              >
                <span className={cn(
                  'flex size-5 shrink-0 items-center justify-center rounded-full border',
                  selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border',
                )}
                >
                  {held ? <Lock size={11} aria-hidden="true" /> : selected && <Check size={12} aria-hidden="true" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-foreground">{p.sku || `Line ${p.item_line_no}`}</span>
                  {details && <span className="block text-xs text-muted-foreground">{details}</span>}
                </span>
                <span className={cn('shrink-0 text-xs font-medium', held ? 'text-status-made-order' : 'text-status-in-stock')}>
                  {held ? `Allocated${p.document_no ? ` · ${p.document_no}` : ''}` : 'Available'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
