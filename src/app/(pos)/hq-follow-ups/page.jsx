'use client';

// Head-office follow-ups: call lists head office sent to this store (lucira-pos-admin → Follow-ups). Staff call
// each customer and log how it went with the usual call form; the status updates itself from the call log and
// from bills (lib/hqFollowUps/status.js). Nothing here can be edited except by logging a call.

import { useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { ListChecks, PhoneCall, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import ErrorState from '@/components/shared/ErrorState';
import PhoneLink from '@/components/shared/PhoneLink';
import HqCallSheet from '@/components/features/hqFollowUps/HqCallSheet';
import { useHqFollowUps } from '@/hooks/hqFollowUps/useHqFollowUps';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import { CALL_OUTCOME_LABELS } from '@/constants/buyerCalls';
import { cn } from '@/lib/utils';

const STATUS = {
  to_call:     { label: 'To call',     cls: 'bg-primary/10 text-primary' },
  retry:       { label: 'Try again',   cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200' },
  in_progress: { label: 'In progress', cls: 'bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200' },
  converted:   { label: 'Bought',      cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' },
  closed:      { label: 'Closed',      cls: 'bg-muted text-muted-foreground' },
};
const TABS = [
  { key: 'todo', label: 'To do', match: (s) => s === 'to_call' || s === 'retry' || s === 'in_progress' },
  { key: 'done', label: 'Done', match: (s) => s === 'converted' || s === 'closed' },
];

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const dateOnly = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');

function ItemRow({ item, onLog }) {
  const st = STATUS[item.status] ?? STATUS.closed;
  const canLog = item.status !== 'converted' && item.status !== 'closed';
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium text-foreground">{item.customerName || 'Customer'}</span>
          <span className="text-sm"><PhoneLink phone={item.mobile} /></span>
          <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', st.cls)}>{st.label}</span>
          {item.due && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300">Due now</span>}
        </div>
        <p className="mt-1 text-sm text-foreground/90">{item.reasonText}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {item.status === 'converted'
            ? `Bought ${inr(item.convertedAmount)} since the list was sent.`
            : item.calls
              ? <>Last call {when(item.lastCallAt)}{item.lastJc ? ` by ${item.lastJc}` : ''}: {CALL_OUTCOME_LABELS[item.lastOutcome] ?? item.lastOutcome}{item.dueAt ? ` · next: ${when(item.dueAt)}` : ''}{item.calls > 1 ? ` · ${item.calls} calls` : ''}</>
              : 'Not called yet.'}
          {item.status === 'closed' && item.detail ? ` (${item.detail})` : ''}
        </p>
        {item.lastNotes && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">“{item.lastNotes}”</p>}
      </div>
      {canLog && (
        <Button size="sm" variant={item.status === 'to_call' || item.due ? 'default' : 'outline'} className="min-h-10 shrink-0 gap-1.5" onClick={() => onLog(item)}>
          <PhoneCall size={14} aria-hidden="true" /> Log call
        </Button>
      )}
    </li>
  );
}

export default function HqFollowUpsPage() {
  const companyId = useSelector(selectActiveStoreId);
  const { data, isLoading, isError, error, refetch, isFetching } = useHqFollowUps();
  const [tab, setTab] = useState('todo');
  const [logging, setLogging] = useState(null);

  const lists = useMemo(() => (data?.lists ?? []).map((l) => ({
    ...l,
    shown: l.items.filter((i) => TABS.find((t) => t.key === tab).match(i.status)),
    todo: l.items.filter((i) => TABS[0].match(i.status)).length,
  })), [data, tab]);

  return (
    <div className="mx-auto flex w-full max-w-275 flex-col gap-4 px-4 py-4 md:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-heading text-xl text-foreground"><ListChecks size={20} className="text-primary" aria-hidden="true" /> Head office follow-ups</h1>
          <p className="text-sm text-muted-foreground">Customers head office asked this store to call. Call, then log how it went — the list updates itself.</p>
        </div>
        <Button variant="outline" size="sm" className="gap-2" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
        </Button>
      </div>

      {data?.summary?.total > 0 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Show">
          {TABS.map((t) => (
            <Button key={t.key} role="tab" aria-selected={tab === t.key} size="sm" variant={tab === t.key ? 'default' : 'outline'} onClick={() => setTab(t.key)}>
              {t.label} {t.key === 'todo' ? data.summary.toCall + data.summary.inProgress : data.summary.total - data.summary.toCall - data.summary.inProgress}
            </Button>
          ))}
          {data.summary.dueNow > 0 && <span className="self-center text-sm text-red-700 dark:text-red-300">{data.summary.dueNow} due now</span>}
        </div>
      )}

      {isLoading && <div className="flex flex-col gap-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-28 w-full rounded-xl" />)}</div>}
      {isError && !data && <ErrorState title="Couldn't load follow-ups." description={error?.message} onRetry={refetch} />}
      {data && !lists.length && (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">No follow-up lists from head office right now.</div>
      )}

      {lists.map((l) => (
        <section key={l.id} className="rounded-xl border border-border bg-card p-5 shadow-sm" aria-labelledby={`list-${l.id}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id={`list-${l.id}`} className="font-heading text-base text-foreground">{l.title}</h2>
            <span className="text-xs text-muted-foreground">{l.reasonLabel} · call by {dateOnly(l.dueDate)} · {l.todo} to do of {l.items.length}</span>
          </div>
          {l.note && <p className="mt-2 whitespace-pre-wrap rounded-lg border-l-4 border-primary bg-primary/5 px-3 py-2 text-sm text-foreground">{l.note}</p>}
          {l.shown.length ? (
            <ul className="mt-1 divide-y divide-border">
              {l.shown.map((i) => <ItemRow key={i.id} item={i} onLog={(item) => setLogging({ ...item, listNote: l.note })} />)}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">{tab === 'todo' ? 'Everyone on this list has been called.' : 'Nobody finished yet.'}</p>
          )}
        </section>
      ))}

      <HqCallSheet isOpen={!!logging} onClose={() => setLogging(null)} companyId={companyId} item={logging} />
    </div>
  );
}
