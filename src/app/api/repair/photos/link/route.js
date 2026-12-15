import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { isRepairPhotoId, linkRepairPhoto } from '@/lib/repair/photos';

// Attach an uploaded photo to the repair order OrnaVerse just saved.
export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Expected JSON' }, { status: 400 });
  }
  const transactionId = Number(body?.transactionId);
  if (!isRepairPhotoId(body?.fileId) || !Number.isInteger(transactionId) || transactionId <= 0) {
    return Response.json({ error: 'fileId and transactionId are required' }, { status: 400 });
  }
  const documentNo = typeof body.documentNo === 'string' ? body.documentNo.slice(0, 60) : null;

  try {
    const ok = await linkRepairPhoto({ id: body.fileId, transactionId, documentNo, session });
    if (!ok) return Response.json({ error: 'Photo not found or already linked' }, { status: 409 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('[api/repair/photos/link] POST', err);
    return Response.json({ error: 'Failed to link the photo' }, { status: 500 });
  }
}
