'use client';

import { useEffect, useState } from 'react';
import { Loader2, CheckCircle2, FileText, Receipt } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { usePaymentModes } from '@/hooks/checkout/usePaymentModes';
import { useBankPosAccounts } from '@/hooks/checkout/useBankPosAccounts';
import { useInvoiceHelpers } from '@/hooks/checkout/useInvoiceHelpers';
import { useOrderAdvance } from '@/hooks/checkout/useOrderAdvance';
import { useTicketAdvances } from '@/hooks/checkout/useTicketAdvances';
import { useCustomerSession } from '@/hooks/customer/useCustomerSession';
import { useNectorCheckoutInfo } from '@/hooks/checkout/useNectorCheckoutInfo';
import { useSelector } from 'react-redux';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import PaymentModeSelector from '../PaymentModeSelector';
import PaymentAmountInput from '../PaymentAmountInput';
import BankPosSelect from '../BankPosSelect';
import { paymentRequiresBank } from '@/lib/checkout/paymentModeRules';
import APP_CONFIG from '@/constants/appConfig';
import tracker from '@/lib/analytics/tracker';
import EVENTS, { WEBENGAGE_EVENTS } from '@/lib/analytics/events';
import { buildPaymentInfoData, pricedRowsToCheckoutItems } from '@/lib/analytics/webengageEvents';
import { selectAppliedPromos } from '@/store/slices/cartSlice';

const NECTOR_DOWN_MESSAGE = 'Loyalty points cannot be applied or redeemed as the server is down.';
const NECTOR_DOWN_TOAST_ID = 'nector-down';

const { LOYALTY_MODE_TYPE } = APP_CONFIG.PAYMENT_MODES;

// useInvoiceHelpers bucket → the balance toggle it shows as (same codes/labels as helperItems below).
const TICKET_ADVANCE_BUCKETS = [
  { bucket: 'creditNote', modeCode: 'CreditNote', label: 'Credit Note' },
  { bucket: 'exchange',   modeCode: 'Exchange',   label: 'Exchange Credit' },
  { bucket: 'oldGold',    modeCode: 'OldGold',    label: 'Old Gold Value' },
  { bucket: 'scheme',     modeCode: 'Scheme',     label: 'Scheme Balance' },
  { bucket: 'advances',   modeCode: 'Advances',   label: 'Advance Paid' },
  { bucket: 'other',      modeCode: 'Other',      label: 'Other Credit' },
];

