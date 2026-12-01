import { z } from 'zod';

import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { ornaverseCall } from '@/lib/branchTransfer/approvals';
import {
  getRequestsCollection, toObjectId, toPublicRequest, historyEntry, dropStockCache, OPEN_STATUSES, REQUEST_STATUS,
} from '@/lib/branchTransfer/stockRequests';
import API from '@/constants/apiEndpoints';

export const dynamic = 'force-dynamic';

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('cancel'), reason: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal('accept'), reason: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal('decline'), reason: z.string().trim().min(3, 'Give a reason.').max(500) }),
  z.object({ action: z.literal('approve'), reason: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal('reject'), reason: z.string().trim().min(3, 'Give a reason.').max(500) }),
  z.object({ action: z.literal('link_branch_out'), transaction_id: z.number().int().positive() }),
  z.object({ action: z.literal('mark_sent'), reason: z.string().trim().min(3, 'Add the OrnaVerse document no. or a note.').max(500) }),
  z.object({ action: z.literal('mark_received'), reason: z.string().trim().max(500).optional() }),
]);

const viaHo = (r) => r.transfer_mode === 'ho';

const S = REQUEST_STATUS;

/** Who may do what, and from which status. */
const RULES = {
  cancel: { from: OPEN_STATUSES, to: S.CANCELLED, who: (s, r) => s.companyId === r.from_company_id },
  accept: { from: [S.REQUESTED], to: S.STORE_ACCEPTED, who: (s, r) => s.companyId === r.to_company_id },
  decline: { from: [S.REQUESTED], to: S.STORE_DECLINED, who: (s, r) => s.companyId === r.to_company_id },
  approve: { from: [S.STORE_ACCEPTED], to: S.APPROVED, who: (s) => !!s.isSuperAdmin },
  reject: { from: [S.STORE_ACCEPTED], to: S.REJECTED, who: (s) => !!s.isSuperAdmin },
  link_branch_out: { from: [S.APPROVED], to: S.SENT, who: (s, r) => !viaHo(r) && s.companyId === r.to_company_id },
  mark_sent: { from: [S.APPROVED], to: S.SENT, who: (s, r) => viaHo(r) && !!s.isSuperAdmin },
  mark_received: { from: [S.SENT], to: S.RECEIVED, who: (s, r) => viaHo(r) && (s.companyId === r.from_company_id || !!s.isSuperAdmin) },
};

export async function PATCH(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  const _id = toObjectId((await params).id);
  if (!_id) return Response.json({ error: 'Request not found' }, { status: 404 });
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid action' }, { status: 400 });
  const input = parsed.data;

  try {
    const col = await getRequestsCollection();
    const req = await col.findOne({ _id, env: session.env });
    if (!req) return Response.json({ error: 'Request not found' }, { status: 404 });
    const rule = RULES[input.action];
    if (!rule.who(session, req)) return Response.json({ error: "You can't do that on this request." }, { status: 403 });
    if (!rule.from.includes(req.status)) return Response.json({ error: `This request is already ${req.status.replace('_', ' ')}.` }, { status: 409 });

    const now = new Date();
    const set = { status: rule.to, updated_at: now };
    const extra = {};
    if (input.action === 'accept' || input.action === 'decline') Object.assign(set, { store_decided_by: session.username, store_decided_at: now });
    if (input.action === 'approve' || input.action === 'reject') Object.assign(set, { approved_by: session.username, approved_at: now });

    if (input.action === 'mark_sent') {
      set.manual_transfer = { reference: input.reason, by: session.username, at: now };
      dropStockCache(session.env, req.to_company_id);
    }
    if (input.action === 'link_branch_out') {
      const bo = (await ornaverseCall(session, API.BRANCH_TRANSFER.OUT_RETRIEVE, { EntityId: input.transaction_id }))?.Entity;
      if (!bo || bo.company_id !== req.to_company_id || bo.party_id !== req.from_party_id) {
        return Response.json({ error: `That transfer isn't from ${req.to_company_code} to ${req.from_company_code}.` }, { status: 409 });
      }
      if (bo.document_status !== 1) return Response.json({ error: 'The transfer must be posted before it can be linked.' }, { status: 409 });
      set.branch_out = { transaction_id: input.transaction_id, document_no: bo.document_no ?? null, posted_at: now };
      extra.document_no = bo.document_no ?? null;
      dropStockCache(session.env, req.to_company_id);
    }

    const res = await col.updateOne({ _id, status: req.status }, {
      $set: set,
      $push: { history: historyEntry(session, input.action, { reason: input.reason ?? null, ...extra }) },
    });
    if (!res.modifiedCount) return Response.json({ error: 'Someone else updated this request — refresh and try again.' }, { status: 409 });
    return Response.json({ request: toPublicRequest({ ...req, ...set }) });
  } catch (err) {
    console.error('[api/branch-transfer/requests/:id] PATCH', err);
    return Response.json({ error: err.message || 'Failed to update the request' }, { status: 500 });
  }
}
