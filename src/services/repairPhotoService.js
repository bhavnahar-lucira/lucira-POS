// Photos of the piece on a repair order, stored in the POS database (see lib/repair/photos.js).

async function request(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed: HTTP ${res.status}`);
  return data;
}

const MAX_SIDE = 1600;

/** Phone photos are often 5-10 MB: shrink to at most 1600 px on the long side, as JPEG, before uploading. */
async function shrinkPhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo (JPG or PNG).');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This photo could not be read. Take it again, or choose a JPG or PNG.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) throw new Error('This photo could not be prepared for upload.');
  const name = `${(file.name || 'repair-photo').replace(/\.[^.]+$/, '')}.jpg`;
  return new File([blob], name, { type: 'image/jpeg' });
}

/** @returns {Promise<{ id: string, url: string, file_name: string }>} */
export async function uploadRepairPhoto(file) {
  const form = new FormData();
  form.append('file', await shrinkPhoto(file));
  return request('/api/repair/photos', { method: 'POST', body: form });
}

export function linkRepairPhoto({ fileId, transactionId, documentNo }) {
  return request('/api/repair/photos/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileId, transactionId, documentNo }),
  });
}

export async function listRepairPhotos(transactionId) {
  return (await request(`/api/repair/photos?transactionId=${encodeURIComponent(transactionId)}`)).photos ?? [];
}
