'use client';

import { useState } from 'react';
import { useSelector } from 'react-redux';
import { toast } from 'sonner';
import { AlertTriangle, CreditCard } from 'lucide-react';
import BottomSheet from '@/components/shared/BottomSheet';
import { sumRealGst } from '@/lib/gst';
import InvoiceReportButton from '@/components/features/checkout/InvoiceReportButton';
import InsuranceSection from '@/components/features/invoices/InsuranceSection';
import CheckoutPaymentSection from '@/components/features/checkout/CheckoutPaymentSection';
import { Button } from '@/components/ui/button';
import { useCancelInvoice } from '@/hooks/invoices/useCancelInvoice';
import { useAddInvoiceReceipt } from '@/hooks/invoices/useAddInvoiceReceipt';
import { usePaymentModes } from '@/hooks/checkout/usePaymentModes';
import { validatePayments } from '@/lib/checkout/paymentModeRules';
import { useOrderHeaderConfig } from '@/hooks/checkout/useOrderHeaderConfig';
import { useInvoiceDetail } from '@/hooks/checkout/useInvoiceDetail';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import { selectIsSuperAdmin } from '@/store/slices/authSlice';
import APP_CONFIG from '@/constants/appConfig';
import { formatAmountOrNull as formatCurrency } from '@/lib/priceUtils';
import { formatDateNumeric } from '@/lib/dateUtils';
import { resolveImageSrc } from '@/lib/resolveImageSrc';
import PhoneLink from '@/components/shared/PhoneLink';

function Row({ label, value, bold, border }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <div className={`flex justify-between ${border ? 'border-t border-border pt-2' : ''}`}>
      <span className="text-muted-foreground">{label}</span>
      <span className={bold ? 'font-bold text-foreground' : 'font-medium text-foreground'}>
        {value}
      </span>
    </div>
  );
}

