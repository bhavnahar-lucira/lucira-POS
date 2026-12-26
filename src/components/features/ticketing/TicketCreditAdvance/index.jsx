'use client';

import { useQuery } from '@tanstack/react-query';
import { Wallet, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { listOpenCredits } from '@/services/advanceReceiptService';
import { formatAmountOrDash } from '@/lib/priceUtils';

// The customer's open credits (credit notes, exchange and buyback credit, old gold (URD) credit, scheme balances) offered as the ticket's advance.
// Choosing one books nothing new in OrnaVerse: the credit stays on the customer's account and is applied
// against the order at checkout, where it shows among the customer's credits. The server re-checks it.

const fmtDate = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
};

/**
 * @param {{
 *   partyId: number, customerName?: string, enabled: boolean,
 *   usedIds?: Set<string>,            // `${documentId}:${transactionId}` already attached to this ticket
 *   selected: object|null, onSelect: (credit: object|null) => void,
 * }} props
 */
export default function TicketCreditAdvance({ partyId, customerName, enabled, usedIds = new Set(), selected, onSelect }) {
  const { data } = useQuery({
    queryKey: ['ticket-open-credits', partyId],
    queryFn: () => listOpenCredits(partyId),
    enabled: enabled && !!partyId,
    staleTime: 0,
    gcTime: 0,
  });
  const credits = (data ?? []).filter((c) => !usedIds.has(`${c.documentId}:${c.id}`));

  if (selected) {
    return (
      <div className="flex flex-col gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
        <span className="flex items-start gap-2">
          <Wallet size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Advance taken from <strong>{selected.label} {selected.documentNo}</strong> (balance {formatAmountOrDash(selected.balance)}).
            No new receipt is booked; checkout applies this credit against the order automatically.
          </span>
        </span>
        <Button type="button" size="sm" variant="outline" className="h-9 gap-1 bg-background" onClick={() => onSelect(null)}>
          <X size={14} aria-hidden="true" /> Use another payment
        </Button>
      </div>
    );
  }

  if (!credits.length) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900 sm:col-span-2 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
      <p className="font-medium">{customerName ?? 'This customer'} has credit available. It can be used as the advance:</p>
      {credits.map((c) => (
        <div key={`${c.documentId}:${c.id}`} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
          <span>
            <strong>{c.label} {c.documentNo}</strong> · {formatAmountOrDash(c.balance)} available
            {fmtDate(c.documentDate) ? ` · ${fmtDate(c.documentDate)}` : ''}
          </span>
          <Button type="button" size="sm" variant="outline" className="h-9 bg-background" onClick={() => onSelect(c)}>
            Use as advance
          </Button>
        </div>
      ))}
    </div>
  );
}
