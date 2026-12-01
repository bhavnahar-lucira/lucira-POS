import { fetchStoreScopedDocuments } from '@/services/crossStoreDocuments';

// No reply, or a server-side failure: OrnaVerse may have saved the bill even though the POS saw an error.
// 503 (POS busy), 429 and 4xx never reached OrnaVerse or were rejected by it, so nothing was saved.
const MAYBE_SAVED_CODES = new Set([0, 500, 502, 504]);

export function mightHaveBeenSaved(error) {
  if (error?.stage !== 'create' || !error.attempt) return false;
  const code = Number(error.code ?? 0);
  return Number.isNaN(code) || MAYBE_SAVED_CODES.has(code);
}

/** The newest bill at this store for this customer and amount, or null. */
export async function findPlacedDocument({ kind, companyId, partyId, netAmount }) {
  const { entities } = await fetchStoreScopedDocuments({
    kind, companyId, take: 25, sort: ['transaction_id DESC'], fallbackTake: 10,
  });
  const hit = entities.find((e) => Number(e.party_id) === Number(partyId)
    && Math.abs(Number(e.net_amount) - Number(netAmount)) <= 1);
  return hit ? { transactionId: hit.transaction_id, documentNo: hit.document_no ?? null } : null;
}
