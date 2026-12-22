import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { selectActiveStoreId } from '@/store/slices/storeSlice';

// Not in queryPersister's allow-list on purpose: an announcement the admin
// turned off must never reappear from a saved cache.
export const announcementsKey = (storeId) => ['announcements', storeId ?? 'none'];

const REFRESH_MS = 5 * 60 * 1000;
const MIN_REFRESH_MS = 15 * 1000;
const START_LAG_MS = 2 * 1000; // ask just after a scheduled start, not just before it

async function fetchAnnouncements() {
  const res = await fetch('/api/announcements', { cache: 'no-store' });
  if (!res.ok) throw new Error(`Announcements failed (${res.status})`);
  const data = await res.json();
  const serverTime = data?.serverTime ? Date.parse(data.serverTime) : NaN;
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    nextStartAt: data?.nextStartAt ?? null,
    // Server clock minus this till's clock: end times are judged on the server's clock, so a till whose clock is
    // wrong still hides an announcement on time.
    clockOffsetMs: Number.isFinite(serverTime) ? serverTime - Date.now() : 0,
  };
}

/**
 * Announcements from the admin for the store this operator is signed in to: { items, nextStartAt, clockOffsetMs }.
 * Re-checked every 5 minutes while the dashboard is visible, so an edit or "turn off" in the admin reaches open
 * dashboards without a reload (same load rule as store targets: no refresh on tab focus). Scheduled times are
 * exact: when one is due to start sooner than that, it refetches right then; one that ends is hidden at its end
 * time by the Announcements component. The store comes from the session server-side; activeStoreId is only in
 * the key so a store switch refetches.
 */
export function useAnnouncements() {
  const activeStoreId = useSelector(selectActiveStoreId);
  return useQuery({
    queryKey: announcementsKey(activeStoreId),
    queryFn: fetchAnnouncements,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data?.nextStartAt) return REFRESH_MS;
      const wait = Date.parse(data.nextStartAt) - (Date.now() + data.clockOffsetMs) + START_LAG_MS;
      return Math.min(REFRESH_MS, Math.max(MIN_REFRESH_MS, wait));
    },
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
