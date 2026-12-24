'use client';

// "Did the sale happen?" — asked at the end of a customer's visit when loss of sale is on for the store (see
// lib/mongo/lossOfSale.js). The JC is picked first, so every answer is recorded against them. When the answer
// disagrees with what OrnaVerse shows for this customer today (a posted bill or order here, or none), staff are
// warned once and can still keep their answer — the admin records it either way.

import { useState } from 'react';
import { ArrowLeft, CircleCheckBig, CircleX, ExternalLink, HandCoins, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import SalesPersonSelect from '@/components/features/checkout/SalesPersonSelect';
import { useSalesPersonOptions } from '@/hooks/schemes/useSalesPersonOptions';
import { cn } from '@/lib/utils';

function Choice({ tone, icon: Icon, title, hint, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'group flex min-h-28 flex-1 flex-col items-center justify-center gap-1.5 rounded-xl border-2 p-4 text-center transition-all',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        tone === 'yes'
          ? 'border-status-in-stock/30 bg-status-in-stock/5 hover:border-status-in-stock hover:bg-status-in-stock/10'
          : 'border-status-error/30 bg-status-error/5 hover:border-status-error hover:bg-status-error/10',
      )}
    >
      <Icon className={cn('size-8 transition-transform group-hover:scale-110', tone === 'yes' ? 'text-status-in-stock' : 'text-status-error')} aria-hidden="true" />
      <span className="text-base font-semibold text-foreground">{title}</span>
      <span className="text-xs text-muted-foreground">{hint}</span>
    </button>
  );
}

/**
 * @param {{
 *   open: boolean, customerName: string, storeId: number, purchased: 'yes'|'no'|null, busy: boolean,
 *   onAnswer: (a: { saleHappened: boolean, jc: { id: number, name: string }, warned: boolean }) => void,
 *   onCancel: () => void,
 * }} props
 */
export default function SaleHappenedDialog({ open, customerName, storeId, purchased, busy, onAnswer, onCancel }) {
  const { salesPersons } = useSalesPersonOptions(storeId);
  const [jcId, setJcId] = useState(null);
  const [jcMissing, setJcMissing] = useState(false);
  const [warning, setWarning] = useState(null); // the choice waiting for confirmation: true (Yes) / false (No)
  const jcName = salesPersons.find((p) => p.employee_id === jcId)?.employee_name ?? null;

  const choose = (saleHappened) => {
    if (!jcId || !jcName) {
      setJcMissing(true);
      return;
    }
    const disagrees = saleHappened ? purchased === 'no' : purchased === 'yes';
    if (disagrees) {
      setWarning(saleHappened);
      return;
    }
    onAnswer({ saleHappened, jc: { id: jcId, name: jcName }, warned: false });
  };

  const close = (o) => {
    if (o) return;
    setWarning(null);
    setJcMissing(false);
    onCancel();
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        {warning === null ? (
          <>
            <DialogHeader className="items-center gap-3 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                <HandCoins size={24} aria-hidden="true" />
              </span>
              <DialogTitle>Did the sale happen?</DialogTitle>
              <DialogDescription>
                Ending {customerName}&rsquo;s visit. Pick the jewellery consultant who attended, then answer.
              </DialogDescription>
            </DialogHeader>

            <div
              className={cn(
                'flex flex-col gap-1.5 rounded-lg border p-3 transition-colors',
                jcMissing && !jcName ? 'border-status-error ring-2 ring-status-error/25' : 'border-border',
              )}
            >
              <span className="text-sm font-medium text-foreground">Jewellery consultant</span>
              <SalesPersonSelect companyId={storeId} value={jcId} onChange={(id) => { setJcId(id); setJcMissing(false); }} />
              {jcMissing && !jcName && <span className="text-xs text-status-error">Select the jewellery consultant first.</span>}
            </div>

            <div className="flex gap-3">
              <Choice tone="yes" icon={CircleCheckBig} title="Yes" hint="Take Voice of Lucira feedback" onClick={() => choose(true)} disabled={busy} />
              <Choice tone="no" icon={CircleX} title="No" hint="Record the loss of sale" onClick={() => choose(false)} disabled={busy} />
            </div>
          </>
        ) : (
          <>
            <DialogHeader className="items-center gap-3 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-status-made-order/15 text-status-made-order">
                <TriangleAlert size={24} aria-hidden="true" />
              </span>
              <DialogTitle>Please check before continuing</DialogTitle>
              <DialogDescription>
                {warning
                  ? `OrnaVerse shows no bill or order for ${customerName} at this store today, but you answered that the sale happened.`
                  : `OrnaVerse shows a bill or order for ${customerName} at this store today, but you answered that the sale did not happen.`}
              </DialogDescription>
            </DialogHeader>
            <p className="rounded-lg bg-muted px-3 py-2 text-center text-xs text-muted-foreground">
              Your answer is recorded together with what OrnaVerse shows.
            </p>
            <DialogFooter className="gap-2 sm:flex-col">
              <Button
                type="button"
                className="h-11 w-full"
                disabled={busy}
                onClick={() => {
                  const saleHappened = warning;
                  setWarning(null);
                  onAnswer({ saleHappened, jc: { id: jcId, name: jcName }, warned: true });
                }}
              >
                Keep my answer: {warning ? 'Yes, sale happened' : 'No sale'}
              </Button>
              <Button type="button" variant="outline" className="h-11 w-full" onClick={() => setWarning(null)} disabled={busy}>
                <ArrowLeft aria-hidden="true" /> Go back
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Shown only when the browser blocked the new tab: a plain link to the store's form, then end the visit. */
export function OpenFormDialog({ open, formUrl, onDone }) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onDone(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader className="items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-status-error/10 text-status-error">
            <ExternalLink size={24} aria-hidden="true" />
          </span>
          <DialogTitle>Open the loss of sale form</DialogTitle>
          <DialogDescription>The browser did not open the form by itself. Open it here and fill it in.</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:flex-col">
          <Button asChild className="h-11 w-full">
            <a href={formUrl} target="_blank" rel="noopener noreferrer" onClick={() => setTimeout(onDone, 0)}>
              <ExternalLink aria-hidden="true" /> Open the form
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
