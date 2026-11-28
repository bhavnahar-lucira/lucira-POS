// SERVER-ONLY. Shared, in-memory (never persisted) cache in front of OrnaVerse LoyaltyCheckout/Preview for the
// list pages' balance lookups (api/loyalty/points-balance). Every viewer shares one answer per customer for
// POINTS_TTL_MS (the same freshness each browser already keeps), identical concurrent lookups share one call,
// and at most PREVIEW_CONCURRENCY Previews run at once server-wide (OrnaVerse LIVE 429s at ~6). A customer's
// entries are dropped whenever the proxy sees a document saved for them, so a coin redemption shows at once.
import { createLimiter } from '@/lib/mapWithConcurrency';

const POINTS_TTL_MS = 10 * 60 * 1000;
const PREVIEW_CONCURRENCY = 4;
const MAX_ENTRIES = 20_000;

const state = (globalThis.__luciraPointsCache ??= {
  entries: new Map(),
  inflight: new Map(),
  limit: createLimiter(PREVIEW_CONCURRENCY),
});

export function pointsCacheKey(env, body) {
  return `${env}|${body.party_id}|${body.company_id}|${body.mobile}|${JSON.stringify(body.lines ?? [])}`;
}

/**
 * The cached reply for key, or the result of fetcher() (run under the global limit, shared with identical
 * concurrent lookups). fetcher resolves to { status, payload }; only status 200 replies are cached.
 */
export async function getPointsCached(key, fetcher) {
  const hit = state.entries.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.reply;
  if (hit) state.entries.delete(key);

  const pending = state.inflight.get(key);
  if (pending) return pending;

  const run = state.limit(fetcher).then((reply) => {
    if (reply.status === 200) {
      if (state.entries.size >= MAX_ENTRIES) state.entries.delete(state.entries.keys().next().value);
      state.entries.set(key, { reply, expiresAt: Date.now() + POINTS_TTL_MS });
    }
    return reply;
  }).finally(() => state.inflight.delete(key));
  state.inflight.set(key, run);
  return run;
}

export function forgetPartyPoints(env, partyId) {
  const prefix = `${env}|${partyId}|`;
  for (const key of state.entries.keys()) {
    if (key.startsWith(prefix)) state.entries.delete(key);
  }
}
