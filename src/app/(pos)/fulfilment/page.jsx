'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PackageCheck, Search, RefreshCw } from 'lucide-react';

import FulfilmentLineSheet from '@/components/features/fulfilment/FulfilmentLineSheet';
import { useFulfilmentLines, useFulfilmentStatusCounts } from '@/hooks/orders/useFulfilmentConsole';
import { FULFILMENT_BUCKETS, fulfilmentStage } from '@/services/orderFulfillmentService';
import { useMyCompany } from '@/hooks/branchTransfer/useBranchTransfer';
import { resolveImageSrc } from '@/lib/resolveImageSrc';
import { formatDatePadded } from '@/lib/dateUtils';
import PillTabs from '@/components/shared/PillTabs';
import EmptyState from '@/components/shared/EmptyState';
import ErrorState from '@/components/shared/ErrorState';
import ListRowsSkeleton from '@/components/shared/ListRowsSkeleton';
import PageLoader from '@/components/shared/PageLoader';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

const VIEWS = [
  { key: 'all', label: 'All orders' },
  { key: 'routed_in', label: 'Routed in' },
  { key: 'routed_out', label: 'Routed out' },
];

function bucketCount(counts, bucket) {
  if (!counts) return null;
  return bucket.states.reduce((sum, state) => sum + (Number(counts[state]) || 0), 0);
}

function useDebounced(value, delay = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}

function LineRow({ line, onSelect }) {
  return (
    <button type="button" onClick={onSelect} className="flex w-full items-center gap-3 border-b border-border px-4 py-3 text-left last:border-0 hover:bg-muted/40">
      {line.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={resolveImageSrc(line.image)} alt="" className="h-12 w-12 shrink-0 rounded-md border border-border object-cover" />
      ) : <span className="h-12 w-12 shrink-0 rounded-md bg-muted" aria-hidden="true" />}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-foreground">{line.document_no}</span>
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{fulfilmentStage(line)}</span>
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {line.item_name ?? line.item_code} · {line.party_name ?? '—'}{line.document_date ? ` · ${formatDatePadded(line.document_date)}` : ''}
        </span>
        {line.current_comment && <span className="block truncate text-xs text-muted-foreground">“{line.current_comment}”</span>}
      </span>
    </button>
  );
}

function FulfilmentScreen() {
  const params = useSearchParams();
  const [view, setView] = useState('all');
  const [bucket, setBucket] = useState('open');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(() => Number(params.get('item')) || null);
  const q = useDebounced(search.trim());
  const { companyId } = useMyCompany();
  const counts = useFulfilmentStatusCounts();
  const list = useFulfilmentLines({ view, bucket: view === 'all' ? bucket : null, search: q });
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const total = list.data?.pages[0]?.totalCount ?? 0;

  if (!companyId) {
    return <div className="p-4"><EmptyState icon={PackageCheck} title="No store selected." description="Switch to a store to manage order fulfilment." /></div>;
  }

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 md:px-6">
      <p className="text-sm text-muted-foreground">Every order line moving through fulfilment: route it, raise a work or purchase order, allocate stock and bill it when it is ready.</p>
      <PillTabs tabs={VIEWS} value={view} onChange={setView} getKey={(t) => t.key} getLabel={(t) => t.label} variant="pill" />
      {view === 'all' && (
        <PillTabs
          tabs={FULFILMENT_BUCKETS.map((b) => {
            const n = bucketCount(counts.data, b);
            return { ...b, label: n != null ? `${b.label} · ${n}` : b.label };
          })}
          value={bucket} onChange={setBucket} getKey={(t) => t.key} getLabel={(t) => t.label} variant="pill" scrollable
        />
      )}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search order no, customer or design"
            className="h-10 pl-9" aria-label="Search order lines" />
        </div>
        <Button variant="outline" size="icon" className="h-10 w-10" aria-label="Refresh" onClick={() => { list.refetch(); counts.refetch(); }}>
          <RefreshCw className={`h-4 w-4 ${list.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
        </Button>
      </div>

      {list.isLoading ? <ListRowsSkeleton /> : list.isError ? (
        <ErrorState title="Couldn't load order lines." onRetry={list.refetch} />
      ) : rows.length === 0 ? (
        <EmptyState icon={PackageCheck} title="No order lines here." description={q ? 'Nothing matches this search.' : 'Order lines in this stage appear here.'} />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{rows.length} of {total} line{total === 1 ? '' : 's'}</p>
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {rows.map((l) => <LineRow key={l.fulfilment_item_id} line={l} onSelect={() => setSelected(l.fulfilment_item_id)} />)}
          </div>
          {list.hasNextPage && (
            <Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
              {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </>
      )}
      {selected && <FulfilmentLineSheet fulfilmentItemId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

export default function FulfilmentPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <FulfilmentScreen />
    </Suspense>
  );
}
