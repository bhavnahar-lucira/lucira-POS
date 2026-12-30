// Gold rate lock on a POS order, as OrnaVerse's own counter POS does it (its POS Order validateBeforeSave,
// read from its client 2026-12-30):
//   • the threshold is the "Compliance" policy's gold_rate_lock — a percentage (5 live on 2026-12-30);
//   • when the order's receipt_amount is MORE than that share of its net_amount, staff are asked
//     "This Order is eligible for Gold Rate Lock. Do you want to proceed?";
//   • Yes sets is_gold_lock on every jewellery line (base_item_id 11) and saves; No saves unlocked.
// A locked order is billed later at its own gold rate; an unlocked one at that day's rate (SetSalesItems with
// calculate_rates:false prices it either way — see pricingService.priceOrderLinesForInvoice).
import axiosInstance from '@/lib/axios/axiosInstance';
import API from '@/constants/apiEndpoints';

const COMPLIANCE_POLICY_TYPE = 7;
const JEWELLERY_BASE_ITEM_ID = 11;

/**
 * The store's gold rate lock threshold (a percentage), read fresh for every order so a change in OrnaVerse
 * applies at once. 0 when the policy has none — OrnaVerse then never asks, and neither does the POS.
 * @returns {Promise<number>}
 */
export async function getGoldRateLockPercent() {
  const response = await axiosInstance.post(API.COSTING.POLICY_LIST, {
    policy_type: COMPLIANCE_POLICY_TYPE,
    policy_effective_date: new Date().toDateString(),
  });
  const percent = Number(response.data?.Entities?.[0]?.gold_rate_lock);
  return Number.isFinite(percent) && percent > 0 ? percent : 0;
}

/** OrnaVerse's rule: eligible when the advance is MORE than `percent` of the order's net amount. */
export function isGoldRateLockEligible({ receiptAmount, netAmount, percent }) {
  if (!(percent > 0) || !(netAmount > 0)) return false;
  return (receiptAmount / netAmount) * 100 > percent;
}

/** Locks the gold rate on the order's jewellery lines, leaving every other line as it is. */
export function lockGoldRateOnLines(lineItems) {
  return lineItems.map((row) => (row.base_item_id === JEWELLERY_BASE_ITEM_ID ? { ...row, is_gold_lock: true } : row));
}
