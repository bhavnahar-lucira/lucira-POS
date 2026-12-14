import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { selectActiveStoreId } from '@/store/slices/storeSlice';

// Not in queryPersister's allow-list on purpose: an announcement the admin
// turned off must never reappear from a saved cache.
export const announcementsKey = (storeId) => ['announcements', storeId ?? 'none'];

const REFRESH_MS = 5 * 60 * 1000;

async function fetchAnnouncements() {
  const res = await fetch('/api/announcements', { cache: 'no-store' });
  if (!res.ok) throw new Error(`Announcements failed (${res.status})`);
  const data = await res.json();
  return Array.isArray(data?.items) ? data.items : [];
}

/**
 * Announcements from the admin for the store this operator is signed in to.
 * Re-checked every 5 minutes while the dashboard is visible, so turning one
 * on/off in the admin reaches open dashboards without a reload (same load rule
 * as store targets: no refresh on tab focus). The store comes from the session
 * server-side; activeStoreId is only in the key so a store switch refetches.
 */
export function useAnnouncements() {
  const activeStoreId = useSelector(selectActiveStoreId);
  return useQuery({
    queryKey: announcementsKey(activeStoreId),
    queryFn: fetchAnnouncements,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: false,
    staleTime: 4 * 60 * 1000,
    retry: 1,
  });
}

/** action: 'shown' when the pop-up appears, 'acknowledged' when they press "Got it". */
export async function markAnnouncementSeen({ id, revision }, action = 'acknowledged') {
  const res = await fetch('/api/announcements/seen', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, revision, action }),
  });
  if (!res.ok) throw new Error(`Mark seen failed (${res.status})`);
}
