import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getUserStoresCached } from '@/lib/reports/serverAccess';
import { feedbackCreateSchema } from '@/validators/feedbackSchema';
import { insertFeedback, listFeedback, toPublicFeedback } from '@/lib/mongo/storeFeedback';
import { FEEDBACK_STATUSES } from '@/lib/feedback/constants';

const MAX_LIMIT = 100;
const positiveInt = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

// GET /api/feedback?status=&storeId=&skip=&limit=
// A store login sees its own store's feedback; a super admin sees every store (or one, with storeId).
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });

  const params = new URL(request.url).searchParams;
  let storeIds;
  if (session.isSuperAdmin) {
    const storeId = positiveInt(params.get('storeId'));
    storeIds = storeId ? [storeId] : null;
  } else if (session.companyId) {
    storeIds = [session.companyId];
  } else {
    return Response.json({ error: 'Switch to a store to see its feedback.' }, { status: 403 });
  }
  const status = params.get('status');
  if (status && !FEEDBACK_STATUSES[status]) return Response.json({ error: 'Invalid status' }, { status: 400 });
  const skip = Math.max(0, Math.floor(Number(params.get('skip')) || 0));
  const limit = Math.min(MAX_LIMIT, positiveInt(params.get('limit')) ?? 50);

  try {
    const { rows, total, counts } = await listFeedback({ env: session.env, storeIds, status }, { skip, limit });
    return Response.json({
      rows: rows.map(toPublicFeedback),
      total,
      counts,
      nextSkip: skip + rows.length < total ? skip + rows.length : null,
    });
  } catch (err) {
    console.error('[api/feedback] GET', err);
    return Response.json({ error: 'Failed to load feedback' }, { status: 500 });
  }
}

// POST /api/feedback — a store submits feedback (all fields and at least one screenshot required).
export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  if (!session.companyId) return Response.json({ error: 'Switch to a store before sending feedback.' }, { status: 403 });

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = feedbackCreateSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? 'Fill in every field' }, { status: 400 });
  }

  let store;
  try {
    store = (await getUserStoresCached(session)).find((s) => s.company_id === session.companyId);
  } catch (err) {
    console.error('[api/feedback] POST store lookup', err);
    return Response.json({ error: 'OrnaVerse is not responding right now. Please try again in a moment.' }, { status: 502 });
  }
  if (!store) return Response.json({ error: 'Switch to a store before sending feedback.' }, { status: 403 });

  try {
    const saved = await insertFeedback({
      env: session.env,
      store: { id: store.company_id, name: store.mailing_name ?? null, code: store.company_code ?? null },
      ...parsed.data,
      screenshots: parsed.data.screenshots.map((s) => ({ ...s, url: `/api/ticketing/files/${s.id}` })),
      submitted_by: session.username,
    });
    return Response.json({ feedback: toPublicFeedback(saved) }, { status: 201 });
  } catch (err) {
    console.error('[api/feedback] POST', err);
    return Response.json({ error: 'Failed to save feedback' }, { status: 500 });
  }
}
