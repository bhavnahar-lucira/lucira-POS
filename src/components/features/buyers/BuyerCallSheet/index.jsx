'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, RefreshCw, PhoneCall } from 'lucide-react';
import BottomSheet from '@/components/shared/BottomSheet';
import { Button } from '@/components/ui/button';
import CallNoteForm, { Field } from '@/components/features/buyers/CallNoteForm';
import { cn } from '@/lib/utils';
import { useBuyerCallHistory, useLogBuyerCall } from '@/hooks/buyers/useBuyerCalls';
import { callStatusLabel, formatCallTime, formatCallDuration } from '@/lib/buyers/buyerCallDisplay';

const NO_CALL = '__none__';

function CallOption({ call, selected, onSelect }) {
  return (
    <button
      type="button"
      disabled={call.logged}
      onClick={onSelect}
      className={cn(
        'flex w-full items-start gap-3 rounded-lg border p-3 text-left text-sm transition-colors',
        selected ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
        call.logged && 'cursor-not-allowed opacity-60',
      )}
    >
      <PhoneCall size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-medium text-foreground">
          {formatCallTime(call.startTime)} · {callStatusLabel(call.status)}
          {call.durationMin > 0 ? ` · ${formatCallDuration(call.durationMin)}` : ''}
        </span>
        <span className="text-xs text-muted-foreground">
          {call.agents.length ? `Tagged: ${call.agents.map((a) => a.name).join(', ')}` : 'No JC tag in FreJun'}
          {call.logged ? ' · already logged' : ''}
        </span>
        {call.frejunNotes && <span className="text-xs text-muted-foreground line-clamp-2">FreJun note: {call.frejunNotes}</span>}
      </span>
    </button>
  );
}

function SheetBody({ companyId, customerId, onDone }) {
  const { data, isLoading, isFetching, error, refetch } = useBuyerCallHistory(companyId, customerId);
  const logCall = useLogBuyerCall();
  const [picked, setPicked] = useState(null);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading calls…
      </div>
    );
  }
  if (error) return <p className="py-6 text-sm text-destructive">{error.message}</p>;

  const calls = data?.calls ?? [];
  const defaultCall = calls.find((c) => !c.logged)?.callId ?? NO_CALL;
  const selectedId = picked ?? defaultCall;
  const selectedCall = calls.find((c) => c.callId === selectedId) ?? null;

  const submit = (fields) => {
    logCall.mutate({ ...fields, companyId, customerId: Number(customerId), frejunCallId: selectedCall?.callId ?? null }, {
      onSuccess: (res) => {
        if (res.frejunError) toast.warning(res.frejunError);
        else toast.success(selectedCall ? 'Call logged and saved to FreJun' : 'Call logged');
        onDone();
      },
      onError: (err) => toast.error(err.message),
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {data?.buyerJc && (
        <p className="text-sm text-muted-foreground">
          Buyer&rsquo;s JC: <span className="font-medium text-foreground">{data.buyerJc}</span>
        </p>
      )}

      <Field label="FreJun call">
        {!data?.hasLine ? (
          <p className="text-sm text-muted-foreground">This store has no FreJun line, so the call is saved in the POS only.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {data?.frejunError && <p className="text-xs text-destructive">{data.frejunError}</p>}
            {calls.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No call from the {data.lineLabel} line to this number in the last {data.historyDays} days. If you just called, refresh once the call ends.
              </p>
            )}
            {calls.slice(0, 5).map((call) => (
              <CallOption key={call.callId} call={call} selected={selectedId === call.callId} onSelect={() => setPicked(call.callId)} />
            ))}
            <button
              type="button"
              onClick={() => setPicked(NO_CALL)}
              className={cn(
                'rounded-lg border p-3 text-left text-sm transition-colors',
                selectedId === NO_CALL ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
              )}
            >
              Not on FreJun (called another way)
            </button>
            <Button type="button" variant="ghost" size="sm" className="w-fit gap-2" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} aria-hidden="true" />
              Refresh calls
            </Button>
          </div>
        )}
      </Field>

      <CallNoteForm
        key={selectedId}
        companyId={companyId}
        buyerJc={data?.buyerJc}
        buyerJcId={data?.buyerJcId ?? null}
        taggedJc={selectedCall?.agents?.[0]?.name ?? null}
        isPending={logCall.isPending}
        onSubmit={submit}
      />
    </div>
  );
}

export default function BuyerCallSheet({ isOpen, onClose, companyId, customerId, customerName }) {
  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title={`Log call${customerName ? ` · ${customerName}` : ''}`}>
      {isOpen && <SheetBody key={customerId} companyId={companyId} customerId={customerId} onDone={onClose} />}
    </BottomSheet>
  );
}
