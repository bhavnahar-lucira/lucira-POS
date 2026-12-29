import { getSessionFromRequest } from '@/lib/ornaverse/session';
import { getUserStoresCached } from '@/lib/reports/serverAccess';
import {
  getLossOfSaleQuestions, insertLossOfSaleRecord, listLossOfSaleRecords, countLossOfSaleAnswers,
} from '@/lib/mongo/lossOfSale';
import { checkAnswers } from '@/lib/lossOfSale/questions';
import { positiveInt, recordFilterFromParams, toPublicRecord, unmaskedMobile } from '@/lib/lossOfSale/server';
import { lossOfSaleRecordSchema } from '@/validators/lossOfSaleSchema';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

// GET  the loss of sale records this login may see (its own store(s); every store for a super admin), with the
//      answer counts on the first page.
// POST one loss of sale form for the signed-in store. Store, date and login come from the session; the customer's
//      real mobile is looked up here when OrnaVerse showed a masked one.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });

  const params = new URL(request.url).searchParams;
  try {
    const { filter, error, status } = await recordFilterFromParams(session, params);
    if (error) return Response.json({ error }, { status });

    const skip = Math.max(0, Math.floor(Number(params.get('skip')) || 0));
    const limit = Math.min(MAX_LIMIT, positiveInt(params.get('limit')) ?? DEFAULT_LIMIT);
    const [{ rows, total }, summary] = await Promise.all([
      listLossOfSaleRecords(filter, { skip, limit }),
      skip === 0 ? countLossOfSaleAnswers(filter) : null,
    ]);
    return Response.json({
      rows: rows.map((r) => toPublicRecord(r, session)),
      total,
      nextSkip: skip + rows.length < total ? skip + rows.length : null,
      ...(summary && { summary }),
    });
  } catch (err) {
    console.error('[api/loss-of-sale/records] GET', err);
    return Response.json({ error: 'Failed to load the loss of sale records' }, { status: 500 });
  }
}

export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return Response.json({ error: 'Not authenticated' }, { status: 401 });
  if (!session.companyId) return Response.json({ error: 'Switch to a store before recording a loss of sale.' }, { status: 403 });

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = lossOfSaleRecordSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
  const data = parsed.data;

  let store;
  let questions;
  try {
    [store, questions] = await Promise.all([
      getUserStoresCached(session).then((list) => list.find((s) => s.company_id === session.companyId)),
      getLossOfSaleQuestions(),
    ]);
  } catch (err) {
    console.error('[api/loss-of-sale/records] POST setup', err);
    return Response.json({ error: 'Could not reach the server right now. Please try again in a moment.' }, { status: 502 });
  }
  if (!store) return Response.json({ error: 'Switch to a store before recording a loss of sale.' }, { status: 403 });

  const checked = checkAnswers(questions.questions, data.answers, data.otherText);
  if (checked.error) return Response.json({ error: checked.error }, { status: 400 });

  try {
    const { mobile, mobileMasked } = await unmaskedMobile(session, data.customer);
    const { record, created } = await insertLossOfSaleRecord({
      env: session.env,
      store: { id: store.company_id, name: store.mailing_name ?? null, code: store.company_code ?? null },
      customer: { party_id: data.customer.party_id, name: data.customer.name, mobile, mobileMasked },
      jc: data.jc,
      answers: checked.answers,
      questionsVersion: questions.version,
      source: data.source,
      eventId: data.eventId ?? null,
      clientId: data.clientId,
      user: session.username,
    });
    return Response.json({ record: toPublicRecord(record, session), created }, { status: created ? 201 : 200 });
  } catch (err) {
    console.error('[api/loss-of-sale/records] POST', err);
    return Response.json({ error: 'Failed to save the loss of sale' }, { status: 500 });
  }
}
