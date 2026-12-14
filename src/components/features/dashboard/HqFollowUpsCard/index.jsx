'use client';

import Link from 'next/link';
import { ChevronRight, ListChecks } from 'lucide-react';
import { useHqFollowUps } from '@/hooks/hqFollowUps/useHqFollowUps';

// Dashboard summary of head-office follow-up lists for this store; hidden when there are none.
export default function HqFollowUpsCard() {
  const { data } = useHqFollowUps();
  const s = data?.summary;
  if (!s?.total) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 font-heading text-base text-foreground">
          <ListChecks size={16} className="text-primary" aria-hidden="true" /> Head office follow-ups
        </h2>
        <span className="text-xs text-muted-foreground">{data.lists.length} list{data.lists.length === 1 ? '' : 's'}</span>
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-primary/5 px-2 py-3">
          <dt className="text-xs text-muted-foreground">To call</dt>
          <dd className="text-2xl font-semibold tabular-nums text-foreground">{s.toCall}</dd>
        </div>
        <div className="rounded-lg bg-muted/60 px-2 py-3">
          <dt className="text-xs text-muted-foreground">Due now</dt>
          <dd className={`text-2xl font-semibold tabular-nums ${s.dueNow ? 'text-red-700 dark:text-red-300' : 'text-foreground'}`}>{s.dueNow}</dd>
        </div>
        <div className="rounded-lg bg-muted/60 px-2 py-3">
          <dt className="text-xs text-muted-foreground">Bought</dt>
          <dd className="text-2xl font-semibold tabular-nums text-foreground">{s.converted}</dd>
        </div>
      </dl>
      <Link href="/hq-follow-ups" className="mt-3 inline-flex items-center gap-0.5 text-sm font-medium text-primary hover:underline">
        Open the list <ChevronRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}
