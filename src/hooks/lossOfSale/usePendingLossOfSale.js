import { useSyncExternalStore } from 'react';
import { readPending, subscribePending } from '@/lib/lossOfSale/pending';

/** The loss of sale form a visit still owes (see lib/lossOfSale/pending.js), or null. */
export function usePendingLossOfSale() {
  return useSyncExternalStore(subscribePending, readPending, () => null);
}
