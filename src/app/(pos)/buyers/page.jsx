'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSelector } from 'react-redux';
import { useQueryClient } from '@tanstack/react-query';
import { Search, X, Loader2, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import BottomSheet from '@/components/shared/BottomSheet';
import { StaggerList } from '@/components/shared/StaggerList';
import ErrorState from '@/components/shared/ErrorState';
import BuyerListItem from '@/components/features/buyers/BuyerListItem';
import BuyersFilterPanel from '@/components/features/buyers/BuyersFilterPanel';
import BuyersMobileFilterBar from '@/components/features/buyers/BuyersMobileFilterBar';
import BuyerSegmentFilters from '@/components/features/buyers/BuyerSegmentFilters';
import { applyBuyerFilters } from '@/lib/buyers/buyerFilters';
import { useBuyerPurchases } from '@/hooks/buyers/useBuyerPurchases';
import { useBuyersCoins } from '@/hooks/buyers/useBuyersCoins';
import { useSyncStorePurchases } from '@/hooks/buyers/useSyncStorePurchases';
import { groupPurchasesByBuyer } from '@/lib/buyers/groupPurchasesByBuyer';
import { selectActiveStoreId, selectAvailableStores } from '@/store/slices/storeSlice';
import { selectIsSuperAdmin } from '@/store/slices/authSlice';
import { todayDateString } from '@/lib/dateUtils';
import BuyerCallSheet from '@/components/features/buyers/BuyerCallSheet';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useBuyerCalls } from '@/hooks/buyers/useBuyerCalls';
import { isFollowUpDue, isRecentlyCalled } from '@/lib/buyers/buyerCallDisplay';
import { CALL_FILTER_OPTIONS } from '@/constants/buyerCalls';

import { indianMobileFromQuery } from '@/lib/phoneFormat';

const PAGE_SIZE = 25;
const ALL_DOCUMENT_TYPES = ['invoice', 'order'];
const ALL_SALES_PERSONS = 'all';

const salesPersonKey = (name) => String(name ?? '').trim().toLowerCase();

