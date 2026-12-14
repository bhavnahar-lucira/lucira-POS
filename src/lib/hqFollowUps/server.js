// SERVER-ONLY. A store's head-office follow-up lists with each customer's status (see status.js).
// Mongo only — no OrnaVerse. One computation per store is shared by its terminals for CACHE_MS, and dropped as
// soon as a call is logged from this POS so staff see the change at once.
import { listStoreFollowUps, listStoreCallsForMobiles } from '@/lib/mongo/hqFollowUps';
import { listSalesByMobileSince } from '@/lib/mongo/buyerPurchases';
import { followUpStatus } from './status';

const CACHE_MS = 60 * 1000;
const cache = (globalThis.__posHqFollowUpCache ??= new Map()); // key -> { at, value } | { promise }

export const REASON_LABELS = {
  cart: 'Cart left without buying',
  wishlist: 'Wishlist, no purchase',
  walkin: "Walked in, didn't buy",
  lapsed: 'Lapsed buyer',
};

// Work first: never called, then due retries and due callbacks, then the rest; done ones last.
const rank = (s) => {
  if (s.status === 'to_call') return 0;
  if (s.due && (s.status === 'retry' || s.status === 'in_progress')) return 1;
  if (s.status === 'retry') return 2;
  if (s.status === 'in_progress') return 3;
  if (s.status === 'converted') return 4;
  return 5;
};

async function compute(env, companyId) {
  const { lists, items } = await listStoreFollowUps(companyId);
  if (!items.length) return { lists: [], summary: { total: 0, toCall: 0, dueNow: 0, inProgress: 0, converted: 0 } };

  const since = new Date(Math.min(...items.map((i) => new Date(i.sentAt).getTime())));
  const [calls, sales] = await Promise.all([
    listStoreCallsForMobiles({ environment: env, companyId, mobileKeys: [...new Set(items.map((i) => i.mobileKey))], since }),
    listSalesByMobileSince(since),
  ]);
  const callsByKey = new Map();
  for (const c of calls) {
    if (!callsByKey.has(c.mobileKey)) callsByKey.set(c.mobileKey, []);
    callsByKey.get(c.mobileKey).push(c);
  }

  const now = Date.now();
  const summary = { total: 0, toCall: 0, dueNow: 0, inProgress: 0, converted: 0 };
  const byList = new Map(lists.map((l) => [String(l._id), []]));
  for (const i of items) {
    const sent = new Date(i.sentAt);
    const own = (callsByKey.get(i.mobileKey) ?? []).filter((c) => new Date(c.createdAt) >= sent);
    const s = followUpStatus(i, own, sales.get(i.mobileKey) ?? [], now);
    summary.total += 1;
    if (s.status === 'to_call') summary.toCall += 1;
    if (s.due) summary.dueNow += 1;
    if (s.status === 'in_progress' || s.status === 'retry') summary.inProgress += 1;
    if (s.status === 'converted') summary.converted += 1;
    byList.get(String(i.listId))?.push({
      id: String(i._id),
      customerName: i.customerName ?? null,
      mobile: i.mobileKey,
      customerId: i.customerId ?? null,
      reasonText: i.reasonText ?? '',
      value: i.value ?? null,
      status: s.status,
      detail: s.detail,
      due: !!s.due,
      dueAt: s.dueAt ?? null,
      calls: s.calls,
      lastOutcome: s.lastOutcome,
      lastCallAt: s.lastCallAt,
      lastJc: s.lastJc,
      lastNotes: own.at(-1)?.notes ?? null,
      convertedAmount: s.convertedAmount ?? null,
    });
  }

  return {
    summary,
    lists: lists
      .map((l) => ({
        id: String(l._id),
        title: l.title,
        reasonLabel: REASON_LABELS[l.reason] ?? l.reason,
        note: l.note ?? '',
        dueDate: l.dueDate,
        createdAt: l.createdAt,
        createdBy: l.createdBy,
        items: (byList.get(String(l._id)) ?? []).sort((a, b) => rank(a) - rank(b) || (Number(b.value) || 0) - (Number(a.value) || 0)),
      }))
      .filter((l) => l.items.length),
  };
}

/** The store's active lists with item statuses. */
export async function getStoreFollowUps(env, companyId) {
  const key = `${env}|${companyId}`;
  const hit = cache.get(key);
  if (hit?.value && Date.now() - hit.at < CACHE_MS) return hit.value;
  if (hit?.promise) return hit.promise;
  const promise = compute(env, companyId)
    .then((value) => { cache.set(key, { at: Date.now(), value }); return value; })
    .catch((err) => { cache.delete(key); throw err; });
  cache.set(key, { promise });
  return promise;
}

/** After a call is logged here, the next read recomputes. */
export function forgetStoreFollowUps(env, companyId) {
  cache.delete(`${env}|${companyId}`);
}
