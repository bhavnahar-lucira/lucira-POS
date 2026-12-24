'use client';

import { createContext, useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSelector, useStore } from 'react-redux';
import { useQueryClient } from '@tanstack/react-query';
import { MessageSquareHeart, X } from 'lucide-react';
import { toast } from 'sonner';

import VocForm from '@/components/features/voc/VocForm';
import VocThankYouDialog from '@/components/features/voc/VocThankYouDialog';
import SaleHappenedDialog, { OpenFormDialog } from '@/components/features/lossOfSale/SaleHappenedDialog';
import { getLossOfSaleConfig, recordLossOfSaleAnswer } from '@/services/lossOfSaleService';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useCreateVoc } from '@/hooks/voc/useVoc';
import { getVocToday, recordVocSkip } from '@/services/vocService';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { selectActiveStoreId, selectActiveStoreName } from '@/store/slices/storeSlice';
import {
  selectCartCustomerId, selectCartCustomerName, selectCartCustomerMobile, selectCartCustomerContactMobile,
} from '@/store/slices/cartSlice';

const EndVisitContext = createContext(null);
const OVERLAY_ID = 'voc-end-visit';

/**
 * endVisit(onEnd): before a customer is removed by hand, offers to take their feedback.
 * onEnd (the actual removal) runs after Skip, after the feedback is saved, or straight away when
 * there is nothing to ask (no store, or feedback already given here today).
 *
 * Loss of sale (admin → Loss of Sale; see lib/mongo/lossOfSale.js): when it is on for the store, "Did the sale
 * happen?" is asked first — every time, even when feedback was already given today. Yes → the feedback prompt
 * below, as before (skipped if already given today). No → the store's Google Form opens in a new tab and the visit
 * ends. Off, or its setting fails to load → exactly the feedback flow below, unchanged.
 */
export function useEndCustomerVisit() {
  return useContext(EndVisitContext);
}

