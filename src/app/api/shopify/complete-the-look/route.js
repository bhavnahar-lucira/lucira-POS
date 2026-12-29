import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getCompleteTheLook } from '@/lib/shopify/completeTheLook';

export const dynamic = 'force-dynamic';

/** GET ?code=<item code> → { picks: [{ code, design, skus, title, productType }] } — the website's "Complete the look" picks. */
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Unauthenticated' }, { status: 401 });
  const code = new URL(request.url).searchParams.get('code')?.trim() ?? '';
  if (!/^[A-Za-z0-9][A-Za-z0-9.\-_/]{1,60}$/.test(code)) return Response.json({ error: 'Invalid item code' }, { status: 400 });
  try {
    return Response.json({ picks: await getCompleteTheLook(code) });
  } catch (err) {
    console.error('[api/shopify/complete-the-look]', err?.message);
    return Response.json({ picks: [], error: 'Could not load the picks from Shopify' }, { status: 502 });
  }
}
