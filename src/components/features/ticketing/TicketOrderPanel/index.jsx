'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Loader2, ShoppingCart } from 'lucide-react';

import InlineLoader from '@/components/shared/InlineLoader';
import InvoiceReportButton from '@/components/features/checkout/InvoiceReportButton';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCustomEstimateItems } from '@/hooks/estimation/useCustomEstimate';
import { useItemGroups } from '@/hooks/catalog/useCategoryFilters';
import { useAttributeOptions, useKaratOptions } from '@/hooks/catalog/useCatalogFilterOptions';
import { useTicketAction } from '@/hooks/ticketing/useTickets';
import { createEstimationTempVoucher } from '@/services/customEstimateService';
import { buildOrderFromFinal } from '@/lib/ticketing/orderFromFinal';
import { ensureDesignItem } from '@/lib/ticketing/designItem';
import {
  addItem, attachCustomer, detachCustomer, removeItem, selectCartCustomerId, selectCartItems, selectFulfillmentOrderNo,
} from '@/store/slices/cartSlice';
import { orderBillingAddBlockedMessage } from '@/lib/checkout/orderBillingLock';
import { resolveImageSrc } from '@/lib/resolveImageSrc';
import { normalizeCustomer, isMaskedValue } from '@/lib/normalizers/customer';
import { retrieveCustomer } from '@/services/customerService';
import { formatAmountOrDash } from '@/lib/priceUtils';
import APP_CONFIG from '@/constants/appConfig';

const formatValue = (value, unit) => {
  if (value == null) return '—';
  return unit === '' ? String(value) : formatAmountOrDash(value);
};

const diffText = (c) => {
  if (c.workflow == null || c.reference == null) return '';
  const diff = c.workflow - c.reference;
  const pct = c.reference ? ` (${diff > 0 ? '+' : ''}${((diff / c.reference) * 100).toFixed(1)}%)` : '';
  return c.unit === '' ? `${diff > 0 ? '+' : ''}${Number.isInteger(diff) ? diff : diff.toFixed(3)}` : `${diff > 0 ? '+' : '−'}${formatAmountOrDash(Math.abs(diff))}${pct}`;
};

function CheckIcon({ ok }) {
  return ok
    ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" aria-label="Matches" />
    : <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-label="Mismatch" />;
}

