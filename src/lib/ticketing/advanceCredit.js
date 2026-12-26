// SERVER-ONLY. A ticket's advance can be an existing OrnaVerse credit the customer already holds — a credit
// note (POS Return), exchange or buyback credit, old gold bought from the customer (URD purchase), or a scheme
// balance — instead of a newly booked advance receipt. Nothing is
// created in OrnaVerse: the credit stays on the customer's account and is applied against the order at
// checkout (it appears there among the customer's credits). This only records, on the ticket, which credit
// counts as the advance, after checking it with OrnaVerse.
import { postUpstream } from '@/lib/reports/serverAccess';
import APP_CONFIG from '@/constants/appConfig';

const { RETURN, EXCHANGE, BUYBACK, SCHEME_ENROLLMENT, URD_PURCHASE } = APP_CONFIG.DOCUMENT_TYPES;
// The same credits checkout lets the customer pay with (useInvoiceHelpers' credit note / exchange / old gold / scheme buckets).
export const ADVANCE_CREDIT_DOCUMENT_IDS = new Set([RETURN, EXCHANGE, BUYBACK, SCHEME_ENROLLMENT, URD_PURCHASE]);

/**
 * @param {object} session
 * @param {{ customer_party_id: number }} ticket
 * @param {{ transaction_id: number, document_id: number }} credit
 * @param {number} amount — the advance being recorded (may be less than the credit's balance)
 * @returns {Promise<{ error?: string, status?: number, credit?: object }>}
 */
export async function verifyAdvanceCredit(session, ticket, credit, amount) {
  if (!ADVANCE_CREDIT_DOCUMENT_IDS.has(credit.document_id)) {
    return { error: 'Only a credit note, exchange or buyback credit, old gold (URD) credit, or a scheme balance can be used as the advance.', status: 409 };
  }
  let rows;
  try {
    rows = (await postUpstream(session, 'Services/POS/POSReceiptsSelect/List', { party_id: ticket.customer_party_id }))?.Entities ?? [];
  } catch (err) {
    console.error('[ticketing] credit lookup', err?.message);
    return { error: "Could not check the customer's credit with OrnaVerse. Please try again.", status: 502 };
  }
  const row = rows.find((r) => r.transaction_id === credit.transaction_id && r.document_id === credit.document_id
    && r.party_id === ticket.customer_party_id);
  if (!row) return { error: "That credit isn't available for this customer any more.", status: 409 };
  const balance = Number(row.balance_amount) || 0;
  if (amount - balance > 0.01) {
    return { error: `Only ₹${balance.toLocaleString('en-IN')} is left on ${row.document_no}.`, status: 409 };
  }
  return {
    credit: {
      kind: 'credit',
      transaction_id: row.transaction_id,
      document_id: row.document_id,
      document_no: row.document_no ?? null,
      document_name: row.document_name ?? null,
      document_date: row.document_date ?? null,
      amount,
    },
  };
}
