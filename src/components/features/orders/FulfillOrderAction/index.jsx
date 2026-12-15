'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, PackageCheck, Workflow } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import { useOrderFulfillment } from '@/hooks/checkout/useOrderFulfillment';
import { useCart } from '@/hooks/cart/useCart';
import FulfilmentLineSheet from '@/components/features/fulfilment/FulfilmentLineSheet';

const STAGE_GUIDANCE = {
  'New':             'No stock reserved yet — route it to a store that has the piece, allocate stock, or raise a work or purchase order.',
  'PO Generated':    'Purchase order already raised — waiting on vendor delivery.',
  'WO Generated':    'Work order already raised — waiting on in-house production.',
  'Shipped':         'Received back — awaiting quality check before it can be invoiced.',
  'Invoice Pending': 'Marked ready already — try refreshing this screen.',
  'Cancelled':       'This fulfilment line was cancelled — a replacement needs to be raised.',
};

function getStageGuidance(reasonStatusDescription) {
  return STAGE_GUIDANCE[reasonStatusDescription]
    ?? 'Open fulfilment to see where this line is and what can be done next.';
}

/**
 * @param {{ raw: object }} props
 */
export default function FulfillOrderAction({ raw, autoCheck = false }) {
  const router = useRouter();
  const [checked, setChecked] = useState(autoCheck);
  const [showSwitchConfirm, setShowSwitchConfirm] = useState(false);
  const [showFulfilment, setShowFulfilment] = useState(false);
  const cart = useCart();

  const { readyLines, allOpenLines, isLoadingReady, isLoadingAll } = useOrderFulfillment({
    partyId: raw?.party_id,
    enabled: checked,
  });

  if (!raw?.transaction_id || !raw?.party_id) return null;

  const thisOrderReady = readyLines.filter((l) => l.document_no === raw.document_no);
  const thisOrderStatus = allOpenLines.find((l) => l.document_no === raw.document_no);
  const fulfilmentItemId = thisOrderStatus?.fulfilment_item_id ?? null;

  const isLoading = isLoadingReady || isLoadingAll;

  const doLoad = () => {
    const lines = raw.line_items ?? [];
    cart.loadFromOrder({
      order: {
        partyId:       raw.party_id,
        partyName:     raw.party_name,
        mobile:        raw.mobile,
        transactionId: raw.transaction_id,
        documentNo:    raw.document_no,
        promoCodes:    [...new Set((raw.promotion_details ?? []).map((p) => p.promotion_code).filter(Boolean))],
        // The consultant the order was booked by — the invoice's default, as staff asked.
        salesPersonId: raw.sales_person_id ?? raw.employee_id
          ?? lines.find((l) => l.sales_person_id)?.sales_person_id ?? null,
      },
      lines: thisOrderReady,
    });
    router.push('/checkout');
  };

  const handleLoadClick = () => {
    if (!cart.isEmpty && cart.customerId && cart.customerId !== raw.party_id) {
      setShowSwitchConfirm(true);
      return;
    }
    doLoad();
  };

  return (
    <>
      {!checked ? (
        <Button variant="outline" className="w-full gap-2" onClick={() => setChecked(true)}>
          <PackageCheck size={16} aria-hidden="true" />
          Fulfill from Order
        </Button>
      ) : isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-muted px-3 py-2.5 text-sm text-muted-foreground">
          <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          Checking fulfillment status…
        </div>
      ) : thisOrderReady.length > 0 ? (
        <Button variant="premium" className="w-full gap-2" onClick={handleLoadClick}>
          <PackageCheck size={16} aria-hidden="true" />
          Bill now · load {thisOrderReady.length} item{thisOrderReady.length > 1 ? 's' : ''} to invoice
        </Button>
      ) : (
        <div className="rounded-lg border border-border bg-muted px-3 py-2.5 flex flex-col gap-1.5">
          <p className="text-xs text-muted-foreground">
            Not ready to invoice yet
            {thisOrderStatus?.reason_status_description
              ? ` (${thisOrderStatus.reason_status_description})`
              : ''}
            . {getStageGuidance(thisOrderStatus?.reason_status_description)}
          </p>
          {fulfilmentItemId && (
            <Button variant="outline" size="sm" className="w-fit gap-1.5" onClick={() => setShowFulfilment(true)}>
              <Workflow size={14} aria-hidden="true" /> Manage fulfilment
            </Button>
          )}
        </div>
      )}

      {showFulfilment && fulfilmentItemId && (
        <FulfilmentLineSheet fulfilmentItemId={fulfilmentItemId} onClose={() => setShowFulfilment(false)} />
      )}

      <ConfirmDialog
        isOpen={showSwitchConfirm}
        onOpenChange={setShowSwitchConfirm}
        title="Replace current cart?"
        description={`Loading this order will clear your current cart and assign ${raw.party_name ?? 'this order\'s customer'} instead.`}
        confirmLabel="Load Order"
        cancelLabel="Keep Current Cart"
        confirmVariant="default"
        onConfirm={() => { setShowSwitchConfirm(false); doLoad(); }}
        onCancel={() => setShowSwitchConfirm(false)}
      />
    </>
  );
}
