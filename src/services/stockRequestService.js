// Stock Transfer Requests — our own /api/branch-transfer routes (OrnaVerse has no request document).

async function request(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed: HTTP ${res.status}`);
  return data;
}

const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const getRequestableStores = async () => (await request('/api/branch-transfer/find-stock')).stores ?? [];

export const getStoreStock = (storeId, category) => request(`/api/branch-transfer/find-stock?store=${storeId}&category=${category}`);

export const listStockRequests = () => request('/api/branch-transfer/requests');

export const createStockRequest = async (payload) => (await request('/api/branch-transfer/requests', json('POST', payload))).request;

export const actOnStockRequest = async (id, payload) => (await request(`/api/branch-transfer/requests/${id}`, json('PATCH', payload))).request;