export default function VocEndVisitProvider({ children }) {
  const reduxStore = useStore();
  const queryClient = useQueryClient();
  const storeId = useSelector(selectActiveStoreId);
  const storeName = useSelector(selectActiveStoreName);
  const createVoc = useCreateVoc();
  const [visit, setVisit] = useState(null);
  const [checking, setChecking] = useState(false);
  const [recording, setRecording] = useState(false);

  const endVisit = async (onEnd) => {
    const state = reduxStore.getState();
    const partyId = selectCartCustomerId(state);
    if (!partyId || !storeId) return onEnd();
    if (checking || visit) return;

    setChecking(true);
    let today = null;
    let lossOfSale = null;
    try {
      [today, lossOfSale] = await Promise.all([
        queryClient.fetchQuery({
          queryKey: QUERY_KEYS.VOC.TODAY(partyId),
          queryFn: () => getVocToday(partyId),
          staleTime: 0,
        }).catch(() => null), // still offer feedback; Q7 is just left for the manager
        getLossOfSaleConfig().catch(() => null), // can't tell → the usual feedback flow
      ]);
    } finally {
      setChecking(false);
    }

    const customer = {
      party_id: partyId,
      name: selectCartCustomerName(state),
      mobile: selectCartCustomerContactMobile(state) ?? selectCartCustomerMobile(state) ?? null,
      email: null,
    };

    if (lossOfSale?.enabled && lossOfSale.formUrl) {
      setVisit({
        stage: 'sale',
        onEnd,
        purchased: today?.purchased ?? null,
        alreadyGiven: !!today?.alreadyGiven,
        formUrl: lossOfSale.formUrl,
        customer,
      });
      return;
    }

    if (today?.alreadyGiven) {
      toast.info(`${selectCartCustomerName(state) ?? 'This customer'} already gave feedback here today.`);
      return onEnd();
    }

    setVisit({
      stage: 'ask',
      onEnd,
      purchased: today?.purchased ?? null,
      customer,
    });
  };

  // "Did the sale happen?" answered (JC picked, any warning confirmed).
  const answerSale = async ({ saleHappened, jc, warned }) => {
    const current = visit;
    // Opened before any await, while the click still counts as the user's own — otherwise browsers block the tab.
    let tab = null;
    if (!saleHappened) {
      tab = window.open(current.formUrl, '_blank');
      if (tab) tab.opener = null;
    }

    setRecording(true);
    try {
      await recordLossOfSaleAnswer({
        customer: { party_id: current.customer.party_id, name: current.customer.name, mobile: current.customer.mobile },
        jc,
        saleHappened,
        warned,
        formOpened: !!tab,
      });
    } catch (err) {
      toast.error(`The answer could not be saved: ${err.message}`);
    } finally {
      setRecording(false);
    }

    if (!saleHappened) {
      if (tab) {
        toast.success('Loss of sale form opened in a new tab.');
        finish();
      } else {
        setVisit((v) => ({ ...v, stage: 'open-form' }));
      }
      return;
    }
    if (current.alreadyGiven) {
      toast.info(`${current.customer.name ?? 'This customer'} already gave feedback here today.`);
      finish();
      return;
    }
    // The usual feedback prompt; the JC just picked carries into the form.
    setVisit((v) => ({ ...v, stage: 'ask', jc }));
  };

  const finish = () => {
    visit?.onEnd();
    setVisit(null);
  };

  const skip = () => {
    const { customer, stage } = visit ?? {};
    finish();
    if (!customer) return;
    recordVocSkip({ customer: { party_id: customer.party_id, name: customer.name, mobile: customer.mobile }, stage: stage === 'form' ? 'form' : 'prompt' })
      .then(() => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.VOC.ALL() }))
      .catch((err) => console.warn('[voc] recording the skip failed', err.message));
  };

  const handleSubmit = (payload) => {
    createVoc.mutate(
      { customer: visit.customer, ...payload },
      {
        onSuccess: () => setVisit((v) => ({ ...v, stage: 'thanks' })),
        onError: (err) => toast.error(err.message),
      },
    );
  };

  return (
    <EndVisitContext.Provider value={{ endVisit, checking }}>
      {children}

      {visit?.stage === 'sale' && (
        <SaleHappenedDialog
          key={visit.customer.party_id}
          open
          customerName={visit.customer.name ?? 'this customer'}
          storeId={storeId}
          purchased={visit.purchased}
          busy={recording}
          onAnswer={answerSale}
          onCancel={() => setVisit(null)}
        />
      )}
      <OpenFormDialog open={visit?.stage === 'open-form'} formUrl={visit?.formUrl} onDone={finish} />

      <Dialog open={visit?.stage === 'ask'} onOpenChange={(open) => { if (!open) setVisit(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader className="items-center gap-3 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <MessageSquareHeart size={24} aria-hidden="true" />
            </span>
            <DialogTitle>Take {visit?.customer.name}&rsquo;s feedback?</DialogTitle>
            <DialogDescription>
              A quick Voice of Lucira survey before ending this visit. It takes about a minute.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:flex-col">
            <Button type="button" className="h-11 w-full" onClick={() => setVisit((v) => ({ ...v, stage: 'form' }))} autoFocus>
              Take feedback
            </Button>
            <Button type="button" variant="outline" className="h-11 w-full" onClick={skip}>
              Skip &amp; end visit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {visit?.stage === 'form' && createPortal(
        <div
          id={OVERLAY_ID}
          role="dialog"
          aria-modal="true"
          aria-label={`Feedback from ${visit.customer.name}`}
          className="fixed inset-0 z-50 overflow-y-auto bg-background"
        >
          <div className="mx-auto max-w-3xl p-4 pb-8 md:p-6">
            <VocForm
              storeId={storeId}
              scrollerId={OVERLAY_ID}
              initial={{
                ...(visit.jc && { jc: visit.jc }),
                ...(visit.purchased && { answers: { q7: visit.purchased } }),
              }}
              purchasePrefilled={!!visit.purchased}
              isSubmitting={createVoc.isPending}
              onSubmit={handleSubmit}
              header={(
                <div className="mb-3 flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold text-foreground">{visit.customer.name}</p>
                    <p className="truncate text-xs text-muted-foreground">Feedback · {storeName}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-9 shrink-0 gap-1 px-2 text-muted-foreground"
                    onClick={skip}
                    disabled={createVoc.isPending}
                  >
                    <X size={16} aria-hidden="true" /> Close &amp; end visit
                  </Button>
                </div>
              )}
            />
          </div>
        </div>,
        document.body,
      )}

      <VocThankYouDialog customerName={visit?.stage === 'thanks' ? visit.customer.name : null} onDone={finish} />
    </EndVisitContext.Provider>
  );
}
