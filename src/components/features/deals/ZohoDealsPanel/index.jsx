'use client';

import { useCallback, useMemo, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';

import { useZohoDeals } from '@/hooks/admin/useZohoDeals';
import DealDetailSheet from '@/components/features/deals/DealDetailSheet';
import DataTable from '@/components/shared/DataTable';
import PhoneLink from '@/components/shared/PhoneLink';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatAmountOrDash } from '@/lib/priceUtils';
import { formatDateTime } from '@/lib/dateUtils';
import { formatMobileWithCountryCode } from '@/lib/phoneFormat';
import { cn } from '@/lib/utils';
import { printZohoTable } from '../printZohoTable';

const DEALS_NO_ACCESS = 'ZOHO_DEALS_NO_ACCESS';

// Dates in India time — "yesterday" (T-1) must not shift when the browser or server is on UTC.
const istDate = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
  .format(new Date(Date.now() + offsetDays * 864e5));
const RANGES = {
  yesterday: ['Yesterday (T-1)', -1, -1],
  today: ['Today', 0, 0],
  last7: ['Last 7 days', -7, 0],
  last30: ['Last 30 days', -30, 0],
};

const STAGE_TONES = [
  [/won/, 'bg-status-in-stock/10 text-status-in-stock border-status-in-stock/20'],
  [/lost/, 'bg-destructive/10 text-destructive border-destructive/20'],
  [/negotiation|proposal|checkout|payment|cart/, 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20'],
  [/prospect/, 'bg-primary/10 text-primary border-primary/20'],
];
const WORK_TONES = {
  open: 'bg-primary/10 text-primary border-primary/20',
  wip: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20',
  closed: 'bg-muted text-muted-foreground border-border',
};

function Badge({ text, tone }) {
  if (!text) return <span className="text-muted-foreground">—</span>;
  return <span className={cn('inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', tone ?? 'bg-muted text-muted-foreground border-border')}>{text}</span>;
}
const stageTone = (s) => STAGE_TONES.find(([re]) => re.test(String(s).toLowerCase()))?.[1];

/** Zoho CRM Deals, read-only. Defaults to yesterday (T-1). Store logins get only their store's deals (enforced by the API). */
export default function ZohoDealsPanel() {
  const [range, setRange] = useState('yesterday');
  const [fromDate, setFromDate] = useState(istDate(-1));
  const [toDate, setToDate] = useState(istDate(-1));
  const [view, setView] = useState({ rows: [] });
  const [selected, setSelected] = useState(null);

  const query = useZohoDeals({ module: 'deals', perPage: 200, fromDate, toDate });
  const noAccess = query.error?.code === DEALS_NO_ACCESS;

  const rows = useMemo(() => (query.data?.deals ?? []).map((d) => ({
    ...d,
    name: d.contactName || d.dealName || 'Unknown',
    source: d.leadSource || d.utmSource || null,
  })), [query.data]);
  // Every page for the dates is loaded; this is true only past Zoho's 2,000-record search limit.
  const capped = !!query.data?.info?.more_records;
  const onViewChange = useCallback((v) => setView(v), []);

  const chooseRange = (key) => {
    setRange(key);
    if (RANGES[key]) {
      setFromDate(istDate(RANGES[key][1]));
      setToDate(istDate(RANGES[key][2]));
    }
  };
  const rangeLabel = RANGES[range]?.[0] ?? `${fromDate || 'any'} to ${toDate || 'any'}`;

  const columns = useMemo(() => [
    {
      key: 'name', label: 'Customer', mobile: true,
      format: (v, row) => (
        <span className="flex flex-col">
          <span className="wrap-break-word font-medium text-foreground">{v}</span>
          {row?.mobile && <PhoneLink phone={row.mobile} className="text-primary md:hidden" />}
        </span>
      ),
    },
    { key: 'mobile', label: 'Mobile', format: (v) => (v ? <PhoneLink phone={v} className="text-primary" /> : '—') },
    { key: 'dealOwner', label: 'Original Owner', filter: true, mobile: true },
    { key: 'stage', label: 'Stage', filter: true, mobile: true, format: (v) => <Badge text={v} tone={stageTone(v)} /> },
    { key: 'workStatus', label: 'Work Status', filter: true, format: (v) => <Badge text={v} tone={WORK_TONES[String(v).toLowerCase()]} /> },
    { key: 'storeAssigned', label: 'Store', filter: true, hidden: true },
    { key: 'storeExecutive', label: 'JC', filter: true, hidden: true },
    { key: 'createdBy', label: 'Created By', filter: true, hidden: true },
    { key: 'source', label: 'Source', filter: true, hidden: true },
    { key: 'intentStage', label: 'Intent', hidden: true },
    { key: 'amount', label: 'Amount', align: 'right', format: (v) => (v > 0 ? formatAmountOrDash(v) : '—') },
    { key: 'createdTime', label: 'Created', format: (v) => (v ? formatDateTime(v) : '—') },
  ], []);

  const print = () => printZohoTable({
    title: 'Zoho deals',
    subtitle: `${rangeLabel} (${fromDate || 'any'} to ${toDate || 'any'})`,
    columns: [
      { label: 'Customer', value: (d) => d.name },
      { label: 'Mobile', value: (d) => (d.mobile ? formatMobileWithCountryCode(d.mobile) : '') },
      { label: 'Original Owner', value: (d) => d.dealOwner },
      { label: 'Stage', value: (d) => d.stage },
      { label: 'Work Status', value: (d) => d.workStatus },
      { label: 'Amount', value: (d) => (d.amount > 0 ? formatAmountOrDash(d.amount) : '') },
      { label: 'Created', value: (d) => (d.createdTime ? formatDateTime(d.createdTime) : '') },
    ],
    rows: view.rows,
  });

  const toolbar = (
    <>
      <Select value={range} onValueChange={chooseRange}>
        <SelectTrigger className="h-10 w-full md:h-9 md:w-44" aria-label="Deal created"><SelectValue /></SelectTrigger>
        <SelectContent>
          {Object.entries(RANGES).map(([key, [label]]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
          <SelectItem value="custom">Custom range</SelectItem>
        </SelectContent>
      </Select>
      {range === 'custom' && (
        <div className="grid grid-cols-2 gap-2 md:flex md:items-center">
          <Input type="date" value={fromDate} max={toDate || istDate(0)} onChange={(e) => setFromDate(e.target.value)} className="h-10 md:h-9 md:w-36" aria-label="From date" />
          <Input type="date" value={toDate} min={fromDate || undefined} max={istDate(0)} onChange={(e) => setToDate(e.target.value)} className="h-10 md:h-9 md:w-36" aria-label="To date" />
        </div>
      )}
    </>
  );

  const actions = (
    <>
      <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => query.refetch()} disabled={query.isFetching}>
        <RefreshCw size={14} className={query.isFetching ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
      </Button>
      <Button type="button" size="sm" className="gap-1.5" onClick={print} disabled={!view.rows.length}>
        <Printer size={14} aria-hidden="true" /> Print
      </Button>
    </>
  );

  if (noAccess) {
    return (
      <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
        Deals can&apos;t be shown yet: the Zoho connection doesn&apos;t have permission to read Deals. Ask the admin team to re-issue the Zoho token with Deals access.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {!query.isLoading && query.data && (
        <p className="text-sm text-muted-foreground">
          <strong className="font-medium text-foreground">{rows.length}</strong> deal{rows.length === 1 ? '' : 's'} created {range === 'custom' ? `${fromDate || 'any'} to ${toDate || 'any'}` : rangeLabel.replace(' (T-1)', '').toLowerCase()}
        </p>
      )}
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={query.isLoading}
        isError={query.isError}
        onRetry={query.refetch}
        toolbar={toolbar}
        actions={actions}
        onViewChange={onViewChange}
        onRowClick={setSelected}
        emptyMessage={query.data?.scope?.mapped === false ? "This store isn't linked to a Zoho CRM owner yet — ask the admin team to link it." : `No deals created ${range === 'custom' ? 'in this range' : rangeLabel.replace(' (T-1)', '').toLowerCase()}.`}
      />
      {capped && (
        <p className="text-xs text-muted-foreground">Zoho returns at most 2,000 deals per search: showing the first 2,000. Pick a shorter date range to see the rest.</p>
      )}
      <DealDetailSheet deal={selected} isOpen={!!selected} onClose={() => setSelected(null)} />
    </div>
  );
}
