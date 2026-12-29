// Loss of sale — served by our own /api/loss-of-sale routes (POS DB). See lib/mongo/lossOfSale.js.

async function request(path, options) {
  const res = await fetch(path, { cache: 'no-store', ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed: HTTP ${res.status}`);
  return data;
}

const jsonBody = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** @returns {Promise<{ enabled: boolean }>} */
export function getLossOfSaleConfig() {
  return request('/api/loss-of-sale/config');
}

/** @returns {Promise<{ questions: object[], version: number }>} */
export function getLossOfSaleQuestions() {
  return request('/api/loss-of-sale/questions');
}

/**
 * @param {{ customer: { party_id, name, mobile }, jc: { id, name }, saleHappened: boolean, warned: boolean }} payload
 * @returns {Promise<{ ok: true, id: string, posCheck: 'yes'|'no'|null, mismatch: boolean }>}
 */
export function recordLossOfSaleAnswer(payload) {
  return request('/api/loss-of-sale/events', jsonBody('POST', payload));
}

/** Query string for the list/export filters: { from, to, storeId, jcId, answers: { [questionId]: value } }. */
export function lossOfSaleQuery({ answers = {}, ...filters } = {}, extra = {}) {
  const entries = [
    ...Object.entries({ ...filters, ...extra }),
    ...Object.entries(answers).map(([id, v]) => [`a.${id}`, v]),
  ].filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'all');
  return new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString();
}

export function listLossOfSaleRecords(filters, { skip = 0, limit = 50 } = {}) {
  return request(`/api/loss-of-sale/records?${lossOfSaleQuery(filters, { skip, limit })}`);
}

/** @returns {Promise<{ record: object, created: boolean }>} */
export function createLossOfSaleRecord(payload) {
  return request('/api/loss-of-sale/records', jsonBody('POST', payload));
}

export const lossOfSaleExportUrl = (filters) => `/api/loss-of-sale/records/export?${lossOfSaleQuery(filters)}`;
