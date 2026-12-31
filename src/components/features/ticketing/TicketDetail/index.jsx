'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Ban, Check, CheckCircle2, ClipboardPen, MessageSquareWarning, Pencil, Send, Undo2, XCircle } from 'lucide-react';

import TicketFileThumb from '@/components/features/ticketing/TicketFileThumb';
import TicketOrderPanel from '@/components/features/ticketing/TicketOrderPanel';
import TicketComments from '@/components/features/ticketing/TicketComments';
import TicketHistory from '@/components/features/ticketing/TicketHistory';
import QuoteButton from '@/components/features/ticketing/TicketQuote';
import {
  HoldButton, ResponseStatusBar, ResponseTimesCard, RESPONSE_ACTION_LABELS,
} from '@/components/features/ticketing/ResponseTimer';
import TicketRequestFields, { NameSelect, specsFromTicket } from '@/components/features/ticketing/TicketRequestFields';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useTicketAction } from '@/hooks/ticketing/useTickets';
import { useMetalRates } from '@/hooks/settings/useMetalRates';
import { useAttributeOptions, useKaratOptions } from '@/hooks/catalog/useCatalogFilterOptions';
import APP_CONFIG from '@/constants/appConfig';
import { TICKET_STATUS, FINDINGS_STATUSES, advanceModeFields, goldKarat, ticketStatusLabel, isSentBack } from '@/lib/ticketing/constants';
import { finalSku, workflowFinding, storeFindings } from '@/lib/ticketing/normalize';
import { useSelector } from 'react-redux';
import BankPosSelect from '@/components/features/checkout/BankPosSelect';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOrderHeaderConfig } from '@/hooks/checkout/useOrderHeaderConfig';
import { useQuery } from '@tanstack/react-query';
import { createAdvanceReceipt, listUnusedAdvanceReceipts, findReusedPaymentRefs } from '@/services/advanceReceiptService';
import AdvanceReceiptLink from '@/components/features/ticketing/AdvanceReceiptLink';
import TicketCreditAdvance from '@/components/features/ticketing/TicketCreditAdvance';
import TicketWorkflowStatus from '@/components/features/ticketing/TicketWorkflowStatus';
import { validatePayments, toStoredPayment } from '@/lib/checkout/paymentModeRules';
import { resolveDocumentDateTime } from '@/lib/dateUtils';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import PhoneLink from '@/components/shared/PhoneLink';
import { formatAmountOrDash } from '@/lib/priceUtils';
import { DESIGN_SPEC_KEYS, DESIGN_SPEC_LABELS, designSpecText } from '@/lib/ticketing/designSpecs';
import CheckoutPaymentSection from '@/components/features/checkout/CheckoutPaymentSection';
import { roundTotal, workflowTotal, WORKFLOW_TOTAL_LABELS } from '@/lib/ticketing/quotePrefill';

export const STATUS_TONES = {
  awaiting_g2d: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  g2d_not_possible: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  g2d_returned: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  g2d_shared: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
  awaiting_cad: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  awaiting_customer_feedback: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  g2d_approved: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
  ready_to_confirm: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
  in_progress: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  final_received: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  awaiting_final: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  order_placed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  cancelled: 'bg-destructive/10 text-destructive',
};

const STAGES = [
  { key: 'raised', label: 'Request raised' },
  { key: 'g2d', label: 'Estimate' },
  { key: 'advance', label: 'Estimate approval & advance' },
  { key: 'design', label: 'CAD design' },
  { key: 'cad_ok', label: 'CAD approval' },
  { key: 'final', label: 'Final details & SKU' },
  { key: 'order', label: 'Order placed' },
];

const STAGE_BY_STATUS = {
  // "Not possible" sends the ticket back to the request step (the store revises and resubmits it).
  g2d_not_possible: 0,
  g2d_returned: 0,
  awaiting_g2d: 1,
  g2d_shared: 2,
  awaiting_cad: 3,
  awaiting_customer_feedback: 4,
  awaiting_final: 5,
  final_received: 6,
  order_placed: 6,
};

export const ACTION_LABELS = {
  ticket_created: 'Ticket created',
  request_updated: 'Request updated',
  share_g2d_estimate: 'Estimate shared by CAD team',
  g2d_approved: 'Customer approved estimate – order confirmed',
  g2d_rejected: 'Estimate changes requested',
  g2d_not_possible: 'CAD team: estimate not possible – sent back to the store',
  g2d_returned: 'CAD team returned the request to the store to correct',
  findings_added: 'Findings added by the store',
  g2d_resubmitted: 'Request revised & resubmitted to the CAD team',
  design_shared: 'Design shared by CAD team',
  share_cad_design: 'CAD design shared by CAD team',
  order_created: 'Final details sent · manufacturing order created by workflow team',
  design_approved: 'Design approved',
  design_rejected: 'Design changes requested',
  pricing_acknowledged: 'Workflow figures accepted despite highlighted differences',
  final_reopened: 'Final details sent back – revised final details requested',
  final_reopened_cad: 'Final details sent back – design changes requested from CAD',
  ticket_cancelled: 'Ticket cancelled',
  pos_order_placed: 'Order placed in OrnaVerse',
  ...RESPONSE_ACTION_LABELS,
};

export const SPEC_LABELS = [
  ['category', 'Category'], ['size', 'Size'], ['budget', 'Budget'],
  ['karat', 'Karat'], ['metal', 'Metal color'], ['gold_weight', 'Metal weight (g)'],
];


export const formatDateTime = (value) => (value
  ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '—');

// OrnaVerse keeps birthdays/anniversaries as day + month with year 0001 when the year isn't known.
export const formatProfileDate = (value) => {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', ...(d.getFullYear() > 1900 && { year: 'numeric' }) });
};

export const formatSpec = (key, value) => {
  if (DESIGN_SPEC_KEYS.includes(key)) return designSpecText(key, value) ?? '—';
  if (value == null || value === '') return '—';
  return key === 'budget' ? formatAmountOrDash(value) : String(value);
};

/** The design details (reference design no., gender, diamonds, gemstones) a request has filled in. */
export const designSpecRows = (specs = {}) => DESIGN_SPEC_LABELS
  .map(([key, label]) => [label, designSpecText(key, specs[key])])
  .filter(([, value]) => value);

export const designFiles = (design) => design.files.map((f) => ({
  ...f,
  type: /\.pdf($|\?)/i.test(f.url) ? 'application/pdf' : 'image/*',
}));

export const versionText = (version) => `V${String(version).replace(/^v/i, '')}`;

