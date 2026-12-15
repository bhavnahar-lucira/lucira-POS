// SERVER-ONLY. Photos of pieces coming in for repair, kept in the POS MongoDB (GridFS bucket below).
// A photo is uploaded before the repair order exists, then linked to it once OrnaVerse saves the order.
// Every photo carries `env` (UAT/LIVE, from the session) and is only read back within that env.
import { randomBytes } from 'node:crypto';
import { GridFSBucket } from 'mongodb';
import { getDb } from '@/lib/mongo/client';

const BUCKET = 'repairPhotos_POS';

export const REPAIR_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const REPAIR_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

const MAGIC = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png':  (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

export const isRepairPhotoId = (id) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
export const repairPhotoUrl = (id) => `/api/repair/photos/${id}`;

export async function getRepairPhotoBucket() {
  return new GridFSBucket(await getDb(), { bucketName: BUCKET });
}

async function filesCollection() {
  return (await getDb()).collection(`${BUCKET}.files`);
}

export function matchesType(bytes, type) {
  return !!MAGIC[type]?.(bytes);
}

export async function storeRepairPhoto({ bytes, fileName, contentType, session }) {
  const id = randomBytes(16).toString('hex');
  const bucket = await getRepairPhotoBucket();
  await new Promise((resolve, reject) => {
    bucket.openUploadStreamWithId(id, fileName, {
      metadata: {
        contentType,
        env: session.env,
        uploaded_by: session.username,
        store_id: session.companyId ?? null,
        repair_transaction_id: null,
        repair_document_no: null,
      },
    }).on('finish', resolve).on('error', reject).end(bytes);
  });
  return id;
}

/** Links an uploaded, not-yet-linked photo to a saved repair order. Returns false if it can't be claimed. */
export async function linkRepairPhoto({ id, transactionId, documentNo, session }) {
  const res = await (await filesCollection()).updateOne(
    { _id: id, 'metadata.env': session.env, 'metadata.repair_transaction_id': null },
    { $set: {
      'metadata.repair_transaction_id': transactionId,
      'metadata.repair_document_no': documentNo ?? null,
      'metadata.linked_by': session.username,
      'metadata.linked_at': new Date(),
    } },
  );
  return res.matchedCount === 1;
}

export async function listRepairPhotos({ transactionId, session }) {
  const files = await (await filesCollection())
    .find({ 'metadata.env': session.env, 'metadata.repair_transaction_id': transactionId })
    .sort({ uploadDate: 1 })
    .toArray();
  return files.map((f) => ({
    id: f._id,
    url: repairPhotoUrl(f._id),
    file_name: f.filename,
    uploaded_by: f.metadata?.uploaded_by ?? null,
    uploaded_at: f.uploadDate,
  }));
}

export async function findRepairPhoto({ id, session }) {
  const [file] = await (await getRepairPhotoBucket()).find({ _id: id, 'metadata.env': session.env }).limit(1).toArray();
  return file ?? null;
}
