'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import DataTable from '@/components/shared/DataTable';
import PillTabs from '@/components/shared/PillTabs';
import { ResponseBadge, useNow } from '@/components/features/ticketing/ResponseTimer';
import { activeHold, mostUrgentStep } from '@/lib/ticketing/responseTimer';
import { useTickets } from '@/hooks/ticketing/useTickets';
import { ticketStatusLabel } from '@/lib/ticketing/constants';
import { TICKET_SIDE, TICKET_SIDE_LABELS, ticketPendingSide } from '@/lib/ticketing/pendingSide';
import { formatDatePadded } from '@/lib/dateUtils';
import { formatAmountOrDash } from '@/lib/priceUtils';

export const ticketHref = (ticketNumber, partyId) =>
  `/ticketing/${encodeURIComponent(ticketNumber)}${partyId ? `?partyId=${partyId}` : ''}`;

/** One line per product of a multi-product ticket, so each product's category, budget and stage is visible. */
function ProductLines({ row, field }) {
  return (
    <ul className="flex flex-col gap-0.5 text-left">
      {row.products.map((p) => {
        const cancelled = p.status === 'cancelled';
        const value = field === 'category'
          ? `${p.item_id.split('-').at(-1)}. ${p.requested_specs?.category ?? '—'}`
          : field === 'budget' ? formatAmountOrDash(p.requested_specs?.budget)
            : field === 'design' ? (p.latest_design_label ?? '—') : ticketStatusLabel(p.status);
        return <li key={p.item_id} className={`whitespace-nowrap ${cancelled ? 'text-muted-foreground line-through' : ''}`}>{value}</li>;
      })}
      {field === 'budget' && row.budget != null && <li className="border-t border-border pt-0.5 font-semibold">{formatAmountOrDash(row.budget)}</li>}
      {field === 'status' && <li className="pt-0.5 text-xs text-muted-foreground">{ticketStatusLabel(row.status)}</li>}
    </ul>
  );
}

const ALL = 'all';
const SIDE_TABS = [TICKET_SIDE.STORE, TICKET_SIDE.CAD, TICKET_SIDE.ORDER_PLACED, TICKET_SIDE.CANCELLED];
const PENDING_WITH = { store: 'Store', cad: 'CAD team' };
const SIDE_EMPTY = {
  store: 'No tickets waiting on the store',
  cad: 'No tickets waiting on the CAD team',
  order_placed: 'No tickets with an order placed',
  cancelled: 'No cancelled tickets',
};

function PendingWith({ side }) {
  if (side === TICKET_SIDE.STORE) {
    return <span className="whitespace-nowrap rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900">Store</span>;
  }
  if (side === TICKET_SIDE.CAD) {
    return <span className="whitespace-nowrap rounded-md bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-800 ring-1 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-200 dark:ring-violet-900">CAD team</span>;
  }
  return <span className="text-muted-foreground">—</span>;
}

/**
 * The active store's tickets, or — with partyId — that customer's tickets from every store. `sideTabs` splits
 * them like the workflow page: pending at store, pending at CAD, order placed, cancelled.
 */