export function TicketStatusBadge({ status, label }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_TONES[status] ?? 'bg-muted text-muted-foreground'}`}>
      {label ?? ticketStatusLabel(status)}
    </span>
  );
}

/**
 * What the CAD team's send-backs did to the request step, for the progress trackers: `now` while the request is back
 * with the store ("Returned by CAD" / "Not possible"), `past` as a count of earlier ones ("Returned 1×").
 */
export function sendBackNote(unit) {
  const status = unit?.status;
  const now = status === TICKET_STATUS.G2D_RETURNED ? 'Returned by CAD' : status === TICKET_STATUS.G2D_NOT_POSSIBLE ? 'Not possible' : null;
  const past = [
    unit?.returned && `Returned ${unit.returned.count}×`,
    unit?.not_possible && `Not possible ${unit.not_possible.count}×`,
  ].filter(Boolean).join(' · ');
  return { now, past: past || null };
}

function StageTracker({ status, ticket }) {
  const current = STAGE_BY_STATUS[status] ?? 0;
  const sentBack = sendBackNote(ticket);
  return (
    <ol className="flex items-start overflow-x-auto rounded-xl border border-border bg-card p-4 sm:p-5">
      {STAGES.map((stage, i) => {
        const done = i < current || (status === TICKET_STATUS.ORDER_PLACED && i === current);
        const active = i === current && !done;
        const backNow = i === 0 && active && sentBack.now;
        return (
          <li key={stage.key} className="flex min-w-24 flex-1 flex-col items-center gap-1.5 text-center">
            <div className="flex w-full items-center">
              <span className={`h-0.5 flex-1 ${i === 0 ? 'invisible' : i <= current ? 'bg-primary' : 'bg-border'}`} />
              <span
                className={`flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold ${done ? 'border-primary bg-primary text-primary-foreground'
                  : backNow ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                  : active ? 'border-primary bg-background text-primary'
                    : 'border-border bg-background text-muted-foreground'}`}
                aria-current={active ? 'step' : undefined}
              >
                {done ? <Check size={14} aria-hidden="true" /> : backNow ? <Undo2 size={14} aria-hidden="true" /> : i + 1}
              </span>
              <span className={`h-0.5 flex-1 ${i === STAGES.length - 1 ? 'invisible' : i < current ? 'bg-primary' : 'bg-border'}`} />
            </div>
            <span className={`px-1 text-xs ${active ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{stage.label}</span>
            {i === 0 && (backNow || sentBack.past) && (
              <span className="px-1 text-[11px] leading-tight text-red-700 dark:text-red-300">
                {backNow ? sentBack.now : sentBack.past}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function Card({ title, action, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-border bg-card p-4 sm:p-5 flex flex-col gap-3 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function InfoGrid({ items, columns = 'sm:grid-cols-2 lg:grid-cols-3' }) {
  return (
    <dl className={`grid grid-cols-1 gap-x-6 gap-y-3 text-sm ${columns}`}>
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-col min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="text-foreground wrap-break-word whitespace-pre-line">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function TextBlock({ label, children }) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="text-xs text-muted-foreground">{label}</span>
      <p className="rounded-lg bg-muted/50 p-3 text-foreground whitespace-pre-line wrap-break-word">{children}</p>
    </div>
  );
}

export function ReasonDialog({ isOpen, onOpenChange, title, description, label, confirmLabel, confirmVariant = 'default', isPending, onConfirm }) {
  const [text, setText] = useState('');
  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) setText(''); onOpenChange(open); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ticket-reason">{label} <span className="text-destructive">*</span></Label>
          <Textarea id="ticket-reason" rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Back</Button>
          <Button
            type="button"
            variant={confirmVariant}
            className={confirmVariant === 'destructive' ? 'h-11 bg-red-600 text-white hover:bg-red-700 hover:text-white' : 'h-11'}
            disabled={isPending || text.trim().length < 3}
            onClick={() => onConfirm(text.trim())}
          >
            {isPending ? 'Saving…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StepCard({ step, title, isCurrent, prompt, actions, children }) {
  return (
    <Card
      title={`${step} · ${title}`}
      className={isCurrent ? 'ring-2 ring-primary/40' : ''}
      action={isCurrent && actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    >
      {isCurrent && prompt && <p className="rounded-lg bg-primary/5 p-3 text-sm text-foreground">{prompt}</p>}
      {children}
    </Card>
  );
}

export function DecisionTag({ decision }) {
  if (decision === 'approved') return <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">Approved</span>;
  if (decision === 'rejected') return <span className="text-xs font-medium text-destructive">Changes requested</span>;
  return null;
}

export const todayIso = (addDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + addDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function FormField({ label, htmlFor, required, children, className = '' }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <Label htmlFor={htmlFor}>{label} {required && <span className="text-destructive">*</span>}</Label>
      {children}
    </div>
  );
}

export function FormSection({ title, children }) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:p-4">
      <legend className="px-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

const formatQty = (value, unit) => (value == null || value === '' ? '—' : `${value}${unit ? ` ${unit}` : ''}`);

const LABOUR_TYPE_LABELS = { per_gram: 'Per gram', percentage: 'Percentage', fixed: 'Fixed' };

// The panel writes "n#a" / "NA" for a production field it has no value for.
const productionText = (v, empty = '—') => {
  const text = typeof v === 'string' ? v.trim() : v == null ? '' : String(v);
  if (!text || /^(n\s*[#/.]?\s*a)$/i.test(text)) return empty;
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * Findings at the final stage: the workflow's (from the final details) and the remarks the store typed. While the
 * product is at the final stage (`canAdd`) the jewellery consultant can type more; each one is saved as a remark,
 * logged in the history and the workflow timeline, and goes on the order line.
 */
export function FindingsPanel({ unit, canAdd, onSave, isPending }) {
  const [text, setText] = useState('');
  const fromWorkflow = workflowFinding(unit);
  const remarks = storeFindings(unit);
  const save = () => onSave(text.trim(), () => setText(''));
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <ClipboardPen size={14} aria-hidden="true" /> Findings
      </span>
      <p>
        <span className="text-muted-foreground">From the workflow team: </span>
        {fromWorkflow ?? (unit?.final_details ? 'Not given' : 'Comes with the final details')}
      </p>
      {remarks.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {remarks.map((r, i) => (
            <li key={`${r.at}-${i}`} className="rounded-md bg-muted/50 p-2">
              <p className="whitespace-pre-line">{r.text}</p>
              <p className="text-xs text-muted-foreground">Store remark · {r.by}{r.store_code ? ` (${r.store_code})` : ''} · {formatDateTime(r.at)}</p>
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`findings-${unit?.item_id ?? unit?.ticket_number}`} className="text-sm">
            Add findings (screw back, lock, chain length… anything the order needs)
          </Label>
          <Textarea
            id={`findings-${unit?.item_id ?? unit?.ticket_number}`}
            rows={2}
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. Screw back for both earrings"
          />
          <div>
            <Button type="button" className="h-10 gap-1.5" disabled={isPending || text.trim().length < 2} onClick={save}>
              <Send size={16} aria-hidden="true" /> {isPending ? 'Saving…' : 'Save findings'}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Saved as a remark on the ticket, shown to the CAD team in the timeline and added to the order line.</p>
        </div>
      )}
    </div>
  );
}

export function FinalDetails({ details }) {
  const { lineItem = {}, metal, stones = [], labour } = details;
  return (
    <div className="flex flex-col gap-4">
      <InfoGrid
        items={[
          ['Received', `${formatDateTime(details.received_at)}${details.received_by ? ` by ${details.received_by}` : ''}`],
          ['Manufacturing order (panel)', details.manufacturing_order_number ?? '—'],
          ['Panel status', details.panel_status_label?.replace(/G2D estimate/gi, 'Estimate').replace(/G2D/gi, 'Estimate') ?? '—'],
          ['SKU', finalSku(details) ?? 'Not received yet'],
        ]}
      />

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Item</span>
        <div className="flex flex-wrap items-start gap-3">
          {lineItem.image && <TicketFileThumb file={{ url: lineItem.image, file_name: lineItem.item_name ?? 'Final design', type: 'image/*' }} />}
          <InfoGrid
            items={[
              ['Item', lineItem.item_name ?? '—'],
              ['Category', lineItem.category ?? '—'],
              ['Size', lineItem.item_size_name ?? '—'],
              ['Weight', formatQty(lineItem.weight, 'g')],
            ]}
          />
        </div>
      </div>

      {metal && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Metal</span>
          <InfoGrid
            items={[
              ['Karat / colour', [metal.karat, metal.color].filter(Boolean).join(' ') || '—'],
              ['Weight', formatQty(metal.weight, 'g')],
              ['Purity', formatQty(metal.purity)],
              ['Rate (₹/g)', formatAmountOrDash(metal.rate)],
              ['Amount', formatAmountOrDash(metal.amount)],
            ]}
          />
        </div>
      )}

      {stones.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Diamonds / stones</span>
          {stones.map((s, i) => (
            <div key={s.id ?? i} className="rounded-lg border border-border p-3">
              <InfoGrid
                items={[
                  ['Group', s.group ?? '—'],
                  ['Type', s.type ?? '—'],
                  ['Shape', s.shape ?? '—'],
                  ['Colour / quality', [s.color, s.quality].filter(Boolean).join(' / ') || '—'],
                  ['Pieces / weight', `${s.pieces ?? '—'} pcs · ${formatQty(s.weight, 'ct')}`],
                  ['Rate (₹/ct) · amount', `${formatAmountOrDash(s.rate)} · ${formatAmountOrDash(s.amount)}`],
                ]}
              />
            </div>
          ))}
        </div>
      )}

      {labour && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Labour</span>
          <InfoGrid
            items={[
              ['Type', LABOUR_TYPE_LABELS[labour.type] ?? labour.type ?? '—'],
              ['Rate', labour.ratePerGram != null ? `${formatAmountOrDash(labour.ratePerGram)}/g` : formatAmountOrDash(labour.rate)],
              ['Amount', formatAmountOrDash(labour.amount)],
            ]}
          />
        </div>
      )}

      {details.production && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Production</span>
          <InfoGrid
            items={[
              ['Findings', workflowFinding({ final_details: details }) ?? 'Not given'],
              ['Vendor', productionText(details.production.vendor_name)],
              ['Rhodium', [productionText(details.production.rhodium_required), productionText(details.production.rhodium_type, '')].filter(Boolean).join(' · ')],
              ['Finishing', productionText(details.production.finishing)],
              ['With chain', productionText(details.production.with_chain)],
              ['Solitaire', productionText(details.production.is_solitaire)],
            ]}
          />
        </div>
      )}

      <div className="flex flex-col gap-1.5 rounded-lg bg-muted/50 p-3 text-sm">
        {[
          ['Sub total (excl. GST)', details.subTotal],
          ['Tax', details.taxAmount],
          ['Round off', details.roundOff],
          ['Net amount', details.netAmount],
          ['Amount received', details.amountReceived],
          ['Balance', details.balanceAmount],
        ].map(([label, value]) => (
          <div key={label} className={`flex justify-between ${label === 'Net amount' ? 'border-t border-border pt-1.5 font-semibold' : ''}`}>
            <span className="text-muted-foreground">{label}</span>
            <span className="tabular-nums">{formatAmountOrDash(value)}</span>
          </div>
        ))}
      </div>

      {details.orderNotes && <TextBlock label="Order notes">{details.orderNotes}</TextBlock>}
    </div>
  );
}

function ConfirmOrderDialog({ ticket, isOpen, onOpenChange, isPending, onSave, advanceReceipt, onReceiptCreated }) {
  const requested = ticket.requested_specs ?? {};
  const advanceReceiptId = advanceReceipt?.id ?? null;
  const [order, setOrder] = useState(() => ({
    order_date: todayIso(),
    // Prefilled with the workflow's total excluding GST; staff can change it.
    order_amount: workflowTotal(ticket) ? String(workflowTotal(ticket).amount) : '',
    // The advance is optional: the ticket can be processed without one.
    amount_received: advanceReceipt?.amount ?? '',
    advance_received_on: advanceReceipt?.date ?? todayIso(),
    payment_mode_id: '',
    bank_pos_id: '',
    reference_no: '',
    expected_delivery_date: '',
    karat: ticket.specs?.karat ?? requested.karat ?? '',
    metal: ticket.specs?.metal ?? requested.metal ?? '',
    size: ticket.specs?.size ?? requested.size ?? '',
    description: ticket.specs?.description ?? requested.description ?? '',
    remarks: '',
  }));
  const set = (key) => (e) => setOrder({ ...order, [key]: e?.target ? e.target.value : e });

  const { options: metalOptions } = useAttributeOptions(APP_CONFIG.ATTRIBUTE_TYPES.METAL_COLOR);
  const { options: karatOptions } = useKaratOptions();
  const rateCode = goldKarat(order.karat)?.rateCode;
  const { rates, isLoading: isRateLoading } = useMetalRates(rateCode ? [rateCode] : []);
  const goldRate = rateCode ? rates[0]?.rate ?? null : null;

  const [advancePayments, setAdvancePayments] = useState(() => advanceReceipt?.payments ?? []);
  const hasAdvance = Number(order.amount_received) > 0;
  const storeId = useSelector(selectActiveStoreId);
  const receiptHeader = useOrderHeaderConfig(APP_CONFIG.DOCUMENT_TYPES.POS_RECEIPT);
  const [isCreatingReceipt, setIsCreatingReceipt] = useState(false);
  const receiptLocked = !!advanceReceiptId;
  // An existing credit note / exchange / buyback credit used as the advance (no new receipt is booked).
  const [advanceCredit, setAdvanceCredit] = useState(null);
  const chooseCredit = (credit) => {
    setAdvanceCredit(credit);
    if (credit) setOrder((o) => ({ ...o, amount_received: credit.balance, advance_received_on: o.advance_received_on || todayIso() }));
  };
  const missing = [
    !order.order_date && 'order date',
    !(Number(order.order_amount) > 0) && 'order amount',
    !order.expected_delivery_date && 'expected delivery date',
    order.expected_delivery_date && order.order_date && order.expected_delivery_date <= order.order_date && 'expected delivery date after the order date',
    !order.karat && 'karat',
    !goldRate && "today's gold rate",
    hasAdvance && !order.advance_received_on && 'advance received date',
  ].filter(Boolean);
  const creditPayments = advanceCredit ? [advanceCredit.payment(Number(order.amount_received) || 0)] : null;
  const paymentError = advanceCredit
    ? (Number(order.amount_received) - advanceCredit.balance > 0.01 ? `Only ${formatAmountOrDash(advanceCredit.balance)} is left on ${advanceCredit.documentNo}.` : null)
    : hasAdvance && !receiptLocked
      ? validatePayments(advancePayments, { amountDue: Number(order.amount_received), label: 'the amount received' })
      : null;

  // Advance receipts already booked for this customer (e.g. at the counter) can be linked instead of booked again.
  const existingAdvances = useQuery({
    queryKey: ['ticket-unused-advances', ticket.customer_party_id],
    queryFn: () => listUnusedAdvanceReceipts(ticket.customer_party_id),
    enabled: isOpen && !receiptLocked && !!ticket.customer_party_id,
    staleTime: 0,
    gcTime: 0,
  });
  const linkExistingReceipt = (r) => {
    const payments = r.details.map(toStoredPayment);
    const date = String(r.documentDate ?? '').slice(0, 10) || todayIso();
    setOrder({ ...order, amount_received: r.amount, advance_received_on: date });
    setAdvancePayments(payments);
    onReceiptCreated({ id: r.id, amount: r.amount, date, payments, documentNo: r.documentNo });
    toast.success(`${r.documentNo} linked as this ticket's advance.`);
  };

  // The advance becomes a real OrnaVerse advance receipt first, so checkout can adjust it against the order.
  // A receipt already created for this ticket (e.g. a retry after an error) is reused, never created twice.
  const handleSubmit = async () => {
    if (hasAdvance && advanceCredit) {
      onSave({
        ...order,
        payment_mode: creditPayments[0].modeName,
        payment_mode_id: creditPayments[0].modeId ?? null,
        bank_pos_id: null,
        reference_no: advanceCredit.documentNo ?? null,
        advance_receipt_id: null,
        advance_credit: { transaction_id: advanceCredit.id, document_id: advanceCredit.documentId },
        payments: creditPayments,
      });
      return;
    }
    let receiptId = advanceReceiptId;
    if (hasAdvance && !receiptId) {
      if (!receiptHeader.isReady) {
        if (receiptHeader.isError) receiptHeader.refetch();
        return toast.error(receiptHeader.isConfigMissing
          ? "Advance receipts aren't set up for this store yet — contact OrnaVerse support."
          : 'Store configuration is still loading — try again in a moment.');
      }
      setIsCreatingReceipt(true);
      try {
        const reused = await findReusedPaymentRefs(ticket.customer_party_id, advancePayments);
        if (reused.length) {
          const [first] = reused;
          toast.error(`Reference ${first.refNo} is already on advance receipt ${first.documentNo} for this customer — link that receipt instead of booking the payment twice.`);
          return;
        }
        const res = await createAdvanceReceipt({
          partyId: ticket.customer_party_id,
          activeStoreId: storeId,
          financialYearId: receiptHeader.financialYearId,
          ledgerId: receiptHeader.ledgerId,
          numberOfBackdatedDays: receiptHeader.numberOfBackdatedDays,
          documentDate: resolveDocumentDateTime(order.advance_received_on).toISOString(),
          narration: `Advance for custom order ticket ${ticket.ticket_number}`,
          payments: advancePayments,
        });
        receiptId = res?.EntityId;
        if (!receiptId) throw new Error('OrnaVerse did not return the advance receipt.');
        onReceiptCreated({
          id: receiptId,
          amount: order.amount_received,
          date: order.advance_received_on,
          payments: advancePayments.map(toStoredPayment),
        });
        toast.success('Advance receipt created in OrnaVerse.');
      } catch (err) {
        toast.error(err?.response?.data?.Error?.Message ?? err?.message ?? 'The advance receipt could not be created.');
        return;
      } finally {
        setIsCreatingReceipt(false);
      }
    }
    const stored = hasAdvance ? advancePayments.map(toStoredPayment) : [];
    onSave({
      ...order,
      payment_mode: stored.map((p) => p.modeName).join(', ') || null,
      payment_mode_id: stored[0]?.modeId ?? null,
      bank_pos_id: stored.find((p) => p.bankPosId)?.bankPosId ?? null,
      reference_no: stored.map((p) => p.refNo).filter(Boolean).join(', ') || null,
      advance_receipt_id: receiptId,
      payments: stored,
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Customer approved – confirm order</DialogTitle>
          <DialogDescription>{ticket.ticket_number} · {ticket.customer_name} · {ticket.store_name}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-foreground">Moves to <strong>CAD design in progress</strong> – goes to <strong>CAD</strong>.</p>
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          After this, product and commercial details are locked.
        </p>

        <FormSection title="Order details">
          <FormField label="Order date" htmlFor="co-date" required>
            <Input id="co-date" className="h-11" type="date" max={todayIso()} value={order.order_date} onChange={set('order_date')} />
          </FormField>
          <FormField label="Order amount (₹)" htmlFor="co-amount" required>
            <Input id="co-amount" className="h-11" type="number" min="0" inputMode="decimal" value={order.order_amount} onChange={set('order_amount')} />
            {workflowTotal(ticket) && (
              <p className="text-xs text-muted-foreground">{WORKFLOW_TOTAL_LABELS[workflowTotal(ticket).source]}: {formatAmountOrDash(workflowTotal(ticket).amount)}</p>
            )}
          </FormField>
          <FormField label={`Gold rate (₹/g)${order.karat ? ` · today, ${order.karat}` : ''}`} htmlFor="co-rate" required>
            <Input
              id="co-rate"
              className="h-11 bg-muted/50"
              readOnly
              aria-readonly="true"
              value={goldRate ? formatAmountOrDash(goldRate) : isRateLoading ? 'Fetching today’s rate…' : 'Not available for this karat'}
            />
          </FormField>
          <FormField label="Expected delivery date" htmlFor="co-delivery" required>
            <Input id="co-delivery" className="h-11" type="date" min={todayIso(1)} value={order.expected_delivery_date} onChange={set('expected_delivery_date')} />
          </FormField>
          <FormField label="Karat" htmlFor="co-karat" required>
            <NameSelect id="co-karat" value={order.karat} onChange={set('karat')} options={karatOptions.map((o) => o.label)} placeholder="Select karat" />
          </FormField>
          <FormField label="Metal" htmlFor="co-metal">
            <NameSelect id="co-metal" value={order.metal} onChange={set('metal')} options={metalOptions.map((o) => o.label)} placeholder="Select color" />
          </FormField>
          <FormField label="Size" htmlFor="co-size">
            <Input id="co-size" className="h-11" maxLength={100} value={order.size} onChange={set('size')} />
          </FormField>
          <FormField label="Description / discount & offer" htmlFor="co-description" className="sm:col-span-2">
            <Textarea id="co-description" rows={3} maxLength={2000} value={order.description} onChange={set('description')} />
          </FormField>
          <FormField label="Remarks" htmlFor="co-remarks" className="sm:col-span-2">
            <Textarea id="co-remarks" rows={3} maxLength={1000} value={order.remarks} onChange={set('remarks')} />
          </FormField>
        </FormSection>

        <FormSection title="Advance payment (optional)">
          {receiptLocked && (
            <p className="rounded-lg bg-muted/50 p-2 text-xs text-muted-foreground sm:col-span-2">
              {advanceReceipt?.documentNo ? `Advance receipt ${advanceReceipt.documentNo}` : 'The advance receipt'} is linked
              in OrnaVerse — Submit attaches it to this ticket.
            </p>
          )}
          {!receiptLocked && (
            <TicketCreditAdvance
              partyId={ticket.customer_party_id}
              customerName={ticket.customer_name}
              enabled={isOpen}
              selected={advanceCredit}
              onSelect={chooseCredit}
            />
          )}
          {!receiptLocked && !advanceCredit && (existingAdvances.data ?? []).length > 0 && (
            <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="font-medium">
                {ticket.customer_name} has advance receipts with money still left on them. If the advance was already taken, link it here
                instead of booking it again:
              </p>
              {existingAdvances.data.map((r) => (
                <div key={r.id} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    <strong>{r.documentNo}</strong> · {formatAmountOrDash(r.amount)}{r.total - r.amount > 0.01 && ` left of ${formatAmountOrDash(r.total)}`} · {formatProfileDate(r.documentDate)}
                    {r.details.length > 0 && ` · ${r.details.map((d) => `${d.modeName}${d.refNo ? ` ref ${d.refNo}` : ''}`).join(', ')}`}
                  </span>
                  <Button type="button" size="sm" variant="outline" className="h-9 bg-background" onClick={() => linkExistingReceipt(r)}>
                    Use this receipt
                  </Button>
                </div>
              ))}
            </div>
          )}
          <FormField label="Amount received (₹)" htmlFor="co-received">
            <Input id="co-received" className="h-11" type="number" min="0" inputMode="decimal" disabled={receiptLocked} value={order.amount_received} onChange={set('amount_received')} />
          </FormField>
          <FormField label="Advance received date" htmlFor="co-adv-date" required={hasAdvance}>
            <Input id="co-adv-date" className="h-11" type="date" max={todayIso()} disabled={receiptLocked} value={order.advance_received_on} onChange={set('advance_received_on')} />
          </FormField>
          {!receiptLocked && !advanceCredit && (
            <div className="sm:col-span-2 pt-1">
              <Label className="text-sm font-medium mb-1.5 block">Payment Mode {hasAdvance && <span className="text-destructive">*</span>}</Label>
              <CheckoutPaymentSection
                bare={true}
                hideHelpers={true}
                allowPartial={false}
                amountDue={Number(order.amount_received) || 0}
                onChange={setAdvancePayments}
                partyId={ticket.customer_party_id}
                storeId={storeId}
              />
            </div>
          )}
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {advanceCredit
              ? `The advance is ${advanceCredit.label.toLowerCase()} ${advanceCredit.documentNo}; checkout applies it automatically.`
              : `The advance is booked as an OrnaVerse advance receipt for ${ticket.customer_name}; at checkout use “Advance Paid” to adjust it against the order.`}
          </p>
        </FormSection>

        {missing.length > 0 && (
          <p className="text-xs text-muted-foreground">To submit, fill in: {missing.join(', ')}.</p>
        )}
        {paymentError && Number(order.amount_received) > 0 && (
          <p className="text-xs text-muted-foreground">Advance payment: {paymentError}</p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" className="h-11" disabled={isPending || isCreatingReceipt || missing.length > 0 || !!paymentError} onClick={handleSubmit}>
            {isCreatingReceipt ? 'Creating advance receipt…' : isPending ? 'Submitting…' : 'Submit'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const REOPEN_TARGETS = [
  { value: 'cad', label: 'Design changes', hint: 'Goes back to the CAD team for a new design version.' },
  { value: 'final', label: 'Final details only', hint: 'Design stays approved; the workflow team re-sends the final details & SKU.' },
];

export function ReopenFinalDialog({ isOpen, onOpenChange, isPending, onConfirm }) {
  const [target, setTarget] = useState('cad');
  const [reason, setReason] = useState('');
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request changes to the final details</DialogTitle>
          <DialogDescription>The received final details are kept on the ticket as a previous version.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="What needs to change">
          {REOPEN_TARGETS.map((t) => (
            <label
              key={t.value}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${target === t.value ? 'border-primary bg-primary/5' : 'border-border'}`}
            >
              <input type="radio" name="reopen-target" className="mt-1" value={t.value} checked={target === t.value} onChange={() => setTarget(t.value)} />
              <span className="flex flex-col">
                <span className="font-medium text-foreground">{t.label}</span>
                <span className="text-xs text-muted-foreground">{t.hint}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reopen-reason">Changes the customer wants <span className="text-destructive">*</span></Label>
          <Textarea id="reopen-reason" rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Back</Button>
          <Button type="button" className="h-11" disabled={isPending || reason.trim().length < 3} onClick={() => onConfirm({ target, reason: reason.trim() })}>
            {isPending ? 'Saving…' : target === 'cad' ? 'Send to CAD' : 'Send to workflow team'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PreviousFinalDetails({ revisions }) {
  return (
    <details className="rounded-lg border border-border p-3 text-sm">
      <summary className="cursor-pointer font-medium text-foreground">Previous final details ({revisions.length})</summary>
      <div className="mt-3 flex flex-col gap-4">
        {[...revisions].reverse().map((r, i) => (
          <div key={i} className="flex flex-col gap-3 border-t border-border pt-3 first:border-0 first:pt-0">
            <p className="text-xs text-muted-foreground">
              Sent back {formatDateTime(r.requested_at)} by {r.requested_by} · {r.target === 'cad' ? 'design changes' : 'final details only'}
              {r.design_version ? ` · design ${versionText(r.design_version)}` : ''}
            </p>
            <TextBlock label="Changes requested">{r.reason}</TextBlock>
            {r.estimation && <FinalDetails details={{ ...r.estimation, manufacturing_order_number: r.manufacturing_order_number, panel_status_label: r.panel_status_label }} />}
          </div>
        ))}
      </div>
    </details>
  );
}

/** Why the CAD team marked this ticket / product "Not possible", and what the store does next. */
/** The CAD team's latest send-back of a request: "Not possible" or "Returned to store" (kind 'returned'). */
export const sentBackInfo = (unit) => (unit?.status === TICKET_STATUS.G2D_RETURNED ? unit.returned ?? { kind: 'returned' } : unit?.not_possible);

export function NotPossibleNotice({ info, onResubmit, canResubmit = true }) {
  const returned = info?.kind === 'returned';
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
      <p className="flex items-center gap-1.5 font-semibold">
        {returned
          ? <><Undo2 size={16} aria-hidden="true" /> The CAD team returned this request to the store to correct</>
          : <><Ban size={16} aria-hidden="true" /> The CAD team marked this request as not possible</>}
      </p>
      {info?.reason && <p className="whitespace-pre-line">Reason: {info.reason}</p>}
      <p className="text-xs opacity-80">
        {[returned && info?.cad_person ? `CAD: ${info.cad_person}` : null, info?.by, info?.at ? formatDateTime(info.at) : null,
          info?.count > 1 ? `${info.count} times so far` : null].filter(Boolean).join(' · ')}
      </p>
      <p>
        {returned
          ? 'Correct what the CAD team asked for (check the comments too), then resubmit the request for the estimate — or cancel it.'
          : 'Discuss alternatives with the customer, revise the request and resubmit it for a fresh estimate — or cancel it.'}
      </p>
      {canResubmit && onResubmit && (
        <div>
          <Button type="button" className="h-10 gap-1.5" onClick={onResubmit}>
            <Send size={16} aria-hidden="true" /> {returned ? 'Correct & resubmit' : 'Revise & resubmit'}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Edits the request. With `resubmit` it is the store's "Revise & resubmit" after a "Not possible":
 * a note on what was discussed is required and the request goes back to the CAD team for an estimate.
 */
export function EditRequestDialog({ ticket, isOpen, onOpenChange, isPending, onSave, maxFiles, resubmit = false }) {
  const [specs, setSpecs] = useState(() => specsFromTicket(ticket.requested_specs));
  const [files, setFiles] = useState([]);
  const [remarks, setRemarks] = useState('');
  const remarksOk = remarks.trim().length >= 5;
  const returned = sentBackInfo(ticket)?.kind === 'returned';
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{!resubmit ? 'Update request' : returned ? 'Correct & resubmit to the CAD team' : 'Revise & resubmit to the CAD team'}</DialogTitle>
          <DialogDescription>
            {resubmit && returned
              ? 'Correct what the CAD team asked for, note what you changed, and send it back for the estimate. Recorded in the ticket history.'
              : resubmit
              ? 'Change what the customer agreed to, note what was discussed, and send it back for a fresh estimate. Recorded in the ticket history.'
              : 'Changes are sent to the CAD team and recorded in the ticket history.'}
          </DialogDescription>
        </DialogHeader>
        {resubmit && sentBackInfo(ticket)?.reason && (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950/40 dark:text-red-100">
            CAD team&apos;s reason: {sentBackInfo(ticket).reason}
          </p>
        )}
        <TicketRequestFields
          specs={specs}
          onSpecsChange={setSpecs}
          files={files}
          onFilesChange={setFiles}
          existingFileCount={ticket.reference_images?.length ?? 0}
          maxFiles={maxFiles}
        />
        {resubmit && (
          <FormField label="What was discussed with the customer / what changed" htmlFor="resubmit-remarks" required>
            <Textarea
              id="resubmit-remarks"
              rows={3}
              maxLength={2000}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Customer agreed to 14K instead of 18K and a lower gold weight"
            />
          </FormField>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            type="button"
            className="h-11"
            disabled={isPending || (resubmit && !remarksOk)}
            onClick={() => onSave({ specs, file_ids: files.map((f) => f.id), ...(resubmit && { remarks: remarks.trim() }) })}
          >
            {isPending ? (resubmit ? 'Resubmitting…' : 'Saving…') : (resubmit ? 'Resubmit to CAD team' : 'Save changes')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Full ticket view. partyId is passed when opened from a customer's profile (cross-store access). */
export default function TicketDetail({ ticket, partyId }) {
  const action = useTicketAction(ticket.ticket_number, { partyId });
  const [dialog, setDialog] = useState(null);
  const [advanceReceipt, setAdvanceReceipt] = useState(null);

  const run = (payload, successMessage, onDone) => action.mutate(payload, {
    onSuccess: () => {
      toast.success(successMessage);
      setDialog(null);
      onDone?.();
    },
    onError: (err) => toast.error(err.message),
  });

  const { status } = ticket;
  const isLive = status !== TICKET_STATUS.CANCELLED && status !== TICKET_STATUS.ORDER_PLACED;
  const designs = ticket.designs ?? [];
  const g2d = ticket.g2d_estimates ?? [];
  const requested = ticket.requested_specs ?? ticket.specs ?? {};
  const latest = designs[0];
  const latestG2d = g2d[0];
  const orderDetails = ticket.order_details;
  const isCancelled = status === TICKET_STATUS.CANCELLED;
  const canDecideG2d = status === TICKET_STATUS.G2D_SHARED && latestG2d && !latestG2d.customer_decision;
  const canDecideDesign = status === TICKET_STATUS.AWAITING_CUSTOMER_FEEDBACK && latest && !latest.customer_decision;
  const profile = ticket.customer_profile;

  const decisionButtons = (onReject, onApprove, approveLabel) => (
    <>
      <Button type="button" variant="outline" className="h-11 gap-1.5" onClick={onReject}>
        <MessageSquareWarning size={16} aria-hidden="true" /> Request changes
      </Button>
      <Button type="button" className="h-11 gap-1.5" onClick={onApprove}>
        <CheckCircle2 size={16} aria-hidden="true" /> {approveLabel}
      </Button>
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold text-foreground">{ticket.ticket_number}</h1>
            <TicketStatusBadge status={status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {ticket.customer_name} · {requested.category ?? '—'} · Raised {formatDateTime(ticket.created_at)}
          </p>
        </div>
        {(isLive || (g2d.length > 0 && !isCancelled)) && (
          <div className="flex flex-wrap gap-2">
            {g2d.length > 0 && !isCancelled && <QuoteButton product={ticket} productId={ticket.ticket_number} className="h-11" />}
            {isLive && <HoldButton ticket={ticket} run={run} isPending={action.isPending} />}
            {isLive && (
              <Button type="button" className="h-11 gap-1.5 bg-red-600 text-white hover:bg-red-700 hover:text-white" onClick={() => setDialog('cancel')}>
                <XCircle size={16} aria-hidden="true" /> Cancel ticket
              </Button>
            )}
          </div>
        )}
      </div>

      {isLive && <ResponseStatusBar ticket={ticket} />}

      {isCancelled ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm flex flex-col gap-1">
          <p className="font-medium text-destructive">
            Cancelled {formatDateTime(ticket.cancelled_at)}{ticket.cancelled_by ? ` by ${ticket.cancelled_by}` : ''}
          </p>
          {ticket.cancel_reason && <p className="text-foreground whitespace-pre-line">Reason: {ticket.cancel_reason}</p>}
        </div>
      ) : (
        <StageTracker status={status} ticket={ticket} />
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <StepCard
            step={1}
            title="Customer requirement"
            isCurrent={status === TICKET_STATUS.AWAITING_G2D || isSentBack(status)}
            prompt={isSentBack(status)
              ? null
              : "Waiting for the CAD team's estimate. The request can still be updated until it is shared."}
            actions={isSentBack(status) ? (
              <Button type="button" className="h-11 gap-1.5" onClick={() => setDialog('resubmit')}>
                <Send size={16} aria-hidden="true" /> {status === TICKET_STATUS.G2D_RETURNED ? 'Correct & resubmit' : 'Revise & resubmit'}
              </Button>
            ) : (
              <Button type="button" variant="outline" className="h-11 gap-1.5" onClick={() => setDialog('edit')}>
                <Pencil size={16} aria-hidden="true" /> Update request
              </Button>
            )}
          >
            {isSentBack(status) && <NotPossibleNotice info={sentBackInfo(ticket)} canResubmit={false} />}
            <InfoGrid items={SPEC_LABELS.map(([key, label]) => [label, formatSpec(key, requested[key])])} />
            {designSpecRows(requested).length > 0 && <InfoGrid items={designSpecRows(requested)} />}
            {requested.requirement_notes && <TextBlock label="Requirement">{requested.requirement_notes}</TextBlock>}
            {requested.description && <TextBlock label="Description / discount & offer">{requested.description}</TextBlock>}
            {ticket.latest_cad_remark && <TextBlock label="Latest CAD remarks">{ticket.latest_cad_remark}</TextBlock>}
            {ticket.reference_images?.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-muted-foreground">Reference images</span>
                <div className="flex flex-wrap gap-2">
                  {ticket.reference_images.map((file) => <TicketFileThumb key={file.id ?? file.url} file={file} />)}
                </div>
              </div>
            )}
          </StepCard>

          <StepCard
            step={2}
            title="Estimate"
            isCurrent={canDecideG2d}
            prompt={latestG2d && `The CAD team has shared estimate round ${latestG2d.round}. Show it to the customer, then confirm the order once they approve, or send it back with the changes they want.`}
            actions={decisionButtons(() => setDialog('reject_g2d'), () => setDialog('approve_g2d'), 'Customer approved – confirm order')}
          >
            {g2d.length === 0 ? (
              <p className="text-sm text-muted-foreground">The CAD team hasn&apos;t shared the estimate yet.</p>
            ) : [...g2d].reverse().map((estimate) => (
              <div key={estimate.round} className="flex flex-col gap-3 border-t border-border pt-3 first:border-0 first:pt-0">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">Round {estimate.round}</span>
                  {estimate === latestG2d && g2d.length > 1 && <span className="text-xs font-medium text-violet-700 dark:text-violet-300">Latest</span>}
                  <span className="text-xs text-muted-foreground">{formatDateTime(estimate.at)} by {estimate.by}</span>
                  <DecisionTag decision={estimate.customer_decision} />
                </div>
                {estimate.changes.length > 0 && (
                  <InfoGrid
                    items={[
                      ...estimate.changes.map((c) => [
                        c.field,
                        `${c.to ?? '—'}${c.from && c.from !== c.to ? ` (requested ${c.from})` : ''}`,
                      ]),
                      ...(roundTotal(estimate) != null ? [['Total (excl. GST)', formatAmountOrDash(roundTotal(estimate))]] : []),
                    ]}
                  />
                )}
                {estimate.note && <TextBlock label="CAD remarks">{estimate.note}</TextBlock>}
                {estimate.files.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {designFiles(estimate).map((file) => <TicketFileThumb key={file.url} file={file} />)}
                  </div>
                )}
                {estimate.customer_feedback && (
                  <p className="rounded-lg bg-muted/50 p-2 text-sm whitespace-pre-line">
                    <span className="text-xs text-muted-foreground">Changes requested: </span>{estimate.customer_feedback}
                  </p>
                )}
              </div>
            ))}
            {orderDetails && (
              <div className="flex flex-col gap-2 rounded-lg border border-emerald-300 bg-emerald-50/60 p-3 dark:border-emerald-800 dark:bg-emerald-950/30">
                <span className="text-xs font-medium uppercase tracking-wide text-emerald-800 dark:text-emerald-200">Order confirmed by customer</span>
                <InfoGrid
                  items={[
                    ['Order date', formatProfileDate(orderDetails.order_date)],
                    ['Order amount', formatAmountOrDash(orderDetails.order_amount)],
                    ['Amount received', formatAmountOrDash(orderDetails.amount_received)],
                    ['Advance received', formatProfileDate(orderDetails.advance_received_on)],
                    ['Payment mode', orderDetails.payments?.length
                      ? orderDetails.payments.map((p) => `${p.modeName} ${formatAmountOrDash(p.amount)}`).join(' · ')
                      : (orderDetails.payment_mode ?? '—')],
                    ['Advance receipt', <AdvanceReceiptLink key="advance-receipt" receipt={orderDetails.advance_receipt} customerName={ticket.customer_name} />],
                    ['Reference no.', orderDetails.reference_no ?? '—'],
                    ...advanceModeFields(orderDetails.payment_mode)
                      .filter((f) => orderDetails.payment_details?.[f.key])
                      .map((f) => [f.label, orderDetails.payment_details[f.key]]),
                    ['Gold rate (₹/g)', formatAmountOrDash(orderDetails.gold_rate)],
                    ['Expected delivery', formatProfileDate(orderDetails.expected_delivery_date)],
                    ['Metal', [orderDetails.karat, orderDetails.metal].filter(Boolean).join(' ') || '—'],
                    ['Size', orderDetails.size ?? '—'],
                  ]}
                />
                {orderDetails.description && <TextBlock label="Description / discount & offer">{orderDetails.description}</TextBlock>}
                {orderDetails.remarks && <TextBlock label="Remarks">{orderDetails.remarks}</TextBlock>}
                <p className="text-xs text-muted-foreground">Confirmed {formatDateTime(orderDetails.confirmed_at)} by {orderDetails.confirmed_by}</p>
              </div>
            )}
          </StepCard>

          <StepCard
            step={3}
            title="CAD design"
            isCurrent={canDecideDesign}
            prompt={latest && `The CAD team has shared design ${latest.label}. Show it to the customer and record their decision.`}
            actions={latest && decisionButtons(() => setDialog('reject'), () => setDialog('approve'), `Approve ${latest.label}`)}
          >
            {ticket.cad_remarks && <TextBlock label="CAD remarks">{ticket.cad_remarks}</TextBlock>}
            {designs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {status === TICKET_STATUS.AWAITING_CAD ? 'The CAD team is working on the design.' : 'The CAD design follows once the estimate is approved.'}
              </p>
            ) : [...designs].reverse().map((design) => (
              <div key={design.version} className="flex flex-col gap-2 border-t border-border pt-3 first:border-0 first:pt-0">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">{design.label}</span>
                  {design === latest && designs.length > 1 && <span className="text-xs font-medium text-sky-700 dark:text-sky-300">Latest</span>}
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(design.uploaded_at)}{design.uploaded_by ? ` by ${design.uploaded_by}` : ''}
                  </span>
                  <DecisionTag decision={design.customer_decision} />
                </div>
                {design.cad_notes && <p className="text-sm text-muted-foreground whitespace-pre-line">{design.cad_notes}</p>}
                {design.files.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {designFiles(design).map((file) => <TicketFileThumb key={file.url} file={file} />)}
                  </div>
                ) : <p className="text-xs text-muted-foreground">No design file attached to this version.</p>}
                {design.customer_feedback && (
                  <p className="rounded-lg bg-muted/50 p-2 text-sm whitespace-pre-line">
                    <span className="text-xs text-muted-foreground">Customer feedback: </span>{design.customer_feedback}
                  </p>
                )}
              </div>
            ))}
          </StepCard>

          <StepCard
            step={4}
            title="Final details & order"
            isCurrent={[TICKET_STATUS.AWAITING_FINAL, TICKET_STATUS.FINAL_RECEIVED].includes(status)}
            prompt={status === TICKET_STATUS.FINAL_RECEIVED
              ? 'Final details received. Check the figures below, print the estimate, then proceed to checkout to apply offers and place the order.'
              : 'Design approved. Waiting for the team to send the final details.'}
          >
            {status === TICKET_STATUS.FINAL_RECEIVED && ticket.final_details && (
              <TicketOrderPanel
                // Reset only when new final details arrive. Keying on updated_at remounted the panel mid-checkout
                // (saving the price acknowledgement updates the ticket), which dropped the double-click lock and let
                // a second click on a slow connection add the order line to the cart again.
                key={`${ticket.ticket_number}|${JSON.stringify(ticket.final_details ?? null)}`}
                ticket={ticket}
                partyId={partyId}
                onRequestChanges={() => setDialog('reopen_final')}
              />
            )}
            {ticket.pos_order?.document_no && (
              <InfoGrid
                items={[
                  ['Order no.', ticket.pos_order.document_no],
                  ['Order placed', formatDateTime(ticket.pos_order.placed_at)],
                ]}
              />
            )}
            {(ticket.pos_order?.document_no || ticket.final_details?.manufacturing_order_number) && (
              <TicketWorkflowStatus workflow={ticket.workflow_order} />
            )}
            {(FINDINGS_STATUSES.includes(status) || storeFindings(ticket).length > 0 || workflowFinding(ticket)) && (
              <FindingsPanel
                unit={ticket}
                canAdd={FINDINGS_STATUSES.includes(status)}
                isPending={action.isPending}
                onSave={(text, done) => run({ action: 'add_findings', text }, 'Findings saved and shared with the CAD team.', done)}
              />
            )}
            {ticket.final_details ? (
              <FinalDetails details={ticket.final_details} />
            ) : (
              <p className="text-sm text-muted-foreground">The final details, will appear here once the team sends them.</p>
            )}
            {ticket.final_revisions?.length > 0 && <PreviousFinalDetails revisions={ticket.final_revisions} />}
          </StepCard>
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start lg:max-h-[calc(100dvh-7.5rem)] lg:overflow-y-auto lg:overscroll-contain lg:pr-1 [scrollbar-width:thin]">
          <Card title="Customer">
            <InfoGrid
              columns="sm:grid-cols-2 lg:grid-cols-1"
              items={[
                ['Name', ticket.customer_name],
                ['Customer code', profile?.party_code ?? '—'],
                ['Mobile', ticket.customer_mobile ? <PhoneLink phone={ticket.customer_mobile} /> : '—'],
                ['City', [profile?.city_name, profile?.state_name].filter(Boolean).join(', ') || '—'],
                ['Birthday', formatProfileDate(profile?.birth_date)],
                ['Anniversary', formatProfileDate(profile?.anniversary)],
              ]}
            />
          </Card>

          <Card title="Ticket">
            <InfoGrid
              columns="sm:grid-cols-2 lg:grid-cols-1"
              items={[
                ['Store', `${ticket.store_code} — ${ticket.store_name}`],
                ['Jewelry Consultant', ticket.sales_person_name],
                ['Created', `${formatDateTime(ticket.created_at)} by ${ticket.created_by}`],
                ['Order no.', ticket.pos_order?.document_no ?? '—'],
              ]}
            />
          </Card>

          <TicketComments ticket={ticket} partyId={partyId} />

          <ResponseTimesCard ticket={ticket} Card={Card} />

          <TicketHistory
            history={ticket.history ?? []}
            labels={ACTION_LABELS}
            Card={Card}
            requests={[{ item_id: null, specs: requested, images: ticket.reference_images ?? [] }]}
            requirementTexts={[requested.requirement_notes, requested.description]}
          />
        </div>
      </div>

      {canDecideG2d && dialog === 'approve_g2d' && (
        <ConfirmOrderDialog
          ticket={ticket}
          isOpen
          onOpenChange={(open) => setDialog(open ? 'approve_g2d' : null)}
          isPending={action.isPending}
          advanceReceipt={advanceReceipt}
          onReceiptCreated={setAdvanceReceipt}
          onSave={(order) => run(
            { action: 'approve_g2d', round: latestG2d.round, order },
            'Order confirmed and sent to CAD.',
          )}
        />
      )}
      {canDecideG2d && (
        <ReasonDialog
          isOpen={dialog === 'reject_g2d'}
          onOpenChange={(open) => setDialog(open ? 'reject_g2d' : null)}
          title={`Request changes to estimate round ${latestG2d.round}`}
          description="The customer's changes go to the CAD team for a revised estimate."
          label="Changes the customer wants"
          confirmLabel="Send to CAD"
          isPending={action.isPending}
          onConfirm={(feedback) => run({ action: 'reject_g2d', round: latestG2d.round, feedback }, 'Changes sent to the CAD team.')}
        />
      )}
      {canDecideDesign && (
        <ConfirmDialog
          isOpen={dialog === 'approve'}
          onOpenChange={(open) => setDialog(open ? 'approve' : null)}
          title={`Approve design ${latest.label}?`}
          description="Confirm the customer has approved this exact version. The workflow team will send the final details and SKU."
          confirmLabel="Approve"
          confirmVariant="default"
          onConfirm={() => run({ action: 'approve_design', version: latest.version }, `Design ${latest.label} approved.`)}
        />
      )}
      {canDecideDesign && (
        <ReasonDialog
          isOpen={dialog === 'reject'}
          onOpenChange={(open) => setDialog(open ? 'reject' : null)}
          title={`Request changes to ${latest.label}`}
          description="The customer's feedback goes to the CAD team for the next version."
          label="Customer feedback"
          confirmLabel="Send to CAD"
          isPending={action.isPending}
          onConfirm={(feedback) => run({ action: 'reject_design', version: latest.version, feedback }, 'Feedback sent to the CAD team.')}
        />
      )}
      <ReasonDialog
        isOpen={dialog === 'cancel'}
        onOpenChange={(open) => setDialog(open ? 'cancel' : null)}
        title="Cancel this ticket?"
        description="Record why the customer is cancelling. The CAD and workflow teams will see the reason."
        label="Cancellation reason"
        confirmLabel="Cancel ticket"
        confirmVariant="destructive"
        isPending={action.isPending}
        onConfirm={(reason) => run({ action: 'cancel', reason }, 'Ticket cancelled.')}
      />
      {status === TICKET_STATUS.FINAL_RECEIVED && dialog === 'reopen_final' && (
        <ReopenFinalDialog
          isOpen
          onOpenChange={(open) => setDialog(open ? 'reopen_final' : null)}
          isPending={action.isPending}
          onConfirm={({ target, reason }) => run(
            { action: 'reopen_final', target, reason },
            target === 'cad' ? 'Design changes sent to the CAD team.' : 'Revised final details requested.',
          )}
        />
      )}
      {dialog === 'edit' && (
        <EditRequestDialog
          ticket={ticket}
          isOpen
          onOpenChange={(open) => setDialog(open ? 'edit' : null)}
          isPending={action.isPending}
          onSave={(payload) => run({ action: 'update_request', ...payload }, 'Request updated.')}
        />
      )}
      {dialog === 'resubmit' && (
        <EditRequestDialog
          ticket={ticket}
          isOpen
          resubmit
          onOpenChange={(open) => setDialog(open ? 'resubmit' : null)}
          isPending={action.isPending}
          onSave={(payload) => run({ action: 'resubmit_g2d', ...payload }, 'Request resubmitted to the CAD team for a fresh estimate.')}
        />
      )}
    </div>
  );
}
