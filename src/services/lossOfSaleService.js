// Loss of sale — served by our own /api/loss-of-sale routes (POS DB). See lib/mongo/lossOfSale.js.

async function request(path, options) {
  const res = await fetch(path, { cache: 'no-store', ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed: HTTP ${res.status}`);
  return data;
}

/** @returns {Promise<{ enabled: boolean, formUrl: string|null }>} */
export function getLossOfSaleConfig() {
  return request('/api/loss-of-sale/config');
}

/**
 * @param {{ customer: { party_id, name, mobile }, jc: { id, name }, saleHappened: boolean, warned: boolean, formOpened: boolean }} payload
 * @returns {Promise<{ ok: true, posCheck: 'yes'|'no'|null, mismatch: boolean }>}
 */
export function recordLossOfSaleAnswer(payload) {
  return request('/api/loss-of-sale/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
