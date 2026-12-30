'use client';

import { useState } from 'react';
import { useSelector } from 'react-redux';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Ban, Loader2, PackageCheck, ReceiptText, Wallet } from 'lucide-react';

import BottomSheet from '@/components/shared/BottomSheet';
import { sumRealGst } from '@/lib/gst';
import InvoiceReportButton from '@/components/features/checkout/InvoiceReportButton';
import FulfillOrderAction from '@/components/features/orders/FulfillOrderAction';
import { Button } from '@/components/ui/button';
import { useCancelOrder } from '@/hooks/orders/useCancelOrder';
import { getOrderUnusedAdvance, ORDER_ADVANCE_CANCEL_CHOICE } from '@/services/orderService';
import { useOrderDetail } from '@/hooks/checkout/useOrderDetail';
import { useInvoiceDetail } from '@/hooks/checkout/useInvoiceDetail';
import APP_CONFIG from '@/constants/appConfig';
import { formatAmountOrNull as formatCurrency } from '@/lib/priceUtils';
import { formatDateNumeric } from '@/lib/dateUtils';
import { resolveImageSrc } from '@/lib/resolveImageSrc';
import PhoneLink from '@/components/shared/PhoneLink';
import WorkflowStatusSection from '@/components/features/workflow/WorkflowStatusSection';
import { selectIsSuperAdmin } from '@/store/slices/authSlice';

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

const STATUS_LABELS = {
  paid: 'Paid',
  partial: 'Partially Paid',
  due: 'Payment Due',
  invoiced: 'Invoiced',
  part_invoiced: 'Part invoiced',
  cancelled: 'Cancelled',
  draft: 'Draft',
};

