'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { ArrowLeft, Download, Lock, SlidersHorizontal, X } from 'lucide-react';

import PillTabs from '@/components/shared/PillTabs';
import BottomSheet from '@/components/shared/BottomSheet';
import DataTable from '@/components/shared/DataTable';
import EmptyState from '@/components/shared/EmptyState';
import ErrorState from '@/components/shared/ErrorState';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import KPICard from '@/components/features/dashboard/KPICard';
import { selectActiveStoreId, selectActiveStoreName, selectAvailableStores } from '@/store/slices/storeSlice';
import { selectIsSuperAdmin } from '@/store/slices/authSlice';
import { todayDateString, formatDatePadded } from '@/lib/dateUtils';
import { formatAmount, formatAmountOrDash } from '@/lib/priceUtils';
import { downloadXlsx } from '@/lib/excelExport';

import { usePosDashboardReport } from '@/hooks/reports/usePosDashboardReport';
import { useSummaryBillCounts } from '@/hooks/reports/useSummaryBillCounts';
import { useSummaryByStore } from '@/hooks/reports/useSummaryByStore';
import { useAtvReport } from '@/hooks/reports/useAtvReport';
import { useStoreReport } from '@/hooks/reports/useStoreReport';
import { ReportNotes, LiveStatus } from '@/components/features/reports/ReportNotes';
import { STORE_REPORTS } from '@/components/features/reports/storeReports';
import { useCategoryWiseSalesReport } from '@/hooks/reports/useCategoryWiseSalesReport';
import { useSalesPersonWiseSalesReport } from '@/hooks/reports/useSalesPersonWiseSalesReport';
import { useSkuVelocityReport } from '@/hooks/reports/useSkuVelocityReport';
import { useOpenPosOrdersReport } from '@/hooks/reports/useOpenPosOrdersReport';
import { useStockReport } from '@/hooks/reports/useStockReport';
import { useWalkinVisitsReport } from '@/hooks/reports/useWalkinVisitsReport';
import { useRepeatCustomersReport } from '@/hooks/reports/useRepeatCustomersReport';
import PhoneLink from '@/components/shared/PhoneLink';
import JewelryConsultantDetailSheet from '@/components/features/reports/JewelryConsultantDetailSheet';
import { useAdhocReportsList } from '@/hooks/reports/useAdhocReportsList';
import { useAdhocReportRun } from '@/hooks/reports/useAdhocReportRun';

const ALL_HISTORY_FROM = '2020-01-01';

