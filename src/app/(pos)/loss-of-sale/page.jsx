'use client';

// Loss of Sale — every loss of sale form filled in on the POS. A store login sees its own store(s) (the stores
// OrnaVerse lets it into); a super admin (head office) sees every store. Filters: month/dates, store, Jewelry
// Consultant, and each choice question (product, budget, reason, …).

import { useState } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import { Download, HandCoins, Loader2, Plus, RefreshCw } from 'lucide-react';

import DataTable from '@/components/shared/DataTable';
import PhoneLink from '@/components/shared/PhoneLink';
import EmptyState from '@/components/shared/EmptyState';
import LossOfSaleSummary from '@/components/features/lossOfSale/LossOfSaleSummary';
import LossOfSaleDetailSheet from '@/components/features/lossOfSale/LossOfSaleDetailSheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useLossOfSaleQuestions, useLossOfSaleRecords } from '@/hooks/lossOfSale/useLossOfSale';
import { useSalesPersonOptions } from '@/hooks/schemes/useSalesPersonOptions';
import { lossOfSaleExportUrl } from '@/services/lossOfSaleService';
import { CHOICE_TYPES, answerText, choicesOf } from '@/lib/lossOfSale/questions';
import { todayDateString } from '@/lib/dateUtils';
import { selectActiveStoreId, selectActiveStoreName, selectAvailableStores } from '@/store/slices/storeSlice';
import { selectIsSuperAdmin } from '@/store/slices/authSlice';

const ALL = 'all';
const SHOWN_ANSWER_COLUMNS = 3;

const monthStart = (month) => `${month}-01`;
function monthEnd(month) {
  const [y, m] = month.split('-').map(Number);
  const last = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
  return last > todayDateString() ? todayDateString() : last;
}
const currentMonth = () => todayDateString().slice(0, 7);

const timeOf = (date) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date(date));
const dayLabel = (day) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

