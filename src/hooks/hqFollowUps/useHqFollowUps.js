import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { selectActiveStoreId } from '@/store/slices/storeSlice';

// Head-office follow-up lists for this store (api/hq-follow-ups). Not persisted (not in queryPersister's
// allow-list): a list head office closed must not come back from a saved cache.
export const hqFollowUpsKey = (storeId) => ['hq-follow-ups', storeId ?? 'none'];

async function request(url, init) {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** Re-checked every 5 minutes while visible; not on tab focus. */
export function useHqFollowUps() {
  const storeId = useSelector(selectActiveStoreId);
  return useQuery({
    queryKey: hqFollowUpsKey(storeId),
    queryFn: () => request('/api/hq-follow-ups'),
    enabled: storeId != null,
    refetchInterval: 5 * 60 * 1000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    staleTime: 60 * 1000,
    retry: false,
  });
}

/**
 * Whether head office has sent this store any open list — for the sidebar, which shows "HQ Follow-ups" only then.
 * Never fetches by itself (enabled: false): it reads what the dashboard's follow-ups card already loaded, so the
 * sidebar adds no request on any page.
 */
export function useHasHqFollowUps() {
  const storeId = useSelector(selectActiveStoreId);
  const { data } = useQuery({
    queryKey: hqFollowUpsKey(storeId),
    queryFn: () => request('/api/hq-follow-ups'),
    enabled: false,
  });
  return (data?.lists?.length ?? 0) > 0;
}

/** This store line's recent FreJun calls to one follow-up customer — only while the log sheet is open. */
export function useHqFollowUpCalls(itemId) {
  return useQuery({
    queryKey: ['hq-follow-up-calls', itemId],
    queryFn: () => request(`/api/hq-follow-ups/${itemId}/calls`),
    enabled: !!itemId,
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useLogHqFollowUpCall() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, ...payload }) => request(`/api/hq-follow-ups/${itemId}/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hq-follow-ups'] });
      queryClient.invalidateQueries({ queryKey: ['hq-follow-up-calls'] });
    },
  });
}
