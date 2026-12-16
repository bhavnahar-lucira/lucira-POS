import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { feedbackUpdateSchema } from '@/validators/feedbackSchema';
import { toPublicFeedback, updateFeedback } from '@/lib/mongo/storeFeedback';

// PATCH /api/feedback/:id { status, reply } — head office (super admin) moves the feedback along and replies.
export async function PATCH(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  if (!session.isSuperAdmin) return Response.json({ error: 'Only head office can update feedback.' }, { status: 403 });

  const { id } = await params;
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = feedbackUpdateSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid update' }, { status: 400 });

  try {
    const updated = await updateFeedback(session.env, id, { ...parsed.data, by: session.username });
    if (!updated) return Response.json({ error: 'Feedback not found' }, { status: 404 });
    return Response.json({ feedback: toPublicFeedback(updated) });
  } catch (err) {
    console.error('[api/feedback] PATCH', err);
    return Response.json({ error: 'Failed to update feedback' }, { status: 500 });
  }
}
