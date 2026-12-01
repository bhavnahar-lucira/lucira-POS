'use client';

import { PhoneCall, PhoneOutgoing, CalendarClock, Store, CheckCircle2, AlertTriangle, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CALL_OUTCOME_LABELS } from '@/constants/buyerCalls';
import {
  callStatusLabel, timeAgo, formatCallTime, isFollowUpDue, isSameJc, lastContactAt,
} from '@/lib/buyers/buyerCallDisplay';

function JcCheck({ caller, buyerJc, matches }) {
  if (matches == null && (!caller || !buyerJc)) return null;
  return (matches ?? isSameJc(caller, buyerJc)) ? (
    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
      <CheckCircle2 size={12} aria-hidden="true" /> own JC
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
      <AlertTriangle size={12} aria-hidden="true" /> not buyer&rsquo;s JC
    </span>
  );
}

/** The call block on a buyer card: buyer's JC, the last call and its outcome, any open follow-up, and the Log call button. */
export default function BuyerCallStatus({ status, buyerJc, onLogCall }) {
  const { lastCall, lastLog, openFollowUp } = status ?? {};
  const lastAt = lastContactAt(status);
  const logIsNewest = lastLog && (!lastCall || new Date(lastLog.createdAt) >= new Date(lastCall.startTime));
  const caller = logIsNewest ? lastLog.jcName : lastCall?.agentName;
  const due = isFollowUpDue(status);

  return (
    <div className="mt-1 flex flex-col gap-1.5 border-t border-border pt-2 text-[13px] text-muted-foreground">
      {buyerJc && (
        <div className="flex items-center gap-2">
          <UserRound size={13} className="shrink-0 text-muted-foreground/70" aria-hidden="true" />
          <span className="truncate">JC: {buyerJc}</span>
        </div>
      )}

      {lastAt ? (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          <PhoneOutgoing size={14} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-semibold">
              Already called · {formatCallTime(new Date(lastAt).toISOString())}
            </span>
            <span>
              {caller ? `by ${caller}` : 'JC not tagged'}
              {lastCall && !logIsNewest ? ` · ${callStatusLabel(lastCall.status)}` : ''}
              {status.callCount > 1 ? ` · ${status.callCount} calls` : ''}
              {` · ${timeAgo(new Date(lastAt).toISOString())}`}
            </span>
            <JcCheck caller={caller} buyerJc={buyerJc} matches={logIsNewest ? lastLog.jcMatchesBuyer : null} />
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <PhoneCall size={13} className="shrink-0 text-muted-foreground/70" aria-hidden="true" />
          <span>Not called recently</span>
        </div>
      )}

      {!logIsNewest && lastCall?.frejunNotes && (
        <p className="line-clamp-2 text-foreground/80">
          <span className="font-medium">FreJun note</span> · {lastCall.frejunNotes}
        </p>
      )}

      {logIsNewest && (
        <p className="line-clamp-2 text-foreground/80">
          <span className="font-medium">{CALL_OUTCOME_LABELS[lastLog.outcome] ?? lastLog.outcome}</span>
          {lastLog.notes ? ` · ${lastLog.notes}` : ''}
        </p>
      )}

      {openFollowUp?.visitAt && (
        <div className="flex items-center gap-2 text-sky-700 dark:text-sky-400">
          <Store size={13} className="shrink-0" aria-hidden="true" />
          <span>Store visit {formatCallTime(openFollowUp.visitAt)}</span>
        </div>
      )}
      {openFollowUp?.followUpAt && (
        <div className={`flex items-center gap-2 ${due ? 'font-medium text-destructive' : 'text-amber-700 dark:text-amber-400'}`}>
          <CalendarClock size={13} className="shrink-0" aria-hidden="true" />
          <span>Follow-up {due ? 'due' : ''} {formatCallTime(openFollowUp.followUpAt)}{openFollowUp.jcName ? ` · ${openFollowUp.jcName}` : ''}</span>
        </div>
      )}

      {onLogCall && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1 min-h-9 w-full gap-2"
          onClick={(e) => {
            e.stopPropagation();
            onLogCall();
          }}
        >
          <PhoneCall size={14} aria-hidden="true" />
          Log call
        </Button>
      )}
    </div>
  );
}