function firstOfMonthDateString() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}-01`;
}

const storeTab = (key) => ({ key, label: STORE_REPORTS[key].label });
const BASE_TABS = [
  { key: 'summary', label: 'Sales Summary' },
  { key: 'atv', label: 'ATV' },
  storeTab('netSales'),
  storeTab('collections'),
  storeTab('orderStatus'),
  storeTab('balanceDue'),
  storeTab('credits'),
  storeTab('schemeDues'),
  storeTab('repairs'),
  { key: 'category', label: 'Category Wise' },
  { key: 'salesperson', label: 'Jewelry Consultant Wise' },
  storeTab('discounts'),
  { key: 'velocity', label: 'SKU Velocity' },
  { key: 'openOrders', label: 'Open Orders' },
  { key: 'stock', label: 'Stock' },
  storeTab('stockAging'),
  storeTab('stockMovement'),
  { key: 'walkins', label: 'Walk-in Visits' },
  { key: 'repeat', label: 'Repeat Customers' },
];
const ADHOC_TAB = { key: 'adhoc', label: 'Ad-hoc Reports' };

// OrnaVerse's own DataType strings, confirmed live: 'int', 'number', 'string',
// 'date', 'enum' (paired with EnumTexts). Shared by the on-screen table and
// the export button's enum-decoding, so neither can drift from the other.
function getAdhocColumnConfig(info) {
  const isNumeric = info.DataType === 'int' || info.DataType === 'number';
  const isDate = info.DataType === 'date';
  const isEnum = info.DataType === 'enum' && !!info.EnumTexts;

  return {
    key: info.Name,
    label: info.Title,
    align: isNumeric ? 'right' : undefined,
    filter: isEnum,
    format: isEnum
      ? (v) => (v == null ? '—' : info.EnumTexts[String(v)] ?? v)
      : isDate
        ? (v) => (v ? formatDatePadded(v) : '—')
        : isNumeric
          ? (v) => (v == null ? '—' : Number(v).toLocaleString('en-IN'))
          : undefined,
  };
}

// Browse + run one of OrnaVerse's 111 user-built ad-hoc reports. Unlike the
// curated tabs, these aren't store/date-scoped — Run is called with an empty
// FilterOverrides, same as OrnaVerse's own default view.
function AdhocReportsTab({ reportsList, selectedReportId, selectedReport, onSelectReport, runReport, onViewChange, toolbar, actions }) {
  const [search, setSearch] = useState('');
  const columns = useMemo(() => runReport.columns.map(getAdhocColumnConfig), [runReport.columns]);

  if (!selectedReportId) {
    const trimmed = search.trim().toLowerCase();
    const filtered = trimmed
      ? reportsList.reports.filter((r) =>
        r.Name.toLowerCase().includes(trimmed) || r.Description?.toLowerCase().includes(trimmed))
      : reportsList.reports;

    if (reportsList.isPermissionError) {
      return (
        <ErrorState
          icon={Lock}
          title="You don't have permission to view ad-hoc reports."
          description="Ask an administrator to grant access to the Reporting module on OrnaVerse."
        />
      );
    }

    return (
      <div className="flex flex-col gap-3">
        <div className="hidden md:flex">{toolbar}</div>
        <Input
          type="text"
          placeholder="Search reports by name or description"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search ad-hoc reports"
        />

        {reportsList.isLoading ? (
          <div className="rounded-xl border border-border overflow-hidden">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="px-4 py-3 border-b border-border last:border-0">
                <Skeleton className="h-4 w-1/3 mb-2" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            ))}
          </div>
        ) : reportsList.isError ? (
          <ErrorState title="Failed to load ad-hoc reports." onRetry={reportsList.refetch} />
        ) : filtered.length === 0 ? (
          <EmptyState title="No matching reports." />
        ) : (
          <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
            {filtered.map((r) => (
              <button
                key={r.AdhocReportId}
                type="button"
                onClick={() => onSelectReport(r.AdhocReportId)}
                className="w-full text-left px-4 py-3 hover:bg-muted/50 transition-colors flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{r.Name}</p>
                  {r.Description && (
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{r.Description}</p>
                  )}
                </div>
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground shrink-0">
                  {r.ChartType}
                </span>
              </button>
            ))}
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          {reportsList.reports.length} report{reportsList.reports.length !== 1 ? 's' : ''} available
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onSelectReport(null)}
        className="self-end gap-1.5"
      >
        <ArrowLeft size={14} aria-hidden="true" />
        Back to reports
      </Button>

      <div>
        <p className="text-sm font-semibold text-foreground">{selectedReport?.Name}</p>
        {selectedReport?.Description && (
          <p className="text-xs text-muted-foreground mt-0.5">{selectedReport.Description}</p>
        )}
      </div>

      <DataTable
        key={selectedReportId}
        columns={columns}
        rows={runReport.rows}
        isLoading={runReport.isLoading}
        isError={runReport.isError}
        onRetry={runReport.refetch}
        onViewChange={onViewChange}
        actions={actions}
        emptyMessage="This report returned no rows."
      />
    </div>
  );
}

// Shared with ReportsPage's export button so the on-screen KPIs and the
// exported CSV can never drift out of sync.
// Labels match OrnaVerse's own POS Dashboard widget verbatim (confirmed live
// 2026-10-19) — total_order_amount/mto_orders/mto_sales are NOT what their
// names suggest; OrnaVerse itself displays them as New MTO/Closed MTO/RTS.
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function buildSummaryKpis(data, bills) {
  return [
    { label: 'Total Sales', value: data.total_sales_amount },
    { label: 'New MTO', value: data.total_order_amount, count: data.new_mto_count, unit: 'order' },
    { label: 'Closed MTO', value: data.mto_orders, count: bills?.mto_bill_count, unit: 'bill', billCount: true },
    { label: 'RTS', value: data.mto_sales, count: bills?.rts_bill_count, unit: 'bill', billCount: true },
    { label: 'RTS / MTO', value: data.rts_and_mto, count: bills?.total_bill_count, unit: 'bill', billCount: true },
    { label: 'Return/Exchange', value: data.returns },
    { label: 'Pending MTO', value: data.pending_mto },
    { label: 'Total URD', value: data.total_urd },
    { label: 'Schemes', value: data.scheme, orDash: true, count: data.scheme_count ?? undefined, note: schemeNote(data) },
  ];
}

// The card shows only the enrolment count; a store whose POS hasn't synced its schemes yet shows "—" in the
// Store-wise table instead.
function schemeNote(data) {
  return data.scheme_count != null ? plural(data.scheme_count, 'enrolment') : undefined;
}

const formatCountOrDash = (value) => (value == null ? '—' : String(value));

const SUMMARY_NOTES = [
  ['Source', 'Amounts come straight from OrnaVerse’s POS Dashboard for the selected stores and dates.'],
  ['RTS / MTO', 'All posted bills in the range, valued at taxable amount (after discount, before GST).'],
  ['Closed MTO', 'The part of those bills that fulfilled a customer or website order. Excl. GST.'],
  ['RTS', 'RTS / MTO minus Closed MTO — items sold from store stock. Excl. GST.'],
  ['New MTO', 'Customer orders booked in the range. OrnaVerse values these including GST.'],
  ['Total Sales', 'OrnaVerse’s own figure: RTS / MTO + New MTO − Return/Exchange, so it mixes amounts with and without GST.'],
  ['Bills', 'Every posted invoice counts as a bill, the same as OrnaVerse — including a ₹0 bill issued only for a free gift. A bill with both order and in-stock items counts under both MTO and RTS, so MTO + RTS bills can exceed Total Bills.'],
  ['Pending MTO', 'All open orders, not limited to the date range.'],
  ['Schemes', 'Booked value of new scheme enrolments in the range (instalment × tenure), cancelled ones excluded. Your logged-in store’s figure is live from OrnaVerse; other stores’ come from each store’s own POS, refreshed every 15 minutes while it’s in use. “—” means that store’s POS hasn’t synced its schemes yet.'],
  ['Scheme Count', 'Number of those same enrolments, so it always matches the Schemes amount. Your logged-in store’s count is read live from OrnaVerse’s enrolment list.'],
];

function billCountTrend(k, billsState) {
  if (k.count != null) return { type: 'neutral', text: plural(k.count, k.unit) };
  if (!k.billCount) return undefined;
  if (billsState.isLoading) return { type: 'neutral', text: 'Counting bills…' };
  if (billsState.isError) return { type: 'neutral', text: 'Bill count unavailable' };
  return undefined;
}

function TotalBillsCard({ bills, isLoading, isError }) {
  const value = bills ? String(bills.total_bill_count) : isLoading ? '…' : '—';
  const text = bills
    ? `MTO ${bills.mto_bill_count} · RTS ${bills.rts_bill_count}`
    : isLoading ? 'Counting bills…' : isError ? 'Bill count unavailable' : undefined;
  return <KPICard label="Total Bills" value={value} trend={text ? { type: 'neutral', text } : undefined} />;
}

const STORE_SUMMARY_COLUMNS = [
  { key: 'store_code', label: 'Store', mobile: true },
  { key: 'store_name', label: 'Store Name' },
  { key: 'total_bill_count', label: 'Bills', align: 'right', total: true, mobile: true },
  { key: 'mto_bill_count', label: 'MTO Bills', align: 'right', total: true },
  { key: 'rts_bill_count', label: 'RTS Bills', align: 'right', total: true },
  { key: 'total_sales_amount', label: 'Total Sales', align: 'right', format: formatAmountOrDash, total: true, mobile: true },
  { key: 'total_order_amount', label: 'New MTO', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'new_mto_count', label: 'New MTO Orders', align: 'right', total: true },
  { key: 'mto_orders', label: 'Closed MTO', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'mto_sales', label: 'RTS', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'rts_and_mto', label: 'RTS / MTO', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'returns', label: 'Return/Exchange', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'pending_mto', label: 'Pending MTO', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'total_urd', label: 'Total URD', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'scheme', label: 'Schemes', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'scheme_count', label: 'Scheme Count', align: 'right', format: formatCountOrDash, total: true },
];

function StoreSummaryTable({ rows, isLoading, isError, onRetry, tableKey }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-foreground">Store-wise</p>
      <DataTable
        key={tableKey}
        columns={STORE_SUMMARY_COLUMNS}
        rows={rows}
        isLoading={isLoading}
        isError={isError}
        onRetry={onRetry}
        emptyMessage="No store data for this range."
      />
      <p className="text-xs text-muted-foreground">
        Closed MTO and RTS per store can add up slightly differently from the cards above: an order booked at one store and billed at another counts as Closed MTO only when both stores are selected. Schemes for stores other than yours are refreshed from each store&rsquo;s own POS every 15 minutes while it&rsquo;s in use; &ldquo;—&rdquo; means not synced yet.
      </p>
    </div>
  );
}

function SalesSummaryTab({ data, isLoading, isError, onRetry, billsState, storeTable, liveStatus }) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
        {Array.from({ length: 10 }).map((_, i) => <KPICard key={i} isLoading />)}
      </div>
    );
  }

  if (isError) return <ErrorState title="Failed to load the sales summary." onRetry={onRetry} />;
  if (!data) return <EmptyState title="No summary for this range." />;

  const kpis = buildSummaryKpis(data, billsState.data);
  const collections = (data.total_collections ?? []).filter((c) => c.sales);

  return (
    <div className="flex flex-col gap-4">
      <LiveStatus {...liveStatus} />
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
        <TotalBillsCard bills={billsState.data} isLoading={billsState.isLoading} isError={billsState.isError} />
        {kpis.map((k) => (
          <KPICard
            key={k.label}
            label={k.label}
            value={k.orDash ? formatAmountOrDash(k.value) : formatAmount(k.value)}
            trend={k.note ? { type: 'neutral', text: k.note } : billCountTrend(k, billsState)}
          />
        ))}
      </div>

      {storeTable && <StoreSummaryTable {...storeTable} />}

      <ReportNotes notes={SUMMARY_NOTES} />

      <div className="rounded-xl border border-border p-4">
        <p className="text-sm font-semibold text-foreground mb-3">Payment Collections</p>
        {collections.length === 0 ? (
          <p className="text-sm text-muted-foreground">No collections in this range.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {collections.map((c) => (
              <div key={c.mode_type} className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{c.mode_type}</span>
                <span className="font-medium tabular-nums">{formatAmount(c.sales)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const ratio = (value, count) => (count > 0 ? Math.round(value / count) : null);
const sumOf = (rows, key) => rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);
const atvTotal = (valueKey, countKey) => (rows) => ratio(sumOf(rows, valueKey), sumOf(rows, countKey));

const ATV_COLUMNS = [
  { key: 'store_code', label: 'Store', mobile: true },
  { key: 'store_name', label: 'Store Name' },
  { key: 'total_bill_count', label: 'Bills', align: 'right', total: true },
  { key: 'overall_atv', label: 'Overall ATV', align: 'right', format: formatAmountOrDash, total: atvTotal('total_value', 'total_bill_count'), mobile: true },
  { key: 'rts_bill_count', label: 'RTS Bills', align: 'right', total: true },
  { key: 'rts_atv', label: 'RTS ATV', align: 'right', format: formatAmountOrDash, total: atvTotal('rts_value', 'rts_bill_count') },
  { key: 'mto_bill_count', label: 'MTO Bills', align: 'right', total: true },
  { key: 'mto_atv', label: 'MTO ATV', align: 'right', format: formatAmountOrDash, total: atvTotal('mto_value', 'mto_bill_count') },
  { key: 'new_order_count', label: 'New Orders', align: 'right', total: true },
  { key: 'order_atv', label: 'New Order ATV (incl. GST)', align: 'right', format: formatAmountOrDash, total: atvTotal('order_value', 'new_order_count') },
  { key: 'total_value', label: 'Sales Value (excl. GST)', align: 'right', format: formatAmountOrDash, total: true, hidden: true },
  { key: 'rts_value', label: 'RTS Value (excl. GST)', align: 'right', format: formatAmountOrDash, total: true, hidden: true },
  { key: 'mto_value', label: 'MTO Value (excl. GST)', align: 'right', format: formatAmountOrDash, total: true, hidden: true },
  { key: 'order_value', label: 'New Order Value (incl. GST)', align: 'right', format: formatAmountOrDash, total: true, hidden: true },
];

const withAtv = (row) => ({
  ...row,
  overall_atv: ratio(row.total_value, row.total_bill_count),
  rts_atv: ratio(row.rts_value, row.rts_bill_count),
  mto_atv: ratio(row.mto_value, row.mto_bill_count),
  order_atv: ratio(row.order_value, row.new_order_count),
});

const ATV_NOTES = [
  ['ATV', 'Average Transaction Value = value ÷ number of bills (or orders), rounded to the rupee.'],
  ['Bills', 'Every posted invoice dated in the range, the same count as OrnaVerse — including a ₹0 bill issued only for a free gift (counted as RTS). Draft and cancelled bills are not counted.'],
  ['Value', 'Bill value is the taxable amount — after discount, before GST — the same basis OrnaVerse uses for RTS, Closed MTO and RTS / MTO on its POS Dashboard (and on Sales Summary).'],
  ['MTO', 'A bill item is MTO when it fulfils a customer order (OrnaVerse’s Order Bifurcation report) or a website order (Stock Allocation). MTO ATV = MTO value ÷ bills with an MTO item. Matches Closed MTO on Sales Summary.'],
  ['RTS', 'Every other item sold from store stock. RTS ATV = RTS value ÷ bills with an RTS item. Matches RTS on Sales Summary.'],
  ['Mixed bills', 'A bill with both order and in-stock items counts once under MTO and once under RTS, each with its own share of the value — so MTO Bills + RTS Bills can be more than Bills. Overall ATV uses the true bill count.'],
  ['New Orders', 'Customer orders booked in the range. Order value includes GST, exactly as OrnaVerse’s New MTO figure on Sales Summary — so New Order ATV is not directly comparable with the bill ATVs.'],
  ['Total row', 'Recalculated as total value ÷ total bills for the stores shown, not an average of the store ATVs.'],
  ['Values', 'Use Columns to show the value behind each ATV. Store logins see only their own store; super admins can pick any store or all stores.'],
];

function ReportTableTab({ columns, rows, notes, banner, summary, emptyMessage, isLoading, isError, onRetry, onViewChange, toolbar, actions, tableKey, liveStatus }) {
  return (
    <div className="flex flex-col gap-3">
      <LiveStatus {...liveStatus} />
      {summary && !isError && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          {summary.map((k) => (isLoading
            ? <KPICard key={k.label} isLoading />
            : <KPICard key={k.label} label={k.label} value={k.isCount ? k.value.toLocaleString('en-IN') : formatAmount(k.value)} />))}
        </div>
      )}
      {banner && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {banner}
        </p>
      )}
      <DataTable
        key={tableKey}
        columns={columns}
        rows={rows}
        isLoading={isLoading}
        isError={isError}
        onRetry={onRetry}
        onViewChange={onViewChange}
        toolbar={toolbar}
        actions={actions}
        emptyMessage={emptyMessage}
      />
      <ReportNotes notes={notes} />
    </div>
  );
}

const CATEGORY_COLUMNS = [
  { key: 'type_name', label: 'Category', mobile: true },
  { key: 'total_pieces', label: 'Pieces', align: 'right', total: true },
  { key: 'total_weight', label: 'Weight (g)', align: 'right', total: true },
  { key: 'total_sub_total', label: 'Subtotal', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'total_tax_amount', label: 'Tax', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'total_Net_Amount', label: 'Net Amount', align: 'right', format: formatAmountOrDash, total: true, mobile: true },
];

const SALESPERSON_COLUMNS = [
  { key: 'employee_name', label: 'Jewelry Consultant', mobile: true },
  { key: 'employee_code', label: 'Code' },
  {
    key: 'attended_customers',
    label: 'Customers Attended',
    mobile: true,
    format: (val, row) => {
      if (!val || val === '—') return '—';
      const list = row?.attended_customers_list || val.split(', ');
      if (list.length <= 2) return val;
      return (
        <span className="inline-flex items-center gap-1.5" title={val}>
          <span className="truncate max-w-[200px]">{list.slice(0, 2).join(', ')}</span>
          <span className="text-[10px] font-semibold text-primary bg-primary/10 px-1.5 py-0.5 rounded-full shrink-0">
            +{list.length - 2} more
          </span>
        </span>
      );
    },
  },
  {
    key: 'sold_customers_names',
    label: 'Customers Sold To',
    format: (val) => {
      if (!val || val === '—') return '—';
      const list = val.split(', ');
      if (list.length <= 2) return val;
      return (
        <span className="inline-flex items-center gap-1.5" title={val}>
          <span className="truncate max-w-[200px]">{list.slice(0, 2).join(', ')}</span>
          <span className="text-[10px] font-semibold text-primary bg-primary/10 px-1.5 py-0.5 rounded-full shrink-0">
            +{list.length - 2} more
          </span>
        </span>
      );
    },
  },
  { key: 'top_categories', label: 'Categories Sold' },
  { key: 'walkin_count', label: 'Walk-ins Attended', align: 'right', total: true },
  { key: 'buyers_count', label: 'Customers Sold', align: 'right', total: true },
  { key: 'invoice_count', label: 'Invoices', align: 'right', total: true },
  { key: 'invoice_value', label: 'Invoice Value', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'mto_count', label: 'MTO Orders', align: 'right', total: true },
  { key: 'mto_value', label: 'MTO Value', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'pieces', label: 'Pieces', align: 'right', total: true },
  { key: 'weight', label: 'Weight (g)', align: 'right', total: true },
  { key: 'sub_total', label: 'Subtotal', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'net_amount', label: 'Net Amount', align: 'right', format: formatAmountOrDash, total: true, mobile: true },
];

const VELOCITY_COLUMNS = [
  { key: 'ItemCode', label: 'Item Code', mobile: true },
  { key: 'ItemGroup', label: 'Group', filter: true },
  { key: 'TotalQuantity', label: 'Qty Sold', align: 'right', mobile: true },
  { key: 'TotalValue', label: 'Value', align: 'right', format: formatAmountOrDash },
  { key: 'NormalizedVelocity', label: 'Velocity', align: 'right', format: (v) => (v == null ? '—' : v.toFixed(2)) },
  { key: 'VelocityRank', label: 'Rank', align: 'right' },
  { key: 'Recommendation', label: 'Recommendation', filter: true },
];

const OPEN_ORDERS_COLUMNS = [
  { key: 'document_no', label: 'Order No.', mobile: true },
  { key: 'document_date', label: 'Date', format: formatDatePadded },
  { key: 'party_name', label: 'Customer' },
  { key: 'net_amount', label: 'Net Amount', align: 'right', format: formatAmountOrDash },
  { key: 'receipt_amount', label: 'Received', align: 'right', format: formatAmountOrDash },
  { key: 'balance_amount', label: 'Balance', align: 'right', format: formatAmountOrDash, mobile: true },
];

const STORE_COLUMNS = [
  { key: 'store_code', label: 'Store Code' },
  { key: 'store_name', label: 'Store Name', filter: true },
];

const STOCK_COLUMNS = [
  { key: 'item_code', label: 'Item Code' },
  { key: 'item_name', label: 'Item Name' },
  { key: 'sku', label: 'SKU', mobile: true },
  { key: 'pieces', label: 'Pieces', align: 'right', total: true, mobile: true },
  { key: 'location_name', label: 'Location', filter: true },
  { key: 'item_group_name', label: 'Item Group', filter: true },
  { key: 'type_name', label: 'Type', filter: true },
  { key: 'sub_type_name', label: 'Sub Type', filter: true },
  { key: 'karat_name', label: 'Karat', filter: true },
  { key: 'metal_color_name', label: 'Metal Color', filter: true },
  { key: 'item_size_name', label: 'Size' },
  { key: 'huid', label: 'HUID' },
  { key: 'certificate_no', label: 'Certificate No.' },
  { key: 'hsn', label: 'HSN' },
  { key: 'supplier_style', label: 'Supplier Style' },
  { key: 'supplier_batch', label: 'Supplier Batch' },
  { key: 'weight', label: 'Gross Wt (g)', align: 'right', total: true, mobile: true },
  { key: 'net_weight', label: 'Net Wt (g)', align: 'right', total: true },
  { key: 'diamond_pieces', label: 'Dia Pcs', align: 'right', total: true },
  { key: 'diamond_weight', label: 'Dia Wt (ct)', align: 'right', total: true },
  { key: 'color_stone_pieces', label: 'CS Pcs', align: 'right', total: true },
  { key: 'color_stone_weight', label: 'CS Wt', align: 'right', total: true },
  { key: 'stone_pieces', label: 'Stone Pcs', align: 'right', total: true },
  { key: 'stone_weight', label: 'Stone Wt', align: 'right', total: true },
  { key: 'other_pieces', label: 'Other Pcs', align: 'right', total: true },
  { key: 'other_weight', label: 'Other Wt', align: 'right', total: true },
  { key: 'center_stone_shape_name', label: 'Center Stone Shape' },
  { key: 'center_stone_weight_name', label: 'Center Stone Wt' },
  { key: 'center_stone_color_name', label: 'Center Stone Color' },
  { key: 'center_stone_quality_name', label: 'Center Stone Quality' },
  { key: 'is_allocated', label: 'Allocated', format: (v) => (v ? 'Yes' : 'No'), filter: true },
];

// One row per walk-in visit; dates and times are India time.
const WALKIN_COLUMNS = [
  { key: 'visited_on', label: 'Date', format: formatDatePadded, mobile: true },
  { key: 'visited_time', label: 'Time' },
  { key: 'customer_name', label: 'Customer', mobile: true },
  { key: 'mobile', label: 'Mobile', format: (v) => (v ? <PhoneLink phone={v} /> : '—'), hidden: true },
  { key: 'email', label: 'Email' },
  { key: 'source', label: 'Visit type', filter: true },
  { key: 'purpose', label: 'Purpose', format: (v) => v ?? '—', filter: true },
  { key: 'jewelry_consultant', label: 'Jewelry Consultant', format: (v) => v ?? '—', filter: true },
  { key: 'visits_in_period', label: 'Visits in period', align: 'right', filter: true },
  { key: 'notes', label: 'Notes' },
];

const formatPct = (v) => `${(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`;

const FIRST_REPORT_YEAR = 2025;
const ALL_MONTHS = 'all';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  .map((label, i) => ({ value: String(i + 1).padStart(2, '0'), label }));

const formatMonth = (yyyyMm) => (yyyyMm
  ? new Date(`${yyyyMm}-01T00:00:00Z`).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
  : '—');

// One row per repeat purchase; the customer's first purchase rides along on each row.
const REPEAT_COLUMNS = [
  { key: 'purchased_on', label: 'Date', format: formatDatePadded, mobile: true },
  { key: 'month', label: 'Month', format: formatMonth },
  { key: 'year', label: 'Year' },
  { key: 'customer_name', label: 'Customer', mobile: true },
  { key: 'mobile', label: 'Mobile', format: (v) => (v ? <PhoneLink phone={v} /> : '—'), hidden: true },
  { key: 'repeat_count', label: 'Repeat Count', align: 'right' },
  { key: 'products', label: 'Products Purchased' },
  { key: 'value', label: 'Sale Value', align: 'right', format: formatAmountOrDash, total: true, mobile: true },
  { key: 'exchange_credit', label: 'Exchange Credit Used', align: 'right', format: formatAmountOrDash, total: true },
  { key: 'documents', label: 'Documents' },
  { key: 'first_purchase_on', label: 'First Purchase Date', format: formatDatePadded },
  { key: 'first_purchase_year', label: 'First Purchase Year', filter: true, filterAlways: true },
  { key: 'first_purchase_store', label: 'First Purchase Store' },
  { key: 'first_purchase_products', label: 'First Purchase Products' },
];

// Counts over exactly the rows given, so on-screen figures and the export always agree with the table.
function summarizeRepeatRows(rows) {
  return {
    customers: new Set(rows.map((r) => r.customer_id)).size,
    sales: Math.round(rows.reduce((s, r) => s + (Number(r.value) || 0), 0) * 100) / 100,
  };
}

function RepeatCustomersTab({ data, columns, rows, isLoading, isError, onRetry, onViewChange, tableKey, toolbar, actions }) {
  const [viewRows, setViewRows] = useState(null);
  const handleViewChange = useCallback((view) => {
    setViewRows(view.rows);
    onViewChange(view);
  }, [onViewChange]);

  // Both figures are counted from the table's current rows, so they always match the table and the export.
  const t = data?.total;
  const shown = viewRows ?? rows;
  const s = summarizeRepeatRows(shown);
  const isFiltered = shown.length !== rows.length;
  const context = (text) => ({ type: 'neutral', text: isFiltered ? 'For the filtered rows below' : text });

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-live="polite">
        {isError ? null : isLoading || !t ? (
          <>
            <KPICard isLoading />
            <KPICard isLoading />
          </>
        ) : (
          <>
            <KPICard
              accent
              label="Total Repeat Customer Count"
              value={s.customers.toLocaleString('en-IN')}
              trend={context(`${formatPct(t.repeat_customer_pct)} of ${t.purchasing_customers.toLocaleString('en-IN')} customers who bought`)}
            />
            <KPICard
              accent
              label="Total Repeat Sale"
              value={formatAmount(s.sales)}
              trend={context(`${formatPct(t.repeat_sales_pct)} of total sales ${formatAmount(t.sales)}`)}
            />
          </>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Repeat = bought at any Lucira store on an earlier day. An MTO order and its final invoice count as one purchase,
        same-day purchases at a store count as one, and return/exchange credit is excluded from sales. Amounts include GST.
      </p>

      <DataTable
        key={tableKey}
        columns={columns}
        rows={rows}
        isLoading={isLoading}
        isError={isError}
        onRetry={onRetry}
        onViewChange={handleViewChange}
        toolbar={toolbar}
        actions={actions}
        emptyMessage="No repeat customers in this range."
      />
    </div>
  );
}

const normalizeName = (name) => String(name ?? '').trim().toLowerCase();

// Rows identify their store differently per endpoint (company_id, company_code,
// or only the store's name). Rows outside the selected stores are dropped —
// SKU Velocity ignores company_ids upstream and returns every store.
function scopeRowsToStores(rows, stores, selectedIds) {
  const byId = new Map(stores.map((s) => [s.company_id, s]));
  const byCode = new Map(stores.map((s) => [s.company_code, s]));
  const byName = new Map(stores.map((s) => [normalizeName(s.mailing_name), s]));
  const selected = new Set(selectedIds);
  return rows.flatMap((row) => {
    const store = byId.get(row.company_id)
      ?? byCode.get(row.company_code)
      ?? byName.get(normalizeName(row.Company ?? row.mailing_name));
    if (!store || !selected.has(store.company_id)) return [];
    return [{ ...row, store_code: store.company_code, store_name: store.mailing_name }];
  });
}

export default function ReportsPage() {
  const companyId = useSelector(selectActiveStoreId);
  const companyName = useSelector(selectActiveStoreName);
  const availableStores = useSelector(selectAvailableStores);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);

  const [activeTab, setActiveTab] = useState('summary');
  // Super admin only: 'all' (default) or a company_id string. Store logins are always pinned to their active store.
  const [chosenStore, setStoreFilter] = useState(null);
  const storeFilter = isSuperAdmin ? chosenStore ?? 'all' : null;
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [selectedConsultant, setSelectedConsultant] = useState(null);
  const [fromDate, setFromDate] = useState(() => firstOfMonthDateString());
  const [toDate, setToDate] = useState(() => todayDateString());
  const hasCustomRange = fromDate !== firstOfMonthDateString() || toDate !== todayDateString();

  const handleResetRange = () => {
    setFromDate(firstOfMonthDateString());
    setToDate(todayDateString());
  };

  const handleToday = () => {
    setFromDate(todayDateString());
    setToDate(todayDateString());
  };

  const isAllStores = isSuperAdmin && storeFilter === 'all';
  const selectedCompanyIds = !companyId
    ? []
    : isAllStores
      ? availableStores.map((s) => s.company_id)
      : [isSuperAdmin && storeFilter ? Number(storeFilter) : companyId];
  const selectedStoreName = isAllStores
    ? `all ${availableStores.length} stores`
    : availableStores.find((s) => s.company_id === selectedCompanyIds[0])?.mailing_name ?? companyName;

  const range = { companyIds: selectedCompanyIds, fromDate, toDate };

  // Only the open tab's report is fetched — firing all of them at once adds needless load on OrnaVerse.
  const summaryReport = usePosDashboardReport({ ...range, enabled: activeTab === 'summary' });
  const summaryBills = useSummaryBillCounts({ ...range, enabled: activeTab === 'summary' });
  const summaryStores = useSummaryByStore({ ...range, enabled: activeTab === 'summary' });
  const atvReport = useAtvReport({ ...range, enabled: activeTab === 'atv' });
  const storeReportDef = STORE_REPORTS[activeTab] ?? null;
  const isCurrentPosition = storeReportDef?.dates === 'current';
  const storeRange = isCurrentPosition
    ? { companyIds: range.companyIds, fromDate: ALL_HISTORY_FROM, toDate: todayDateString() }
    : range;
  const storeReport = useStoreReport(storeReportDef ? activeTab : null, {
    ...storeRange, enabled: !!storeReportDef, refreshMs: storeReportDef?.liveRefreshMs, refetchOnFocus: !!storeReportDef?.liveRefreshMs,
  });
  const isLiveRange = isCurrentPosition || toDate >= todayDateString();
  const categoryReport = useCategoryWiseSalesReport({ ...range, enabled: activeTab === 'category' });
  const salesPersonReport = useSalesPersonWiseSalesReport({ ...range, enabled: activeTab === 'salesperson' });
  const velocityReport = useSkuVelocityReport({ ...range, enabled: activeTab === 'velocity' });
  const openOrdersReport = useOpenPosOrdersReport({ ...range, enabled: activeTab === 'openOrders' });
  const stockReport = useStockReport({ companyIds: selectedCompanyIds, toDate, enabled: activeTab === 'stock' });
  const walkinReport = useWalkinVisitsReport({ ...range, enabled: activeTab === 'walkins' });
  const repeatReport = useRepeatCustomersReport({ ...range, enabled: activeTab === 'repeat' });

  const companyKey = selectedCompanyIds.join(',');
  const tableKey = `${activeTab}-${companyKey}-${fromDate}-${toDate}`;

  const [selectedAdhocReportId, setSelectedAdhocReportId] = useState(null);
  const adhocReportsList = useAdhocReportsList();
  const adhocReportRun = useAdhocReportRun(selectedAdhocReportId);
  const selectedAdhocReport = adhocReportsList.reports.find((r) => r.AdhocReportId === selectedAdhocReportId) ?? null;
  // Hide the tab rather than let a restricted user click into a dead end —
  // confirmed live 2026-10-16: OrnaVerse's own AdhocReport/List 400s with
  // Error.Code "AccessDenied" for an account with no Reporting:AdhocReports:
  // View permission, surfaced here via isPermissionError.
  // Admin-only reports (e.g. Net Sales) are not offered to store logins at all.
  const visibleBaseTabs = isSuperAdmin ? BASE_TABS : BASE_TABS.filter((t) => !STORE_REPORTS[t.key]?.adminOnly);
  const TABS = adhocReportsList.isPermissionError ? visibleBaseTabs : [...visibleBaseTabs, ADHOC_TAB];

  // Memoized so a parent re-render doesn't hand the table new arrays (which would reset its page).
  const storeReportRows = storeReport.rows;
  const storeReportView = useMemo(() => {
    if (!storeReportDef) return null;
    const scoped = scopeRowsToStores(storeReportRows, availableStores, companyKey ? companyKey.split(',').map(Number) : []);
    const view = storeReportDef.pivot
      ? storeReportDef.pivot(scoped)
      : { rows: scoped, columns: isAllStores && !storeReportDef.includesStore ? [...STORE_COLUMNS, ...storeReportDef.columns] : storeReportDef.columns };
    return { ...view, filenamePrefix: storeReportDef.filenamePrefix, notes: storeReportDef.notes, summary: storeReportDef.summary };
  }, [storeReportDef, storeReportRows, availableStores, companyKey, isAllStores]);

  const BASE_REPORTS = useMemo(() => {
    const ids = companyKey ? companyKey.split(',').map(Number) : [];
    const scope = (rows) => scopeRowsToStores(rows, availableStores, ids);
    const withStoreColumns = (columns) => (isAllStores ? [...STORE_COLUMNS, ...columns] : columns);
    const withFirstStore = (row) => {
      const store = availableStores.find((s) => s.company_id === row.first_purchase_company_id);
      return { ...row, first_purchase_store: store ? `${store.company_code} — ${store.mailing_name}` : 'Another Lucira store' };
    };
    return {
      atv: { columns: ATV_COLUMNS, rows: scope(atvReport.rows).map(withAtv), filenamePrefix: 'atv-store-wise' },
      category: { columns: withStoreColumns(CATEGORY_COLUMNS), rows: scope(categoryReport.rows), filenamePrefix: 'category-wise-sales' },
      salesperson: { columns: withStoreColumns(SALESPERSON_COLUMNS), rows: scope(salesPersonReport.rows), filenamePrefix: 'jewelry-consultant-wise-sales' },
      velocity: { columns: withStoreColumns(VELOCITY_COLUMNS), rows: scope(velocityReport.rows), filenamePrefix: 'sku-velocity' },
      openOrders: { columns: withStoreColumns(OPEN_ORDERS_COLUMNS), rows: scope(openOrdersReport.rows), filenamePrefix: 'open-pos-orders' },
      stock: { columns: [...STORE_COLUMNS, ...STOCK_COLUMNS], rows: scope(stockReport.rows), filenamePrefix: 'jewellery-stock' },
      walkins: { columns: withStoreColumns(WALKIN_COLUMNS), rows: scope(walkinReport.rows), filenamePrefix: 'walk-in-visits' },
      repeat: {
        columns: withStoreColumns(REPEAT_COLUMNS),
        rows: scope((repeatReport.data?.purchases ?? []).map(withFirstStore)),
        filenamePrefix: 'repeat-customers',
      },
    };
  }, [companyKey, availableStores, isAllStores, atvReport.rows, categoryReport.rows, salesPersonReport.rows, velocityReport.rows, openOrdersReport.rows, stockReport.rows, walkinReport.rows, repeatReport.data]);

  const TAB_REPORTS = storeReportView ? { ...BASE_REPORTS, [activeTab]: storeReportView } : BASE_REPORTS;

  const storeSummaryRows = useMemo(() => {
    const byStore = summaryBills.data?.byStore ?? {};
    const rows = summaryStores.rows.map((row) => ({ ...row, ...(byStore[row.company_id] ?? {}) }));
    return scopeRowsToStores(rows, availableStores, companyKey ? companyKey.split(',').map(Number) : []);
  }, [summaryStores.rows, summaryBills.data, availableStores, companyKey]);
  const showStoreSummary = selectedCompanyIds.length > 1;

  // The on-screen table's filtered + sorted rows and visible columns, so Export Excel matches what's shown.
  const exportViewRef = useRef(null);
  const handleViewChange = useCallback((view) => { exportViewRef.current = view; }, []);

  const canExport = activeTab === 'summary'
    ? !!summaryReport.data
    : activeTab === 'repeat'
      ? !!repeatReport.data
      : activeTab === 'adhoc'
        ? adhocReportRun.rows.length > 0
        : (TAB_REPORTS[activeTab]?.rows.length ?? 0) > 0;

  const handleExport = (storeWise = false) => {
    if (activeTab === 'summary') {
      if (!summaryReport.data) return;
      downloadXlsx(`sales-summary_${fromDate}_to_${toDate}.xlsx`, [
        {
          name: 'Summary',
          columns: [{ key: 'label', label: 'Metric' }, { key: 'value', label: 'Value' }, { key: 'count', label: 'Count' }],
          rows: [
            ...(summaryBills.data ? [
              { label: 'Total Bills', count: summaryBills.data.total_bill_count },
              { label: 'MTO Bills', count: summaryBills.data.mto_bill_count },
              { label: 'RTS Bills', count: summaryBills.data.rts_bill_count },
            ] : []),
            ...buildSummaryKpis(summaryReport.data, summaryBills.data),
          ],
        },
        ...(showStoreSummary && storeSummaryRows.length ? [{
          name: 'Store-wise',
          columns: STORE_SUMMARY_COLUMNS,
          rows: storeSummaryRows,
        }] : []),
        {
          name: 'Payment Collections',
          columns: [{ key: 'mode_type', label: 'Payment Mode' }, { key: 'sales', label: 'Amount' }],
          rows: (summaryReport.data.total_collections ?? []).filter((c) => c.sales),
        },
      ]);
      return;
    }
    if (activeTab === 'atv') {
      const view = exportViewRef.current;
      if (!view?.rows.length) return;
      downloadXlsx(`atv-store-wise_${fromDate}_to_${toDate}.xlsx`, [
        { name: 'ATV', columns: ATV_COLUMNS, rows: view.rows },
        {
          name: 'How it is calculated',
          columns: [{ key: 'term', label: 'Term' }, { key: 'text', label: 'Meaning' }],
          rows: ATV_NOTES.map(([term, text]) => ({ term, text })),
        },
      ]);
      return;
    }
    if (activeTab === 'repeat') {
      if (!repeatReport.data) return;
      const view = exportViewRef.current ?? TAB_REPORTS.repeat;
      // The summary is counted from the exported rows themselves, so it always matches the sheet.
      const byStore = new Map();
      for (const r of view.rows) {
        const store = r.store_name ?? selectedStoreName;
        byStore.set(store, [...(byStore.get(store) ?? []), r]);
      }
      const summaryRows = [...byStore].map(([store, storeRows]) => ({ store, ...summarizeRepeatRows(storeRows) }));
      if (byStore.size > 1) summaryRows.push({ store: 'Total', ...summarizeRepeatRows(view.rows) });
      downloadXlsx(`repeat-customers_${fromDate}_to_${toDate}.xlsx`, [
        { name: 'Repeat Purchases', columns: view.columns, rows: view.rows },
        {
          name: 'Summary',
          columns: [
            { key: 'store', label: 'Store' },
            { key: 'customers', label: 'Total Repeat Customer Count' },
            { key: 'sales', label: 'Total Repeat Sale' },
          ],
          rows: summaryRows,
        },
      ]);
      return;
    }
    if (activeTab === 'salesperson') {
      const view = exportViewRef.current ?? TAB_REPORTS.salesperson;
      if (!view?.rows.length) return;

      const customersSoldRows = [];
      const walkinsRows = [];
      const categoriesRows = [];

      for (const consultant of view.rows) {
        const consultantName = consultant.employee_name || '—';
        const consultantCode = consultant.employee_code || '—';
        const store = consultant.company_code || consultant.mailing_name || selectedStoreName || '—';

        for (const c of (consultant.customers_sold ?? [])) {
          customersSoldRows.push({
            employee_name: consultantName,
            employee_code: consultantCode,
            store,
            customer_name: c.customer_name || 'Customer',
            customer_mobile: c.customer_mobile || '—',
            document_type: c.document_type === 'order' ? 'MTO Order' : 'Invoice',
            document_no: c.document_no || '—',
            document_date: c.document_date ? formatDatePadded(c.document_date) : '—',
            total_amount: c.total_amount ?? 0,
            items_count: c.items_count ?? 1,
            categories: (c.categories ?? []).join(', ') || '—',
          });
        }

        for (const w of (consultant.walkin_customers ?? [])) {
          walkinsRows.push({
            employee_name: consultantName,
            employee_code: consultantCode,
            store: w.company_code || store,
            customer_name: w.customer_name || 'Walk-in Visitor',
            mobile: w.mobile || '—',
            visited_on: w.visited_on ? formatDatePadded(w.visited_on) : '—',
            visited_time: w.visited_time || '—',
            source: w.source || '—',
            notes: w.notes || '—',
          });
        }

        for (const cat of (consultant.categories_breakdown ?? [])) {
          categoriesRows.push({
            employee_name: consultantName,
            employee_code: consultantCode,
            store,
            category: cat.category,
            pieces: cat.pieces,
            total_value: cat.total_value,
          });
        }
      }

      downloadXlsx(`jewelry-consultant-wise-sales_${fromDate}_to_${toDate}.xlsx`, [
        {
          name: 'Consultant Summary',
          columns: view.columns,
          rows: view.rows,
        },
        {
          name: 'Customers Sold',
          columns: [
            { key: 'employee_name', label: 'Jewelry Consultant' },
            { key: 'employee_code', label: 'Consultant Code' },
            { key: 'store', label: 'Store' },
            { key: 'customer_name', label: 'Customer Name' },
            { key: 'customer_mobile', label: 'Customer Mobile' },
            { key: 'document_type', label: 'Document Type' },
            { key: 'document_no', label: 'Document No.' },
            { key: 'document_date', label: 'Date' },
            { key: 'total_amount', label: 'Sale Value' },
            { key: 'items_count', label: 'Items' },
            { key: 'categories', label: 'Categories' },
          ],
          rows: customersSoldRows,
        },
        {
          name: 'Walk-ins Attended',
          columns: [
            { key: 'employee_name', label: 'Jewelry Consultant' },
            { key: 'employee_code', label: 'Consultant Code' },
            { key: 'store', label: 'Store' },
            { key: 'customer_name', label: 'Customer Name' },
            { key: 'mobile', label: 'Mobile' },
            { key: 'visited_on', label: 'Visit Date' },
            { key: 'visited_time', label: 'Visit Time' },
            { key: 'source', label: 'Visit type' },
            { key: 'notes', label: 'Notes' },
          ],
          rows: walkinsRows,
        },
        {
          name: 'Category Sales',
          columns: [
            { key: 'employee_name', label: 'Jewelry Consultant' },
            { key: 'employee_code', label: 'Consultant Code' },
            { key: 'store', label: 'Store' },
            { key: 'category', label: 'Product Category' },
            { key: 'pieces', label: 'Pieces Sold' },
            { key: 'total_value', label: 'Total Value' },
          ],
          rows: categoriesRows,
        },
      ]);
      return;
    }
    if (activeTab === 'adhoc') {
      const view = exportViewRef.current;
      if (!selectedAdhocReport || !view?.rows.length) return;
      const infoByName = new Map(adhocReportRun.columns.map((info) => [info.Name, info]));
      const exportColumns = view.columns.map(({ key, label }) => ({ key, label }));
      const exportRows = view.rows.map((row) => Object.fromEntries(view.columns.map(({ key }) => {
        const info = infoByName.get(key);
        const raw = row[key];
        return [key, (info?.DataType === 'enum' && info.EnumTexts) ? (info.EnumTexts[String(raw)] ?? raw) : raw];
      })));
      const safeName = selectedAdhocReport.Name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      downloadXlsx(`${safeName}.xlsx`, [{ name: selectedAdhocReport.Name, columns: exportColumns, rows: exportRows }]);
      return;
    }
    const view = exportViewRef.current;
    if (!view?.rows.length) return;
    const { filenamePrefix, notes } = TAB_REPORTS[activeTab];
    // Some reports export every column (e.g. one per payment mode), not only the ones ticked on screen.
    const columns = storeReportDef?.exportAllColumns ? TAB_REPORTS[activeTab].columns : view.columns;
    const filename = activeTab === 'stock'
      ? `${filenamePrefix}_as_of_${toDate}.xlsx`
      : isCurrentPosition
        ? `${filenamePrefix}_as_of_${todayDateString()}.xlsx`
        : `${filenamePrefix}${storeWise ? '_store-wise' : ''}_${fromDate}_to_${toDate}.xlsx`;
    // Store-wise: one sheet per store (in the order shown), named by its code — sheet names must be unique, ≤ 31 chars.
    const reportSheets = storeWise
      ? [...view.rows.reduce((m, r) => m.set(r.store_code ?? 'Store', [...(m.get(r.store_code ?? 'Store') ?? []), r]), new Map())].map(([code, rows]) => ({
        name: `${code} ${rows[0]?.store_name ?? ''}`.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim(),
        columns,
        rows,
      }))
      : [{ name: 'Report', columns, rows: view.rows }];
    downloadXlsx(filename, [
      ...reportSheets,
      ...(notes ? [{
        name: 'How it is calculated',
        columns: [{ key: 'term', label: 'Term' }, { key: 'text', label: 'Meaning' }],
        rows: notes.map(([term, text]) => ({ term, text })),
      }] : []),
    ]);
  };

  const activeTabLabel = TABS.find((t) => t.key === activeTab)?.label ?? 'Report';
  const rangeSummary = activeTab === 'adhoc'
    ? 'All stores and dates'
    : isCurrentPosition
      ? 'Right now'
      : activeTab === 'stock'
        ? `As of ${formatDatePadded(toDate)}`
        : `${formatDatePadded(fromDate)} – ${formatDatePadded(toDate)}`;

  const dateInputs = activeTab === 'adhoc' ? (
    <p className="text-xs text-muted-foreground">
      Ad-hoc reports query live across all stores and dates — not scoped to a range.
    </p>
  ) : isCurrentPosition ? (
    <p className="text-xs text-muted-foreground">Shows the position right now — no date range needed.</p>
  ) : (
    <div className="flex items-center gap-2 w-full md:w-auto">
      {activeTab === 'stock' ? (
        <span className="text-muted-foreground text-sm shrink-0">Stock as of</span>
      ) : (
        <>
          <Input
            type="date"
            value={fromDate}
            max={todayDateString()}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
            className="h-11 flex-1 md:h-9 md:w-37.5 md:flex-none"
          />
          <span className="text-muted-foreground text-sm shrink-0">to</span>
        </>
      )}
      <Input
        type="date"
        value={toDate}
        max={todayDateString()}
        onChange={(e) => setToDate(e.target.value)}
        aria-label="To date"
        className="h-11 flex-1 md:h-9 md:w-37.5 md:flex-none"
      />
    </div>
  );

  // Year / Month quick picks just set From–To, so the fetched range is always what the inputs show.
  const today = todayDateString();
  const rangeFor = (year, month) => {
    const from = month === ALL_MONTHS ? `${year}-01-01` : `${year}-${month}-01`;
    const end = month === ALL_MONTHS
      ? `${year}-12-31`
      : `${year}-${month}-${String(new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate()).padStart(2, '0')}`;
    return [from, end < today ? end : today];
  };
  const pickedYear = fromDate.slice(0, 4) === toDate.slice(0, 4) ? fromDate.slice(0, 4) : '';
  const pickedMonth = !pickedYear ? ''
    : rangeFor(pickedYear, ALL_MONTHS).join() === `${fromDate},${toDate}` ? ALL_MONTHS
      : rangeFor(pickedYear, fromDate.slice(5, 7)).join() === `${fromDate},${toDate}` ? fromDate.slice(5, 7)
        : '';
  const applyPeriod = (year, month) => {
    const [from, to] = rangeFor(year, month);
    setFromDate(from);
    setToDate(to);
  };
  const periodPicker = activeTab === 'repeat' && (
    <div className="flex items-center gap-2 w-full md:w-auto">
      <Select value={pickedYear} onValueChange={(y) => applyPeriod(y, pickedMonth || ALL_MONTHS)}>
        <SelectTrigger className="h-11 flex-1 md:h-9 md:w-28 md:flex-none" aria-label="Year">
          <SelectValue placeholder="Year" />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: Number(today.slice(0, 4)) - FIRST_REPORT_YEAR + 1 }, (_, i) => String(Number(today.slice(0, 4)) - i))
            .map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select
        value={pickedMonth}
        onValueChange={(m) => applyPeriod(pickedYear || today.slice(0, 4), m)}
      >
        <SelectTrigger className="h-11 flex-1 md:h-9 md:w-36 md:flex-none" aria-label="Month">
          <SelectValue placeholder="Custom range" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_MONTHS}>Whole year</SelectItem>
          {MONTHS.filter((m) => `${pickedYear || today.slice(0, 4)}-${m.value}` <= today.slice(0, 7))
            .map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );

  const storeSelect = isSuperAdmin && activeTab !== 'adhoc' && (
    <Select value={storeFilter} onValueChange={setStoreFilter}>
      <SelectTrigger className="h-11 w-full md:h-9 md:w-56" aria-label="Store">
        <SelectValue placeholder="Select store" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All stores</SelectItem>
        {availableStores.map((store) => (
          <SelectItem key={store.company_id} value={String(store.company_id)}>
            {store.company_code} — {store.mailing_name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const rangeButtons = activeTab !== 'adhoc' && !isCurrentPosition && (
    <>
      <Button type="button" variant="outline" size="sm" onClick={handleToday} className="flex-1 md:flex-none">
        Today
      </Button>
      {hasCustomRange && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleResetRange}
          className="flex-1 gap-1.5 md:flex-none"
          aria-label="Reset date range"
        >
          <X size={14} aria-hidden="true" />
          Reset
        </Button>
      )}
    </>
  );

  // Store-wise export (one sheet per store) where the report offers it and more than one store is shown.
  const canExportStoreWise = !!storeReportDef?.storeWiseExport && selectedCompanyIds.length > 1;
  const exportButton = (className) => (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => handleExport(false)}
        disabled={!canExport}
        className={`gap-1.5 ${className}`}
      >
        <Download size={14} aria-hidden="true" />
        Export Excel
      </Button>
      {canExportStoreWise && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => handleExport(true)}
          disabled={!canExport}
          className={`gap-1.5 ${className}`}
        >
          <Download size={14} aria-hidden="true" />
          Export store-wise
        </Button>
      )}
    </>
  );

  // Desktop: each tab's own filters sit in its table's toolbar row (mobile keeps them in the bottom sheet).
  const tabFilters = (
    <div className="hidden md:contents">
      {dateInputs}
      {periodPicker}
      {storeSelect}
      {rangeButtons}
    </div>
  );
  const tabExport = <div className="hidden md:contents">{exportButton('')}</div>;
  const filterBar = { toolbar: tabFilters, actions: tabExport };

  return (
    <div className="flex flex-col gap-4 w-full p-4 pb-28 md:p-6 md:pb-6">
      <div className="sticky top-0 z-10 -mx-4 -mt-4 flex flex-col gap-2 border-b border-border bg-background px-4 pt-4 pb-3 md:-mx-6 md:-mt-6 md:px-6 md:pt-6">
        <p className="text-sm text-muted-foreground">
          {selectedStoreName ? `For ${selectedStoreName}` : 'For the active store'}
        </p>

        {companyId && (
          <>
            <div className="md:hidden flex flex-col gap-2">
              <p className="text-sm">
                <span className="font-semibold text-foreground">{activeTabLabel}</span>
                <span className="text-muted-foreground"> · {rangeSummary}</span>
              </p>
              {exportButton('h-10 w-full')}
            </div>

            <div className="hidden md:block">
              <PillTabs tabs={TABS} value={activeTab} onChange={setActiveTab} scrollable variant="chip" />
            </div>
          </>
        )}
      </div>

      {companyId && (
        <div className="md:hidden fixed inset-x-0 bottom-4 z-30 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={() => setIsMobileFilterOpen(true)}
            className="pointer-events-auto flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-background shadow-xl active:bg-primary/90"
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            {activeTabLabel} · Filters
          </button>
        </div>
      )}

      <BottomSheet
        isOpen={isMobileFilterOpen}
        onClose={() => setIsMobileFilterOpen(false)}
        title="Report & Filters"
        footerClassName="p-0"
        footer={
          <Button type="button" className="min-h-14 w-full rounded-none" onClick={() => setIsMobileFilterOpen(false)}>
            Show Report
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">Report</span>
            <div className="grid grid-cols-2 gap-2">
              {TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  aria-pressed={activeTab === tab.key}
                  className={`min-h-11 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${activeTab === tab.key
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/40 text-muted-foreground hover:bg-muted/70'
                    }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {activeTab === 'stock' ? 'Date' : 'Date range'}
            </span>
            {dateInputs}
            {periodPicker}
            {rangeButtons && <div className="flex gap-2">{rangeButtons}</div>}
          </div>

          {storeSelect && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground">Store</span>
              {storeSelect}
            </div>
          )}
        </div>
      </BottomSheet>

      {!companyId ? (
        <div className="rounded-xl border border-border p-6 text-center">
          <p className="text-sm text-muted-foreground">No store selected. Please switch to a store to view reports.</p>
        </div>
      ) : (
        <>
          {activeTab === 'summary' && (
            <>
              <div className="hidden md:flex flex-wrap items-center gap-2">
                {tabFilters}
                <div className="ml-auto flex">{tabExport}</div>
              </div>
              <SalesSummaryTab
                data={summaryReport.data}
                isLoading={summaryReport.isLoading}
                isError={summaryReport.isError}
                onRetry={summaryReport.refetch}
                billsState={summaryBills}
                liveStatus={{ updatedAt: summaryReport.updatedAt, isRefreshing: summaryReport.isRefreshing, isLive: isLiveRange }}
                storeTable={showStoreSummary ? {
                  rows: storeSummaryRows,
                  isLoading: summaryStores.isLoading,
                  isError: summaryStores.isError,
                  onRetry: summaryStores.refetch,
                  tableKey: `store-summary-${companyKey}-${fromDate}-${toDate}`,
                } : null}
              />
            </>
          )}

          {activeTab === 'atv' && (
            <ReportTableTab
              columns={ATV_COLUMNS}
              rows={TAB_REPORTS.atv.rows}
              notes={ATV_NOTES}
              emptyMessage="No bills or orders in this range."
              isLoading={atvReport.isLoading}
              isError={atvReport.isError}
              onRetry={atvReport.refetch}
              onViewChange={handleViewChange}
              {...filterBar}
              tableKey={tableKey}
              liveStatus={{ updatedAt: atvReport.updatedAt, isRefreshing: atvReport.isRefreshing, isLive: isLiveRange }}
            />
          )}

          {storeReportDef && (
            <ReportTableTab
              columns={TAB_REPORTS[activeTab].columns}
              rows={TAB_REPORTS[activeTab].rows}
              notes={storeReportDef.notes}
              summary={storeReportDef.summary ? storeReportDef.summary(TAB_REPORTS[activeTab].rows) : null}
              banner={storeReportDef.sessionStore && showStoreSummary
                ? `OrnaVerse gives ${storeReportDef.label} only for the store you are logged into (${companyName ?? 'active store'}), so only that store is shown. Switch store in the top bar to see another.`
                : storeReportDef.sessionStore && companyKey !== String(companyId)
                  ? `OrnaVerse gives ${storeReportDef.label} only for the store you are logged into. Switch to this store in the top bar to see it.`
                  : storeReport.notice}
              emptyMessage={storeReportDef.emptyMessage}
              isLoading={storeReport.isLoading}
              isError={storeReport.isError}
              onRetry={storeReport.refetch}
              onViewChange={handleViewChange}
              {...filterBar}
              tableKey={tableKey}
              liveStatus={{ updatedAt: storeReport.updatedAt, isRefreshing: storeReport.isRefreshing, isLive: isLiveRange, refreshMs: storeReportDef?.liveRefreshMs }}
            />
          )}

          {activeTab === 'category' && (
            <DataTable
              key={tableKey}
              columns={TAB_REPORTS.category.columns}
              rows={TAB_REPORTS.category.rows}
              isLoading={categoryReport.isLoading}
              isError={categoryReport.isError}
              onRetry={categoryReport.refetch}
              onViewChange={handleViewChange}
              {...filterBar}
              emptyMessage="No category sales in this range."
            />
          )}

          {activeTab === 'salesperson' && (
            <>
              {!salesPersonReport.countsAvailable && !salesPersonReport.isLoading && (
                <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  Invoice, MTO, category and customer counts couldn&apos;t be loaded from the POS database right now — those columns show 0. Sales values from OrnaVerse are unaffected. Try again shortly.
                </p>
              )}
              <DataTable
                key={tableKey}
                columns={TAB_REPORTS.salesperson.columns}
                rows={TAB_REPORTS.salesperson.rows}
                isLoading={salesPersonReport.isLoading}
                isError={salesPersonReport.isError}
                onRetry={salesPersonReport.refetch}
                onViewChange={handleViewChange}
                onRowClick={(row) => setSelectedConsultant(row)}
                {...filterBar}
                emptyMessage="No jewelry consultant sales in this range."
              />
              <JewelryConsultantDetailSheet
                consultant={selectedConsultant}
                isOpen={!!selectedConsultant}
                onClose={() => setSelectedConsultant(null)}
              />
            </>
          )}

          {activeTab === 'velocity' && (
            <DataTable
              key={tableKey}
              columns={TAB_REPORTS.velocity.columns}
              rows={TAB_REPORTS.velocity.rows}
              isLoading={velocityReport.isLoading}
              isError={velocityReport.isError}
              onRetry={velocityReport.refetch}
              onViewChange={handleViewChange}
              {...filterBar}
              emptyMessage="No SKU velocity data in this range."
            />
          )}

          {activeTab === 'openOrders' && (
            <DataTable
              key={tableKey}
              columns={TAB_REPORTS.openOrders.columns}
              rows={TAB_REPORTS.openOrders.rows}
              isLoading={openOrdersReport.isLoading}
              isError={openOrdersReport.isError}
              onRetry={openOrdersReport.refetch}
              onViewChange={handleViewChange}
              {...filterBar}
              emptyMessage="No open orders in this range."
            />
          )}

          {activeTab === 'stock' && (
            <DataTable
              key={tableKey}
              columns={TAB_REPORTS.stock.columns}
              rows={TAB_REPORTS.stock.rows}
              isLoading={stockReport.isLoading}
              isError={stockReport.isError}
              onRetry={stockReport.refetch}
              onViewChange={handleViewChange}
              {...filterBar}
              emptyMessage="No stock for this store on this date."
            />
          )}

          {activeTab === 'walkins' && (
            <DataTable
              key={tableKey}
              columns={TAB_REPORTS.walkins.columns}
              rows={TAB_REPORTS.walkins.rows}
              isLoading={walkinReport.isLoading}
              isError={walkinReport.isError}
              onRetry={walkinReport.refetch}
              onViewChange={handleViewChange}
              {...filterBar}
              emptyMessage="No walk-in visits in this range."
            />
          )}

          {activeTab === 'repeat' && (
            <RepeatCustomersTab
              data={repeatReport.data}
              rows={TAB_REPORTS.repeat.rows}
              columns={TAB_REPORTS.repeat.columns}
              isLoading={repeatReport.isLoading}
              isError={repeatReport.isError}
              onRetry={repeatReport.refetch}
              onViewChange={handleViewChange}
              {...filterBar}
              tableKey={tableKey}
            />
          )}

          {activeTab === 'adhoc' && (
            <AdhocReportsTab
              reportsList={adhocReportsList}
              selectedReportId={selectedAdhocReportId}
              selectedReport={selectedAdhocReport}
              onSelectReport={setSelectedAdhocReportId}
              runReport={adhocReportRun}
              onViewChange={handleViewChange}
              {...filterBar}
            />
          )}
        </>
      )}
    </div>
  );
}
