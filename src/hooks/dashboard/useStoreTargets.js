import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { selectActiveStoreId } from '@/store/slices/storeSlice';

// Not persisted (not in queryPersister's allow-list): a target head office changed must never come back
// from a saved cache.
export const storeTargetsKey = (storeId) => ['store-targets', storeId ?? 'none'];

const REFRESH_MS = 5 * 60 * 1000;

async function fetchStoreTargets() {
  const res = await fetch('/api/targets', { cache: 'no-store' });
  if (!res.ok) throw new Error(`Targets failed (${res.status})`);
  return res.json();
}

/**
 * This month's targets and progress for the store the operator is signed in to. Re-checked every 5 minutes
 * while the dashboard is visible (paused in a background tab); not on window focus. The server shares one
 * computation per store between all its terminals. On a failed refresh the last numbers stay on screen.
 */
export function useStoreTargets() {
  const activeStoreId = useSelector(selectActiveStoreId);
  return useQuery({
    queryKey: storeTargetsKey(activeStoreId),
    queryFn: fetchStoreTargets,
    enabled: activeStoreId != null,
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    staleTime: 4 * 60 * 1000,
    retry: false,
  });
}
