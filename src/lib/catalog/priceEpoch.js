// SERVER-ONLY. Shares the catalog's pricing epoch (the canary re-price that tells browsers whether cached prices
// are still valid, see hooks/catalog/usePricingEpoch.js) between every open catalog tab, in memory, per process.
// When the shared value is older than EPOCH_TTL_MS, exactly one tab is asked to recompute it with the existing
// browser pricing code and post it back; every other tab gets the shared value, so OrnaVerse sees one check per
// store every 5 minutes however many tabs are open.
const EPOCH_TTL_MS = 5 * 60 * 1000;
const LEASE_MS = 60 * 1000;

const state = (globalThis.__catalogPriceEpoch ??= new Map());

const keyOf = (env, storeId, canaries) => `${env}|${storeId}|${canaries}`;

/**
 * @returns {{ epoch: string } | { compute: true, staleEpoch: string|null } | { wait: true, staleEpoch: string|null }}
 */
export function readPriceEpoch(env, storeId, canaries) {
  const key = keyOf(env, storeId, canaries);
  const now = Date.now();
  const entry = state.get(key) ?? { epoch: null, at: 0, leaseUntil: 0 };
  if (entry.epoch && now - entry.at < EPOCH_TTL_MS) return { epoch: entry.epoch };
  if (entry.leaseUntil < now) {
    state.set(key, { ...entry, leaseUntil: now + LEASE_MS });
    return { compute: true, staleEpoch: entry.epoch };
  }
  return { wait: true, staleEpoch: entry.epoch };
}

export function writePriceEpoch(env, storeId, canaries, epoch) {
  state.set(keyOf(env, storeId, canaries), { epoch, at: Date.now(), leaseUntil: 0 });
}

/** A metal rate changed: every store's shared epoch is out of date, so the next tab recomputes it at once. */
export function resetPriceEpochs(env) {
  for (const key of state.keys()) {
    if (key.startsWith(`${env}|`)) state.delete(key);
  }
}

export function releasePriceEpochLease(env, storeId, canaries) {
  const key = keyOf(env, storeId, canaries);
  const entry = state.get(key);
  if (entry) state.set(key, { ...entry, leaseUntil: 0 });
}
