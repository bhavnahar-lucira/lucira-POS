'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRight, BadgeCheck, Calculator, CheckCircle2, ChevronDown, Clock, Factory, FilePlus2, Hash,
  MessageCircle, MessageSquareWarning, PackagePlus, PackageX, PauseCircle, Pencil, PenTool, PlayCircle, RotateCcw,
  ShoppingBag, Timer, Undo2, Wallet, XCircle, ClipboardPen,
} from 'lucide-react';

import { formatAmountOrDash } from '@/lib/priceUtils';
import { formatMinutes } from '@/lib/ticketing/responseTimer';
import { absoluteCadUrl } from '@/lib/ticketing/normalize';
import { DESIGN_SPEC_KEYS, DESIGN_SPEC_LABELS, designSpecText } from '@/lib/ticketing/designSpecs';
import TicketFileThumb from '@/components/features/ticketing/TicketFileThumb';

// One readable timeline for a ticket's history, shared by single- and multi-product tickets.
// Entries come from two writers on the same Mongo document:
//   - the POS: { action, at, user, store_code, changes: {...} }
//   - the lucirajewelry.cloud CAD/workflow panel: { action, at, title, author: 'name (TEAM)', from_to, note,
//     changes: [{ field, from, to }] }
// Each entry is turned into: who did it, what happened (one sentence), what moved (status), what changed
// (field: before → after), and any note — newest first, grouped by day. Response-time bookkeeping
// (store_response / response_delayed) is already summarised in the Response times card, so it is
// hidden here unless asked for.

const TIMING_ACTIONS = new Set(['store_response', 'response_delayed']);

const FIELD_LABELS = {
  category: 'Category', size: 'Size', budget: 'Budget', karat: 'Karat', metal: 'Metal color',
  gold_weight: 'Metal weight (g)', requirement_notes: 'Requirement', description: 'Description / discount & offer',
  customer_name: 'Customer name', sales_person_name: 'Jewelry Consultant',
  reference_images_added: 'Reference images added',
  ...Object.fromEntries(DESIGN_SPEC_LABELS),
};

/** A changed field's value as text: design details (diamond rows…) are formatted, the rest as is. */
const changeText = (key, value) => (isBlank(value) ? null
  : DESIGN_SPEC_KEYS.includes(key) ? designSpecText(key, value) : String(value));

// Icon + colour per action; anything unknown falls back to the writer's team.
const ACTION_STYLE = {
  ticket_created: { icon: FilePlus2, tone: 'store' },
  item_added: { icon: PackagePlus, tone: 'store' },
  request_updated: { icon: Pencil, tone: 'store' },
  share_g2d_estimate: { icon: Calculator, tone: 'cad' },
  g2d_approved: { icon: CheckCircle2, tone: 'success' },
  customer_confirm_order: { icon: CheckCircle2, tone: 'success' },
  order_confirmed: { icon: BadgeCheck, tone: 'success' },
  g2d_rejected: { icon: MessageSquareWarning, tone: 'warning' },
  g2d_not_possible: { icon: AlertTriangle, tone: 'danger' },
  g2d_returned: { icon: Undo2, tone: 'danger' },
  findings_added: { icon: ClipboardPen, tone: 'store' },
  g2d_resubmitted: { icon: RotateCcw, tone: 'store' },
  design_shared: { icon: PenTool, tone: 'cad' },
  share_cad_design: { icon: PenTool, tone: 'cad' },
  design_approved: { icon: CheckCircle2, tone: 'success' },
  design_rejected: { icon: MessageSquareWarning, tone: 'warning' },
  design_code_updated: { icon: Hash, tone: 'cad' },
  order_created: { icon: Factory, tone: 'cad' },
  update_payment_delivery: { icon: Wallet, tone: 'cad' },
  pricing_acknowledged: { icon: AlertTriangle, tone: 'warning' },
  final_reopened: { icon: RotateCcw, tone: 'warning' },
  final_reopened_cad: { icon: RotateCcw, tone: 'warning' },
  pos_order_placed: { icon: ShoppingBag, tone: 'success' },
  ticket_cancelled: { icon: XCircle, tone: 'danger' },
  item_cancelled: { icon: PackageX, tone: 'danger' },
  ticket_on_hold: { icon: PauseCircle, tone: 'warning' },
  ticket_resumed: { icon: PlayCircle, tone: 'store' },
  cad_comment: { icon: MessageCircle, tone: 'cad' },
  store_response: { icon: Timer, tone: 'system' },
  response_delayed: { icon: Clock, tone: 'danger' },
};