const inr = (n) => `${APP_CONFIG.CURRENCY.INR_SYMBOL}${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The payment entry key a credit document is applied under — shared with handleHelperToggle's entries. */
const creditKey = (modeCode, row) => row.receipt_id ?? `${modeCode}-${row.transaction_id}`;

function creditDate(row) {
  const d = row.document_date ? new Date(row.document_date) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : null;
}

/**
 * Every credit the customer holds, one row per document — as OrnaVerse's counter lists them ("Choose credits"):
 * document no., what it is and its balance; tap one to apply it, tap again to take it off.
 */
function CreditsCard({ credits, appliedAmounts, onToggle, total }) {
  const available = credits.reduce((sum, c) => sum + (Number(c.row.balance_amount) || 0), 0);
  const applying = credits.reduce((sum, c) => sum + (appliedAmounts.get(creditKey(c.modeCode, c.row)) ?? 0), 0);
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-start gap-2.5 border-b border-border bg-muted/60 px-3.5 py-3">
        <Receipt size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">Choose credits</p>
          <p className="text-xs text-muted-foreground">
            {inr(available)} available · up to {inr(Math.min(available, total))} toward this bill
          </p>
        </div>
      </div>
      <ul className="flex flex-col gap-2 p-2.5">
        {credits.map(({ modeCode, label, row }) => {
          const key = creditKey(modeCode, row);
          const applied = appliedAmounts.get(key);
          const isApplied = applied != null;
          const date = creditDate(row);
          return (
            <li key={`${modeCode}-${key}`}>
              <button
                type="button"
                aria-pressed={isApplied}
                onClick={() => onToggle({ modeCode, label, row })}
                className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring
                  ${isApplied ? 'border-primary/40 bg-primary/5' : 'border-border bg-card hover:bg-muted/60'}`}
              >
                <span className={`flex size-8 shrink-0 items-center justify-center rounded-md ${isApplied ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>
                  {isApplied ? <CheckCircle2 size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-foreground">{row.document_no || label}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[row.document_name || label, date].filter(Boolean).join(' · ')} · Balance {inr(row.balance_amount)}
                  </span>
                </span>
                <span className={`shrink-0 rounded-md px-2 py-1 text-xs font-semibold tabular-nums ${isApplied ? 'bg-primary text-primary-foreground' : 'bg-status-in-stock/10 text-status-in-stock'}`}>
                  {isApplied ? `−${inr(applied)}` : inr(row.balance_amount)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border px-3.5 py-2.5 text-xs text-muted-foreground">
        <span>Tap a credit to apply</span>
        <span>
          Applying <span className="font-semibold text-primary">{inr(applying)}</span> of {inr(total)}
        </span>
      </div>
    </div>
  );
}

/**
 *
 * @param {{
 *   onChange: (payments: object[]) => void,
 *   amountDue?: number, allowPartial?: boolean,
 *   lineItems?: object[], bare?: boolean,
 *   hideHelpers?: boolean, partyId?: number|null,
 *   partyMobile?: string|null, storeId?: number|null,
 *   customModes?: object[]|null,
 *   isPayout?: boolean,        // money leaves the store (Refund): no bank picker, no cash-limit check, "Paid out" labels
 * }} props
 */
export default function CheckoutPaymentSection({
  onChange, amountDue = 0, allowPartial = false, lineItems = [], bare = false,
  hideHelpers = false, partyId, partyMobile, storeId, customModes = null,
  isPayout = false,
}) {
  const collectBank = !isPayout;
  const checkCashLimit = !isPayout;
  const total = amountDue;
  const { paymentModes: defaultModes, isLoading: modesLoading, isError: modesError } = usePaymentModes();
  const paymentModes = customModes ?? defaultModes;
  const { bankPosAccounts } = useBankPosAccounts();
  const sessionCustomer = useCustomerSession();
  const customerId = partyId !== undefined ? partyId : sessionCustomer.customerId;
  const customerMobile = partyMobile !== undefined ? partyMobile : sessionCustomer.customerMobile;
  const activeStoreIdFromRedux  = useSelector(selectActiveStoreId);
  const activeStoreId = storeId ?? activeStoreIdFromRedux;
  const appliedPromos  = useSelector(selectAppliedPromos);

  const helpers = useInvoiceHelpers({
    partyId:         customerId,
    companyId:       checkCashLimit ? activeStoreId : null,
    includeReceipts: !hideHelpers,
  });
  const { orderAdvance, isLoading: orderAdvanceLoading } = useOrderAdvance({ enabled: !hideHelpers });
  const { advances: ticketAdvances, isLoading: ticketAdvancesLoading } = useTicketAdvances({
    enabled: !hideHelpers && partyId === undefined,
    partyId: customerId,
  });
  const loyaltyMode = paymentModes.find((m) => m.modeType === LOYALTY_MODE_TYPE) ?? null;
  const {
    promotion: loyaltyPromotion, isEligible: loyaltyEligible,
    isLoading: loyaltyEligibilityLoading, ineligibleReason, isNectorDown,
  } = useNectorCheckoutInfo(
    {
      mobile: customerMobile, companyId: activeStoreId, partyId: customerId,
      netAmount: total, remainingDue: total, lineItems,
    },
    { enabled: !hideHelpers && !!customerMobile && !!customerId && !!activeStoreId && total > 0 }
  );
  const loyaltyClaimable = (Number(loyaltyPromotion?.coin_value) || 0)
    + (Number(loyaltyPromotion?.credit_value) || 0);
  const loyaltyDisabledReason = isNectorDown
    ? NECTOR_DOWN_MESSAGE
    : !customerMobile
    ? 'Attach a customer to redeem Nector Loyalty'
    : total <= 0
    ? 'Still pricing your cart'
    : loyaltyEligibilityLoading
    ? 'Checking what’s redeemable on this order…'
    : !loyaltyEligible
    ? (ineligibleReason ?? 'Not redeemable on this order yet')
    : null;
  const [payments, setPayments] = useState([]);
  useEffect(() => {
    if (isNectorDown) toast.warning(NECTOR_DOWN_MESSAGE, { id: NECTOR_DOWN_TOAST_ID, duration: Infinity });
    else toast.dismiss(NECTOR_DOWN_TOAST_ID);
  }, [isNectorDown]);
  useEffect(() => () => toast.dismiss(NECTOR_DOWN_TOAST_ID), []);

  const [lastPricedTotal, setLastPricedTotal] = useState(total);
  const [lastLoyaltyQuote, setLastLoyaltyQuote] = useState(null);
  const [autoAppliedAdvanceFor, setAutoAppliedAdvanceFor] = useState(null);
  const [autoAppliedTicketAdvancesFor, setAutoAppliedTicketAdvancesFor] = useState(null);
  const [ticketAdvanceNotice, setTicketAdvanceNotice] = useState(null);
  const dailyCashTaken = helpers.dailyCash?.amount ?? 0;
  const cashHeadroom   = Math.max(0, APP_CONFIG.COMPLIANCE.CASH_DAILY_LIMIT - dailyCashTaken);
  const isCashBlocked  = !helpers.dailyCash?.isLoading && cashHeadroom <= 0;

  const selectedModeIds = payments.filter((p) => p.modeId).map((p) => p.modeId);
  const requiresBank = paymentRequiresBank;

  const handleModeToggle = (modeId) => {
    const selectedMode = paymentModes.find((m) => m.modeId === modeId);
    const isBlockedLoyalty = selectedMode?.modeType === LOYALTY_MODE_TYPE && loyaltyClaimable <= 0;
    const isAdding = !payments.some((p) => p.modeId === modeId) && !isBlockedLoyalty;
    if (isAdding) {
      tracker.trackWebEngage(WEBENGAGE_EVENTS.ADD_PAYMENT_INFO, buildPaymentInfoData({
        value:       total,
        paymentType: selectedMode?.modeName ?? selectedMode?.modeCode ?? null,
        items:       pricedRowsToCheckoutItems(lineItems),
        couponCodes: appliedPromos.map((p) => p.promoCode),
      }));
    }
    setPayments((prev) => {
      const exists = prev.find((p) => p.modeId === modeId);
      if (exists) return prev.filter((p) => p.modeId !== modeId);

      const mode    = paymentModes.find((m) => m.modeId === modeId);
      const isLoyalty = mode?.modeType === LOYALTY_MODE_TYPE;
      if (isLoyalty && loyaltyClaimable <= 0) return prev;

      const nonHelperPaid = prev.filter((p) => !p.isHelper)
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const helperPaid = prev.filter((p) => p.isHelper)
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const remaining = Math.max(0, total - helperPaid - nonHelperPaid);
      const isFirst = prev.filter((p) => !p.isHelper && !p.isCredit).length === 0;

      tracker.track(EVENTS.PAYMENT_SELECTED, {
        modeId,
        modeCode: mode?.modeCode ?? null,
        modeName: mode?.modeName ?? null,
      });

      return [
        ...prev,
        {
          key:      modeId,
          modeId,
          modeCode: mode?.modeCode ?? '',
          modeName: mode?.modeName ?? 'Unknown',
          modeType: mode?.modeType ?? null,
          amount:   isLoyalty ? String(Math.min(remaining, loyaltyClaimable)) : (isFirst ? String(remaining) : ''),
          isHelper: false,
          isCredit: isLoyalty,
          nectorPromotion: isLoyalty ? loyaltyPromotion : null,
          bankPosId: null,
          refNo:    '',
        },
      ];
    });
  };
  function allocateCreditRows(rows, amountToApply) {
    const entries = [];
    let remaining = amountToApply;
    for (const row of rows ?? []) {
      if (remaining <= 0) break;
      const balance = Number(row.balance_amount) || 0;
      if (balance <= 0) continue;
      const take = Math.min(balance, remaining);
      entries.push({ row, amount: take });
      remaining -= take;
    }
    return entries;
  }

  const handleHelperToggle = ({ modeCode, label, amount, rows }) => {
    setPayments((prev) => {
      const exists = prev.some((p) => p.isHelper && p.helperCategory === modeCode);
      if (exists) return prev.filter((p) => !(p.isHelper && p.helperCategory === modeCode));
      const nonHelperPaid = prev.filter((p) => !p.isHelper)
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const helperPaid = prev.filter((p) => p.isHelper)
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const remaining = Math.max(0, total - helperPaid - nonHelperPaid);
      const applyAmount = Math.min(amount, remaining);
      const allocations = allocateCreditRows(rows, applyAmount);
      const entries = allocations.map(({ row, amount: rowAmount }) => ({
        key:            creditKey(modeCode, row),
        modeId:         null,
        modeCode:       row.mode_code,
        modeName:       `${label} (${row.document_no})`,
        amount:         String(rowAmount),
        isHelper:       true,
        helperCategory: modeCode,
        creditRef:      row,
      }));
      return [...prev, ...entries];
    });
  };

  // One credit document on or off (the "Choose credits" list); same entry shape as handleHelperToggle.
  const handleCreditToggle = ({ modeCode, label, row }) => {
    const key = creditKey(modeCode, row);
    setPayments((prev) => {
      if (prev.some((p) => p.isHelper && p.key === key)) return prev.filter((p) => !(p.isHelper && p.key === key));
      const paid = prev.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      const applyAmount = Math.min(Number(row.balance_amount) || 0, Math.max(0, total - paid));
      if (applyAmount <= 0) {
        toast.info('The bill is already covered — take another payment off first.');
        return prev;
      }
      return [...prev, {
        key,
        modeId:         null,
        modeCode:       row.mode_code,
        modeName:       `${label} (${row.document_no})`,
        amount:         String(applyAmount),
        isHelper:       true,
        helperCategory: modeCode,
        creditRef:      row,
      }];
    });
  };

  const handleAmountChange = (key, value) => {
    setPayments((prev) => prev.map((p) => (p.key === key ? { ...p, amount: value } : p)));
  };

  const handleBankChange = (key, bankPosId) => {
    setPayments((prev) => prev.map((p) => (p.key === key ? { ...p, bankPosId } : p)));
  };

  const handleRefNoChange = (key, refNo) => {
    setPayments((prev) => prev.map((p) => (p.key === key ? { ...p, refNo } : p)));
  };
  if (total !== lastPricedTotal) {
    setLastPricedTotal(total);
    setPayments((prev) => {
      const nonHelpers = prev.filter((p) => !p.isHelper && !p.isCredit);
      if (nonHelpers.length !== 1) return prev;
      const helperPaid = prev.filter((p) => p.isHelper || p.isCredit)
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const remaining = Math.max(0, total - helperPaid);
      return prev.map((p) => (!p.isHelper && !p.isCredit ? { ...p, amount: String(remaining) } : p));
    });
  }
  // Applied coins follow Nector's latest quote for the current cart: capped when the bill shrinks (offer,
  // removed item), dropped when it no longer qualifies (min bill / diamond value), then the single other
  // tender is re-balanced. Ignored while a new quote is loading so the row doesn't flicker.
  const loyaltyQuote = loyaltyEligibilityLoading ? lastLoyaltyQuote : String(loyaltyEligible ? loyaltyClaimable : 0);
  if (loyaltyQuote !== lastLoyaltyQuote) {
    setLastLoyaltyQuote(loyaltyQuote);
    setPayments((prev) => {
      const isLoyaltyRow = (p) => !!p.nectorPromotion;
      const row = prev.find(isLoyaltyRow);
      if (!row) return prev;
      const capped = loyaltyEligible && loyaltyClaimable > 0 ? Math.min(Number(row.amount) || 0, loyaltyClaimable) : 0;
      if (capped === (Number(row.amount) || 0) && row.nectorPromotion === loyaltyPromotion) return prev;
      let next = capped > 0
        ? prev.map((p) => (isLoyaltyRow(p) ? { ...p, amount: String(capped), nectorPromotion: loyaltyPromotion } : p))
        : prev.filter((p) => !isLoyaltyRow(p));
      const others = next.filter((p) => !p.isHelper && !p.isCredit);
      if (others.length === 1) {
        const covered = next.filter((p) => p.isHelper || p.isCredit).reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
        next = next.map((p) => (!p.isHelper && !p.isCredit ? { ...p, amount: String(Math.max(0, total - covered)) } : p));
      }
      return next;
    });
  }
  const emittedPayments = payments.map((p) => {
    const mode = paymentModes.find((m) => m.modeId === p.modeId);
    const bankAccount = collectBank && p.bankPosId != null
      ? bankPosAccounts.find((a) => a.id === p.bankPosId)
      : null;
    return {
      key:          p.key,
      modeId:       p.modeId   ?? null,
      modeCode:     p.modeCode ?? '',
      modeName:     p.modeName,
      modeType:     p.modeType ?? mode?.modeType ?? null,
      amount:       Number(p.amount) || 0,
      ledgerId:     bankAccount?.ledgerId ?? mode?.ledgerId ?? null,
      raw:          mode?.raw ?? null,
      bankPosId:    bankAccount?.id ?? null,
      refNo:        p.refNo ?? '',
      creditRef:    p.creditRef ?? null,
      nectorPromotion: p.nectorPromotion ?? null,
    };
  });

  // The order's advance is applied as soon as the bill is priced, as OrnaVerse's own counter does.
  const advanceOrderId = !hideHelpers ? (orderAdvance?.row.transaction_id ?? null) : null;
  if (advanceOrderId && total > 0 && autoAppliedAdvanceFor !== advanceOrderId) {
    setAutoAppliedAdvanceFor(advanceOrderId);
    if (!payments.some((p) => p.helperCategory === 'OrderAdvance')) {
      handleHelperToggle({ modeCode: 'OrderAdvance', label: 'Order Advance', amount: orderAdvance.amount, rows: [orderAdvance.row] });
    }
  }

  // The advance recorded on a ticket (an existing credit chosen on it, or an advance receipt booked against it)
  // is applied once the bill is priced: that exact document only, for no more than the ticket recorded and
  // no more than OrnaVerse still shows left on it. Staff can switch it off like any other balance.
  const ticketAdvancesKey = ticketAdvances.length
    ? ticketAdvances.map((a) => `${a.transactionId}:${a.amount}`).join('|')
    : null;
  if (
    ticketAdvancesKey && total > 0 && customerId && !helpers.isLoading && !ticketAdvancesLoading
    && autoAppliedTicketAdvancesFor !== ticketAdvancesKey
  ) {
    setAutoAppliedTicketAdvancesFor(ticketAdvancesKey);
    const byCategory = new Map();
    const appliedTickets = new Set();
    const picked = new Map(); // one entry per credit document, even if two tickets in the cart recorded the same one
    for (const advance of ticketAdvances) {
      for (const { bucket, modeCode, label } of TICKET_ADVANCE_BUCKETS) {
        const row = (helpers[bucket]?.rows ?? []).find((r) => Number(r.transaction_id) === Number(advance.transactionId)
          && (advance.documentId == null || Number(r.document_id) === Number(advance.documentId)));
        if (!row) continue;
        const rowKey = `${row.document_id}:${row.transaction_id}`;
        const balance = Number(row.balance_amount) || 0;
        const prior = picked.get(rowKey)?.amount ?? 0;
        const usable = Math.min(balance, prior + advance.amount);
        if (usable > 0.009) {
          picked.set(rowKey, { modeCode, label, row, amount: usable });
          appliedTickets.add(advance.ticketNumber);
        }
        break;
      }
    }
    for (const { modeCode, label, row, amount } of picked.values()) {
      const entry = byCategory.get(modeCode) ?? { modeCode, label, amount: 0, rows: [] };
      entry.amount += amount;
      entry.rows.push({ ...row, balance_amount: amount });
      byCategory.set(modeCode, entry);
    }
    const appliedLabels = [];
    for (const entry of byCategory.values()) {
      if (payments.some((p) => p.isHelper && p.helperCategory === entry.modeCode)) continue;
      handleHelperToggle(entry);
      appliedLabels.push(entry.label);
    }
    if (appliedLabels.length) {
      setTicketAdvanceNotice(`Ticket advance applied: ${appliedLabels.join(', ')} (${[...appliedTickets].join(', ')})`);
    }
  }
  useEffect(() => {
    if (ticketAdvanceNotice) toast.success(ticketAdvanceNotice, { id: 'ticket-advance-applied' });
  }, [ticketAdvanceNotice]);

  useEffect(() => {
    onChange?.(emittedPayments);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payments, paymentModes, bankPosAccounts]);

  const balancesApplied = payments.filter((p) => p.isHelper)
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const collectedByMode = payments.filter((p) => !p.isHelper);
  const paidTotal = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const remaining = Math.round((total - paidTotal) * 100) / 100;
  const isBalanced = payments.length > 0 && remaining === 0;

  const helperItems = [
    {
      label: 'Order Advance', code: 'OrderAdvance', loading: orderAdvanceLoading,
      data: orderAdvance ? { amount: orderAdvance.amount, rows: [orderAdvance.row] } : null,
    },
    { label: 'Scheme Balance',  code: 'Scheme',      data: helpers.scheme,     loading: helpers.scheme?.isLoading },
    { label: 'Exchange Credit', code: 'Exchange',    data: helpers.exchange,   loading: helpers.exchange?.isLoading },
    { label: 'Credit Note',     code: 'CreditNote',  data: helpers.creditNote, loading: helpers.creditNote?.isLoading },
    { label: 'Old Gold Value',  code: 'OldGold',     data: helpers.oldGold,    loading: helpers.oldGold?.isLoading },
    { label: 'Advance Paid',    code: 'Advances',    data: helpers.advances,   loading: helpers.advances?.isLoading },
    { label: 'Other Credit',    code: 'Other',       data: helpers.other,      loading: helpers.other?.isLoading },
  ]; // each `data.rows` is the underlying POSReceiptsSelect rows for that bucket — see useInvoiceHelpers.js

  const hasVisibleHelpers = !hideHelpers && customerId && helperItems.some((h) => !h.loading && h.data?.amount > 0);
  // Every credit document, one row each (the order's own advance first), for the "Choose credits" list.
  const creditDocs = helperItems
    .filter((h) => !h.loading)
    .flatMap((h) => (h.data?.rows ?? [])
      .filter((row) => (Number(row.balance_amount) || 0) > 0)
      .map((row) => ({ modeCode: h.code, label: h.label, row })));
  const appliedCreditAmounts = new Map(payments.filter((p) => p.isHelper).map((p) => [p.key, Number(p.amount) || 0]));
  const availableModes = customModes
    ? customModes
    : (hideHelpers
      ? paymentModes.filter((m) => m.modeType !== LOYALTY_MODE_TYPE)
      : paymentModes);

  const Wrapper = bare ? 'div' : 'section';

  return (
    <Wrapper className={bare ? 'flex flex-col gap-3' : 'flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm'}>
      {!hideHelpers && customerId && (
        <div className="flex flex-col gap-2">
          {helpers.isLoading && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground py-1">
              <Loader2 size={12} className="animate-spin" />
              Checking available balances…
            </div>
          )}
          {!helpers.isLoading && hasVisibleHelpers && (
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Credits</p>
          )}
          {!helpers.isLoading && hasVisibleHelpers && (
            <CreditsCard credits={creditDocs} appliedAmounts={appliedCreditAmounts} onToggle={handleCreditToggle} total={total} />
          )}
          {balancesApplied > 0 && (
            <p className="text-xs text-primary font-medium">
              {APP_CONFIG.CURRENCY.INR_SYMBOL}{balancesApplied.toLocaleString('en-IN', { maximumFractionDigits: 2 })} applied to this order
            </p>
          )}
        </div>
      )}

      {hasVisibleHelpers && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <div className="h-px flex-1 bg-border" />
          <span>or pay with</span>
          <div className="h-px flex-1 bg-border" />
        </div>
      )}
      {isCashBlocked ? (
        <p className="rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error">
          This customer has already taken{' '}
          {APP_CONFIG.CURRENCY.INR_SYMBOL}
          {dailyCashTaken.toLocaleString('en-IN', { maximumFractionDigits: 2 })} in cash today,
          so no further cash can be accepted (limit{' '}
          {APP_CONFIG.CURRENCY.INR_SYMBOL}
          {APP_CONFIG.COMPLIANCE.CASH_DAILY_LIMIT.toLocaleString('en-IN')}).
          OrnaVerse may refuse this transaction until the cash total resets tomorrow —
          including when it is paid entirely by another method.
        </p>
      ) : dailyCashTaken > 0 && (
        <p className="text-xs text-muted-foreground">
          Cash available for this customer today:{' '}
          {APP_CONFIG.CURRENCY.INR_SYMBOL}
          {cashHeadroom.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
        </p>
      )}

      <PaymentModeSelector
        paymentModes={availableModes}
        selectedModeIds={selectedModeIds}
        onToggle={handleModeToggle}
        isLoading={customModes ? false : modesLoading}
        isError={customModes ? false : modesError}
        disabledModeIds={loyaltyMode && loyaltyDisabledReason ? [loyaltyMode.modeId] : []}
        disabledReasons={loyaltyMode ? { [loyaltyMode.modeId]: loyaltyDisabledReason } : {}}
      />

      {payments.length > 0 && (
        <div className="flex flex-col gap-2 pt-2 border-t border-border">
          {payments.map((p) => (
            <div key={p.key} className="flex flex-col gap-1.5">
              <PaymentAmountInput
                modeName={p.isCredit ? `${p.modeName} (Credit Applied)` : p.modeName}
                amount={p.amount}
                onChange={(value) => handleAmountChange(p.key, value)}
                readOnly={p.isCredit}
              />
              {requiresBank(p) && (
                <>
                  {collectBank && (
                    <BankPosSelect
                      value={p.bankPosId}
                      onChange={(bankPosId) => handleBankChange(p.key, bankPosId)}
                    />
                  )}
                  <Input
                    value={p.refNo ?? ''}
                    onChange={(e) => handleRefNoChange(p.key, e.target.value)}
                    placeholder={collectBank ? 'Reference number' : 'Reference number (optional)'}
                    className="h-10"
                    aria-label={`Reference for ${p.modeName}`}
                  />
                </>
              )}
            </div>
          ))}

          <div className="flex flex-col gap-1 text-sm pt-2 border-t border-border">
            {balancesApplied > 0 && (
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Balances applied</span>
                <span>−{APP_CONFIG.CURRENCY.INR_SYMBOL}{balancesApplied.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
              </div>
            )}
            {collectedByMode.map((p) => (
              <div key={p.key} className="flex items-center justify-between text-muted-foreground">
                <span>{p.isCredit ? `Credit Applied (${p.modeName})` : `${isPayout ? 'Paid out' : 'Collected'} (${p.modeName})`}</span>
                <span>{APP_CONFIG.CURRENCY.INR_SYMBOL}{(Number(p.amount) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
              </div>
            ))}
            {isBalanced ? (
              <p className="flex items-center gap-1.5 text-status-in-stock font-medium">
                <CheckCircle2 size={14} aria-hidden="true" />
                {isPayout ? 'Fully paid out' : 'Paid in full'}
              </p>
            ) : (
              <div className="flex items-center justify-between font-medium">
                <span className="text-muted-foreground">
                  {remaining < 0
                    ? 'Over total'
                    : allowPartial ? 'Balance on collection' : 'Remaining'}
                </span>
                <span
                  className={
                    remaining < 0
                      ? 'text-status-made-order'
                      : allowPartial ? 'text-foreground/80' : 'text-destructive'
                  }
                >
                  {APP_CONFIG.CURRENCY.INR_SYMBOL}{Math.abs(remaining).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </Wrapper>
  );
}
