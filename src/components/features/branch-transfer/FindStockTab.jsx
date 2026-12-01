'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Search, Send, X } from 'lucide-react';

import { getRequestableStores, getStoreStock, createStockRequest } from '@/services/stockRequestService';
import { useLiveCatalogPrices } from '@/hooks/catalog/useLiveCatalogPrices';
import { getErrorMessage } from '@/hooks/branchTransfer/useBranchTransfer';
import { formatAmountOrDash } from '@/lib/priceUtils';
import { formatDatePadded } from '@/lib/dateUtils';
import EmptyState from '@/components/shared/EmptyState';
import ErrorState from '@/components/shared/ErrorState';
import InlineLoader from '@/components/shared/InlineLoader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { STOCK_CATEGORIES, AgeBadge, Thumb, Chip } from './stockRequestUi';

const PAGE = 60;
const ALL = '__all';
const AGE_FILTERS = [
  { key: ALL, label: 'Any age' },
  { key: '90', label: 'Over 90 days' },
  { key: '180', label: 'Over 180 days' },
];
const SORTS = [
  { key: 'oldest', label: 'Oldest in store first' },
  { key: 'newest', label: 'Newest first' },
  { key: 'weight', label: 'Heaviest first' },
  { key: 'store', label: 'By store' },
];
const MAX_PICK = 25;

function karatRank(k) {
  const kt = /^(\d+)\s*KT$/i.exec(k);
  return kt ? [0, Number(kt[1])] : /^\d+$/.test(k) ? [1, Number(k)] : [2, 0];
}

/** Live price per item at one holding store; renders nothing, reports up. */
function StorePricer({ storeId, items, onPrices }) {
  const { priceById, settledIds } = useLiveCatalogPrices(items, { storeIdOverride: storeId });
  useEffect(() => { onPrices(storeId, priceById, settledIds); }, [storeId, priceById, settledIds, onPrices]);
  return null;
}

