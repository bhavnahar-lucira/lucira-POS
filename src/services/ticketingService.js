// CAD request tickets — served by our own /api/ticketing routes (website DB + POS file store).
import { rangeQuery } from '@/lib/ticketing/dateRange';

async function request(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed: HTTP ${res.status}`);
  return data;
}

const withParty = (path, partyId) => (partyId ? `${path}?partyId=${partyId}` : path);

const withRange = (path, range) => {
  const qs = rangeQuery(range);
  return qs ? `${path}${path.includes('?') ? '&' : '?'}${qs}` : path;
};

export async function listTickets({ partyId, range } = {}) {
  return (await request(withRange(withParty('/api/ticketing', partyId), range))).tickets ?? [];
}

export async function getTicketOrderStates(range) {
  return (await request(withRange('/api/ticketing/summary', range))).orders ?? {};
}

export async function getTicket(ticketNumber, { partyId } = {}) {
  return (await request(withParty(`/api/ticketing/${encodeURIComponent(ticketNumber)}`, partyId))).ticket;
}

export async function createTicket(payload) {
  return (await request('/api/ticketing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })).ticket;
}

export async function runTicketAction(ticketNumber, payload, { partyId } = {}) {
  return (await request(withParty(`/api/ticketing/${encodeURIComponent(ticketNumber)}`, partyId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })).ticket;
}

export async function getTicketNotifications() {
  return request('/api/ticketing/notifications');
}

/** @returns {Promise<{ id: string, url: string, file_name: string, type: string }>} */
export async function uploadTicketFile(file) {
  const form = new FormData();
  form.append('file', file);
  return request('/api/ticketing/files', { method: 'POST', body: form });
}
