'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, PhoneCall, RefreshCw } from 'lucide-react';
import BottomSheet from '@/components/shared/BottomSheet';
import { Button } from '@/components/ui/button';
import CallNoteForm, { Field } from '@/components/features/buyers/CallNoteForm';
import { cn } from '@/lib/utils';
import { callStatusLabel, formatCallTime, formatCallDuration } from '@/lib/buyers/buyerCallDisplay';
import { useHqFollowUpCalls, useLogHqFollowUpCall } from '@/hooks/hqFollowUps/useHqFollowUps';

// Log a call for a head-office follow-up customer: the same form and call log as the Buyers page, so the call
// also shows in the customer's call history and the follow-up reminders.

const NO_CALL = '__none__';

function Body({ companyId, item, onDone }) {
  const { data, isLoading, isFetching, error, refetch } = useHqFollowUpCalls(item.id);
  const logCall = useLogHqFollowUpCall();
  const [picked, setPicked] = useState(null);

  if (isLoading) {
    return <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading calls…</div>;
  }
  if (error) return <p className="py-6 text-sm text-destructive">{error.message}</p>;

  const calls = data?.calls ?? [];
  const selectedId = picked ?? calls.find((c) => !c.logged)?.callId ?? NO_CALL;
  const selectedCall = calls.find((c) => c.callId === selectedId) ?? null;

  const submit = (fields) => {
    logCall.mutate({ ...fields, itemId: item.id, frejunCallId: selectedCall?.callId ?? null }, {
      onSuccess: (res) => {
        if (res.frejunError) toast.warning(res.frejunError);
        else toast.success('Call logged');
        onDone();
      },
      onError: (err) => toast.error(err.message),
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-lg bg-muted/50 p-3 text-sm">
        <p className="text-foreground">{item.reasonText}</p>
        {item.listNote && <p className="mt-2 whitespace-pre-wrap text-muted-foreground"><span className="font-medium text-foreground">Head office: </span>{item.listNote}</p>}
      </div>

      <Field label="FreJun call">
        {!data?.hasLine ? (
          <p className="text-sm text-muted-foreground">This store has no FreJun line, so the call is saved in the POS only.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {data?.frejunError && <p className="text-xs text-destructive">{data.frejunError}</p>}
            {calls.length === 0 && (
              <p className="text-sm text-muted-foreground">No call from the {data.lineLabel} line to this number in the last {data.historyDays} days. If you just called, refresh once the call ends.</p>
            )}
            {calls.slice(0, 5).map((call) => (
              <button
                key={call.callId}
                type="button"
                disabled={call.logged}
                onClick={() => setPicked(call.callId)}
                className={cn('flex w-full items-start gap-3 rounded-lg border p-3 text-left text-sm transition-colors',
                  selectedId === call.callId ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                  call.logged && 'cursor-not-allowed opacity-60')}
              >
                <PhoneCall size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-foreground">
                    {formatCallTime(call.startTime)} · {callStatusLabel(call.status)}{call.durationMin > 0 ? ` · ${formatCallDuration(call.durationMin)}` : ''}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {call.agents?.length ? `Tagged: ${call.agents.map((a) => a.name).join(', ')}` : 'No JC tag in FreJun'}{call.logged ? ' · already logged' : ''}
                  </span>
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPicked(NO_CALL)}
              className={cn('rounded-lg border p-3 text-left text-sm transition-colors', selectedId === NO_CALL ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50')}
            >
              Not on FreJun (called another way)
            </button>
            <Button type="button" variant="ghost" size="sm" className="w-fit gap-2" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} aria-hidden="true" /> Refresh calls
            </Button>
          </div>
        )}
      </Field>

      <CallNoteForm
        key={selectedId}
        companyId={companyId}
        buyerJc={null}
        buyerJcId={null}
        taggedJc={selectedCall?.agents?.[0]?.name ?? null}
        isPending={logCall.isPending}
        onSubmit={submit}
      />
    </div>
  );
}

export default function HqCallSheet({ isOpen, onClose, companyId, item }) {
  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title={`Log call${item?.customerName ? ` · ${item.customerName}` : ''}`}>
      {isOpen && item && <Body key={item.id} companyId={companyId} item={item} onDone={onClose} />}
    </BottomSheet>
  );
}