const TONE_CLASSES = {
  store: 'bg-primary/10 text-primary ring-primary/20',
  cad: 'bg-violet-100 text-violet-700 ring-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-900',
  success: 'bg-emerald-100 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900',
  warning: 'bg-amber-100 text-amber-700 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900',
  danger: 'bg-red-100 text-red-700 ring-red-200 dark:bg-red-950/50 dark:text-red-300 dark:ring-red-900',
  system: 'bg-muted text-muted-foreground ring-border',
};

const TEAM_BADGE = {
  store: 'bg-primary/10 text-primary',
  cad: 'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
  system: 'bg-muted text-muted-foreground',
};

// The POS calls the G2D estimate just "Estimate"; the panel's own wording still says G2D.
const plainWords = (text) => String(text ?? '').replace(/G2D estimate/gi, 'Estimate').replace(/\bG2D\b/g, 'Estimate');
const humanize = (key) => String(key).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const isBlank = (v) => v == null || v === '' || v === 'blank';
const versionText = (version) => `V${String(version).replace(/^v/i, '')}`;
const norm = (t) => String(t ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const repeatsRequirement = (text, requirements) => !!text && requirements.some((r) => r && norm(r) === norm(text));

const dateTimeOf = (value) => (value
  ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  : '—');

const dateOf = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : String(value ?? '—');
};

const timeOf = (value) => (value
  ? new Date(value).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
  : '');

const dayKey = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toDateString() : 'unknown';
};

function dayLabel(value) {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return 'Date not recorded';
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

/** Who did it: name + which side (store / CAD & workflow team / system). */
function actorOf(entry) {
  if (entry.user === 'System') return { name: 'System', team: 'system', teamLabel: 'Auto' };
  if (entry.author) {
    // Panel authors look like "Amit Jha (ADMIN) (STORE)", "admin (CAD)", "Admin (database update)".
    const raw = String(entry.author).split(' · ')[0];
    const name = raw.replace(/\s*\([^)]*\)/g, '').trim() || 'CAD team';
    const fromStore = /\(STORE\)/i.test(raw);
    return { name, team: fromStore ? 'store' : 'cad', teamLabel: fromStore ? 'Store (via panel)' : 'CAD / workflow team' };
  }
  if (entry.store_code) return { name: entry.user ?? 'Store', team: 'store', teamLabel: `Store ${entry.store_code}` };
  return { name: entry.user ?? 'CAD team', team: 'cad', teamLabel: 'CAD / workflow team' };
}

// Entries whose `changes` are the request's field edits, keyed by field: { category: { from, to }, … }.
const SPEC_CHANGE_ACTIONS = new Set(['request_updated', 'g2d_resubmitted']);

/** Field-level changes in one shape: [{ field, from, to }]. */
function changeRows(entry) {
  const c = entry.changes;
  if (Array.isArray(c)) {
    return c
      .filter((row) => row?.field)
      .map((row) => {
        const from = isBlank(row.from) ? null : String(row.from);
        const to = isBlank(row.to) ? null : String(row.to);
        return { field: row.field, from: from === to ? null : from, to };
      });
  }
  if (!SPEC_CHANGE_ACTIONS.has(entry.action) || !c) return [];
  return Object.entries(c).flatMap(([key, value]) => {
    if (key === 'reference_images_added') {
      return Array.isArray(value) && value.length ? [{ field: FIELD_LABELS[key], from: null, to: value.join(', ') }] : [];
    }
    if (value && typeof value === 'object' && ('from' in value || 'to' in value)) {
      return [{ field: FIELD_LABELS[key] ?? humanize(key), from: changeText(key, value.from), to: changeText(key, value.to) }];
    }
    return [];
  });
}

