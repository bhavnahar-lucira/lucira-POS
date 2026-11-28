// SERVER-ONLY. Every background OrnaVerse call (Buyers store/customer syncs, Non-Buyers visit syncs) runs
// through this one server-wide limit, so all of them together hold at most BACKGROUND_CONCURRENCY OrnaVerse
// connections, leaving OrnaVerse's pool to billing, checkout and catalogue traffic.
import { createLimiter } from '@/lib/mapWithConcurrency';

const BACKGROUND_CONCURRENCY = 3;

const limit = (globalThis.__ornaverseBackgroundLimit ??= createLimiter(BACKGROUND_CONCURRENCY));

export function backgroundCall(task) {
  return limit(task);
}
