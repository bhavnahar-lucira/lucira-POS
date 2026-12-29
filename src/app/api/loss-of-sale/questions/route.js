import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getLossOfSaleQuestions } from '@/lib/mongo/lossOfSale';

// The loss of sale questionnaire: one common set for every store (lib/lossOfSale/questions.js). Hidden questions are
// included so old records can still show their question; the form asks only the others.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    return Response.json(await getLossOfSaleQuestions(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/loss-of-sale/questions] GET', err);
    return Response.json({ error: 'Failed to load the loss of sale questions' }, { status: 500 });
  }
}
