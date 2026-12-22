// src/lib/mongo/announcements.js
//
// Store announcements written by lucira-pos-admin (its Announcements page)
// and shown on the POS dashboard. The POS only READS adminAnnouncements —
// the admin owns that collection. What the POS writes is its own
// announcementReads_POS: who has already seen a "show once" announcement.
//
//   adminAnnouncements    { title?, message, priority?: 'info'|'important'|'urgent', mode: 'pinned'|'once',
//                           allStores, storeIds: number[], active, startsAt?, endsAt?,
//                           revision, createdAt, createdBy, updatedAt, updatedBy }
//   announcementReads_POS { _id: "<id>:<revision>:<env>:<username>", announcementId,
//                           revision, env, username, companyId,
//                           shownAt, lastShownAt, shownCount,  — the pop-up appeared on their screen
//                           seenAt, ackIp, ackUserAgent }      — they pressed "Got it" (the only way to close it)
//   A record with shownAt but no seenAt = shown, not acknowledged yet (it keeps popping up).
//   Records from before 2026-12-10 have only seenAt (closed, by "Got it" or ×). The admin's
//   Announcements page lists these per store and login as proof of acknowledgement.
//
// Timing: only announcements live NOW are served — on, startsAt empty or past, endsAt empty or still ahead — so
// one stops showing at its end time with nothing having to run. The dashboard also hides one at its endsAt
// between refreshes, and refetches at the next start time (nextStartAt), so both edges are on time.
//
// pinned: on the dashboard of every targeted store until it ends or the admin turns it off.
// once:   a pop-up for each staff login until they press "Got it"; editing the text
//         (a new revision) shows it to everyone again. Reads are per OrnaVerse
//         environment, so a UAT test login closing it doesn't hide it on LIVE.

import { ObjectId } from 'mongodb';
import { getDb } from './client';

const ANNOUNCEMENTS = 'adminAnnouncements'; // owned by lucira-pos-admin — never written here
const READS = 'announcementReads_POS';
const MAX_SHOWN = 20;
// "Got it" pressed just as an announcement ends still counts — the pop-up was on screen while it was live.
const ACK_GRACE_MS = 10 * 60 * 1000;
const PRIORITY_ORDER = { urgent: 0, important: 1, info: 2 };

const userKey = (username) => String(username ?? '').trim().toLowerCase();
const readId = (id, revision, env, user) => `${id}:${revision}:${env}:${user}`;

function storeFilter(companyId) {
  return companyId != null
    ? { $or: [{ allStores: true }, { storeIds: companyId }] }
    : { allStores: true }; // no store recorded on the session yet — only "all stores" ones
}

/** On, started and not ended at `now` (`endedBefore` lets "Got it" land a little after the end). */
function liveFilter(now, endedBefore = now) {
  return {
    active: true,
    $and: [
      { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, // null also matches a missing field
      { $or: [{ endsAt: null }, { endsAt: { $gt: endedBefore } }] },
    ],
  };
}

const iso = (d) => (d instanceof Date ? d.toISOString() : d ?? null);

/**
 * Announcements live now for this login: every pinned one for the store, plus the "show once" ones this user
 * hasn't acknowledged yet — urgent first, then newest. Also when the next scheduled one for the store starts, so
 * the dashboard can refetch right then, and the server's clock, so the dashboard can hide one at its end time
 * even if the till's own clock is off.
 * @param {{ env: string, companyId: number|null, username: string }} params
 * @returns {Promise<{ items: { id: string, title: string|null, message: string, priority: string,
 *   mode: 'pinned'|'once', revision: number, createdAt: string|null, startsAt: string|null, endsAt: string|null }[],
 *   nextStartAt: string|null, serverTime: string }>}
 */
export async function listAnnouncementsForUser({ env, companyId, username }) {
  const db = await getDb();
  const user = userKey(username);
  const now = new Date();
  const col = db.collection(ANNOUNCEMENTS);
  const [docs, [next]] = await Promise.all([
    col.find({ ...liveFilter(now), mode: { $in: ['pinned', 'once'] }, ...storeFilter(companyId) })
      .sort({ createdAt: -1 })
      .limit(MAX_SHOWN)
      .toArray(),
    col.find({ active: true, startsAt: { $gt: now }, mode: { $in: ['pinned', 'once'] }, ...storeFilter(companyId) }, { projection: { startsAt: 1 } })
      .sort({ startsAt: 1 })
      .limit(1)
      .toArray(),
  ]);

  const once = docs.filter((d) => d.mode === 'once');
  let seen = new Set();
  if (once.length && user) {
    const ids = once.map((d) => readId(d._id, d.revision ?? 1, env, user));
    // Only acknowledged ones are hidden; "shown" alone keeps the pop-up coming back.
    const reads = await db.collection(READS).find({ _id: { $in: ids }, seenAt: { $exists: true } }, { projection: { _id: 1 } }).toArray();
    seen = new Set(reads.map((r) => r._id));
  }

  const items = docs
    .filter((d) => d.mode === 'pinned' || (user && !seen.has(readId(d._id, d.revision ?? 1, env, user))))
    .map((d) => ({
      id: String(d._id),
      title: d.title ? String(d.title) : null,
      message: String(d.message ?? ''),
      priority: PRIORITY_ORDER[d.priority] !== undefined ? d.priority : 'info',
      mode: d.mode,
      revision: d.revision ?? 1,
      createdAt: iso(d.createdAt),
      startsAt: iso(d.startsAt),
      endsAt: iso(d.endsAt),
    }))
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]); // stable: newest first within a priority

  return { items, nextStartAt: iso(next?.startsAt), serverTime: now.toISOString() };
}

/**
 * Records a "show once" announcement event for this user — only for one that is live (or ended within the last
 * 10 minutes), "once", targeted at their store and still on the same revision; anything else is ignored.
 *   shown         the pop-up appeared (first time kept; later ones bump lastShownAt / shownCount)
 *   acknowledged  they pressed "Got it" — the first press is kept with its time, IP and device
 * @param {{ id: string, revision: number, env: string, companyId: number|null, username: string,
 *           action?: 'shown'|'acknowledged', ip?: string|null, userAgent?: string|null }} params
 * @returns {Promise<boolean>} whether it was recorded
 */
export async function markAnnouncementSeen({ id, revision, env, companyId, username, action = 'acknowledged', ip = null, userAgent = null }) {
  const user = userKey(username);
  if (!user || !ObjectId.isValid(id)) return false;
  const db = await getDb();
  const now = new Date();
  const doc = await db.collection(ANNOUNCEMENTS).findOne(
    { _id: new ObjectId(id), ...liveFilter(now, new Date(now.getTime() - ACK_GRACE_MS)), mode: 'once', ...storeFilter(companyId) },
    { projection: { revision: 1 } },
  );
  if (!doc || (doc.revision ?? 1) !== revision) return false;

  const _id = readId(doc._id, revision, env, user);
  const col = db.collection(READS);
  await col.updateOne(
    { _id },
    {
      $setOnInsert: { announcementId: String(doc._id), revision, env, username: user, companyId: companyId ?? null, shownAt: now },
      ...(action === 'shown' && { $set: { lastShownAt: now }, $inc: { shownCount: 1 } }),
    },
    { upsert: true },
  );
  if (action === 'acknowledged') {
    await col.updateOne(
      { _id, seenAt: { $exists: false } },
      { $set: { seenAt: now, ackIp: ip ? String(ip).slice(0, 64) : null, ackUserAgent: userAgent ? String(userAgent).slice(0, 300) : null } },
    );
  }
  return true;
}