export function ChecksList({ checks }) {
  return (
    <ul className="flex flex-col gap-2 sm:hidden">
      {checks.map((c) => (
        <li
          key={c.label}
          className={`flex flex-col gap-1.5 rounded-lg border p-3 text-sm ${c.ok ? 'border-border bg-background' : 'border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'}`}
        >
          <span className="flex items-start gap-1.5 font-medium">
            <CheckIcon ok={c.ok} />
            <span>{c.label}{c.note ? ` — ${c.note}` : ''}</span>
          </span>
          <dl className="grid grid-cols-3 gap-2 text-xs">
            <div><dt className="opacity-70">Workflow</dt><dd className="tabular-nums">{formatValue(c.workflow, c.unit)}</dd></div>
            <div><dt className="opacity-70">Expected</dt><dd className="tabular-nums">{formatValue(c.reference, c.unit)}</dd></div>
            <div><dt className="opacity-70">Difference</dt><dd className={`tabular-nums ${c.ok ? '' : 'font-semibold'}`}>{c.ok ? '—' : diffText(c)}</dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

export function ChecksTable({ checks }) {
  return (
    <div className="hidden overflow-x-auto rounded-lg border border-border sm:block">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Check</th>
            <th className="px-3 py-2 text-right font-medium">Workflow team</th>
            <th className="px-3 py-2 text-right font-medium">Expected</th>
            <th className="px-3 py-2 text-right font-medium">Difference</th>
          </tr>
        </thead>
        <tbody>
          {checks.map((c) => (
            <tr key={c.label} className={`border-t border-border ${c.ok ? '' : 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200'}`}>
              <td className="px-3 py-2">
                <span className="inline-flex items-start gap-1.5">
                  <CheckIcon ok={c.ok} />
                  <span>{c.label}{c.note ? ` — ${c.note}` : ''}</span>
                </span>
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{formatValue(c.workflow, c.unit)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatValue(c.reference, c.unit)}</td>
              <td className={`px-3 py-2 text-right tabular-nums ${c.ok ? 'text-muted-foreground' : 'font-semibold'}`}>{c.ok ? '—' : diffText(c)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** OrnaVerse lists the order builder maps the workflow team's values against. */
export function useOrderLookups() {
  const { items } = useCustomEstimateItems();
  const { data: itemGroupsRaw } = useItemGroups();
  const stoneItemGroups = (itemGroupsRaw ?? []).filter((g) => g.base_item_id === APP_CONFIG.CUSTOM_ESTIMATE_STONE_BASE_ITEM_ID);
  const { options: karatOptions } = useKaratOptions();
  const { options: metalColorOptions } = useAttributeOptions(APP_CONFIG.ATTRIBUTE_TYPES.METAL_COLOR);
  const { options: shapeOptions } = useAttributeOptions(APP_CONFIG.ATTRIBUTE_TYPES.DIAMOND_SHAPE);
  const { options: colorOptions } = useAttributeOptions(APP_CONFIG.ATTRIBUTE_TYPES.STONE_COLOR);
  const { options: qualityOptions } = useAttributeOptions(APP_CONFIG.ATTRIBUTE_TYPES.STONE_QUALITY);
  const ready = items.length > 0 && karatOptions.length > 0 && metalColorOptions.length > 0
    && stoneItemGroups.length > 0 && shapeOptions.length > 0 && colorOptions.length > 0 && qualityOptions.length > 0;
  return {
    ready,
    lookups: { items, karatOptions, metalColorOptions, stoneItemGroups, shapeOptions, colorOptions, qualityOptions },
  };
}

/**
 * Puts a ticket's order lines in the cart for its customer and opens checkout.
 * products: [{ final, view, overrides, line }] — each is first bound to its own OrnaVerse design item.
 */
export function useTicketCartHandoff(ticket, lookups) {
  const router = useRouter();
  const dispatch = useDispatch();
  const store = useStore();
  const cartCustomerId = useSelector(selectCartCustomerId);
  const cartItems = useSelector(selectCartItems);
  const fulfillmentOrderNo = useSelector(selectFulfillmentOrderNo);
  const [isAttaching, setIsAttaching] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const busyRef = useRef(false);
  // The move to checkout runs as a transition, so isNavigating stays true until the checkout screen is actually
  // shown — on a slow connection that can take several seconds, and the loader covers it.
  const [isNavigating, startNavigation] = useTransition();
  const [handedOff, setHandedOff] = useState(false);
  const openCheckout = () => {
    setHandedOff(true);
    startNavigation(() => router.push('/checkout'));
  };
  // Fetch the checkout screen in the background while the agent reviews the ticket, so the click opens it faster.
  useEffect(() => { router.prefetch('/checkout'); }, [router]);

  const sendToCart = async (products) => {
    // Same customer's cart is billing an order: it isn't detached below, so the ticket's lines couldn't be added.
    if (fulfillmentOrderNo && cartCustomerId === ticket.customer_party_id) {
      toast.error(orderBillingAddBlockedMessage(fulfillmentOrderNo));
      return false;
    }
    const lines = [];
    setIsPreparing(true);
    try {
      for (const { final, view, overrides, line } of products) {
        // The workflow team's own OrnaVerse item, fetched as it is — nothing is created or overwritten.
        const item = await ensureDesignItem({ ticket, final, view });
        const result = await buildOrderFromFinal(final, view, lookups, overrides, { item });
        if (result.blockers?.length || !result.line) throw new Error(result.blockers?.[0] ?? `The order line for ${item.item_code} could not be built.`);
        lines.push({ item: result.item, line: result.line, summary: result.summary });
      }
    } catch (err) {
      toast.error(`The OrnaVerse item could not be prepared: ${err.serverMessage ?? err.message}`);
      return false;
    } finally {
      setIsPreparing(false);
    }

    // The order is always for the ticket's customer — re-attached here if they were logged out (e.g. idle timeout)
    // or another customer is on the cart.
    if (cartCustomerId !== ticket.customer_party_id) {
      setIsAttaching(true);
      let customer = null;
      try {
        customer = normalizeCustomer((await retrieveCustomer(ticket.customer_party_id))?.data?.Entity);
      } catch {
        customer = null;
      } finally {
        setIsAttaching(false);
      }
      if (customer?.customerId !== ticket.customer_party_id) {
        customer = {
          customerId: ticket.customer_party_id,
          customerName: ticket.customer_name,
          customerMobile: ticket.customer_mobile,
          customerAddress: normalizeCustomer({ party_id: ticket.customer_party_id, ...ticket.customer_profile })?.customerAddress ?? null,
        };
      }
      if (cartCustomerId) dispatch(detachCustomer());
      dispatch(attachCustomer({
        customerId: customer.customerId,
        customerName: customer.customerName,
        customerMobile: customer.customerMobile,
        customerAddress: customer.customerAddress ?? null,
        customerContactMobile: isMaskedValue(ticket.customer_mobile) ? null : ticket.customer_mobile,
      }));
      toast.success(`Customer ${customer.customerName} logged in from ticket ${ticket.ticket_number}.`);
    }
    // A custom line left in the saved cart (an earlier estimate, or an earlier try at this ticket) would be
    // ordered alongside this one, so only the lines built from this ticket's current data go to checkout.
    // Read from the store as it is NOW, not from this render: on a slow connection an earlier click on this ticket
    // may have added its line while this one was waiting, and that line must be replaced, not added to.
    const staleLines = selectCartItems(store.getState()).filter((i) => i.customLine
      && (i.ticketNumber === ticket.ticket_number || cartCustomerId === ticket.customer_party_id));
    for (const stale of staleLines) {
      dispatch(removeItem({
        itemId: stale.itemId, sizeId: stale.sizeId, styleId: stale.styleId,
        freeGiftPromoCode: stale.freeGiftPromoCode ?? null, customLineId: stale.customLineId, keepOffers: true,
      }));
    }
    if (staleLines.length) toast.info('An earlier custom order line was removed from the cart.');
    for (const { item, line, summary } of lines) {
      dispatch(addItem({
        itemId: item.item_id,
        itemCode: item.item_code,
        itemName: item.item_name,
        quantity: 1,
        unitPrice: summary.subTotal,
        sizeId: line.item_size_id ?? null,
        sizeName: summary.sizeName,
        attributes: { karat: summary.karat, metal_color: summary.color },
        image: summary.imagePath ? resolveImageSrc(summary.imagePath) : null,
        productUrl: null,
        hasStock: false,
        customLineId: crypto.randomUUID(),
        customLine: line,
        ticketNumber: ticket.ticket_number,
        ticketSku: summary.sku,
      }));
    }
    toast.success(`Order for ${ticket.ticket_number} added to the cart.`);
    openCheckout();
    return true;
  };

  // One checkout at a time: a second click (or a double click before the button disables) does nothing, and the
  // button stays locked once the order line is on its way to checkout, so the same ticket can't be sent twice.
  const runCheckout = async (fn) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setIsBusy(true);
    let sent = false;
    try {
      sent = (await fn()) === true;
    } finally {
      if (!sent) {
        busyRef.current = false;
        setIsBusy(false);
      }
    }
  };
  // This ticket's order line is already in the cart for its customer: go there instead of building it again.
  const inCart = cartCustomerId === ticket.customer_party_id
    && cartItems.some((i) => i.ticketNumber === ticket.ticket_number && i.customLine);
  const goToCheckout = () => { if (!isNavigating) openCheckout(); };
  // What the full-screen loader says, or null when nothing is running. After the hand-off only the navigation
  // keeps it up, so a navigation that ends without leaving this page doesn't leave the screen covered.
  const loadingLabel = isNavigating ? 'Opening checkout…'
    : isPreparing ? "Getting the workflow team's OrnaVerse item ready…"
      : isAttaching ? 'Logging in the customer…'
        : isBusy && !handedOff ? 'Preparing the order…'
          : null;

  return { sendToCart, runCheckout, isAttaching, isPreparing, isBusy, isNavigating, inCart, goToCheckout, loadingLabel };
}

/** Full-screen loader shown from the checkout click until the checkout screen opens, so agents know it's working. */
export function CheckoutLoadingOverlay({ label }) {
  if (!label) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm"
    >
      <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border bg-background p-6 text-center shadow-lg">
        <Loader2 size={36} className="animate-spin text-primary" aria-hidden="true" />
        <p className="text-base font-semibold text-foreground">{label}</p>
        <p className="text-sm text-muted-foreground">
          This can take a few seconds on a slow connection. Please wait — there&apos;s no need to click again.
        </p>
      </div>
    </div>
  );
}

/** Blockers, OrnaVerse choices, mapping notes, figure checks and totals for one order line. */
export function OrderLineReview({ result, overrides, onChoose }) {
  const { blockers = [], warnings = [], review = [], unresolved = [], checks = [], summary } = result ?? {};
  const mismatches = checks.filter((c) => !c.ok);
  const pendingChoices = unresolved.filter((u) => u.chosen == null).length;
  return (
    <>
      {blockers.length > 0 && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <p className="font-medium">The order can&apos;t be placed until the workflow team corrects:</p>
          <ul className="mt-1 list-disc pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        </div>
      )}
      {unresolved.length > 0 && !blockers.length && (
        <div className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="font-medium">
            These values don&apos;t exist in OrnaVerse — choose the correct one for each before ordering
            {pendingChoices ? ` (${pendingChoices} left)` : ''}:
          </p>
          {unresolved.map((u) => (
            <div key={u.key} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Stone {u.name} <strong>&quot;{u.raw || 'not given'}&quot;</strong>
                <span className="text-xs"> · {u.stones} stone{u.stones > 1 ? 's' : ''}</span>
              </span>
              <Select value={overrides[u.key] != null ? String(overrides[u.key]) : ''} onValueChange={(v) => onChoose(u.key, v)}>
                <SelectTrigger className="h-10 w-full bg-background sm:w-56" aria-label={`OrnaVerse ${u.name} for "${u.raw || 'not given'}"`}>
                  <SelectValue placeholder={`Choose ${u.name}`} />
                </SelectTrigger>
                <SelectContent>
                  {u.options.map((o) => <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      )}
      {review.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="font-medium">These values didn&apos;t match OrnaVerse exactly and were mapped as below — for information:</p>
          <ul className="mt-1 list-disc pl-5">{review.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
      {warnings.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-amber-800 dark:text-amber-200">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      )}

      {checks.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className={`text-sm font-medium ${mismatches.length ? 'text-amber-800 dark:text-amber-200' : 'text-emerald-700 dark:text-emerald-300'}`}>
            {mismatches.length
              ? `${mismatches.length} figure${mismatches.length > 1 ? 's' : ''} differ from today's OrnaVerse reference (the rate was locked when the ticket was created) — for information only; the order uses the workflow figures.`
              : 'All figures match OrnaVerse.'}
          </p>
          <ChecksList checks={checks} />
          <ChecksTable checks={checks} />
        </div>
      )}

      {summary && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg bg-background p-3 text-sm sm:grid-cols-3">
          {[
            ['Metal', `${formatAmountOrDash(summary.metalAmount)} @ ${formatAmountOrDash(summary.metalRate)}/g`],
            ['Diamonds / stones', formatAmountOrDash(summary.stonesTotal)],
            ['Labour', summary.labourAmount ? `${formatAmountOrDash(summary.labourAmount)} @ ${formatAmountOrDash(summary.labourRate)}/g` : '—'],
            ['Sub total', formatAmountOrDash(summary.subTotal)],
            ['Tax', formatAmountOrDash(summary.taxAmount)],
            ['Net amount', formatAmountOrDash(summary.netAmount)],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-col">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className={`tabular-nums ${label === 'Net amount' ? 'font-semibold' : ''}`}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

/** Builds the order straight from the workflow team's final details, highlighting anything that doesn't match OrnaVerse. */
export default function TicketOrderPanel({ ticket, partyId, onRequestChanges }) {
  const action = useTicketAction(ticket.ticket_number, { partyId });
  const [note, setNote] = useState('');
  const [overrides, setOverrides] = useState({});
  const chooseOverride = (key, value) => setOverrides((prev) => ({ ...prev, [key]: Number(value) }));
  const { ready: lookupsReady, lookups } = useOrderLookups();
  const { sendToCart, runCheckout, isAttaching, isPreparing, isBusy, isNavigating, inCart, goToCheckout, loadingLabel } = useTicketCartHandoff(ticket, lookups);

  const final = ticket.final_details;
  const query = useQuery({
    queryKey: ['ticket-order', ticket.ticket_number, ticket.updated_at, overrides],
    queryFn: () => buildOrderFromFinal(final, ticket, lookups, overrides),
    enabled: !!final && lookupsReady,
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  if (!lookupsReady || query.isLoading) return <InlineLoader label="Building the order from the workflow team's final details…" />;
  if (query.isError) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
        <p>{query.error?.message ?? 'The order could not be built.'}</p>
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => query.refetch()}>Try again</Button>
      </div>
    );
  }

  const { blockers = [], review = [], unresolved = [], checks = [], line, item, summary } = query.data ?? {};
  const mismatches = checks.filter((c) => !c.ok);
  // Rate/figure differences (the rate was locked when the ticket was created) and mapped values are shown
  // for information and logged to the ticket history; only values with no OrnaVerse match need a choice.
  const hasNotes = mismatches.length > 0 || review.length > 0;
  const isRebuilding = query.isFetching && query.isPlaceholderData;
  const pendingChoices = unresolved.filter((u) => u.chosen == null).length;
  const canProceed = !!line && !blockers.length && !pendingChoices && !isRebuilding;

  const recordAcknowledgement = () => (hasNotes
    ? action.mutateAsync({
      action: 'acknowledge_pricing',
      mismatches: [
        ...mismatches.map((c) => ({ label: c.label, workflow: c.workflow ?? null, reference: c.reference ?? null })),
        ...review.map((r) => ({ label: r.slice(0, 200), workflow: null, reference: null })),
      ].slice(0, 30),
      note: note.trim() || null,
    }).catch(() => {
      toast.warning('The acknowledgement could not be saved to the ticket history — the order still proceeds.');
    })
    : Promise.resolve());

  const handleCheckout = () => runCheckout(async () => {
    try {
      await recordAcknowledgement();
    } catch (err) {
      toast.error(err.message);
      return false;
    }
    return sendToCart([{ final, view: ticket, overrides, line }]);
  });

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-primary/30 bg-primary/5 p-3 sm:p-4">
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Order from the workflow team&apos;s final details</span>
        <p className="text-sm text-foreground">
          {summary
            ? <>The order uses the workflow team&apos;s figures exactly: <strong>{summary.itemName}</strong>, {summary.karat}{summary.color ? ` ${summary.color}` : ''}, {summary.weight} g · net <strong>{formatAmountOrDash(summary.netAmount)}</strong>.</>
            : 'The order cannot be built from these final details.'}
        </p>
      </div>

      <OrderLineReview result={query.data} overrides={overrides} onChoose={chooseOverride} />

      {hasNotes && !blockers.length && (
        <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-background p-3 dark:border-amber-800">
          <Label htmlFor="ack-note" className="text-xs text-muted-foreground">Note (optional, saved in the ticket history with the differences above)</Label>
          <Textarea id="ack-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button type="button" variant="outline" className="h-11 w-full sm:w-auto" onClick={onRequestChanges}>Request changes</Button>
        {line && (
          <div className="w-full sm:w-48">
            <InvoiceReportButton
              resolveTransactionId={() => createEstimationTempVoucher(line)}
              optKey="transaction_item_id"
              documentId={APP_CONFIG.DOCUMENT_TYPES.ESTIMATION}
              documentLabel="Estimate"
            />
          </div>
        )}
        {inCart && !isBusy ? (
          <Button type="button" className="h-11 w-full gap-1.5 sm:w-auto" disabled={isNavigating} onClick={goToCheckout}>
            {isNavigating
              ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Opening checkout…</>
              : <><ShoppingCart size={16} aria-hidden="true" /> Already in cart · Go to checkout</>}
          </Button>
        ) : (
          <Button type="button" className="h-11 w-full gap-1.5 sm:w-auto" disabled={!canProceed || isBusy || action.isPending || isAttaching || isPreparing} onClick={handleCheckout}>
            {isBusy || isPreparing || isAttaching || action.isPending
              ? <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              : <ShoppingCart size={16} aria-hidden="true" />}
            {isPreparing ? "Opening the workflow team's OrnaVerse item…" : isAttaching ? 'Logging in customer…' : action.isPending ? 'Saving…' : isBusy ? 'Opening checkout…' : 'Proceed to checkout'}
          </Button>
        )}
      </div>
      <CheckoutLoadingOverlay label={loadingLabel} />
    </div>
  );
}
