import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { syncCustomerPurchases } from '@/lib/ornaverse/buyerSync';
import { claimSyncSlot, finishSyncSlot } from '@/lib/mongo/buyerPurchases';
import { startOfTodayIst } from '@/lib/buyers/storeSync';

const STALE_RUN_MS = 5 * 60 * 1000;
const FAILURE_RETRY_MS = 5 * 60 * 1000;

// On-demand per-customer historical sync — called from the /buyers/[customerId]
// page right after it loads, so a customer's past purchases (placed before
// this module existed, or directly on OrnaVerse's own client, never through
// this app's own checkout) show up without needing
// scripts/backfillBuyerPurchases.mjs run first. See buyerSync.js for the
// actual GetPartyTransactions → Retrieve-each → upsert logic. Runs at most
// once per customer per IST day across all users; the page reads the POS DB
// copy either way.
export async function POST(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return Response.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const { customerId } = await params;
  const partyId = Number(customerId);
  if (!Number.isInteger(partyId) || partyId <= 0) {
    return Response.json({ error: 'Invalid customerId' }, { status: 400 });
  }

  const slotId = `${session.env}|party|${partyId}`;
  try {
    const slot = await claimSyncSlot(slotId, { cutoff: startOfTodayIst(), staleRunMs: STALE_RUN_MS });
    if (!slot) return Response.json({ ok: true, skipped: 'recently_synced' });

    const result = await syncCustomerPurchases({ partyId, session });
    await finishSyncSlot(slotId, { lastOk: true });
    return Response.json({ ok: true, ...result });
  } catch (err) {
    await finishSyncSlot(slotId, {
      lastOk: false,
      lastSyncAt: new Date(0),
      retryAt: new Date(Date.now() + FAILURE_RETRY_MS),
    }).catch(() => {});
    console.error('[api/buyers/sync] failed', err);
    return Response.json({ error: 'Could not reach OrnaVerse' }, { status: 502 });
  }
}
