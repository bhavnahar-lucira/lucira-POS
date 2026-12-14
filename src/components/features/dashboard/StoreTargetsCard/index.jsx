'use client';

import { Target } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStoreTargets } from '@/hooks/dashboard/useStoreTargets';

// Store targets set by head office in lucira-pos-admin, with this month's progress (lib/targets/progress.js).
// Hidden when the store has no targets this month. Built to be read at a glance: amount done of target, a bar
// with a tick where the store should be today, and what is needed per day for the rest of the month.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** ₹ in Indian short form: ₹4,500 · ₹18.4L · ₹3.25Cr */
function inr(n) {
  const v = Math.max(0, Math.round(n));
  if (v >= 1e7) return `₹${trim(v / 1e7)}Cr`;
  if (v >= 1e5) return `₹${trim(v / 1e5)}L`;
  return `₹${v.toLocaleString('en-IN')}`;
}
const trim = (x) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/\.?0+$/, '');
const fmt = (unit, n) => (unit === 'inr' ? inr(n) : Math.round(n).toLocaleString('en-IN'));
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');

const STATUS = {
  done:   { text: 'Achieved',        tone: 'ok' },
  ok:     { text: 'On track',        tone: 'ok' },
  slight: { text: 'Slightly behind', tone: 'warn' },
  behind: { text: 'Behind',          tone: 'bad' },
};
const TONE = {
  ok:   { chip: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300', bar: 'bg-emerald-500' },
  warn: { chip: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200', bar: 'bg-amber-500' },
  bad:  { chip: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300', bar: 'bg-red-500' },
};

function statusOf(share, expected) {
  if (share >= 1) return STATUS.done;
  if (share >= expected) return STATUS.ok;
  if (share >= expected * 0.85) return STATUS.slight;
  return STATUS.behind;
}

function Metric({ m, day, daysInMonth }) {
  const expected = day / daysInMonth;
  const share = m.target > 0 ? m.actual / m.target : 0;
  const status = statusOf(share, expected);
  const tone = TONE[status.tone];
  const daysLeft = daysInMonth - day + 1; // today counts
  const remaining = Math.max(0, m.target - m.actual);
  const perDay = remaining / daysLeft;

  if (!m.ready) {
    return (
      <div className="py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-sm font-medium text-foreground">{m.label}</span>
          <span className="text-sm text-muted-foreground">Target {fmt(m.unit, m.target)}</span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Counting… the first count for this store takes a few minutes.</p>
      </div>
    );
  }

  return (
    <div className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-sm font-medium text-foreground">{m.label}</span>
        <span className="text-sm text-foreground">
          <strong className="font-semibold whitespace-nowrap">{fmt(m.unit, m.actual)}</strong>
          <span className="text-muted-foreground whitespace-nowrap"> of {fmt(m.unit, m.target)}</span>
        </span>
      </div>
      <div
        className="relative mt-2 h-2.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={`${m.label}: ${Math.round(share * 100)}% of target`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(share * 100))}
      >
        <div className={cn('absolute inset-y-0 left-0 rounded-full', tone.bar)} style={{ width: `${Math.min(100, share * 100)}%` }} />
        {share < 1 && <div className="absolute inset-y-0 w-0.5 bg-foreground/70" style={{ left: `${expected * 100}%` }} aria-hidden="true" />}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span className="flex items-center gap-2">
          <span className={cn('rounded-full px-2 py-0.5 font-medium whitespace-nowrap', tone.chip)}>{status.text}</span>
          <span className="text-muted-foreground">{Math.round(share * 100)}%</span>
        </span>
        <span className="text-muted-foreground">
          {remaining <= 0
            ? 'Target reached'
            : m.unit === 'inr'
              ? `${inr(perDay)} a day for ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`
              : `${Math.ceil(perDay).toLocaleString('en-IN')} a day for ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`}
        </span>
      </div>
    </div>
  );
}

export default function StoreTargetsCard() {
  const { data, isError } = useStoreTargets();
  if (!data?.metrics?.length) return null;

  const monthName = MONTHS[Number(data.month.slice(5, 7)) - 1] ?? '';

  return (
    <section className="rounded-xl border border-border bg-card shadow-sm p-5" aria-labelledby="store-targets-title">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="store-targets-title" className="flex items-center gap-2 font-heading text-base text-foreground">
          <Target size={16} className="text-primary" aria-hidden="true" />
          {monthName} store targets
        </h2>
        <span className="text-xs text-muted-foreground">
          Day {data.day} of {data.daysInMonth}
          {data.computedAt && ` · ${isError ? "couldn't refresh, showing" : 'updated'} ${time(data.computedAt)}`}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-x-8 divide-y divide-border md:grid-cols-2 md:divide-y-0">
        {data.metrics.map((m) => <Metric key={m.key} m={m} day={data.day} daysInMonth={data.daysInMonth} />)}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        The thin mark shows where the store should be today. Set by head office.
      </p>
    </section>
  );
}
