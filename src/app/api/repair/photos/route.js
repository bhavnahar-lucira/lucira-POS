import { getSessionFromRequest } from '@/lib/ornaverse/session';
import {
  REPAIR_PHOTO_TYPES, REPAIR_PHOTO_MAX_BYTES, matchesType, storeRepairPhoto, listRepairPhotos, repairPhotoUrl,
} from '@/lib/repair/photos';

// Upload a photo of the piece for a repair order being created (linked to the order once it is saved).
export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });

  let file;
  try {
    file = (await request.formData()).get('file');
  } catch {
    return Response.json({ error: 'Expected multipart form data' }, { status: 400 });
  }
  if (!file || typeof file === 'string') return Response.json({ error: 'file is required' }, { status: 400 });
  if (!REPAIR_PHOTO_TYPES.includes(file.type)) {
    return Response.json({ error: 'Only JPG, PNG or WebP photos are allowed' }, { status: 400 });
  }
  if (file.size > REPAIR_PHOTO_MAX_BYTES) {
    return Response.json({ error: 'Photo is larger than 5 MB' }, { status: 413 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!matchesType(bytes, file.type)) {
    return Response.json({ error: 'File content does not match its type' }, { status: 400 });
  }

  try {
    const fileName = String(file.name || 'repair-photo').slice(0, 200);
    const id = await storeRepairPhoto({ bytes, fileName, contentType: file.type, session });
    return Response.json({ id, url: repairPhotoUrl(id), file_name: fileName });
  } catch (err) {
    console.error('[api/repair/photos] POST', err);
    return Response.json({ error: 'Failed to store the photo' }, { status: 500 });
  }
}

// The photos linked to one repair order: ?transactionId=123
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  const transactionId = Number(new URL(request.url).searchParams.get('transactionId'));
  if (!Number.isInteger(transactionId) || transactionId <= 0) {
    return Response.json({ error: 'transactionId is required' }, { status: 400 });
  }
  try {
    return Response.json({ photos: await listRepairPhotos({ transactionId, session }) });
  } catch (err) {
    console.error('[api/repair/photos] GET', err);
    return Response.json({ error: 'Failed to load photos' }, { status: 500 });
  }
}
