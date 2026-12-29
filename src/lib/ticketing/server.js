// SERVER-ONLY. The shared ticket store (website MongoDB, or Postgres — see ./ticketStore) is the source of truth
// for tickets — the lucirajewelry.cloud workflow panel reads and writes the same tickets. The POS DB only
// receives the original files and a write-only raw copy of each ticket; it is never read for status.
// Every ticket carries `env` (UAT/LIVE, from the session) and is only ever read back within that env.
import { randomBytes, randomUUID } from 'node:crypto';
import { GridFSBucket } from 'mongodb';
import jwt from 'jsonwebtoken';

import { getDb } from '@/lib/mongo/client';
import { getUserStoresCached, postUpstream } from '@/lib/reports/serverAccess';
import { toPublicTicket } from './normalize';
import { goldKarat } from './constants';
import { getTicketsCollection } from './ticketStore';

export { toPublicTicket };
// Ticket storage (MongoDB or Postgres, by POS_CAD_TICKETS_DB) lives in ./ticketStore.
export { getTicketsCollection, createTicket } from './ticketStore';

const RAW_COPY = 'cadTickets_POS';
const FILE_BUCKET = 'ticketFiles_POS';

export async function getFileBucket() {
  return new GridFSBucket(await getDb(), { bucketName: FILE_BUCKET });
}

/** Today's (IST) OrnaVerse sales rate per gram for a gold karat at the session's store, or null. */
export async function getTodayGoldRate(session, karat) {
  const gold = goldKarat(karat);
  if (!gold || !session.companyId) return null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const data = await postUpstream(session, 'Services/Helpers/GetMetalRate', {
    item_group_id: 106, karat_id: gold.karatId, is_purchase: false,
    from_date: today, to_date: today, company_id: session.companyId, use_karat_rate: true,
  });
  return typeof data?.rate === 'number' && data.rate > 0 ? data.rate : null;
}

export function newFileId() {
  return randomBytes(16).toString('hex');
}

const isLocalHost = (origin) => /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/i.test(new URL(origin).hostname);

/**
 * The public address of the site the user is on (UAT or Live). Behind a proxy the request's own URL is the
 * internal one (https://localhost:3000), so the configured, forwarded or browser-sent address wins.
 */
export function publicOrigin(request) {
  const headers = request.headers;
  const forwardedHost = headers.get('x-forwarded-host')?.split(',')[0].trim();
  const forwardedProto = headers.get('x-forwarded-proto')?.split(',')[0].trim() || 'https';
  const candidates = [
    process.env.APP_BASE_URL,
    forwardedHost && `${forwardedProto}://${forwardedHost}`,
    headers.get('origin'),
    new URL(request.url).origin,
  ];
  const origins = candidates.flatMap((c) => {
    try {
      const { protocol, origin } = new URL(c);
      return protocol === 'https:' || protocol === 'http:' ? [origin] : [];
    } catch {
      return [];
    }
  });
  return origins.find((o) => !isLocalHost(o)) ?? origins.at(-1);
}

export function fileUrl(request, fileId) {
  return `${publicOrigin(request)}/api/ticketing/files/${fileId}`;
}

/**
 * Links uploaded files to a ticket and returns them as reference_images entries.
 * Returns null if any id is unknown or already belongs to a ticket.
 */
export async function claimFiles(request, fileIds, ticketNumber) {
  const ids = [...new Set(fileIds)];
  if (!ids.length) return [];
  const filesCol = (await getDb()).collection(`${FILE_BUCKET}.files`);
  const files = await filesCol.find({ _id: { $in: ids }, 'metadata.ticket_number': null }).toArray();
  if (files.length !== ids.length) return null;

  const claimed = await filesCol.updateMany(
    { _id: { $in: ids }, 'metadata.ticket_number': null },
    { $set: { 'metadata.ticket_number': ticketNumber } },
  );
  if (claimed.modifiedCount !== ids.length) return null;

  const byId = new Map(files.map((f) => [f._id, f]));
  return ids.map((id) => {
    const f = byId.get(id);
    return { id, url: fileUrl(request, id), file_name: f.filename, type: f.metadata.contentType, uploaded_at: f.uploadDate };
  });
}

// ID documents (PAN, Aadhaar, passport, DL, GST) and accounting settings are deliberately not copied.
const PROFILE_FIELDS = [
  'party_code', 'party_name', 'mobile', 'phone',
  'city_name', 'state_name', 'country_name', 'birth_date', 'anniversary', 'party_address', 'party_contacts',
];

/** The customer's profile as OrnaVerse returns it to this login (masked values stay masked), or null if unavailable. */
export async function getCustomerProfileSnapshot(session, partyId) {
  try {
    const entity = (await postUpstream(session, 'Services/POS/Customer/Retrieve', { EntityId: partyId }))?.Entity;
    if (!entity) return null;
    return Object.fromEntries(PROFILE_FIELDS.filter((k) => k in entity).map((k) => [k, entity[k]]));
  } catch (err) {
    console.error('[ticketing] customer profile fetch failed', partyId, err?.message);
    return null;
  }
}