function OrderContent({ raw, status }) {
  if (!raw) return null;

  const lineItems = raw.line_items ?? [];
  const payments = raw.receipt_details ?? [];
  const gst = sumRealGst(lineItems);

  return (
    <div className="flex flex-col gap-2 text-sm">
      <Row label="Order No." value={raw.document_no} />
      <Row label="Date" value={formatDateNumeric(raw.document_date)} />
      <Row label="Customer" value={raw.party_name} />
      <Row label="Mobile" value={raw.mobile ? <PhoneLink phone={raw.mobile} /> : null} />
      <Row label="Email" value={raw.email} />
      <Row label="Store" value={raw.company_name} />
      <Row label="Jewelry Consultant" value={raw.employee_name ?? lineItems.find((l) => l.employee_name)?.employee_name} />
      <Row label="Status" value={STATUS_LABELS[status] ?? null} />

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
                    {item.delivery_date && (
                      <p className="text-xs text-muted-foreground">
                        Delivery by {formatDateNumeric(item.delivery_date)}
                      </p>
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
          gross_amount does not exist on OrderRow. */}
      <Row label="Subtotal" value={formatCurrency(raw.sub_total)} border />
      <Row label="Discount" value={raw.discount ? `– ${formatCurrency(raw.discount)}` : null} />
      <Row label="CGST (1.5%)" value={gst && formatCurrency(gst.cgst)} />
      <Row label="SGST (1.5%)" value={gst && formatCurrency(gst.sgst)} />
      <Row label="Total" value={formatCurrency(raw.net_amount)} bold border />
      <Row label="Received" value={formatCurrency(raw.receipt_amount)} />
      <Row
        label="Balance Due"
        value={status !== 'invoiced' && status !== 'part_invoiced' && (raw.balance_amount ?? 0) > 0 ? formatCurrency(raw.balance_amount) : null}
      />

      {payments.length > 0 && (
        <div className="border-t border-border pt-2 flex flex-col gap-1.5">
          <span className="text-muted-foreground text-xs font-medium uppercase tracking-wide">Payments</span>
          {payments.map((p, i) => (
            <div key={p.receipt_id ?? i} className="flex justify-between gap-2">
              <span className="text-foreground/80">{p.mode_name}</span>
              <span className="font-medium text-foreground">{formatCurrency(p.amount)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Before cancelling, OrnaVerse asks how much paid advance the order still holds. If any, the user picks what
// happens to it (the same two choices as OrnaVerse's "Unused Order Advance" dialog) — the cancel fails without one.
function CancelConfirmBanner({ transactionId, onConfirm, onDismiss, isPending }) {
  const { data: unusedAdvance, isLoading, isError, refetch } = useQuery({
    queryKey: ['order-unused-advance', transactionId],
    queryFn: () => getOrderUnusedAdvance(transactionId),
    enabled: !!transactionId,
    staleTime: 0,
    gcTime: 0,
  });
  const hasAdvance = (unusedAdvance ?? 0) > 0;

  return (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 flex flex-col gap-3">
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={16} className="shrink-0 text-destructive mt-0.5" aria-hidden="true" />
        <p className="text-sm text-destructive font-medium">
          Cancel this order? This cannot be undone.
        </p>
      </div>

      {isLoading && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Checking the advance paid on this order…
        </p>
      )}

      {isError && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
          <span>Couldn’t check the advance paid on this order.</span>
          <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
        </div>
      )}

      {!isLoading && !isError && hasAdvance && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/70 px-3 py-2">
            <span className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Wallet size={15} aria-hidden="true" /> Unused advance
            </span>
            <span className="text-sm font-semibold tabular-nums text-foreground">{formatCurrency(unusedAdvance)}</span>
          </div>
          <p className="text-xs text-muted-foreground">Choose what happens to this advance:</p>
          <button
            type="button"
            disabled={isPending}
            onClick={() => onConfirm(ORDER_ADVANCE_CANCEL_CHOICE.POS_RECEIPT)}
            className="flex min-h-11 items-start gap-2.5 rounded-lg border border-border bg-background px-3 py-2 text-left transition-colors hover:border-destructive/40 hover:bg-destructive/5 disabled:opacity-60"
          >
            <ReceiptText size={16} className="mt-0.5 shrink-0 text-foreground" aria-hidden="true" />
            <span>
              <span className="block text-sm font-semibold text-foreground">POS Receipt</span>
              <span className="block text-xs text-muted-foreground">Creates a posted advance receipt the customer can use on any bill.</span>
            </span>
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={() => onConfirm(ORDER_ADVANCE_CANCEL_CHOICE.REFUND_CREDIT)}
            className="flex min-h-11 items-start gap-2.5 rounded-lg border border-border bg-background px-3 py-2 text-left transition-colors hover:border-destructive/40 hover:bg-destructive/5 disabled:opacity-60"
          >
            <Wallet size={16} className="mt-0.5 shrink-0 text-foreground" aria-hidden="true" />
            <span>
              <span className="block text-sm font-semibold text-foreground">Refund Credit</span>
              <span className="block text-xs text-muted-foreground">Moves the advance to the customer’s wallet credit — usable for a refund only.</span>
            </span>
          </button>
          {isPending && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Cancelling…
            </p>
          )}
        </div>
      )}

      <div className="flex gap-2">
        {!isLoading && !isError && !hasAdvance && (
          <Button
            variant="destructive"
            size="sm"
            className="flex-1"
            disabled={isPending}
            onClick={() => onConfirm()}
          >
            {isPending ? 'Cancelling…' : 'Yes, Cancel Order'}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="flex-1"
          disabled={isPending}
          onClick={onDismiss}
        >
          Keep Order
        </Button>
      </div>
    </div>
  );
}

export default function OrderDetailSheet({ order, isOpen, onClose, readyLines = null }) {
  const isInvoice = order?.documentType === 'invoice';

  // Order/List and Invoice/List (what feeds every list this sheet is opened
  // from — /orders, the customer profile, the dashboard's Recent Orders)
  // never include line_items/full tax+item detail, only header summary
  // fields — confirmed live (2026-09-29): only Retrieve returns them.
  // Reported directly: "no product data visible... unsure what exactly the
  // payment is made for". Re-fetches the ONE full document by its
  // transaction_id as soon as the sheet opens for it; react-query caches by
  // id so re-opening the same order/invoice is instant on repeat views.
  const { order: orderDetail } = useOrderDetail(!isInvoice ? order?.orderId : null);
  const { invoice: invoiceDetail } = useInvoiceDetail(isInvoice ? order?.orderId : null);

  // Falls back to the summary row while the detail fetch is in flight (or if
  // it fails) so the sheet never shows nothing — it just upgrades in place
  // once the full record lands.
  const raw = orderDetail ?? invoiceDetail ?? order?.raw ?? null;
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  const cancelOrderMutation = useCancelOrder();
  // Cancelling is for the super admin login only; store logins never see it (the proxy refuses it too).
  const isSuperAdmin = useSelector(selectIsSuperAdmin);

  const handleClose = () => {
    setShowCancelConfirm(false);
    onClose();
  };

  // Only for the 'order' document type — this sheet also renders Invoice-origin rows (see useAllOrders), which
  // must not be cancelled via the Order endpoint. No balance condition: OrnaVerse lets a fully paid order be
  // cancelled too (its only gate is the POS:Order:Cancel permission), and a paid-in-full made-to-order booking
  // could otherwise never be cancelled from the POS (HO-RPO-12-26-00023, 2026-12-30).
  //
  // Also requires order.status !== 'cancelled' — reported directly
  // (2026-10-05): OrnaVerse doesn't zero out balance_amount on cancel, so
  // without this check the button stayed visible after a successful cancel
  // and clicking it again just failed with "order is already cancelled".
  const isCancelled = order?.status === 'cancelled';
  const isInvoiced = order?.status === 'invoiced';
  const isPartInvoiced = order?.status === 'part_invoiced';
  const isCancellable = !!(
    isSuperAdmin && raw && order?.documentType !== 'invoice' && !isCancelled && !isInvoiced && !isPartInvoiced && raw.transaction_id
  );

  // Fulfillment doesn't require an outstanding balance (an order can be
  // fully paid and still await a made-to-order piece); same document-type
  // guard as Cancel. Also excludes cancelled orders — found live (2026-10-05)
  // alongside the Cancel-button bug: a cancelled order still showed "Fulfill
  // from Order", same root cause (no status check).
  const isFulfillable = !!(raw && order?.documentType !== 'invoice' && !isCancelled && !isInvoiced && raw.transaction_id);

  const handleConfirmCancel = async (advanceChoice) => {
    if (!raw?.transaction_id) return;
    try {
      await cancelOrderMutation.mutateAsync({ transactionId: raw.transaction_id, advanceChoice });
    } catch {
      return; // the hook already shows OrnaVerse's reason; keep the sheet open so it can be retried
    }
    setShowCancelConfirm(false);
    handleClose();
  };

  // 'invoice' rows print through document type 54, 'order' rows through 53.
  const printDocumentId = order?.documentType === 'invoice'
    ? APP_CONFIG.DOCUMENT_TYPES.POS_INVOICE
    : APP_CONFIG.DOCUMENT_TYPES.POS_ORDER;
  const printDocumentLabel = order?.documentType === 'invoice' ? 'Invoice' : 'Order';

  return (
    <BottomSheet isOpen={isOpen} onClose={handleClose} title="Order">
      {raw ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <OrderContent raw={raw} status={order?.status} />
          </div>

          {order?.documentType !== 'invoice' && raw.document_no && <WorkflowStatusSection documentNo={raw.document_no} />}

          <InvoiceReportButton
            transactionId={raw.transaction_id}
            documentId={printDocumentId}
            documentLabel={printDocumentLabel}
          />

          {isFulfillable && <FulfillOrderAction key={`${raw?.transaction_id}-${readyLines?.length > 0}`} raw={raw} autoCheck={readyLines?.length > 0} />}

          {isCancelled && (
            <div className="rounded-xl border border-border bg-muted/40 p-3 flex items-center gap-2 text-sm text-muted-foreground">
              <Ban size={16} className="shrink-0" aria-hidden="true" />
              This order has been cancelled.
            </div>
          )}

          {isInvoiced && (
            <div className="rounded-xl border border-border bg-muted/40 p-3 flex items-center gap-2 text-sm text-muted-foreground">
              <PackageCheck size={16} className="shrink-0" aria-hidden="true" />
              This order has been invoiced. The balance was settled on the invoice.
            </div>
          )}

          {isPartInvoiced && (
            <div className="rounded-xl border border-border bg-muted/40 p-3 flex items-center gap-2 text-sm text-muted-foreground">
              <PackageCheck size={16} className="shrink-0" aria-hidden="true" />
              Part of this order has been invoiced. The remaining items are still to be billed.
            </div>
          )}

          {isCancellable && !showCancelConfirm && (
            <Button
              variant="outline"
              className="w-full border-destructive/40 text-destructive hover:bg-destructive/5 hover:text-destructive"
              onClick={() => setShowCancelConfirm(true)}
            >
              Cancel Order
            </Button>
          )}

          {isCancellable && showCancelConfirm && (
            <CancelConfirmBanner
              transactionId={raw.transaction_id}
              onConfirm={handleConfirmCancel}
              onDismiss={() => setShowCancelConfirm(false)}
              isPending={cancelOrderMutation.isPending}
            />
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground text-center py-4">
          Order details unavailable.
        </p>
      )}
    </BottomSheet>
  );
}
