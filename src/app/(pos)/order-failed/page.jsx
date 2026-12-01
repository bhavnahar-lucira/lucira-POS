'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useRouter, useSearchParams } from 'next/navigation';
import { XCircle, AlertTriangle, Loader2, FileCheck2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import { findPlacedDocument } from '@/lib/checkout/placedDocumentCheck';

const CHECK_DELAYS_MS = [0, 4000, 4000];

/** After an unclear save failure, looks for the bill in OrnaVerse a few times (a slow save can land seconds later). */
function usePlacedDocumentCheck(params) {
  const companyId = useSelector(selectActiveStoreId);
  const kind = params.get('verify');
  const partyId = params.get('party');
  const netAmount = params.get('amount');
  const enabled = (kind === 'invoice' || kind === 'order') && !!partyId && !!netAmount && companyId != null;
  const [result, setResult] = useState(enabled ? { state: 'checking' } : { state: 'skipped' });

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    (async () => {
      let lastError = null;
      for (const delay of CHECK_DELAYS_MS) {
        if (delay) await new Promise((r) => setTimeout(r, delay));
        if (cancelled) return;
        try {
          const hit = await findPlacedDocument({ kind, companyId: Number(companyId), partyId, netAmount });
          lastError = null;
          if (hit) {
            if (!cancelled) setResult({ state: 'found', ...hit });
            return;
          }
        } catch (err) {
          lastError = err;
        }
      }
      if (!cancelled) setResult(lastError ? { state: 'unknown' } : { state: 'notFound' });
    })();
    return () => { cancelled = true; };
  }, [enabled, kind, companyId, partyId, netAmount]);

  return { kind, ...result };
}

function OrderFailedScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const [confirmRetry, setConfirmRetry] = useState(false);

  const isDeclined = params.get('reason') !== 'error';
  const rawMessage = params.get('message');
  const errorMessage = rawMessage ? decodeURIComponent(rawMessage) : null;
  const check = usePlacedDocumentCheck(params);
  const docLabel = check.kind === 'order' ? 'order' : 'invoice';

  const blockRetry = check.state === 'checking' || check.state === 'found';
  const needsConfirm = check.state === 'unknown' && !confirmRetry;

  return (
    <div className="flex flex-col items-center gap-6 px-4 py-10 text-center max-w-md mx-auto w-full">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-destructive/15">
        <XCircle size={36} className="text-destructive" aria-hidden="true" />
      </div>

      <div>
        <h1 className="text-xl font-bold text-foreground">
          {isDeclined ? 'Payment declined' : 'Sale could not be completed'}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {isDeclined
            ? 'The payment was not completed on the terminal. No charge was made and nothing was saved — the cart is exactly as you left it.'
            : (errorMessage ?? 'Something went wrong while saving this sale after payment was confirmed.')}
        </p>
      </div>

      {check.state === 'checking' && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Checking with OrnaVerse whether this {docLabel} was saved…
        </p>
      )}
      {check.state === 'found' && (
        <div className="flex w-full items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-left text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100" role="alert">
          <FileCheck2 size={18} className="shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
          <span>
            OrnaVerse has an {docLabel} for this customer and amount
            {check.documentNo ? <> — <strong>{check.documentNo}</strong></> : null}. It was most likely saved.
            Open {docLabel === 'order' ? 'Orders' : 'Invoices'} and check it before billing again — do not bill the customer twice.
          </span>
        </div>
      )}
      {check.state === 'unknown' && (
        <p className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100" role="alert">
          <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
          Couldn’t confirm whether this {docLabel} was saved. Check {docLabel === 'order' ? 'Orders' : 'Invoices'} for this customer before trying again.
        </p>
      )}
      {check.state === 'notFound' && (
        <p className="text-sm text-muted-foreground">No saved {docLabel} was found for this customer — it’s safe to try again.</p>
      )}

      {!isDeclined && check.state !== 'found' && (
        <p className="flex items-start gap-1.5 rounded-lg border border-status-error/30 bg-status-error/5 px-3 py-2 text-left text-xs text-status-error">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
          If the customer’s card was already charged on the terminal, check with your manager before trying again — do not charge them a second time.
        </p>
      )}

      <div className="flex w-full flex-col gap-2">
        {check.state === 'found' && (
          <Button
            type="button"
            onClick={() => router.push(docLabel === 'order' ? '/orders' : '/invoices')}
            className="h-12 w-full text-base font-semibold"
          >
            Open {docLabel === 'order' ? 'Orders' : 'Invoices'}
          </Button>
        )}
        {!blockRetry && (
          <Button
            type="button"
            variant={needsConfirm ? 'outline' : 'default'}
            onClick={() => (needsConfirm ? setConfirmRetry(true) : router.push('/checkout'))}
            className="h-12 w-full text-base font-semibold"
          >
            {needsConfirm ? 'I’ve checked — let me try again' : 'Try Again'}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push('/catalog')}
          className="h-12 w-full text-base font-semibold"
        >
          Back to Catalog
        </Button>
      </div>
    </div>
  );
}

export default function OrderFailedPage() {
  return (
    <Suspense fallback={null}>
      <OrderFailedScreen />
    </Suspense>
  );
}