/** The store this session is logged into, as OrnaVerse's GetUserStores returns it, or null. */
export async function getSessionStore(session) {
  if (!session.companyId) return null;
  const stores = await getUserStoresCached(session);
  return stores.find((s) => s.company_id === session.companyId) ?? null;
}

/** Super admins see every ticket, stores their own, and any store can reach a ticket through its customer's profile. */
export function canAccessTicket(session, ticket, partyId) {
  if (ticket.env !== session.env) return false;
  return !!session.isSuperAdmin
    || ticket.store_id === session.companyId
    || (partyId != null && ticket.customer_party_id === partyId);
}

export function historyEntry(session, store, action, changes = null) {
  return {
    action,
    at: new Date(),
    user: session.username,
    store_id: session.companyId ?? null,
    store_code: store?.company_code ?? null,
    changes,
  };
}

/**
 * A store's findings remark at the final stage: the entry kept on the ticket / product (`store_findings`), and the
 * history and timeline entries in the workflow panel's own shape, so the CAD team sees it in both.
 */
export function findingsFields({ session, store, text, now }) {
  const by = `${session.username} (STORE)`;
  return {
    entry: { text, at: now, by: session.username, store_code: store?.company_code ?? null },
    history: {
      ...historyEntry(session, store, 'findings_added', null),
      title: 'Findings added by Store',
      author: by,
      from_to: 'Store POS Team → CAD Team',
      note: text,
    },
    timeline: { stage: 'findings_added', title: 'Findings added by Store', description: text, actor: by, timestamp: now },
  };
}

/**
 * Fields for the store's "Revise & resubmit" after the CAD team marked a request "Not possible" — the same
 * fields the workflow panel's own resubmit (store_resubmit_g2d) writes, so the ticket / product is a
 * "G2D estimate requested" with CAD again on both sides. `set` holds plain field names (prefix them for an item).
 */
export function resubmitFields({ session, store, source, specChanges, remarks, newImages, now }) {
  const by = `${session.username} (STORE)`;
  // The remarks travel as the entry's note (how the panel reads them), not repeated in `changes`.
  const changes = {
    ...specChanges,
    ...(newImages.length && { reference_images_added: newImages.map((f) => f.file_name) }),
  };
  return {
    set: {
      status: 'g2d_requested',
      status_label: 'G2D estimate requested',
      team_label: 'with CAD',
      assignee_team: 'with CAD',
      stage: 'G2D estimate requested',
      awaiting_cad_since: now,
      last_moved_to_cad_at: now,
      is_revisit: true,
      g2d_resubmit_count: (Number(source.g2d_resubmit_count) || 0) + 1,
      updated_by: by,
    },
    history: {
      ...historyEntry(session, store, 'g2d_resubmitted', changes),
      title: 'Revised & resubmitted by Store',
      author: by,
      from_to: `${source.status === 'g2d_returned' ? 'Returned by CAD' : 'Not possible'} → G2D estimate requested`,
      note: remarks,
    },
    timeline: { stage: 'g2d_requested', title: 'Revised & Resubmitted', description: remarks, actor: by, timestamp: now },
  };
}

/** A store comment in the shared format the workflow panel also writes (team 'cad' / 'workflow' on their side). */
export function commentEntry(session, store, itemId, text) {
  return {
    id: randomUUID(),
    item_id: itemId ?? null,
    text,
    author: session.username,
    team: 'store',
    store_code: store?.company_code ?? null,
    at: new Date(),
  };
}

export async function saveRawCopy(ticket) {
  try {
    const { _id, ...rest } = ticket;
    await (await getDb()).collection(RAW_COPY)
      .replaceOne({ env: ticket.env, ticket_number: ticket.ticket_number }, { ...rest, copied_at: new Date() }, { upsert: true });
  } catch (err) {
    console.error('[ticketing] raw copy failed', ticket.ticket_number, err?.message);
  }
}

/** Pings the lucirajewelry.cloud workflow panel. Never throws — the ticket is already saved in the shared DB. */
export async function notifyCloud(event, ticket) {
  const url = process.env.TICKETING_WEBHOOK_URL;
  const secret = process.env.ONEVIEW_JWT_SECRET;
  if (!url || !secret) return;

  let result;
  try {
    const token = jwt.sign({ env: ticket.env, ticket_number: ticket.ticket_number, event }, secret, { expiresIn: '5m' });
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ event, env: ticket.env, ticket: toPublicTicket(ticket) }),
      signal: AbortSignal.timeout(8_000),
    });
    result = { event, ok: res.ok, status: res.status, at: new Date() };
  } catch (err) {
    result = { event, ok: false, error: err?.message ?? 'failed', at: new Date() };
  }

  try {
    await (await getTicketsCollection()).updateOne({ env: ticket.env, ticket_number: ticket.ticket_number }, { $set: { cloud_sync: result } });
  } catch (err) {
    console.error('[ticketing] cloud_sync update failed', ticket.ticket_number, err?.message);
  }
}
