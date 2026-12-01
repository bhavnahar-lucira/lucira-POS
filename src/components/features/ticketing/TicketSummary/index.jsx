'use client';

import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { getTicketOrderStates } from '@/services/ticketingService';
import { formatAmountOrDash } from '@/lib/priceUtils';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { TICKET_STATUS } from '@/lib/ticketing/constants';

function Tile({ label, value, hint, emphasis }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-card px-4 py-3">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className={`truncate text-xl font-semibold tabular-nums ${emphasis ? 'text-primary' : 'text-foreground'}`}>{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

/** Tiles for exactly the tickets the list is showing; order value uses each order's live state in OrnaVerse. */
export default function TicketSummary({ rows, range, ready }) {
  const { data: orders } = useQuery({
    queryKey: QUERY_KEYS.TICKETING.SUMMARY(range),
    queryFn: () => getTicketOrderStates(range),
    staleTime: 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const s = useMemo(() => {
    const out = { total: rows.length, inProgress: 0, cancelled: 0, active: 0, orderCancelled: 0, unverified: 0, value: 0 };
    for (const t of rows) {
      if (t.status === TICKET_STATUS.CANCELLED) { out.cancelled += 1; continue; }
      if (!t.pos_order?.transaction_id) { out.inProgress += 1; continue; }
      const live = orders?.[t.ticket_number] ?? { state: 'unverified', net: Number(t.pos_order.net_amount) || 0 };
      if (live.state === 'cancelled') { out.orderCancelled += 1; continue; }
      out.active += 1;
      out.value += live.net;
      if (live.state === 'unverified') out.unverified += 1;
    }
    return out;
  }, [rows, orders]);

  if (!ready) return null;

  const pct = (n) => (s.total ? `${Math.round((n / s.total) * 100)}% of tickets` : null);
  const orderHint = [
    s.orderCancelled ? `${s.orderCancelled} more cancelled in OrnaVerse` : pct(s.active),
    s.unverified && orders ? `${s.unverified} not verified` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      <Tile label="Total tickets" value={s.total} />
      <Tile label="In progress" value={s.inProgress} hint={pct(s.inProgress)} />
      <Tile label="Orders placed" value={s.active} hint={orderHint || null} />
      <Tile label="Tickets cancelled" value={s.cancelled} hint={pct(s.cancelled)} />
      <div className="col-span-2 sm:col-span-1">
        <Tile label="Order value" value={orders ? formatAmountOrDash(s.value) : '…'} hint="Live custom orders from tickets (incl. GST)" emphasis />
      </div>
    </div>
  );
}