function InvoiceContent({ raw }) {
  const lineItems = raw?.line_items ?? [];
  const payments = raw?.receipt_details ?? [];
  const gst = sumRealGst(lineItems);

  return (
    <div className="flex flex-col gap-2 text-sm">
      <Row label="Invoice No." value={raw.document_no} />
      <Row label="Date" value={formatDateNumeric(raw.document_date)} />
      <Row label="Customer" value={raw.party_name} />
      <Row label="Mobile" value={raw.mobile ? <PhoneLink phone={raw.mobile} /> : null} />
      <Row label="Email" value={raw.email} />
      <Row label="Store" value={raw.location_name ?? raw.company_name} />
      <Row label="Jewelry Consultant" value={raw.employee_name ?? lineItems.find((l) => l.employee_name)?.employee_name} />

      {lineItems.length > 0 && (
        <div className="border-t border-border pt-2 flex flex-col gap-2">
          <span className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
            Items ({lineItems.reduce((sum, item) => sum + (Number(item.pieces) || 1), 0)})
          </span>
          {lineItems.map((item, i) => {
            const imageSrc = resolveImageSrc(item.image);
            const specs = [
              `Qty ${Number(item.pieces) || 1}`,
              item.item_group_name,
              item.karat_name,
              item.metal_color_name,
              item.weight ? `${item.weight}g` : null,
              item.diamond_weight ? `${item.diamond_weight}ct` : null,
            ].filter(Boolean).join(' · ') || null;

            return (
              <div key={item.transaction_item_id ?? i} className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  {imageSrc && (
                    // eslint-disable-next-line @next/next/no-img-element -- small fixed thumbnail, not worth Next/Image's server-side optimization path here
                    <img
                      src={imageSrc}
                      alt=""
                      className="h-9 w-9 shrink-0 rounded-md border border-border object-cover"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-foreground/80 truncate">{item.item_name}</p>
                    {item.item_code && (
                      <p className="text-xs text-muted-foreground truncate">{item.item_code}</p>
                    )}
                    {specs && (
                      <p className="text-xs text-muted-foreground truncate">{specs}</p>
                    )}
                    {item.special_instructions && (
                      <p className="text-xs text-foreground/70 whitespace-pre-line break-words">
                        <span className="font-medium">Instructions:</span> {item.special_instructions}
                      </p>
                    )}
                  </div>
                </div>
                <span className="font-medium text-foreground shrink-0">
                  {formatCurrency(item.gross_amount ?? item.net_amount)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* sub_total is the pre-tax amount, net_amount the final total —
          gross_amount does not exist on InvoiceRow. */}
      <Row label="Subtotal" value={formatCurrency(raw.sub_total)} border />
      <Row label="Discount" value={raw.discount ? `– ${formatCurrency(raw.discount)}` : null} />
      <Row label="CGST (1.5%)" value={gst && formatCurrency(gst.cgst)} />
      <Row label="SGST (1.5%)" value={gst && formatCurrency(gst.sgst)} />
      <Row label="Total" value={formatCurrency(raw.net_amount)} bold border />
      <Row label="Received" value={formatCurrency(raw.receipt_amount)} />
      <Row
        label="Balance Due"
        value={(raw.balance_amount ?? 0) > 0 ? formatCurrency(raw.balance_amount) : null}
      />

      {payments.length > 0 && (
        <div className="border-t border-border pt-2 flex flex-col gap-1.5">
          <span className="text-muted-foreground text-xs font-medium uppercase tracking-wide">Payments</span>
          {payments.map((p) => (
            <div key={p.receipt_id} className="flex justify-between gap-2">
              <span className="text-foreground/80">
                {p.mode_name}
                {/* Reference number + settling bank/ledger — already saved
                    on every real tender (see documentFields.js's
                    buildReceiptDetails: ref_no, bank_pos) but never shown
                    here before. ledger_name is OrnaVerse's own resolved
                    name for the bank/ledger this settled to, same
                    convention as item_group_name alongside item_group_id
                    elsewhere — no extra lookup needed. */}
                {(p.ledger_name || p.ref_no) && (
                  <span className="block text-xs text-muted-foreground">
                    {[p.ledger_name, p.ref_no ? `Ref: ${p.ref_no}` : null].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
              <span className="font-medium text-foreground">{formatCurrency(p.amount)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CollectPaymentPanel({ raw, onDone, onDismiss }) {
  const storeId = useSelector(selectActiveStoreId);
  const { paymentModes } = usePaymentModes();
  const headerConfig = useOrderHeaderConfig(APP_CONFIG.DOCUMENT_TYPES.POS_INVOICE);
  const addReceipt = useAddInvoiceReceipt({ notify: false });
  const [payments, setPayments] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const balanceDue = Number(raw.balance_amount) || 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const paymentError = validatePayments(payments, { amountDue: balanceDue, allowPartial: true, label: 'the balance due' });
    if (paymentError) return toast.error(paymentError);
    if (!headerConfig.isReady) {
      if (headerConfig.isError) headerConfig.refetch();
      return toast.error('Store configuration is still loading — try again in a moment.');
    }

    // InvoiceReceipt/Create takes one payment mode per receipt, so each tender is its own receipt.
    setSubmitting(true);
    const recorded = [];
    try {
      for (const p of payments) {
        const mode = paymentModes.find((m) => m.modeId === p.modeId);
        await addReceipt.mutateAsync({
          transactionId: raw.transaction_id,
          partyId: raw.party_id,
          companyId: storeId,
          financialYearId: headerConfig.financialYearId,
          mode: {
            modeId: p.modeId,
            modeCode: p.modeCode,
            modeName: p.modeName,
            ledgerId: p.ledgerId ?? mode?.ledgerId ?? null,
            raw: p.raw ?? mode?.raw,
          },
          amount: Number(p.amount),
          bankPos: p.bankPosId ?? undefined,
          refNo: p.refNo?.trim() || undefined,
        });
        recorded.push(p);
      }
      toast.success(`Payment of ${formatCurrency(recorded.reduce((s, p) => s + Number(p.amount), 0))} recorded.`);
      onDone();
    } catch (err) {
      const failed = payments[recorded.length];
      const reason = err?.response?.data?.Error?.Message ?? err?.message ?? 'OrnaVerse rejected it';
      if (recorded.length) {
        toast.error(`${recorded.map((p) => `${p.modeName} ${formatCurrency(p.amount)}`).join(', ')} recorded, but ${failed?.modeName ?? 'the next payment'} failed: ${reason}. The balance is refreshed — collect the rest again.`);
        onDone();
      } else {
        toast.error(`Payment not recorded: ${reason}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="rounded-xl border border-border bg-card p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">Collect Payment</p>
        <span className="text-xs text-muted-foreground">Balance: {formatCurrency(balanceDue)}</span>
      </div>

      <CheckoutPaymentSection
        bare
        hideHelpers
        allowPartial={true}
        amountDue={balanceDue}
        onChange={setPayments}
        partyId={raw.party_id}
        partyMobile={raw.mobile}
        storeId={storeId}
      />

      <div className="flex gap-2 mt-2">
        <Button type="submit" size="sm" className="flex-1" disabled={submitting || !payments.length}>
          {submitting ? 'Recording…' : 'Record Payment'}
        </Button>
        <Button type="button" variant="outline" size="sm" className="flex-1" onClick={onDismiss} disabled={submitting}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// ── Cancel confirmation inline banner — identical to OrderDetailSheet's ─
function CancelConfirmBanner({ onConfirm, onDismiss, isPending }) {
  return (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 flex flex-col gap-3">
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={16} className="shrink-0 text-destructive mt-0.5" />
        <p className="text-sm text-destructive font-medium">
          Cancel this invoice? This cannot be undone.
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          variant="destructive"
          size="sm"
          className="flex-1"
          disabled={isPending}
          onClick={onConfirm}
        >
          {isPending ? 'Cancelling…' : 'Yes, Cancel Invoice'}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="flex-1"
          disabled={isPending}
          onClick={onDismiss}
        >
          Keep Invoice
        </Button>
      </div>
    </div>
  );
}

/**
 * @param {{
 *   invoice: object | null,  // normalized invoice from useInvoiceList (with .raw)
 *   isOpen: boolean,
 *   onClose: () => void,
 * }} props
 */
// Cancel Invoice is hidden for now; set to true to bring the button back (the cancel flow below is unchanged).
const SHOW_CANCEL_INVOICE = false;

export default function InvoiceDetailSheet({ invoice, isOpen, onClose }) {
  const { invoice: invoiceDetail } = useInvoiceDetail(invoice?.raw?.transaction_id ?? null);
  const raw = invoiceDetail ?? invoice?.raw;
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [showCollectPayment, setShowCollectPayment] = useState(false);

  const cancelInvoiceMutation = useCancelInvoice();
  // Cancelling is for the super admin login only (the proxy refuses it for store logins too).
  const isSuperAdmin = useSelector(selectIsSuperAdmin);

  const handleClose = () => {
    setShowCancelConfirm(false);
    setShowCollectPayment(false);
    onClose();
  };

  const hasBalance = !!(raw && (raw.balance_amount ?? 0) > 0 && raw.transaction_id);
  const isCancellable = SHOW_CANCEL_INVOICE && isSuperAdmin && !!(raw && raw.transaction_id);

  const handleConfirmCancel = async () => {
    if (!raw?.transaction_id) return;
    await cancelInvoiceMutation.mutateAsync(raw.transaction_id);
    setShowCancelConfirm(false);
    handleClose();
  };

  return (
    <BottomSheet isOpen={isOpen} onClose={handleClose} title="Invoice">
      {raw ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <InvoiceContent raw={raw} />
          </div>

          <InvoiceReportButton transactionId={raw.transaction_id} />

          {/* Olocker insurance — offered once the invoice exists, since a
                policy is issued against a real invoice number and its line
                serial. Hidden entirely while the cancel/payment panels are
                open so the sheet never shows two competing actions. */}
          {!showCancelConfirm && !showCollectPayment && (
            <InsuranceSection raw={raw} />
          )}

          {hasBalance && !showCollectPayment && !showCancelConfirm && (
            <Button
              variant="outline"
              className="w-full gap-2"
              onClick={() => setShowCollectPayment(true)}
            >
              <CreditCard size={16} />
              Collect Payment
            </Button>
          )}

          {showCollectPayment && (
            <CollectPaymentPanel
              raw={raw}
              onDone={() => setShowCollectPayment(false)}
              onDismiss={() => setShowCollectPayment(false)}
            />
          )}

          {isCancellable && !showCancelConfirm && !showCollectPayment && (
            <Button
              variant="outline"
              className="w-full border-destructive/40 text-destructive hover:bg-destructive/5 hover:text-destructive"
              onClick={() => setShowCancelConfirm(true)}
            >
              Cancel Invoice
            </Button>
          )}

          {isCancellable && showCancelConfirm && (
            <CancelConfirmBanner
              onConfirm={handleConfirmCancel}
              onDismiss={() => setShowCancelConfirm(false)}
              isPending={cancelInvoiceMutation.isPending}
            />
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground text-center py-4">
          Invoice details unavailable.
        </p>
      )}
    </BottomSheet>
  );
}
