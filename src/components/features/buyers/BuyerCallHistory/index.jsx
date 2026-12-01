'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, PhoneCall, PhoneOutgoing, PhoneIncoming, CalendarClock, Store, CheckCircle2, AlertTriangle, CloudOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import BuyerCallSheet from '@/components/features/buyers/BuyerCallSheet';
import { CALL_OUTCOME_LABELS } from '@/constants/buyerCalls';
import { useBuyerCallHistory, useMarkFollowUpDone } from '@/hooks/buyers/useBuyerCalls';
import { callStatusLabel, formatCallTime, formatCallDuration } from '@/lib/buyers/buyerCallDisplay';

function LogRow({ log, companyId }) {
  const markDone = useMarkFollowUpDone();
  const open = !log.doneAt && (log.followUpAt || log.visitAt);
  return (
    <li className="flex flex-col gap-1 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <PhoneOutgoing size={14} className="text-emerald-600" aria-hidden="true" />
        <span className="font-medium text-foreground">{CALL_OUTCOME_LABELS[log.outcome] ?? log.outcome}</span>
        <span className="text-muted-foreground">
          {formatCallTime(log.callStartTime ?? log.createdAt)}{log.jcName ? ` · ${log.jcName}` : ''}
          {log.callStatus ? ` · ${callStatusLabel(log.callStatus)}` : ''}
        </span>
        {log.jcMatchesBuyer === true && (
          <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"><CheckCircle2 size={12} aria-hidden="true" /> own JC</span>
        )}
        {log.jcMatchesBuyer === false && (
          <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle size={12} aria-hidden="true" /> not buyer&rsquo;s JC ({log.buyerJc})</span>
        )}
      </div>
      {log.notes && <p className="whitespace-pre-wrap text-foreground/80">{log.notes}</p>}
      {log.visitAt && (
        <p className="flex items-center gap-1.5 text-sky-700 dark:text-sky-400"><Store size={13} aria-hidden="true" /> Store visit {formatCallTime(log.visitAt)}</p>
      )}
      {log.followUpAt && (
        <p className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400"><CalendarClock size={13} aria-hidden="true" /> Follow-up {formatCallTime(log.followUpAt)}</p>
      )}
      <p className="text-xs text-muted-foreground">
        Logged by {log.createdBy ?? '—'}
        {log.frejunCallId ? (log.frejunSynced === false ? ' · not saved to FreJun' : ' · saved to FreJun') : ' · not a FreJun call'}
        {log.doneAt && (log.followUpAt || log.visitAt) ? ' · follow-up done' : ''}
      </p>
      {log.frejunSynced === false && (
        <p className="flex items-center gap-1.5 text-xs text-destructive"><CloudOff size={12} aria-hidden="true" /> The note could not be written to FreJun.</p>
      )}
      {open && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1 w-fit"
          disabled={markDone.isPending}
          onClick={() => markDone.mutate({ companyId, id: log.id }, {
            onSuccess: () => toast.success('Marked as done'),
            onError: (err) => toast.error(err.message),
          })}
        >
          Mark follow-up done
        </Button>
      )}
    </li>
  );
}

function CallRow({ call }) {
  const Icon = String(call.callType).startsWith('in') ? PhoneIncoming : PhoneOutgoing;
  return (
    <li className="flex flex-col gap-1 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-2">
        <Icon size={14} className="text-muted-foreground" aria-hidden="true" />
        <span className="text-foreground">{formatCallTime(call.startTime)} · {callStatusLabel(call.status)}</span>
        {call.durationMin > 0 && <span className="text-muted-foreground">· {formatCallDuration(call.durationMin)}</span>}
        <span className="text-muted-foreground">· {call.agents.length ? call.agents.map((a) => a.name).join(', ') : 'no JC tag'}</span>
      </div>
      {call.frejunNotes && <p className="whitespace-pre-wrap text-foreground/80">FreJun note: {call.frejunNotes}</p>}
      <p className="text-xs text-muted-foreground">Not logged in the POS</p>
    </li>
  );
}

export default function BuyerCallHistory({ companyId, customerId, customerName }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const { data, isLoading, error } = useBuyerCallHistory(companyId, customerId);

  if (companyId == null) return null;

  const logs = data?.logs ?? [];
  const unlogged = (data?.calls ?? []).filter((c) => !c.logged);
  const rows = [
    ...logs.map((l) => ({ kind: 'log', at: l.callStartTime ?? l.createdAt, item: l })),
    ...unlogged.map((c) => ({ kind: 'call', at: c.startTime, item: c })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));

  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Calls</h3>
          {data?.buyerJc && <p className="text-xs text-muted-foreground">Buyer&rsquo;s JC: {data.buyerJc}</p>}
        </div>
        <Button type="button" size="sm" className="gap-2" onClick={() => setSheetOpen(true)}>
          <PhoneCall size={14} aria-hidden="true" /> Log call
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Loading calls…
        </div>
      ) : error ? (
        <p className="py-4 text-sm text-destructive">{error.message}</p>
      ) : rows.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">No calls yet{data?.hasLine ? ` in the last ${data.historyDays} days` : ''}.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (r.kind === 'log'
            ? <LogRow key={`l-${r.item.id}`} log={r.item} companyId={companyId} />
            : <CallRow key={`c-${r.item.callId}`} call={r.item} />))}
        </ul>
      )}
      {data?.frejunError && <p className="text-xs text-destructive">{data.frejunError}</p>}

      <BuyerCallSheet
        isOpen={sheetOpen}
        onClose={() => setSheetOpen(false)}
        companyId={companyId}
        customerId={customerId}
        customerName={customerName}
      />
    </section>
  );
}
