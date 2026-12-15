import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getRepairPhotoBucket, findRepairPhoto, isRepairPhotoId } from '@/lib/repair/photos';

// Signed-in POS users only (the browser sends the session cookie with <img> requests on the same site).
export async function GET(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return new Response('Not authenticated', { status: 401 });
  const { fileId } = await params;
  if (!isRepairPhotoId(fileId)) return new Response('Not found', { status: 404 });

  try {
    const file = await findRepairPhoto({ id: fileId, session });
    if (!file) return new Response('Not found', { status: 404 });
    const chunks = [];
    for await (const chunk of (await getRepairPhotoBucket()).openDownloadStream(fileId)) chunks.push(chunk);
    return new Response(Buffer.concat(chunks), {
      headers: {
        'Content-Type': file.metadata?.contentType ?? 'application/octet-stream',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[api/repair/photos] GET file', err);
    return new Response('Failed to load photo', { status: 500 });
  }
}
