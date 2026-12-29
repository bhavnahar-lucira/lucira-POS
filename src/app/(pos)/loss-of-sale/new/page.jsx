'use client';

// New loss of sale record. Two ways in:
//   • "No" to "Did the sale happen?" at the end of a visit — the visit has ended, so the customer and JC come from
//     the pending form (lib/lossOfSale/pending.js). It cannot be skipped: back is blocked here, and every other
//     page sends staff back (VocEndVisitProvider) until it is saved.
//   • "New record" on the Loss of Sale page — for the customer attached in the header.

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSelector } from 'react-redux';
import { ArrowLeft, HandCoins, Loader2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import LossOfSaleForm from '@/components/features/lossOfSale/LossOfSaleForm';
import CustomerAttachedBanner from '@/components/shared/CustomerAttachedBanner';
import ErrorState from '@/components/shared/ErrorState';
import { Button } from '@/components/ui/button';
import { useBackGuard } from '@/contexts/NavigationGuardContext';
import { useCreateLossOfSaleRecord, useLossOfSaleQuestions } from '@/hooks/lossOfSale/useLossOfSale';
import { usePendingLossOfSale } from '@/hooks/lossOfSale/usePendingLossOfSale';
import { clearPending, newClientId } from '@/lib/lossOfSale/pending';
import { selectActiveStoreId, selectActiveStoreName } from '@/store/slices/storeSlice';
import {
  selectCartCustomerId, selectCartCustomerName, selectCartCustomerMobile, selectCartCustomerContactMobile,
} from '@/store/slices/cartSlice';

function BackHeader() {
  return (
    <div className="flex items-center gap-2">
      <Button asChild variant="ghost" size="icon" className="-ml-2 size-9" aria-label="Back to Loss of Sale">
        <Link href="/loss-of-sale"><ArrowLeft size={18} aria-hidden="true" /></Link>
      </Button>
      <p className="text-sm text-muted-foreground">New loss of sale</p>
    </div>
  );
}

export default function NewLossOfSalePage() {
  const router = useRouter();
  const storeId = useSelector(selectActiveStoreId);
  const storeName = useSelector(selectActiveStoreName);
  const cartCustomerId = useSelector(selectCartCustomerId);
  const cartCustomerName = useSelector(selectCartCustomerName);
  const cartMobile = useSelector(selectCartCustomerMobile);
  const cartContactMobile = useSelector(selectCartCustomerContactMobile);
  const pending = usePendingLossOfSale();
  const questions = useLossOfSaleQuestions();
  const createRecord = useCreateLossOfSaleRecord();
  const [manualClientId] = useState(newClientId);

  const fromVisit = !!pending && pending.storeId === storeId;

  // The form a visit owes cannot be left with the back button.
  const guard = useCallback(() => {
    if (!fromVisit) return true;
    toast.error('Please fill in the loss of sale before leaving.');
    return false;
  }, [fromVisit]);
  useBackGuard(guard);

  if (!storeId) {
    return (
      <div className="p-4 md:p-6">
        <div className="rounded-xl border border-border p-6 text-center">
          <p className="text-sm text-muted-foreground">No store selected. Please switch to a store to record a loss of sale.</p>
        </div>
      </div>
    );
  }

  const customer = fromVisit
    ? pending.customer
    : cartCustomerId
      ? { party_id: cartCustomerId, name: cartCustomerName, mobile: cartContactMobile ?? cartMobile ?? null }
      : null;

  if (!customer) {
    return (
      <div className="flex flex-col gap-4 p-4 pb-8 md:p-6">
        <BackHeader />
        <CustomerAttachedBanner
          customerId={null}
          customerName={null}
          emptyMessage="Assign or create the customer from the header to record a loss of sale."
        />
      </div>
    );
  }

  if (questions.isError && !questions.data) {
    return (
      <div className="p-4 md:p-6">
        <ErrorState title="The form could not be loaded." onRetry={() => questions.refetch()} />
      </div>
    );
  }
  if (!questions.data) {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading the form…
      </p>
    );
  }

  const handleSubmit = ({ jc, answers, otherText }) => {
    createRecord.mutate(
      {
        clientId: fromVisit ? pending.clientId : manualClientId,
        eventId: fromVisit ? pending.eventId ?? null : null,
        source: fromVisit ? 'end_visit' : 'manual',
        customer: { party_id: customer.party_id, name: customer.name, mobile: customer.mobile ?? null },
        jc,
        answers,
        otherText,
      },
      {
        onSuccess: () => {
          if (fromVisit) clearPending();
          toast.success(`Loss of sale recorded for ${customer.name}.`);
          router.replace('/loss-of-sale');
        },
        onError: (err) => toast.error(`Not saved: ${err.message}. Please try again.`),
      },
    );
  };

  return (
    <div className="p-4 pb-8 md:p-6">
      <LossOfSaleForm
        key={`${customer.party_id}|${fromVisit ? pending.clientId : manualClientId}`}
        storeId={storeId}
        storeName={storeName}
        customer={customer}
        initialJc={fromVisit ? pending.jc : undefined}
        questions={questions.data.questions}
        isSubmitting={createRecord.isPending}
        onSubmit={handleSubmit}
        notice={fromVisit && (
          <div className="flex items-start gap-3 rounded-xl border border-status-made-order/30 bg-status-made-order/10 p-4 text-sm">
            <TriangleAlert size={18} className="mt-0.5 shrink-0 text-status-made-order" aria-hidden="true" />
            <p className="text-foreground">
              {customer.name}&rsquo;s visit ended without a sale. Fill in this form to continue — it cannot be skipped.
            </p>
          </div>
        )}
        header={(
          <div className="mb-3 flex items-center gap-2">
            {fromVisit ? (
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-status-error/10 text-status-error" aria-hidden="true">
                <HandCoins size={18} />
              </span>
            ) : (
              <Button asChild variant="ghost" size="icon" className="-ml-2 size-9 shrink-0" aria-label="Back to Loss of Sale">
                <Link href="/loss-of-sale"><ArrowLeft size={18} aria-hidden="true" /></Link>
              </Button>
            )}
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-foreground">{customer.name}</p>
              <p className="truncate text-xs text-muted-foreground">Loss of sale · {storeName}</p>
            </div>
          </div>
        )}
      />
    </div>
  );
}
