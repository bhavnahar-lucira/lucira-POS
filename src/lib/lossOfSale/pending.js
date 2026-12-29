// The loss of sale form a visit still owes. When staff answer "No" to "Did the sale happen?", the visit ends
// (the customer is removed from the cart) and the details needed for the form are kept here, so the form can
// still be filled in for that customer and cannot be skipped: while it is pending for the active store, every
// POS page sends staff back to /loss-of-sale/new (VocEndVisitProvider). Kept in localStorage, so a reload or a
// new tab does not lose it; cleared when the form is saved.
//
// { storeId, customer: { party_id, name, mobile }, jc: { id, name }, eventId, clientId, at }

const KEY = 'lucira.lossOfSale.pending';
const CHANGED = 'lucira:loss-of-sale-pending';
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

let cachedRaw;
let cachedValue = null;

/** The pending form, or null. Same object for the same stored value (safe for useSyncExternalStore). */
export function readPending() {
  if (typeof window === 'undefined') return null;
  let raw = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (raw === cachedRaw) return cachedValue;
  cachedRaw = raw;
  try {
    const value = raw ? JSON.parse(raw) : null;
    cachedValue = value?.customer?.party_id && Date.now() - (value.at ?? 0) < MAX_AGE_MS ? value : null;
  } catch {
    cachedValue = null;
  }
  return cachedValue;
}

const notify = () => window.dispatchEvent(new Event(CHANGED));

export function savePending(value) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...value, at: Date.now() }));
  } catch {
    // storage full or blocked — the form still opens now, it just won't survive a reload
  }
  notify();
}

export function clearPending() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
  notify();
}

export function subscribePending(callback) {
  const onStorage = (e) => { if (e.key === KEY) callback(); };
  window.addEventListener(CHANGED, callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGED, callback);
    window.removeEventListener('storage', onStorage);
  };
}

export const newClientId = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