function RequestDialog({ open, onOpenChange, picked, priceOf, onDone }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const groups = useMemo(() => {
    const m = new Map();
    for (const p of picked) {
      if (!m.has(p.company_id)) m.set(p.company_id, { company_id: p.company_id, code: p.company_code, items: [] });
      m.get(p.company_id).items.push(p);
    }
    return [...m.values()];
  }, [picked]);

  const submit = async () => {
    setSaving(true);
    const done = [];
    try {
      for (const g of groups) {
        const prices = Object.fromEntries(g.items.map((p) => [p.sku, priceOf(p)]).filter(([, v]) => v != null));
        const created = await createStockRequest({
          to_company_id: g.company_id, category: g.items[0].category, skus: g.items.map((p) => p.sku), reason, prices,
        });
        done.push(`${created.request_no} → ${g.code}`);
      }
      toast.success(`Sent ${done.join(', ')}. Each store accepts, then HO approves.`);
      setReason('');
      onDone();
    } catch (err) {
      toast.error(`${done.length ? `Sent ${done.join(', ')}; ` : ''}${getErrorMessage(err)}`);
      if (done.length) onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Request {picked.length} piece{picked.length === 1 ? '' : 's'}</DialogTitle>
          <DialogDescription>
            {groups.length > 1 ? `This raises ${groups.length} requests, one per store. ` : ''}
            Each store accepts its request first, then HO approves it. They then send the pieces to your store.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-56 flex-col gap-3 overflow-y-auto text-sm">
          {groups.map((g) => (
            <div key={g.company_id}>
              <p className="mb-1 text-xs font-semibold text-muted-foreground">
                From {g.code}{g.items[0].transfer_mode === 'ho' ? ' · franchise store — HO moves these pieces in OrnaVerse after approval' : ''}
              </p>
              <ul className="flex flex-col gap-1">
                {g.items.map((p) => (
                  <li key={p.sku} className="flex justify-between gap-2">
                    <span className="truncate">{p.item_name || p.item_code} · {p.sku}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatAmountOrDash(priceOf(p))}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="str-reason">Reason <span className="text-destructive">*</span></Label>
          <Textarea id="str-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Customer Priya wants this ring in size 12, visiting Saturday" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving || reason.trim().length < 3}>
            {saving ? 'Sending…' : groups.length > 1 ? `Send ${groups.length} requests` : 'Send request'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Every branch's sellable stock (with age and live price), filterable by branch, karat, age and search; pieces can be requested. */
export default function FindStockTab() {
  const queryClient = useQueryClient();
  const [storeFilter, setStoreFilter] = useState(ALL);
  const [category, setCategory] = useState(11);
  const [search, setSearch] = useState('');
  const [karat, setKarat] = useState(ALL);
  const [age, setAge] = useState(ALL);
  const [sort, setSort] = useState('oldest');
  const [shown, setShown] = useState(PAGE);
  const [picked, setPicked] = useState([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [prices, setPrices] = useState({});

  const stores = useQuery({ queryKey: ['branch-transfer', 'request-stores'], queryFn: getRequestableStores, staleTime: 10 * 60 * 1000 });
  const stock = useQuery({
    queryKey: ['branch-transfer', 'find-stock', 'all', category],
    queryFn: () => getStoreStock('all', category),
    staleTime: 2 * 60 * 1000,
  });
  const pieces = useMemo(() => stock.data?.pieces ?? [], [stock.data]);
  const failedStores = stock.data?.failed ?? [];

  const inStore = useMemo(() => (storeFilter === ALL ? pieces : pieces.filter((p) => String(p.company_id) === storeFilter)), [pieces, storeFilter]);
  const storeCounts = useMemo(() => {
    const m = new Map();
    for (const p of pieces) m.set(p.company_id, (m.get(p.company_id) ?? 0) + 1);
    return m;
  }, [pieces]);
  const karats = useMemo(() => {
    const counts = new Map();
    for (const p of inStore) if (p.karat_name && p.karat_name !== 'NA') counts.set(p.karat_name, (counts.get(p.karat_name) ?? 0) + 1);
    return [...counts.entries()]
      .sort(([a], [b]) => {
        const [ga, na] = karatRank(a);
        const [gb, nb] = karatRank(b);
        return ga - gb || na - nb || a.localeCompare(b);
      })
      .map(([name, count]) => ({ name, count }));
  }, [inStore]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const min = age === ALL ? -1 : Number(age);
    const list = inStore.filter((p) => (karat === ALL || p.karat_name === karat)
      && (p.age_days ?? 0) > min
      && (!q || [p.sku, p.item_code, p.item_name, p.certificate_no, p.company_code].some((v) => v && String(v).toLowerCase().includes(q))));
    const by = {
      oldest: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
      newest: (a, b) => (a.age_days ?? 1e9) - (b.age_days ?? 1e9),
      weight: (a, b) => (b.weight ?? 0) - (a.weight ?? 0),
      store: (a, b) => a.company_code.localeCompare(b.company_code) || (b.age_days ?? -1) - (a.age_days ?? -1),
    }[sort];
    return [...list].sort(by);
  }, [inStore, search, karat, age, sort]);
  const visible = rows.slice(0, shown);

  const visibleByStore = useMemo(() => {
    const m = new Map();
    for (const p of visible) {
      if (!m.has(p.company_id)) m.set(p.company_id, []);
      m.get(p.company_id).push(p);
    }
    return m;
  }, [visible]);
  const onPrices = useCallback((storeId, priceById, settledIds) => {
    setPrices((cur) => (cur[storeId]?.priceById === priceById && cur[storeId]?.settledIds === settledIds
      ? cur : { ...cur, [storeId]: { priceById, settledIds } }));
  }, []);
  const priceOf = (p) => prices[p.company_id]?.priceById.get(p.item_id) ?? null;
  const settled = (p) => !!prices[p.company_id]?.settledIds.has(p.item_id);

  const resetFor = (fn) => (v) => { fn(v); setShown(PAGE); };
  const toggle = (p) => setPicked((cur) => {
    if (cur.some((x) => x.sku === p.sku)) return cur.filter((x) => x.sku !== p.sku);
    if (cur.length >= MAX_PICK) {
      toast.error(`Request at most ${MAX_PICK} pieces at a time.`);
      return cur;
    }
    return [...cur, { ...p, category }];
  });
  const pickedStores = new Set(picked.map((p) => p.company_code));

  return (
    <div className="flex flex-col gap-3 pb-20">
      {[...visibleByStore.entries()].map(([storeId, items]) => (
        <StorePricer key={storeId} storeId={storeId} items={items} onPrices={onPrices} />
      ))}

      <p className="text-sm text-muted-foreground">
        Sellable stock (Finish Goods, not reserved for an order) at every branch you can transfer with. Tick pieces to request them for your store.
      </p>

      <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center">
        <div className="relative col-span-2 lg:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={search} onChange={(e) => resetFor(setSearch)(e.target.value)} placeholder="Search SKU, design, certificate or store"
            className="h-10 pl-9 lg:h-9" aria-label="Search stock" />
        </div>
        <Select value={storeFilter} onValueChange={(v) => { setStoreFilter(v); setKarat(ALL); setShown(PAGE); }}>
          <SelectTrigger className="h-10 w-full min-w-0 lg:h-9 lg:w-60" aria-label="Branch"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All branches{pieces.length ? ` (${pieces.length})` : ''}</SelectItem>
            {(stores.data ?? []).map((s) => (
              <SelectItem key={s.company_id} value={String(s.company_id)}>
                {s.company_code} · {s.name}{s.transfer_mode === 'ho' ? ' · franchise' : ''}{stock.data ? ` (${storeCounts.get(s.company_id) ?? 0})` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={String(category)} onValueChange={(v) => { setCategory(Number(v)); setPicked([]); setShown(PAGE); setKarat(ALL); }}>
          <SelectTrigger className="h-10 w-full min-w-0 lg:h-9 lg:w-36" aria-label="Category"><SelectValue /></SelectTrigger>
          <SelectContent>{STOCK_CATEGORIES.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.label}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={karat} onValueChange={resetFor(setKarat)} disabled={!karats.length}>
          <SelectTrigger className="h-10 w-full min-w-0 lg:h-9 lg:w-40" aria-label="Karat"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All karats</SelectItem>
            {karats.map((k) => <SelectItem key={k.name} value={k.name}>{k.name} ({k.count})</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={age} onValueChange={resetFor(setAge)}>
          <SelectTrigger className="h-10 w-full min-w-0 lg:h-9 lg:w-36" aria-label="Age in store"><SelectValue /></SelectTrigger>
          <SelectContent>{AGE_FILTERS.map((a) => <SelectItem key={a.key} value={a.key}>{a.label}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={sort} onValueChange={setSort}>
          <SelectTrigger className="col-span-2 h-10 w-full min-w-0 sm:col-span-1 lg:h-9 lg:w-48" aria-label="Sort"><SelectValue /></SelectTrigger>
          <SelectContent>{SORTS.map((s) => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {failedStores.length > 0 && (
        <p className="text-xs text-status-made-order">Couldn&apos;t load {failedStores.join(', ')} right now — refresh to try again.</p>
      )}

      {stock.isLoading ? (
        <InlineLoader className="py-8" label="Loading every branch's stock…" />
      ) : stock.isError ? (
        <ErrorState className="py-8" title={getErrorMessage(stock.error)} onRetry={stock.refetch} />
      ) : !rows.length ? (
        <EmptyState icon={Search} title="No pieces match" description={pieces.length ? 'Try clearing a filter.' : 'No branch has sellable stock in this category.'} />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {rows.length} piece{rows.length === 1 ? '' : 's'}{rows.length !== pieces.length ? ` of ${pieces.length}` : ''}
            {storeFilter === ALL ? ` across ${new Set(rows.map((r) => r.company_id)).size} branches` : ''}
          </p>
          <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border">
            {visible.map((p) => {
              const on = picked.some((x) => x.sku === p.sku);
              const price = priceOf(p);
              const locked = !!p.requested_in;
              return (
                <button key={`${p.company_id}:${p.sku}`} type="button" onClick={() => !locked && toggle(p)} aria-pressed={on} disabled={locked}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 text-left ${on ? 'bg-primary/5' : locked ? 'opacity-60' : 'hover:bg-muted/40'}`}>
                  <span className="flex min-w-0 items-center gap-3">
                    <Thumb src={p.image} alt={p.item_name ?? ''} />
                    <span className="min-w-0">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Chip tone={p.transfer_mode === 'ho' ? 'amber' : 'blue'}>{p.company_code}{p.transfer_mode === 'ho' ? ' · franchise' : ''}</Chip>
                        <span className="truncate text-sm font-medium text-foreground">{p.item_name || p.item_code}</span>
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {p.sku} · {p.karat_name && p.karat_name !== 'NA' ? `${p.karat_name} · ` : ''}{Number(p.weight ?? 0).toFixed(3)} g{p.diamond_weight ? ` · ${Number(p.diamond_weight).toFixed(2)} ct` : ''}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {locked ? `Already requested in ${p.requested_in}` : p.since ? `In store since ${formatDatePadded(p.since)}${p.since_doc ? ` · ${p.since_doc}` : ''}` : p.item_code}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-semibold tabular-nums text-foreground">
                      {price != null ? formatAmountOrDash(price) : settled(p) ? '—' : <span className="text-xs font-normal text-muted-foreground">Pricing…</span>}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <AgeBadge days={p.age_days} />
                      {on && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {rows.length > shown && (
            <Button variant="outline" onClick={() => setShown((n) => n + PAGE)} className="self-center">
              Show more ({rows.length - shown} left)
            </Button>
          )}
        </>
      )}

      {picked.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 py-3 backdrop-blur md:left-auto md:right-6 md:bottom-6 md:rounded-xl md:border md:shadow-lg">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm"><span className="font-semibold">{picked.length}</span> selected · {[...pickedStores].join(', ')}</p>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPicked([])}><X className="h-3.5 w-3.5" /> Clear</Button>
              <Button size="sm" onClick={() => setDialogOpen(true)}><Send className="h-3.5 w-3.5" /> Request transfer</Button>
            </div>
          </div>
        </div>
      )}

      <RequestDialog open={dialogOpen} onOpenChange={setDialogOpen} picked={picked} priceOf={priceOf}
        onDone={() => {
          setDialogOpen(false);
          setPicked([]);
          queryClient.invalidateQueries({ queryKey: ['branch-transfer'] });
        }} />
    </div>
  );
}