/** Short key facts (order no., amounts, version…) shown as chips. */
function factsOf(entry) {
  const c = Array.isArray(entry.changes) ? {} : (entry.changes ?? {});
  const facts = [];
  if (c.version) facts.push(['Design', versionText(c.version)]);
  if (c.approved_version) facts.push(['Approved design', versionText(c.approved_version)]);
  if (c.round) facts.push(['Estimate', `Round ${c.round}`]);
  if (c.products) facts.push(['Products', String(c.products)]);
  if (c.item_ids?.length) facts.push(['Products', c.item_ids.join(', ')]);
  if (c.order_number) facts.push(['Manufacturing order', c.order_number]);
  if (c.document_no) facts.push(['Order no.', c.document_no]);
  if (c.order_amount) facts.push(['Order value', formatAmountOrDash(c.order_amount)]);
  if (c.net_amount) facts.push(['Amount', formatAmountOrDash(c.net_amount)]);
  if (c.amount_received) facts.push(['Advance', formatAmountOrDash(c.amount_received)]);
  if (c.advance_receipt_no) facts.push(['Receipt', c.advance_receipt_no]);
  if (c.balance_payable) facts.push(['Balance payable', formatAmountOrDash(c.balance_payable)]);
  if (c.advance_received_on) facts.push(['Advance received on', dateOf(c.advance_received_on)]);
  if (c.expected_delivery_date) facts.push(['Expected delivery', dateOf(c.expected_delivery_date)]);
  if (c.sales_person) facts.push(['Jewelry Consultant', c.sales_person]);
  if (typeof c.items === 'number') facts.push(['Products', String(c.items)]);
  if (c.is_reorder) facts.push(['Re-order', 'Yes']);
  if (typeof c.category === 'string' && c.category) facts.push(['Category', c.category]);
  if (c.step && entry.action !== 'store_response') facts.push(['At step', plainWords(c.step)]);
  if (c.held_since) facts.push(['On hold since', dateTimeOf(c.held_since)]);
  if (c.auto) facts.push(['Resumed', 'automatically when the ticket moved on']);
  // Anything else the POS recorded on this entry, so no detail is dropped from view.
  if (!SPEC_CHANGE_ACTIONS.has(entry.action)) {
    for (const [key, value] of Object.entries(c)) {
      if (SHOWN_KEYS.has(key) || value == null || value === '' || typeof value === 'object') continue;
      facts.push([humanize(key), String(value)]);
    }
  }
  return facts;
}

const SHOWN_KEYS = new Set([
  'version', 'approved_version', 'round', 'products', 'item_ids', 'order_number', 'document_no', 'order_amount',
  'net_amount', 'amount_received', 'advance_receipt_no', 'category', 'step', 'held_since', 'auto', 'feedback',
  'reason', 'note', 'mismatches', 'balance_payable', 'advance_received_on', 'expected_delivery_date', 'sales_person',
  'items', 'is_reorder', 'remarks', 'received_at', 'working_minutes', 'delayed_minutes', 'hold_minutes', 'target_minutes',
]);

/** The free text worth reading: CAD note, customer feedback, reason, acknowledgement note. */
function quotesOf(entry) {
  const c = Array.isArray(entry.changes) ? {} : (entry.changes ?? {});
  const quotes = [];
  if (c.feedback) quotes.push({ label: 'Customer feedback', text: c.feedback });
  if (c.reason) quotes.push({ label: entry.action === 'ticket_on_hold' ? 'Reason for hold' : 'Reason', text: c.reason });
  // The panel's "Not possible" logs the reason both as a change row and as the note — show it once.
  const noteInChanges = Array.isArray(entry.changes) && entry.changes.some((ch) => ch?.to === entry.note);
  if (entry.note && !noteInChanges) {
    quotes.push({ label: actorOf(entry).team === 'cad' ? 'CAD note' : 'Note', text: entry.note });
  }
  if (c.note) quotes.push({ label: 'Note', text: c.note });
  if (c.remarks) quotes.push({ label: 'Order remarks', text: c.remarks });
  return quotes;
}

