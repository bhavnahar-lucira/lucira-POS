// SERVER-ONLY. Checks an OrnaVerse advance receipt (POS Receipt, is_advance) before a ticket records it as its advance.
import { postUpstream } from '@/lib/reports/serverAccess';
import APP_CONFIG from '@/constants/appConfig';

/**
 * The receipt must be an advance for the ticket's customer. The amount is either the receipt's full total (a receipt
 * just booked for this ticket, or one never used) or no more than what is still open on it: a receipt partly used
 * on another bill (e.g. ₹20,000 taken, ₹10,000 used elsewhere) can give the ticket the ₹10,000 left. The open
 * balance is OrnaVerse's own (POSReceiptsSelect, the list checkout pays credits from).
 * @param {object} session
 * @param {{ customer_party_id: number }} ticket
 * @param {number} receiptId
 * @param {number} amount — the advance being recorded
 * @returns {Promise<{ error?: string, status?: number, receipt?: object }>}
 */
export async function verifyAdvanceReceipt(session, ticket, receiptId, amount) {
  let receipt;
  try {
    receipt = (await postUpstream(session, 'Services/POS/Receipt/Retrieve', { EntityId: receiptId }))?.Entity;
  } catch (err) {
    console.error('[ticketing] receipt retrieve', err?.message);
    return { error: 'Could not verify the advance receipt with OrnaVerse. Please try again.', status: 502 };
  }
  if (!receipt || !receipt.is_advance || receipt.party_id !== ticket.customer_party_id || !(amount > 0)) {
    return { error: "The advance receipt doesn't match this customer and amount.", status: 409 };
  }
  if (Math.abs((receipt.total_amount ?? 0) - amount) <= 0.01) return { receipt };

  let rows;
  try {
    rows = (await postUpstream(session, 'Services/POS/POSReceiptsSelect/List', { party_id: ticket.customer_party_id }))?.Entities ?? [];
  } catch (err) {
    console.error('[ticketing] advance balance lookup', err?.message);
    return { error: "Could not check what is left on the advance receipt with OrnaVerse. Please try again.", status: 502 };
  }
  const row = rows.find((r) => r.transaction_id === receiptId && r.document_id === APP_CONFIG.DOCUMENT_TYPES.POS_RECEIPT
    && r.party_id === ticket.customer_party_id);
  const balance = Number(row?.balance_amount) || 0;
  if (amount - balance > 0.01) {
    return {
      error: balance > 0
        ? `Only ₹${balance.toLocaleString('en-IN')} is left on ${receipt.document_no ?? 'this advance receipt'}.`
        : `Nothing is left on ${receipt.document_no ?? 'this advance receipt'}.`,
      status: 409,
    };
  }
  return { receipt };
}
