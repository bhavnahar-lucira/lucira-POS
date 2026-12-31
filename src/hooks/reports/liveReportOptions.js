import { todayDateString } from '@/lib/dateUtils';
import APP_CONFIG from '@/constants/appConfig';

export const LIVE_REPORT_REFRESH_MS = 10 * 60 * 1000;

/** Ranges that include today keep refreshing while open, so new bills and orders show up; past ranges can't change.
 *  A report can refresh more often (refreshMs) and also when the window regains focus (refetchOnFocus). */
export function liveReportOptions(toDate, { refreshMs = LIVE_REPORT_REFRESH_MS, refetchOnFocus = false } = {}) {
  const isLive = !!toDate && toDate >= todayDateString();
  return isLive
    ? { staleTime: Math.min(60 * 1000, refreshMs), refetchInterval: refreshMs, refetchOnWindowFocus: refetchOnFocus }
    : { staleTime: APP_CONFIG.STALE_TIME.ANALYTICS, refetchOnWindowFocus: false };
}

/** First load of a range shows a loader; background refreshes keep the current numbers on screen. */
export const isFirstLoad = (query) => query.isFetching && query.data === undefined;
