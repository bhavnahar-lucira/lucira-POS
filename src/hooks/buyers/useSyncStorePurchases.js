import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';

const POLL_MS = 5000;

async function startSync({ companyId }) {
  const res = await fetch(`/api/buyers/sync-store/${companyId}`, { method: 'POST' });
  if (!res.ok) throw new Error('Sync failed');
  return res.json();
}

async function fetchSyncStatus(companyId) {
  const res = await fetch(`/api/buyers/sync-store/${companyId}`);
  if (!res.ok) throw new Error('Sync status failed');
  return res.json();
}

/**
 * Starts the store's once-a-day server-side sync if it hasn't run today (it runs in the background, see
 * api/buyers/sync-store) and polls its status while it runs; onDone fires once it finishes so the page can
 * reload the list from the POS DB. lastCompleteAt is when the store's data was last fully synced.
 */
export function useSyncStorePurchases({ onDone } = {}) {
  const [watch, setWatch] = useState(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });

  const start = useMutation({ mutationFn: startSync });

  const status = useQuery({
    queryKey: ['buyerSyncStatus', watch?.companyId, watch?.id],
    queryFn: () => fetchSyncStatus(watch.companyId),
    enabled: watch != null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: (query) => (query.state.data?.running === false ? false : POLL_MS),
  });

  const finished = watch != null && (status.data?.running === false || status.isError);
  useEffect(() => {
    if (finished) onDoneRef.current?.();
  }, [finished]);

  const sync = async ({ companyId }) => {
    const result = await start.mutateAsync({ companyId });
    if (result.status === 'started' || result.status === 'running') {
      setWatch((prev) => ({ companyId, id: (prev?.id ?? 0) + 1 }));
    }
    return result;
  };

  return {
    sync,
    isSyncing: start.isPending || (watch != null && !finished),
    lastCompleteAt: status.data?.lastCompleteAt ?? start.data?.lastCompleteAt ?? null,
  };
}
