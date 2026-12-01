'use client';

import Link from 'next/link';
import { useSelector } from 'react-redux';
import { toast } from 'sonner';
import { Loader2, UserRound, CheckCircle2, AlertTriangle } from 'lucide-react';
import CallNoteForm from '@/components/features/buyers/CallNoteForm';
import { CALL_OUTCOME_LABELS } from '@/constants/buyerCalls';
import { useFrejunCallLog, useLogFrejunCall } from '@/hooks/buyers/useBuyerCalls';
import { formatCallTime } from '@/lib/buyers/buyerCallDisplay';
import { selectActiveStoreId } from '@/store/slices/storeSlice';

/** "Add note" on a FreJun call: saved in the POS (against the buyer or lead) and written onto the call in FreJun. */
export default function CallNotePanel({ call, onSaved }) {
  const activeStoreId = useSelector(selectActiveStoreId);
  const companyId = activeStoreId != null ? Number(activeStoreId) : null;
  const callId = call?.call_id;
  const { data, isLoading, error } = useFrejunCallLog(companyId, callId);
  const logCall = useLogFrejunCall();

  if (!callId || companyId == null) return null;
  if (isLoading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Checking who was called…
      </p>
    );
  }
  if (error) return <p className="text-sm text-destructive">{error.message}</p>;
  if (!data) return null;

  const submit = (fields) => {
    logCall.mutate({ ...fields, companyId, callId }, {
      onSuccess: (res) => {
        if (res.frejunError) toast.warning(res.frejunError);
        else toast.success('Note saved in POS and FreJun');
        onSaved?.();
      },
      onError: (err) => toast.error(err.message),
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {data.customerName !== undefined && (
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          <UserRound size={14} className="text-muted-foreground" aria-hidden="true" />
          {data.isBuyer ? (
            <>
              Buyer:{' '}
              <Link href={`/buyers/${data.customerId}`} className="font-medium text-primary underline-offset-2 hover:underline">
                {data.customerName ?? 'Customer'}
              </Link>
              {data.buyerJc ? <span className="text-muted-foreground">· JC {data.buyerJc}</span> : null}
            </>
          ) : (
            <span className="text-muted-foreground">Lead (not a buyer at this store){data.customerName ? ` · ${data.customerName}` : ''}</span>
          )}
        </p>
      )}

      {data.logs?.map((l) => (
        <div key={l.id} className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          <p className="font-medium">
            {CALL_OUTCOME_LABELS[l.outcome] ?? l.outcome} · {l.jcName}
            {l.jcMatchesBuyer === true && <CheckCircle2 size={12} className="ml-1 inline" aria-label="own JC" />}
            {l.jcMatchesBuyer === false && <AlertTriangle size={12} className="ml-1 inline text-amber-600" aria-label="not the buyer's JC" />}
          </p>
          {l.notes && <p className="mt-0.5 whitespace-pre-wrap">{l.notes}</p>}
          {l.visitAt && <p className="mt-0.5">Store visit {formatCallTime(l.visitAt)}</p>}
          {l.followUpAt && <p className="mt-0.5">Follow-up {formatCallTime(l.followUpAt)}</p>}
          <p className="mt-1 text-xs opacity-80">Logged by {l.createdBy} · {formatCallTime(l.createdAt)}</p>
        </div>
      ))}

      {data.canLog ? (
        <CallNoteForm
          companyId={companyId}
          buyerJc={data.buyerJc}
          buyerJcId={data.buyerJcId ?? null}
          taggedJc={data.call?.agents?.[0]?.name ?? null}
          isPending={logCall.isPending}
          onSubmit={submit}
          submitLabel="Save note to POS & FreJun"
        />
      ) : (
        data.reason && <p className="text-sm text-muted-foreground">{data.reason}</p>
      )}
    </div>
  );
}
