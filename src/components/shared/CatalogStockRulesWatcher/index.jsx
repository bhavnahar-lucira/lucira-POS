'use client';

// Keeps this device's saved catalogue in step with the admin's Catalogue Stock rules (which stock locations count as
// in stock; lib/catalog/stockLocationRules.js). The catalogue list and search copy are kept on the device for up
// to 24 hours, so when the rules change — switched on or off, a location or store ticked — they are dropped and
// fetched again. Checked every 2 minutes, so an admin change reaches every open POS within about 3 minutes.
// Renders nothing; a failed check changes nothing.

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { selectIsAuthenticated } from '@/store/slices/authSlice';

const CHECK_MS = 2 * 60 * 1000;
const SEEN_KEY = 'lucira-pos-catalog-stock-rules';
// Everything on the device that carries catalogue stock: the grid, the search copy and the stock checks.
const STOCK_QUERY_PREFIXES = ['products', 'all', 'stock-by-stores', 'stock-by-stores-item', 'stock-by-stores-batch'];

export default function CatalogStockRulesWatcher() {
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const queryClient = useQueryClient();
  const { data: version } = useQuery({
    queryKey: ['catalog-stock-rules'],
    queryFn: async () => {
      const res = await fetch('/api/catalog/stock-rules', { cache: 'no-store' });
      if (!res.ok) throw new Error(`stock rules ${res.status}`);
      return (await res.json()).version;
    },
    enabled: isAuthenticated,
    staleTime: CHECK_MS,
    refetchInterval: CHECK_MS,
    retry: 1,
  });

  useEffect(() => {
    if (typeof version !== 'string') return;
    let seen = null;
    try { seen = localStorage.getItem(SEEN_KEY); } catch { /* storage blocked: treat as first visit */ }
    if (seen === version) return;
    try { localStorage.setItem(SEEN_KEY, version); } catch { /* ignore */ }
    // First check on this device with the filter off: nothing saved can be filtered yet, so keep it.
    if (seen == null && version === 'off') return;
    queryClient.resetQueries({
      predicate: (query) => query.queryKey[0] === 'catalog' && STOCK_QUERY_PREFIXES.includes(query.queryKey[1]),
    });
  }, [version, queryClient]);

  return null;
}