export default function TicketList({ partyId, range, toolbar, onViewChange, onClearRange, sideTabs = false }) {
  const router = useRouter();
  const [side, setSide] = useState(ALL);
  const { data: tickets = [], isFetching, isError, refetch } = useTickets({ partyId, range });
  const now = useNow(60 * 1000);

  const columns = useMemo(() => [
    {
      key: 'ticket_number',
      label: 'Ticket No.',
      mobile: true,
      format: (v) => (
        <Link href={ticketHref(v, partyId)} onClick={(e) => e.stopPropagation()} className="font-medium text-primary hover:underline">
          {v}
        </Link>
      ),
    },
    { key: 'created_at',        label: 'Created', format: (v) => (v ? formatDatePadded(v) : '—') },
    { key: 'customer_name',     label: 'Customer' },
    { key: 'category',          label: 'Category', filter: true, format: (v, row) => (row?.products ? <ProductLines row={row} field="category" /> : v ?? '—') },
    { key: 'budget',            label: 'Budget', align: 'right', format: (v, row) => (row?.products ? <ProductLines row={row} field="budget" /> : formatAmountOrDash(v)) },
    { key: 'store_code',        label: 'Store', filter: true },
    { key: 'sales_person_name', label: 'Jewelry Consultant' },
    { key: 'latest_design_label', label: 'Design', format: (v, row) => (row?.products ? <ProductLines row={row} field="design" /> : v ?? '—') },
    { key: 'status_label',      label: 'Status', filter: true, mobile: true, format: (v, row) => (row?.products ? <ProductLines row={row} field="status" /> : v) },
    { key: 'pending_with',      label: 'Pending with', filter: true, mobile: true, format: (_, row) => <PendingWith side={row?.side} /> },
    {
      key: 'response_text',
      label: 'Store response',
      filter: true,
      format: (v, row) => (row?.response ? <ResponseBadge timing={row.response} /> : row?.on_hold ? <span className="text-xs font-medium text-amber-700 dark:text-amber-300">On hold</span> : '—'),
    },
  ], [partyId]);

  const rows = useMemo(() => tickets.map((t) => {
    const timing = mostUrgentStep(t, now)?.timing ?? null;
    const response = {
      response: timing,
      on_hold: !!activeHold(t.holds),
      response_text: timing ? (timing.state === 'delayed' || timing.delayed_minutes ? 'Delayed' : timing.state === 'on_hold' ? 'On hold' : 'Within time') : activeHold(t.holds) ? 'On hold' : 'Not with store',
    };
    const pendingSide = ticketPendingSide(t);
    return { ...response, ...rowFields(t), side: pendingSide, pending_with: PENDING_WITH[pendingSide] ?? '—' };
  }), [tickets, now]);

  const counts = useMemo(() => rows.reduce((acc, r) => ({ ...acc, [r.side]: (acc[r.side] ?? 0) + 1 }), {}), [rows]);
  const tabs = [
    { key: ALL, label: `All${rows.length ? ` · ${rows.length}` : ''}` },
    ...SIDE_TABS.map((key) => ({ key, label: `${TICKET_SIDE_LABELS[key]}${counts[key] ? ` · ${counts[key]}` : ''}` })),
  ];
  const shownRows = sideTabs && side !== ALL ? rows.filter((r) => r.side === side) : rows;

  return (
    <div className="flex flex-col gap-3">
      {sideTabs && <PillTabs tabs={tabs} value={side} onChange={setSide} variant="chip" scrollable />}
      <DataTable
        columns={columns}
        rows={shownRows}
        isLoading={isFetching && !tickets.length}
        isError={isError}
        onRetry={refetch}
        onRowClick={(row) => router.push(ticketHref(row.ticket_number, partyId))}
        toolbar={toolbar}
        onViewChange={onViewChange}
        toolbarFiltered={!!(range?.from || range?.to)}
        onClearToolbar={onClearRange}
        emptyMessage={partyId ? 'No tickets for this customer yet.'
          : sideTabs && side !== ALL ? `${SIDE_EMPTY[side]}${range?.from || range?.to ? ' in this date range' : ''}.`
            : range?.from || range?.to ? 'No tickets raised in this date range.' : 'No tickets raised from this store yet.'}
      />
    </div>
  );
}

function rowFields(t) {
  return (t.items
    ? {
      ...t,
      products: t.items,
      category: [...new Set(t.items.map((i) => i.requested_specs?.category).filter(Boolean))].join(', ') || null,
      budget: t.budget_total ?? null,
      status_label: ticketStatusLabel(t.status),
    }
    : {
      ...t,
      category: t.specs?.category ?? null,
      budget: t.specs?.budget ?? null,
      status_label: ticketStatusLabel(t.status),
    });
}