export default function BuyersPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const activeStoreId = useSelector(selectActiveStoreId);
  const availableStores = useSelector(selectAvailableStores);
  const [storeFilter, setStoreFilter] = useState(() => (activeStoreId ? String(activeStoreId) : 'all'));
  const [search, setSearch] = useState('');
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [documentTypes, setDocumentTypes] = useState(ALL_DOCUMENT_TYPES);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [salesPerson, setSalesPerson] = useState(ALL_SALES_PERSONS);
  const [recency, setRecency] = useState('all');
  const [frequency, setFrequency] = useState('all');
  const [sort, setSort] = useState('coins_desc');
  const [callFilter, setCallFilter] = useState('all');
  const [callSheetBuyer, setCallSheetBuyer] = useState(null);
  const [coinsRefreshKey, setCoinsRefreshKey] = useState(0);
  const [pagination, setPagination] = useState({ key: '', visibleCount: PAGE_SIZE });
  const prevActiveStoreIdRef = useRef(activeStoreId);
  useEffect(() => {
    if (activeStoreId !== prevActiveStoreIdRef.current) {
      prevActiveStoreIdRef.current = activeStoreId;
      setStoreFilter(activeStoreId ? String(activeStoreId) : 'all');
      setSalesPerson(ALL_SALES_PERSONS);
    }
  }, [activeStoreId]);

  const companyId = isSuperAdmin
    ? (storeFilter === 'all' ? undefined : Number(storeFilter))
    : activeStoreId;
  const { purchases, isLoading, isError, refetch } = useBuyerPurchases({ companyId });
  const { sync, isSyncing } = useSyncStorePurchases({ onDone: refetch });
  const { byCustomer: callsByCustomer, frejunError } = useBuyerCalls(companyId);
  const syncedStoresRef = useRef(new Set());
  useEffect(() => {
    if (companyId == null || syncedStoresRef.current.has(companyId)) return;
    syncedStoresRef.current.add(companyId);
    sync({ companyId }).catch((err) => console.warn('[buyers/sync-store]', err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const handleSync = () => {
    if (companyId == null || isSyncing) return;
    setCoinsRefreshKey((k) => k + 1);
    queryClient.invalidateQueries({ queryKey: ['buyers'] });
    queryClient.invalidateQueries({ queryKey: ['nector'] });
  };

  const allGroupedBuyers = useMemo(() => {
    return groupPurchasesByBuyer(purchases);
  }, [purchases]);

  const { coinsMap, isLoadingCoins, progress: coinsProgress } = useBuyersCoins({
    buyers: allGroupedBuyers,
    companyId,
    enabled: sort === 'coins_desc',
    refreshKey: coinsRefreshKey,
  });

  // Names of everyone who made a sale at this store, for the Sales person filter.
  const salesPersons = useMemo(() => {
    const byKey = new Map();
    for (const p of purchases) {
      const name = p.salesPersonName?.trim();
      if (name && (p.documentType === 'invoice' || p.documentType === 'order')) byKey.set(salesPersonKey(name), name);
    }
    return [...byKey.values()].sort((a, b) => a.localeCompare(b));
  }, [purchases]);

  const hasActiveFilters = documentTypes.length !== ALL_DOCUMENT_TYPES.length || !!fromDate || !!toDate
    || salesPerson !== ALL_SALES_PERSONS || recency !== 'all' || frequency !== 'all' || sort !== 'coins_desc'
    || callFilter !== 'all';
  const trimmedSearch = indianMobileFromQuery(search) ?? search.trim().toLowerCase();
  const searchedBuyers = useMemo(() => {
    // With a sales person chosen: only the customers they sold to, and only their sales to them
    // (that customer's returns/exchanges/buybacks still count as outcomes).
    const selectedKey = salesPerson === ALL_SALES_PERSONS ? null : salesPersonKey(salesPerson);
    const attendedCustomers = selectedKey
      ? new Set(purchases.filter((p) => salesPersonKey(p.salesPersonName) === selectedKey).map((p) => p.customerId))
      : null;
    const matching = purchases.filter((p) => {
      // The Invoice/Order toggle only ever covers those two types — a
      // return/exchange/buyback row is an OUTCOME against a past purchase,
      // not a purchase a staff member is filtering for, so it always passes
      // this check (it still respects the date-range filter below) and
      // keeps contributing to a buyer's outcome counts regardless of which
      // document types are currently toggled on.
      const isOutcomeType = p.documentType === 'return' || p.documentType === 'exchange' || p.documentType === 'buyback';
      if (!isOutcomeType && !documentTypes.includes(p.documentType)) return false;
      if (attendedCustomers) {
        if (!attendedCustomers.has(p.customerId)) return false;
        if (!isOutcomeType && salesPersonKey(p.salesPersonName) !== selectedKey) return false;
      }
      const day = p.documentDate ? String(p.documentDate).slice(0, 10) : null;
      if (fromDate && (!day || day < fromDate)) return false;
      if (toDate && (!day || day > toDate)) return false;
      return true;
    });
    const grouped = groupPurchasesByBuyer(matching);
    return trimmedSearch
      ? grouped.filter((b) =>
        b.customerName?.toLowerCase().includes(trimmedSearch)
        || b.customerMobile?.includes(trimmedSearch))
      : grouped;
  }, [purchases, documentTypes, fromDate, toDate, trimmedSearch, salesPerson]);
  const filteredBuyers = useMemo(() => {
    const segmented = applyBuyerFilters(searchedBuyers, { recency, frequency, sort, coinsMap: sort === 'coins_desc' ? coinsMap : null });
    if (companyId == null) return segmented;
    const rank = (b) => {
      const st = callsByCustomer[b._id];
      if (isFollowUpDue(st)) return 0;
      return isRecentlyCalled(st) ? 2 : 1;
    };
    const matching = callFilter === 'all' ? segmented : segmented.filter((b) => {
      const r = rank(b);
      if (callFilter === 'follow_up') return r === 0;
      if (callFilter === 'called') return isRecentlyCalled(callsByCustomer[b._id]);
      return r === 1;
    });
    return matching
      .map((b, i) => ({ b, i, r: rank(b) }))
      .sort((x, y) => x.r - y.r || x.i - y.i)
      .map((x) => x.b);
  }, [searchedBuyers, recency, frequency, sort, coinsMap, companyId, callsByCustomer, callFilter]);
  const filterKey = `${documentTypes.join(',')}|${fromDate}|${toDate}|${salesPerson}|${recency}|${frequency}|${sort}|${callFilter}|${trimmedSearch}|${purchases.length}`;
  if (pagination.key !== filterKey) {
    setPagination({ key: filterKey, visibleCount: PAGE_SIZE });
  }
  const visibleCount = pagination.key === filterKey ? pagination.visibleCount : PAGE_SIZE;

  const visibleBuyers = filteredBuyers.slice(0, visibleCount);
  const hasMore = visibleCount < filteredBuyers.length;

  const sentinelRef = useRef(null);
  useEffect(() => {
    if (!hasMore) return;
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) {
        setPagination((prev) => ({ ...prev, visibleCount: prev.visibleCount + PAGE_SIZE }));
      }
    }, { rootMargin: '400px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore]);

  const toggleDocumentType = (value) => {
    setDocumentTypes((prev) => (
      prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]
    ));
  };

  const clearFilters = () => {
    setDocumentTypes(ALL_DOCUMENT_TYPES);
    setFromDate('');
    setToDate('');
    setSalesPerson(ALL_SALES_PERSONS);
    setRecency('all');
    setFrequency('all');
    setSort('coins_desc');
    setCallFilter('all');
  };

  const segmentFilters = {
    recency, onRecencyChange: setRecency,
    frequency, onFrequencyChange: setFrequency,
    sort, onSortChange: setSort,
  };

  const handleStoreFilterChange = (value) => {
    setStoreFilter(value);
    setSalesPerson(ALL_SALES_PERSONS);
  };

  return (
    <div className="flex flex-col gap-4 w-full p-4 pb-28 md:p-6 md:pb-6">
      <div className="sticky top-0 z-10 -mx-4 -mt-4 flex flex-col gap-2 border-b border-border bg-background px-4 pt-4 pb-3 md:-mx-6 md:-mt-6 md:px-6 md:pt-6">
        <div className="flex items-center gap-2 md:gap-2">
          <div className="hidden md:flex md:flex-1 relative">
            <Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              inputMode="search"
              placeholder="Search by name or mobile number"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 w-full pl-9 pr-9"
              aria-label="Search buyers"
            />
            {search.length > 0 && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center h-7 w-7 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="hidden md:flex md:flex-1 items-center gap-2">
            <Input
              type="date"
              value={fromDate}
              max={todayDateString()}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="From date"
              className="h-11 flex-1"
            />
            <span className="text-muted-foreground text-sm shrink-0">to</span>
            <Input
              type="date"
              value={toDate}
              max={todayDateString()}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="To date"
              className="h-11 flex-1"
            />
            {(fromDate || toDate) && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => { setFromDate(''); setToDate(''); }}
                aria-label="Clear date filter"
                className="h-11 w-11 shrink-0"
              >
                <X size={14} aria-hidden="true" />
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-1 md:flex-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsFilterOpen(true)}
              className="hidden md:flex h-11 flex-1 gap-2"
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              Filters
              {hasActiveFilters && <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />}
            </Button>

            {companyId != null && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleSync}
                disabled={isSyncing}
                aria-label="Refresh"
                className="hidden md:flex h-11 w-11 shrink-0"
              >
                <RefreshCw size={16} className={isSyncing ? 'animate-spin' : ''} aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>

        {isSyncing && (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Loader2 size={12} className="animate-spin" aria-hidden="true" />
            Syncing this store&rsquo;s purchases…
          </p>
        )}
        {/* {!isSyncing && lastCompleteAt && (
          <p className="text-xs text-muted-foreground">
            Synced from OrnaVerse daily · last full sync {new Date(lastCompleteAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
          </p>
        )} */}
        {isSuperAdmin && companyId == null && (
          <p className="text-xs text-muted-foreground">
            Select a store to sync its purchases.
          </p>
        )}
        {!isLoading && !isError && (
          <p className="text-xs text-muted-foreground">
            {filteredBuyers.length} buyer{filteredBuyers.length !== 1 ? 's' : ''}{hasActiveFilters ? ' matching filters' : ''}
          </p>
        )}
        {frejunError && companyId != null && (
          <p className="text-xs text-destructive">{frejunError}. Calls logged in the POS still show.</p>
        )}
        {sort === 'coins_desc' && isLoadingCoins && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            <Loader2 size={13} className="animate-spin text-amber-600 shrink-0" aria-hidden="true" />
            <span>
              Loading live Lucira points for sorting ({coinsProgress.loaded} of {coinsProgress.total} buyers loaded)…
            </span>
          </div>
        )}
      </div>

      <StaggerList className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
        {isLoading ? (
          <div className="col-span-full flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Loading buyers…
          </div>
        ) : isError ? (
          <ErrorState
            className="col-span-full"
            title="Couldn't load buyers."
            onRetry={refetch}
          />
        ) : visibleBuyers.length === 0 ? (
          <p className="col-span-full text-sm text-muted-foreground text-center py-10">
            {trimmedSearch || hasActiveFilters ? 'No matching buyers found.' : 'No past purchases recorded yet.'}
          </p>
        ) : (
          visibleBuyers.map((buyer) => (
            <BuyerListItem
              key={buyer._id}
              buyer={buyer}
              onSelect={() => router.push(`/buyers/${buyer._id}`)}
              callStatus={callsByCustomer[buyer._id]}
              onLogCall={companyId != null ? () => setCallSheetBuyer(buyer) : undefined}
            />
          ))
        )}
      </StaggerList>

      {hasMore && (
        <div ref={sentinelRef} className="flex items-center justify-center py-4">
          <Loader2 size={16} className="animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      )}

      <BuyersMobileFilterBar
        hasActiveFilters={hasActiveFilters}
        onOpenFilters={() => setIsFilterOpen(true)}
        showSync={companyId != null}
        isSyncing={isSyncing}
        onSync={handleSync}
      />

      <BottomSheet
        isOpen={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        title="Filters"
        footerClassName="p-0"
        footer={
          <div className="flex items-stretch">
            <Button
              type="button"
              variant="outline"
              className="min-h-14 flex-1 rounded-none"
              onClick={clearFilters}
            >
              Clear All
            </Button>
            <Button type="button" className="min-h-14 flex-1 rounded-none" onClick={() => setIsFilterOpen(false)}>
              Apply Filters
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="md:hidden flex flex-col gap-3">
            <div className="relative w-full">
              <Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                inputMode="search"
                placeholder="Search by name or mobile number"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-11 pl-9 pr-9"
                aria-label="Search buyers"
              />
              {search.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center h-7 w-7 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={fromDate}
                max={todayDateString()}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="From date"
                className="h-11 flex-1"
              />
              <span className="text-muted-foreground text-sm shrink-0">to</span>
              <Input
                type="date"
                value={toDate}
                max={todayDateString()}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="To date"
                className="h-11 flex-1"
              />
              {(fromDate || toDate) && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => { setFromDate(''); setToDate(''); }}
                  aria-label="Clear date filter"
                  className="h-11 w-11 shrink-0"
                >
                  <X size={14} aria-hidden="true" />
                </Button>
              )}
            </div>

            <div className="border-t border-border" />
          </div>

          <BuyerSegmentFilters {...segmentFilters} />

          {companyId != null && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Calls</span>
              <Select value={callFilter} onValueChange={setCallFilter}>
                <SelectTrigger className="h-10 w-full" aria-label="Calls"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CALL_FILTER_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <BuyersFilterPanel
            documentTypes={documentTypes}
            onToggleDocumentType={toggleDocumentType}
            hasActiveFilters={documentTypes.length !== ALL_DOCUMENT_TYPES.length || salesPerson !== ALL_SALES_PERSONS}
            onClearFilters={() => { setDocumentTypes(ALL_DOCUMENT_TYPES); setSalesPerson(ALL_SALES_PERSONS); }}
            isSuperAdmin={isSuperAdmin}
            availableStores={availableStores}
            storeFilter={storeFilter}
            onStoreFilterChange={handleStoreFilterChange}
            salesPersons={salesPersons}
            salesPerson={salesPerson}
            onSalesPersonChange={setSalesPerson}
          />
        </div>
      </BottomSheet>

      <BuyerCallSheet
        isOpen={!!callSheetBuyer}
        onClose={() => setCallSheetBuyer(null)}
        companyId={companyId}
        customerId={callSheetBuyer?._id}
        customerName={callSheetBuyer?.customerName}
      />
    </div>
  );
}
