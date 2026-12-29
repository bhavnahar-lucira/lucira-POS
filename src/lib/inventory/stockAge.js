// How long a stock piece has been in the store: whole days since the date of the OrnaVerse document that brought it
// in (StockJournal/List `document_date` — a purchase/receipt, or the branch transfer that moved it to this store).
const DAY_MS = 24 * 60 * 60 * 1000;

/** @returns {number|null} days in store, or null when OrnaVerse gave no usable date */
export function stockAgeDays(row) {
  const t = row?.document_date ? new Date(row.document_date).getTime() : NaN;
  return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / DAY_MS)) : null;
}

/** "1 day" / "45 days" */
export const formatDays = (days) => `${days} day${days === 1 ? '' : 's'}`;