/** One-sentence summary for the response-time entries. */
function timingSummary(entry) {
  const c = entry.changes ?? {};
  if (entry.action === 'response_delayed') return `Store response overdue at ${plainWords(c.step ?? 'this step')}`;
  const late = c.delayed_minutes ? `${formatMinutes(c.delayed_minutes)} late` : 'on time';
  return [
    `${entry.user ?? 'Store'} responded in ${formatMinutes(c.working_minutes ?? 0)} (${late})`,
    c.hold_minutes ? `${formatMinutes(c.hold_minutes)} on hold` : null,
    plainWords(c.step ?? ''),
    c.received_at ? `received ${dateTimeOf(c.received_at)}` : null,
  ].filter(Boolean).join(' · ');
}

/** Images the CAD panel attached to the entry (estimate / design / comment screenshots). */
function imagesOf(entry) {
  const raw = [entry.thumbnail, ...(Array.isArray(entry.thumbnails) ? entry.thumbnails : [])]
    .map((t) => (typeof t === 'string' ? t : t?.url ?? t?.imageUrl ?? null))
    .filter((u) => typeof u === 'string' && u);
  return [...new Set(raw)].map((u, i) => ({
    url: /^(data:|https?:)/i.test(u) ? u : absoluteCadUrl(u),
    file_name: `${humanize(entry.action ?? 'image')} ${i + 1}`,
  }));
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/** The workflow team's full order breakdown (order_created.order_summary), collapsed by default. */
function OrderSummary({ summary }) {
  const items = Array.isArray(summary.items) ? summary.items : [];
  const totals = [
    ['Sub total (excl. GST)', summary.sub_total], ['GST', summary.gst], ['Round off', summary.round_off],
    ['Net total', summary.net_total], ['Advance received', summary.advance_received], ['Balance payable', summary.balance_payable],
  ].filter(([, v]) => num(v) != null);
  return (
    <details className="group/summary rounded-lg border border-border text-xs">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-1.5 font-medium text-foreground">
        View order breakdown{items.length ? ` (${items.length} product${items.length === 1 ? '' : 's'})` : ''}
        <ChevronDown size={14} className="shrink-0 transition-transform group-open/summary:rotate-180" aria-hidden="true" />
      </summary>
      <div className="flex flex-col gap-2 border-t border-border p-2.5">
        {items.map((item, i) => (
          <div key={item.item_id ?? i} className="flex flex-col gap-0.5 rounded-md bg-muted/40 p-2">
            <p className="font-medium text-foreground">
              {[item.item_id, item.category, item.size && `size ${item.size}`].filter(Boolean).join(' · ')}
            </p>
            {(item.design_code || item.approved_version) && (
              <p className="text-muted-foreground">
                {[item.design_code && `Design code ${item.design_code}`, item.approved_version && `approved ${versionText(item.approved_version)}`].filter(Boolean).join(' · ')}
              </p>
            )}
            {item.metal && (
              <p className="text-muted-foreground">
                Metal: {[item.metal.karat, item.metal.color].filter(Boolean).join(' ')}
                {num(item.metal.weight) != null ? ` · ${item.metal.weight} g` : ''}
                {num(item.metal.rate) != null ? ` @ ${formatAmountOrDash(item.metal.rate)}/g` : ''}
                {num(item.metal.amount) != null ? ` = ${formatAmountOrDash(item.metal.amount)}` : ''}
              </p>
            )}
            {(Array.isArray(item.stones) ? item.stones : []).map((st, n) => (
              <p key={n} className="text-muted-foreground">
                Stone: {[st.group, st.shape, st.type, [st.quality, st.color].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
                {st.pieces ? ` · ${st.pieces} pcs` : ''}{st.weight_ct ? ` · ${st.weight_ct} ct` : ''}{st.size_mm ? ` · ${st.size_mm} mm` : ''}
                {num(st.amount) != null ? ` = ${formatAmountOrDash(st.amount)}` : ''}
              </p>
            ))}
            {item.labour?.applied && (
              <p className="text-muted-foreground">
                Labour: {String(item.labour.type ?? '').replace(/_/g, ' ')}
                {num(item.labour.rate) != null ? ` @ ${formatAmountOrDash(item.labour.rate)}` : ''}
                {num(item.labour.amount) != null ? ` = ${formatAmountOrDash(item.labour.amount)}` : ''}
              </p>
            )}
            {num(item.sub_total) != null && <p className="font-medium text-foreground">Product total {formatAmountOrDash(item.sub_total)}</p>}
          </div>
        ))}
        {totals.length > 0 && (
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
            {totals.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right tabular-nums text-foreground">{formatAmountOrDash(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </details>
  );
}

const REQUEST_SPEC_KEYS = ['category', 'karat', 'metal', 'size', 'gold_weight', 'budget', 'requirement_notes', 'description', ...DESIGN_SPEC_KEYS];

/**
 * The request as it was first raised: the current request with every later "Request updated" edit undone
 * (those entries keep each field's previous value), and without images added by those edits.
 */
function originalRequests(requests, history) {
  return requests.map((req) => {
    const specs = { ...(req.specs ?? {}) };
    const added = new Set();
    for (const h of [...history].reverse()) {
      if (!SPEC_CHANGE_ACTIONS.has(h.action) || (h.item_id ?? null) !== (req.item_id ?? null)) continue;
      const c = h.changes ?? {};
      for (const key of REQUEST_SPEC_KEYS) {
        if (c[key] && typeof c[key] === 'object' && 'from' in c[key]) specs[key] = c[key].from;
      }
      (c.reference_images_added ?? []).forEach((name) => added.add(name));
    }
    return { ...req, specs, images: (req.images ?? []).filter((f) => !added.has(f.file_name)) };
  });
}

function RequestSummary({ request, showItemId }) {
  const sp = request.specs ?? {};
  const metal = [sp.karat, sp.metal].filter((v) => !isBlank(v)).join(' ');
  const facts = [
    ['Category', sp.category],
    ['Metal', metal],
    ['Size', sp.size],
    ['Metal weight', isBlank(sp.gold_weight) ? null : `${sp.gold_weight} g`],
    ['Budget', isBlank(sp.budget) ? null : formatAmountOrDash(sp.budget)],
    ...DESIGN_SPEC_LABELS.map(([key, label]) => [label, designSpecText(key, sp[key])?.replace(/\n/g, '; ')]),
  ].filter(([, v]) => !isBlank(v));
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 p-2.5 text-xs">
      <p className="font-medium text-foreground">
        {showItemId && request.item_id ? `${request.item_id} · ` : ''}Request raised
      </p>
      {facts.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {facts.map(([label, value]) => (
            <span key={label} className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[11px]">
              <span className="text-muted-foreground">{label}: </span><span className="font-medium text-foreground">{value}</span>
            </span>
          ))}
        </div>
      )}
      {!isBlank(sp.requirement_notes) && (
        <p className="text-foreground"><span className="text-muted-foreground">Requirement: </span><ClampedText text={sp.requirement_notes} /></p>
      )}
      {!isBlank(sp.description) && (
        <p className="text-foreground"><span className="text-muted-foreground">Description / offer: </span><ClampedText text={sp.description} /></p>
      )}
      {request.images?.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {request.images.map((file) => <TicketFileThumb key={file.id ?? file.url} file={file} />)}
        </div>
      )}
    </div>
  );
}

function ClampedText({ text }) {
  const [open, setOpen] = useState(false);
  const long = String(text).length > 160;
  return (
    <>
      <span className={`whitespace-pre-line break-words ${!open && long ? 'line-clamp-3' : ''}`}>{text}</span>
      {long && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-0.5 text-xs font-medium text-primary hover:underline">
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </>
  );
}

function ChangeTable({ rows }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      {rows.map((row, i) => {
        const long = (row.from?.length ?? 0) + (row.to?.length ?? 0) > 70;
        return (
          <div key={`${row.field}-${i}`} className="grid grid-cols-[minmax(0,9rem)_1fr] gap-2 border-t border-border px-2.5 py-1.5 text-xs first:border-0">
            <span className="text-muted-foreground">{row.field}</span>
            {long ? (
              <div className="flex min-w-0 flex-col gap-1">
                {row.from && <span className="text-muted-foreground line-through decoration-muted-foreground/40"><ClampedText text={row.from} /></span>}
                <span className="font-medium text-foreground"><ClampedText text={row.to ?? '—'} /></span>
              </div>
            ) : (
              <span className="flex min-w-0 flex-wrap items-center gap-1">
                {row.from != null && (
                  <>
                    <span className="text-muted-foreground line-through decoration-muted-foreground/40">{row.from}</span>
                    <ArrowRight size={12} className="shrink-0 text-muted-foreground" aria-label="changed to" />
                  </>
                )}
                <span className="font-medium text-foreground">{row.to ?? '—'}</span>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function HistoryEntry({ entry, labels, showItemIds, requirementTexts, raised = [] }) {
  const style = ACTION_STYLE[entry.action] ?? {};
  const actor = actorOf(entry);
  const tone = style.tone ?? actor.team;
  const Icon = style.icon ?? (actor.team === 'cad' ? MessageCircle : Pencil);
  const title = plainWords(labels[entry.action] ?? entry.title ?? humanize(entry.action ?? 'Update'));
  const transition = entry.from_to ? plainWords(entry.from_to) : null;
  const changes = changeRows(entry);
  const facts = factsOf(entry);
  const quotes = quotesOf(entry);
  const mismatches = Array.isArray(entry.changes?.mismatches) ? entry.changes.mismatches : [];
  const images = imagesOf(entry);

  return (
    <li className="group relative flex gap-3 pb-5 last:pb-0">
      <span className="absolute left-[15px] top-8 bottom-0 w-px bg-border group-last:hidden" aria-hidden="true" />
      <span className={`relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full ring-1 ${TONE_CLASSES[tone]}`}>
        <Icon size={15} aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <p className="text-sm font-semibold text-foreground">
            {title}
            {showItemIds && entry.item_id && (
              <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 align-middle text-[11px] font-medium text-muted-foreground">{entry.item_id}</span>
            )}
          </p>
          <span className="text-xs tabular-nums text-muted-foreground">{timeOf(entry.at)}</span>
        </div>

        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground/80">{actor.name}</span>
          <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${TEAM_BADGE[actor.team]}`}>{actor.teamLabel}</span>
        </p>

        {transition && (
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground/70">Status: </span>{transition}
          </p>
        )}

        {raised.map((req) => <RequestSummary key={req.item_id ?? 'request'} request={req} showItemId={showItemIds} />)}

        {facts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {facts.map(([label, value]) => (
              <span key={`${label}-${value}`} className="rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-[11px]">
                <span className="text-muted-foreground">{label}: </span><span className="font-medium text-foreground">{value}</span>
              </span>
            ))}
          </div>
        )}

        {changes.length > 0 && <ChangeTable rows={changes} />}

        {entry.order_summary && typeof entry.order_summary === 'object' && <OrderSummary summary={entry.order_summary} />}

        {images.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {images.map((file) => <TicketFileThumb key={file.url} file={file} />)}
          </div>
        )}

        {mismatches.length > 0 && (
          <ul className="flex flex-col gap-0.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {mismatches.map((m) => (
              <li key={m.label}>
                {m.label}
                {(m.workflow != null || m.reference != null) && `: ${formatAmountOrDash(m.workflow)} vs ${formatAmountOrDash(m.reference)}`}
              </li>
            ))}
          </ul>
        )}

        {quotes.map((q) => (repeatsRequirement(q.text, requirementTexts) ? (
          <p key={q.label} className="text-xs text-muted-foreground">
            <span className="italic">{q.label} (same as customer requirement): </span>
            <ClampedText text={q.text} />
          </p>
        ) : (
          <div key={q.label} className="rounded-lg border border-amber-200/70 bg-amber-50/60 px-2.5 py-1.5 text-xs text-foreground dark:border-amber-900/60 dark:bg-amber-950/20">
            <span className="mb-0.5 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{q.label}</span>
            <ClampedText text={q.text} />
          </div>
        )))}
      </div>
    </li>
  );
}

function TimingEntry({ entry, showItemIds }) {
  const late = entry.action === 'response_delayed' || entry.changes?.delayed_minutes > 0;
  return (
    <li className="relative flex gap-3 pb-3 last:pb-0">
      <span className="flex size-8 shrink-0 items-center justify-center">
        <Timer size={13} className={late ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'} aria-hidden="true" />
      </span>
      <p className={`min-w-0 flex-1 pt-1.5 text-xs ${late ? 'text-red-700 dark:text-red-300' : 'text-muted-foreground'}`}>
        {timingSummary(entry)}
        {showItemIds && entry.item_id ? ` · ${entry.item_id}` : ''}
        <span className="ml-1.5 tabular-nums text-muted-foreground">{timeOf(entry.at)}</span>
      </p>
    </li>
  );
}

const PAGE_SIZE = 8;

/**
 * @param {{
 *   history: object[],                 // chronological, as returned by the ticket API
 *   labels: Record<string, string>,    // action → title
 *   Card: React.ComponentType,         // the page's own card shell
 *   showItemIds?: boolean,             // multi-product tickets tag entries with their product id
 *   requirementTexts?: string[],       // the customer requirement(s), so notes that only repeat them are collapsed
 *   requests?: { item_id: string|null, specs: object, images?: object[] }[], // current request per product, shown as raised on "Ticket created" / "Product added"
 * }} props
 */
export default function TicketHistory({ history = [], labels, Card, showItemIds = false, requirementTexts = [], requests = [] }) {
  const raisedRequests = useMemo(() => originalRequests(requests, history), [requests, history]);
  const addedLater = useMemo(
    () => new Set(history.filter((h) => h.action === 'item_added' && h.item_id).map((h) => h.item_id)),
    [history],
  );
  const firstCreated = useMemo(() => history.find((h) => h.action === 'ticket_created'), [history]);
  const raisedFor = (entry) => {
    if (entry === firstCreated) return raisedRequests.filter((r) => !r.item_id || !addedLater.has(r.item_id));
    if (entry.action === 'item_added') return raisedRequests.filter((r) => r.item_id === entry.item_id);
    return [];
  };
  const [showTimings, setShowTimings] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);

  const timingCount = useMemo(() => history.filter((h) => TIMING_ACTIONS.has(h.action)).length, [history]);
  const entries = useMemo(
    () => [...history].reverse().filter((h) => showTimings || !TIMING_ACTIONS.has(h.action)),
    [history, showTimings],
  );
  const shown = entries.slice(0, visible);

  const days = [];
  for (const entry of shown) {
    const key = dayKey(entry.at);
    const last = days[days.length - 1];
    if (last?.key === key) last.entries.push(entry);
    else days.push({ key, label: dayLabel(entry.at), entries: [entry] });
  }

  const toggle = timingCount > 0 && (
    <button
      type="button"
      onClick={() => setShowTimings((v) => !v)}
      className="text-xs font-medium text-primary hover:underline"
      aria-pressed={showTimings}
    >
      {showTimings ? 'Hide response times' : `Show response times (${timingCount})`}
    </button>
  );

  return (
    <Card title="History" action={toggle}>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {days.map((day) => (
            <section key={day.key} className="flex flex-col gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{day.label}</h3>
              <ol className="flex flex-col">
                {day.entries.map((entry, i) => (TIMING_ACTIONS.has(entry.action) ? (
                  <TimingEntry key={`${entry.action}-${entry.at}-${i}`} entry={entry} showItemIds={showItemIds} />
                ) : (
                  <HistoryEntry
                    key={`${entry.action}-${entry.at}-${i}`}
                    entry={entry}
                    labels={labels}
                    showItemIds={showItemIds}
                    requirementTexts={requirementTexts}
                    raised={raisedFor(entry)}
                  />
                )))}
              </ol>
            </section>
          ))}
          {entries.length > visible && (
            <button
              type="button"
              onClick={() => setVisible((v) => v + PAGE_SIZE * 2)}
              className="flex items-center justify-center gap-1 rounded-lg border border-border py-2 text-xs font-medium text-muted-foreground hover:bg-muted"
            >
              <ChevronDown size={14} aria-hidden="true" /> Show {entries.length - visible} older update{entries.length - visible === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
