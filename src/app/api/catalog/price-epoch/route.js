import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { readPriceEpoch, writePriceEpoch, releasePriceEpochLease } from '@/lib/catalog/priceEpoch';

export const dynamic = 'force-dynamic';

// The shared catalog pricing epoch (lib/catalog/priceEpoch.js).
// GET ?store=<id>&canaries=<ids> → { epoch } | { compute: true, staleEpoch } | { wait: true, staleEpoch }
// POST { store, canaries, epoch } stores a freshly computed epoch; { store, canaries, failed: true } frees the turn.
const parseStore = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const parseCanaries = (v) => (typeof v === 'string' && /^\d+(,\d+){0,9}$/.test(v) ? v : null);

export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const store = parseStore(params.get('store'));
  const canaries = parseCanaries(params.get('canaries'));
  if (!store || !canaries) return Response.json({ error: 'store and canaries are required' }, { status: 400 });
  return Response.json(readPriceEpoch(session.env, store, canaries));
}

export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  const body = await request.json().catch(() => null);
  const store = parseStore(body?.store);
  const canaries = parseCanaries(body?.canaries);
  if (!store || !canaries) return Response.json({ error: 'store and canaries are required' }, { status: 400 });
  if (body.failed) {
    releasePriceEpochLease(session.env, store, canaries);
    return Response.json({ ok: true });
  }
  if (typeof body.epoch !== 'string' || body.epoch.length > 500 || !/^[\d:.|]+$/.test(body.epoch)) {
    return Response.json({ error: 'Invalid epoch' }, { status: 400 });
  }
  writePriceEpoch(session.env, store, canaries, body.epoch);
  return Response.json({ ok: true });
}