function FilterField({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

export default function LossOfSalePage() {
  const activeStoreId = useSelector(selectActiveStoreId);
  const activeStoreName = useSelector(selectActiveStoreName);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const availableStores = useSelector(selectAvailableStores);
  const questions = useLossOfSaleQuestions();

  const [from, setFrom] = useState(() => monthStart(currentMonth()));
  const [to, setTo] = useState(() => todayDateString());
  const [storeFilter, setStoreFilter] = useState(ALL);
  const [jcFilter, setJcFilter] = useState(ALL);
  const [answerFilters, setAnswerFilters] = useState({});
  const [selected, setSelected] = useState(null);

  const manyStores = isSuperAdmin || availableStores.length > 1;
  const scopedStoreId = storeFilter !== ALL ? Number(storeFilter) : manyStores ? null : activeStoreId;
  const { salesPersons } = useSalesPersonOptions(scopedStoreId);

  const allQuestions = questions.data?.questions ?? [];
  const choiceQuestions = allQuestions.filter((q) => !q.hidden && CHOICE_TYPES.includes(q.type));
  const columnQuestions = allQuestions.filter((q) => !q.hidden && q.type !== 'long');

  const filters = {
    from, to,
    storeId: manyStores ? storeFilter : undefined,
    jcId: scopedStoreId ? jcFilter : undefined,
    answers: answerFilters,
  };
  const {
    records, total, summary, hasMore, loadMore, isLoadingMore, isLoading, isFetching, isError, refetch,
  } = useLossOfSaleRecords(filters, { enabled: isSuperAdmin || !!activeStoreId });

  const selectedMonth = from.slice(0, 7) === to.slice(0, 7) && from === monthStart(from.slice(0, 7)) && to === monthEnd(from.slice(0, 7))
    ? from.slice(0, 7) : '';
  const setMonth = (month) => {
    if (!month) return;
    setFrom(monthStart(month));
    setTo(monthEnd(month));
  };

  const columns = [
    { key: 'when', label: 'Date', mobile: true },
    { key: 'customer', label: 'Customer', mobile: true },
    ...(manyStores ? [{ key: 'store', label: 'Store', filter: true }] : []),
    { key: 'mobile', label: 'Mobile', hidden: true, format: (v) => (v ? <PhoneLink phone={v} /> : '—') },
    { key: 'jc', label: 'Jewelry Consultant' },
    ...columnQuestions.map((q, i) => ({ key: `q_${q.id}`, label: q.text, hidden: i >= SHOWN_ANSWER_COLUMNS })),
  ];
  const rows = records.map((r) => {
    const byId = Object.fromEntries((r.answers ?? []).map((a) => [a.id, a]));
    return {
      id: r.id,
      when: `${dayLabel(r.day)}, ${timeOf(r.submitted_at)}`,
      customer: r.customer?.name,
      store: r.store?.name,
      mobile: r.customer?.mobile,
      jc: r.jc?.name,
      ...Object.fromEntries(columnQuestions.map((q) => [`q_${q.id}`, answerText(byId[q.id]) || '—'])),
      record: r,
    };
  });

  if (!isSuperAdmin && !activeStoreId) {
    return (
      <div className="p-4 md:p-6">
        <div className="rounded-xl border border-border p-6 text-center">
          <p className="text-sm text-muted-foreground">No store selected. Please switch to a store to view Loss of Sale.</p>
        </div>
      </div>
    );
  }

  const scopeLabel = storeFilter !== ALL
    ? availableStores.find((s) => String(s.company_id) === storeFilter)?.mailing_name
    : manyStores ? (isSuperAdmin ? 'all stores' : 'your stores') : activeStoreName;

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-foreground">Loss of Sale</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Visits that ended without a sale · {scopeLabel}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" onClick={() => refetch()} disabled={isFetching} aria-label="Refresh">
            <RefreshCw size={16} className={isFetching ? 'animate-spin' : ''} aria-hidden="true" />
          </Button>
          <Button asChild variant="outline" className="h-11 flex-1 gap-1.5 sm:flex-none">
            <a href={lossOfSaleExportUrl(filters)} download>
              <Download size={16} aria-hidden="true" /> Export
            </a>
          </Button>
          {activeStoreId && (
            <Button asChild className="h-11 flex-1 gap-1.5 sm:flex-none">
              <Link href="/loss-of-sale/new"><Plus size={16} aria-hidden="true" /> New record</Link>
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4 md:grid-cols-3 xl:grid-cols-6">
        <FilterField label="Month">
          <Input type="month" value={selectedMonth} max={currentMonth()} onChange={(e) => setMonth(e.target.value)} className="h-11" aria-label="Month" />
        </FilterField>
        <FilterField label="From">
          <Input type="date" value={from} max={to || todayDateString()} onChange={(e) => setFrom(e.target.value)} className="h-11" aria-label="From date" />
        </FilterField>
        <FilterField label="To">
          <Input type="date" value={to} min={from || undefined} max={todayDateString()} onChange={(e) => setTo(e.target.value)} className="h-11" aria-label="To date" />
        </FilterField>
        {manyStores && (
          <FilterField label="Store">
            <Select value={storeFilter} onValueChange={(v) => { setStoreFilter(v); setJcFilter(ALL); }}>
              <SelectTrigger className="h-11 w-full" aria-label="Store"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72 overflow-y-auto">
                <SelectItem value={ALL}>{isSuperAdmin ? 'All stores' : 'All my stores'}</SelectItem>
                {availableStores.map((s) => (
                  <SelectItem key={s.company_id} value={String(s.company_id)}>{s.mailing_name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FilterField>
        )}
        <FilterField label="Jewelry Consultant">
          <Select value={jcFilter} onValueChange={setJcFilter} disabled={!scopedStoreId}>
            <SelectTrigger className="h-11 w-full" aria-label="Jewelry Consultant">
              <SelectValue placeholder={scopedStoreId ? 'All' : 'Pick a store first'} />
            </SelectTrigger>
            <SelectContent className="max-h-72 overflow-y-auto">
              <SelectItem value={ALL}>All consultants</SelectItem>
              {salesPersons.map((p) => (
                <SelectItem key={p.employee_id} value={String(p.employee_id)}>{p.employee_name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
        {choiceQuestions.map((q) => (
          <FilterField key={q.id} label={q.text}>
            <Select
              value={answerFilters[q.id] ?? ALL}
              onValueChange={(v) => setAnswerFilters((prev) => {
                const next = { ...prev };
                if (v === ALL) delete next[q.id]; else next[q.id] = v;
                return next;
              })}
            >
              <SelectTrigger className="h-11 w-full" aria-label={q.text}><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72 overflow-y-auto">
                <SelectItem value={ALL}>All</SelectItem>
                {choicesOf(q).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </FilterField>
        ))}
      </div>

      {isLoading || (!questions.data && !questions.isError) ? (
        <p className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading…
        </p>
      ) : !isError && total === 0 ? (
        <EmptyState
          icon={HandCoins}
          title="No loss of sale for these filters."
          description={activeStoreId ? 'Recorded when a visit ends with "No sale", or tap New record.' : 'Try a wider date range.'}
        />
      ) : (
        <>
          {!isError && <LossOfSaleSummary summary={summary} questions={allQuestions} />}
          <DataTable
            columns={columns}
            rows={rows}
            isError={isError}
            onRetry={refetch}
            emptyMessage="No loss of sale for these filters."
            onRowClick={(row) => setSelected(row.record)}
          />
          {hasMore && (
            <Button type="button" variant="outline" className="h-11 self-center" onClick={() => loadMore()} disabled={isLoadingMore}>
              {isLoadingMore ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading…</> : `Load more (${rows.length} of ${total})`}
            </Button>
          )}
        </>
      )}

      <LossOfSaleDetailSheet record={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
