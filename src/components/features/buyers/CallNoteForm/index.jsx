'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import SalesPersonSelect from '@/components/features/checkout/SalesPersonSelect';
import { useSalesPersonOptions } from '@/hooks/schemes/useSalesPersonOptions';
import { cn } from '@/lib/utils';
import { CALL_OUTCOMES } from '@/constants/buyerCalls';
import { isSameJc, toLocalInputValue } from '@/lib/buyers/buyerCallDisplay';

const JC_LIST_CACHE_MS = 10 * 60 * 1000;

export function Field({ label, children, hint }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

/**
 * JC (store employee from OrnaVerse), outcome, store visit, follow-up and notes. `onSubmit` gets
 * { jcEmployeeId, outcome, notes, followUpAt, visitAt } with ISO dates.
 */
export default function CallNoteForm({ companyId, buyerJc, buyerJcId, taggedJc, isPending, onSubmit, submitLabel = 'Save call' }) {
  const { salesPersons } = useSalesPersonOptions(companyId, { cacheMs: JC_LIST_CACHE_MS });
  const [jcId, setJcId] = useState(null);
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [followUpAt, setFollowUpAt] = useState('');
  const [visitAt, setVisitAt] = useState('');

  const taggedEmployeeId = taggedJc ? salesPersons.find((e) => isSameJc(e.employee_name, taggedJc))?.employee_id ?? null : null;
  const effectiveJcId = jcId ?? taggedEmployeeId;
  const chosenJc = salesPersons.find((e) => e.employee_id === effectiveJcId)?.employee_name ?? null;
  const isOwnJc = buyerJcId != null ? buyerJcId === effectiveJcId : isSameJc(chosenJc, buyerJc);
  const minDate = toLocalInputValue(new Date());

  const missing = effectiveJcId == null ? 'Pick the JC who made the call'
    : !outcome ? 'Pick how the call went'
    : outcome === 'callback' && !followUpAt ? 'Pick when to call back'
    : outcome === 'visit' && !visitAt ? 'Pick the store visit date and time'
    : null;

  const submit = () => {
    if (missing) {
      toast.error(missing);
      return;
    }
    onSubmit({
      jcEmployeeId: effectiveJcId,
      outcome,
      notes,
      followUpAt: followUpAt ? new Date(followUpAt).toISOString() : null,
      visitAt: outcome === 'visit' && visitAt ? new Date(visitAt).toISOString() : null,
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <Field label="JC who called" hint={taggedJc ? `FreJun tag on this call: ${taggedJc}` : null}>
        <SalesPersonSelect companyId={companyId} value={effectiveJcId} onChange={setJcId} placeholder="Select your name" cacheMs={JC_LIST_CACHE_MS} />
        {chosenJc && (buyerJc || buyerJcId != null) && (
          isOwnJc ? (
            <span className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 size={12} aria-hidden="true" /> Buyer&rsquo;s own JC
            </span>
          ) : (
            <span className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle size={12} aria-hidden="true" /> Not the buyer&rsquo;s JC ({buyerJc ?? 'unknown'})
            </span>
          )
        )}
      </Field>

      <Field label="How did the call go?">
        <div className="flex flex-wrap gap-2">
          {CALL_OUTCOMES.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setOutcome(o.value)}
              aria-pressed={outcome === o.value}
              className={cn(
                'min-h-9 rounded-full border px-3 text-sm transition-colors',
                outcome === o.value ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted',
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      </Field>

      {outcome === 'visit' && (
        <Field label="Store visit on">
          <Input type="datetime-local" value={visitAt} min={minDate} onChange={(e) => setVisitAt(e.target.value)} className="h-10" />
        </Field>
      )}

      <Field
        label={outcome === 'callback' ? 'Call back on' : 'Follow-up call (optional)'}
        hint="The JC is reminded in the notification bell on this day."
      >
        <Input type="datetime-local" value={followUpAt} min={minDate} onChange={(e) => setFollowUpAt(e.target.value)} className="h-10" />
      </Field>

      <Field label="Notes">
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="What did the customer say?"
          maxLength={1000}
          rows={4}
        />
      </Field>

      <Button type="button" className="min-h-12" onClick={submit} disabled={isPending}>
        {isPending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
        {submitLabel}
      </Button>
    </div>
  );
}
