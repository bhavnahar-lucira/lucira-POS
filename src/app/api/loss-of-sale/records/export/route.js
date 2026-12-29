import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getLossOfSaleQuestions, listLossOfSaleRecords } from '@/lib/mongo/lossOfSale';
import { recordFilterFromParams, recordsCsv, toPublicRecord } from '@/lib/lossOfSale/server';

const MAX_ROWS = 5000;

// CSV of the loss of sale records for the page's filters, limited to what this login may see.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });

  try {
    const { filter, error, status } = await recordFilterFromParams(session, new URL(request.url).searchParams);
    if (error) return Response.json({ error }, { status });
    const [{ rows }, { questions }] = await Promise.all([
      listLossOfSaleRecords(filter, { limit: MAX_ROWS }),
      getLossOfSaleQuestions(),
    ]);
    const csv = recordsCsv(rows.map((r) => toPublicRecord(r, session)), questions);
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="loss-of-sale-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[api/loss-of-sale/records/export]', err);
    return Response.json({ error: 'Failed to export' }, { status: 500 });
  }
}
