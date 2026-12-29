'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'motion/react';
import { useSelector } from 'react-redux';
import { toast } from 'sonner';
import { Bell, BellOff, Truck, ClipboardCheck, PhoneCall, Store } from 'lucide-react';

import { Button } from '@/components/ui/button';
import BottomSheet from '@/components/shared/BottomSheet';
import TicketNotificationsList from '@/components/features/ticketing/TicketNotificationsList';
import { EventRow } from '@/components/features/dashboard/UpcomingEventsCard';
import { useTicketNotifications } from '@/hooks/ticketing/useTickets';
import { useUpcomingEvents } from '@/hooks/dashboard/useUpcomingEvents';
// import { usePendingBranchIns, usePendingTransferApprovals } from '@/hooks/branchTransfer/useBranchTransfer';
import { formatAmountOrDash } from '@/lib/priceUtils';
import { useBuyerFollowUps } from '@/hooks/buyers/useBuyerCalls';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import { formatCallTime } from '@/lib/buyers/buyerCallDisplay';
import { primeNotificationSound, playNotificationSound, takeLoginChime } from '@/lib/notificationSound';

const SEEN_KEY = 'pos.ticketNotificationsSeen';
// Notifications that already rang, so each one chimes once (and not again in another tab or after a reload).
const ANNOUNCED_KEY = 'pos.notificationsAnnounced';
const ANNOUNCED_MAX = 500;
const SHAKE = { rotate: [0, -16, 14, -10, 8, -4, 0] };

// Overdue reminders and future birthdays are excluded: they are not news, so they never make the bell shake.
const NO_TRANSFERS = [];
const NO_APPROVAL_FEED = { approvals: [], isApprover: false };

function newsKeys(data, todayEvents, transfers, approvalNews, followUps) {
  const today = new Date().toDateString();
  return [
    ...followUps.map((f) => `followup:${f.id}`),
    ...approvalNews.map((a) => `approval:${a.id}:${a.status}`),
    ...transfers.map((t) => `transfer:${t.transaction_id}`),
    ...todayEvents.map((e) => `${e.type}:${e.partyId}:${today}`),
    ...(data?.g2dShared ?? []).map((t) => `g2d:${t.item_id ?? t.ticket_number}`),
    ...(data?.g2dNotPossible ?? []).map((t) => `${t.not_possible?.kind === 'returned' ? 'returned' : 'notpossible'}:${t.item_id ?? t.ticket_number}:${t.not_possible?.count ?? 1}`),
    ...(data?.designReady ?? []).map((t) => `design:${t.item_id ?? t.ticket_number}:${t.latest_design_label}`),
    ...(data?.finalReceived ?? []).map((t) => `final:${t.ticket_number}`),
    ...(data?.readyToConfirm ?? []).map((t) => `confirm:${t.ticket_number}`),
    ...(data?.newComments ?? []).map((t) => `comment:${t.ticket_number}:${t.comment_id}`),
    ...(data?.hoOnHold ?? []).map((t) => `hold:${t.hold_id}`),
    ...(data?.hoResumed ?? []).map((t) => `resumed:${t.hold_id}`),
    ...(data?.hoDelayed ?? []).map((t) => `delayed:${t.ticket_number}:${t.step_key}`),
  ];
}

function readSeen() {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}

function readAnnounced() {
  try {
    return JSON.parse(localStorage.getItem(ANNOUNCED_KEY) ?? '[]');
  } catch {
    return [];
  }
}

function writeAnnounced(keys) {
  try {
    localStorage.setItem(ANNOUNCED_KEY, JSON.stringify(keys.slice(-ANNOUNCED_MAX)));
  } catch {}
}

function writeSeen(keys) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(keys));
  } catch {}
}

function TransferNotices({ transfers, onNavigate }) {
  if (!transfers.length) return null;
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Branch transfers</h3>
      <div className="flex flex-col gap-2">
        {transfers.map((t) => (
          <Link
            key={t.transaction_id}
            href={`/branch-transfer?tab=receive&in=${t.transaction_id}`}
            onClick={onNavigate}
            className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 transition-colors hover:shadow-sm dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
          >
            <Truck size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <strong>{t.party_display_name ?? t.party_name ?? 'Another branch'}</strong> has sent{' '}
              {t.pieces ?? 0} {t.pieces === 1 ? 'piece' : 'pieces'} ({t.document_no}
              {t.net_amount ? ` · ${formatAmountOrDash(t.net_amount)}` : ''}), kindly receive and authorise it.
            </span>
            <span className="shrink-0 text-xs font-semibold">Receive</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function ApprovalNotices({ approvals, isApprover, onNavigate }) {
  if (!approvals.length) return null;
  const line = (a) => {
    const what = `${a.kind === 'send' ? 'send' : 'receive'} ${a.document_no ?? 'transfer'}${a.pieces != null ? ` (${a.pieces} pc)` : ''}`;
    if (isApprover) return <><strong>{a.store_code ?? 'A store'}</strong> needs approval to {what}{a.counterparty ? ` · ${a.kind === 'send' ? 'to' : 'from'} ${a.counterparty}` : ''}.</>;
    if (a.status === 'approved') return <>HO approved: {what}{a.kind === 'receive' ? ' — you can now authorise the receipt.' : ' — it is posted and in transit.'}</>;
    return <>HO rejected: {what}{a.reason ? ` — ${a.reason}` : ''}.</>;
  };
  const href = (a) => (isApprover ? '/branch-transfer?tab=approvals' : a.kind === 'receive' ? `/branch-transfer?tab=receive&in=${a.transaction_id}` : '/branch-transfer?tab=send');
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{isApprover ? 'Transfer approvals' : 'HO decisions'}</h3>
      <div className="flex flex-col gap-2">
        {approvals.map((a) => (
          <Link
            key={`${a.id}-${a.status}`}
            href={href(a)}
            onClick={onNavigate}
            className={`flex items-start gap-3 rounded-xl border p-3 text-sm transition-colors hover:shadow-sm ${a.status === 'rejected'
              ? 'border-destructive/40 bg-destructive/5 text-destructive'
              : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'}`}
          >
            <ClipboardCheck size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">{line(a)}</span>
            <span className="shrink-0 text-xs font-semibold">{isApprover ? 'Review' : 'Open'}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function FollowUpNotices({ followUps, onNavigate }) {
  if (!followUps.length) return null;
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Buyer follow-ups</h3>
      <div className="flex flex-col gap-2">
        {followUps.map((f) => {
          const isVisit = !f.followUpAt;
          const Icon = isVisit ? Store : PhoneCall;
          return (
            <Link
              key={f.id}
              href={f.customerId != null ? `/buyers/${f.customerId}` : '/frejun'}
              onClick={onNavigate}
              className="flex items-start gap-3 rounded-xl border border-border bg-card p-3 text-sm transition-colors hover:shadow-sm"
            >
              <Icon size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <strong>{f.jcName ?? 'JC'}</strong>
                {isVisit ? ': store visit by ' : ': call back '}
                <strong>{f.customerName ?? 'customer'}</strong>
                {' · '}{formatCallTime(isVisit ? f.visitAt : f.followUpAt)}
                {f.notes ? <span className="mt-0.5 block text-xs text-muted-foreground line-clamp-2">{f.notes}</span> : null}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function EventSection({ title, events, onSelect }) {
  if (!events.length) return null;
  return (
    <section className="mt-5 first:mt-0">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <div className="divide-y divide-border">
        {events.map((event) => (
          <EventRow key={`${event.type}-${event.partyId}`} event={event} onSelect={() => onSelect(event)} />
        ))}
      </div>
    </section>
  );
}

export default function NotificationBell() {
  const router = useRouter();
  const { data } = useTicketNotifications();
  const events = useUpcomingEvents();
  const birthdays = events.birthdays.filter((e) => e.daysUntil >= 0);
  const anniversaries = events.anniversaries.filter((e) => e.daysUntil >= 0);
  // Branch Transfer is not live yet: no polling from the bell until it is.
  // const transfers = usePendingBranchIns();
  // const approvalFeed = usePendingTransferApprovals();
  const transfers = NO_TRANSFERS;
  const approvalFeed = NO_APPROVAL_FEED;
  const approvalNews = approvalFeed.isApprover
    ? approvalFeed.approvals.filter((a) => a.status === 'pending')
    : approvalFeed.approvals.filter((a) => a.status === 'approved' || a.status === 'rejected');
  const activeStoreId = useSelector(selectActiveStoreId);
  const followUps = useBuyerFollowUps(activeStoreId ?? null);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(readSeen);
  const reduceMotion = useReducedMotion();

  const todayEvents = [...birthdays, ...anniversaries].filter((e) => e.isToday);
  const keys = newsKeys(data, todayEvents, transfers, approvalNews, followUps);
  const total = keys.length + (data?.cadOverdue?.length ?? 0);
  const ticketCount = total - todayEvents.length - transfers.length - approvalNews.length - followUps.length;
  const hasEvents = birthdays.length + anniversaries.length > 0;
  const openCustomer = (event) => {
    setOpen(false);
    router.push(`/customers/${event.partyId}?name=${encodeURIComponent(event.name ?? '')}`);
  };
  const hasUnseen = keys.some((k) => !seen.has(k));
  useEffect(() => { primeNotificationSound(); }, []);

  const handleOpenChange = (next) => {
    setOpen(next);
    if (next) {
      writeSeen(keys);
      setSeen(new Set(keys));
    }
  };

  // Sound rules (always on):
  //  - Right after login, once the ticket feed has loaded: chime + toast if anything needs attention. This
  //    also covers everything that arrived while the operator was logged out.
  //  - After that: chime once for every notification not yet opened in the bell and not already announced,
  //    whenever the polled feeds change (each one rings once, across reloads and tabs).
  const keySignature = keys.join('|');
  const feedLoaded = data !== undefined;
  useEffect(() => {
    const announced = readAnnounced();
    const announcedSet = new Set(announced);
    const fresh = keys.filter((k) => !seen.has(k) && !announcedSet.has(k));
    if (fresh.length) writeAnnounced([...announced, ...fresh]);

    if (feedLoaded && takeLoginChime()) {
      if (total > 0) {
        playNotificationSound();
        toast.info(`${total} ${total === 1 ? 'item needs' : 'items need'} your attention`, {
          description: fresh.length ? `${fresh.length} new since you last checked.` : 'Open the bell to see them.',
          action: { label: 'View', onClick: () => handleOpenChange(true) },
          duration: 10000,
        });
      }
      return;
    }
    if (fresh.length) playNotificationSound();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the notification set, not array identity
  }, [keySignature, feedLoaded]);

  const countLabel = total > 99 ? '99+' : total;

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="relative min-h-[44px] min-w-[44px]"
        onClick={() => handleOpenChange(true)}
        aria-label={`Notifications — ${total} pending${hasUnseen ? ', new updates' : ''}`}
      >
        <motion.span
          className="flex"
          style={{ transformOrigin: '50% 10%' }}
          animate={hasUnseen && !reduceMotion ? SHAKE : { rotate: 0 }}
          transition={hasUnseen && !reduceMotion
            ? { duration: 0.9, repeat: Infinity, repeatDelay: 45 }
            : { duration: 0.2 }}
        >
          <Bell size={20} aria-hidden="true" />
        </motion.span>
        {total > 0 && (
          <span
            className={`pointer-events-none absolute top-0.5 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold ${
              hasUnseen ? 'bg-destructive text-white' : 'bg-primary text-primary-foreground'
            }`}
            aria-hidden="true"
          >
            {countLabel}
          </span>
        )}
      </Button>

      <BottomSheet isOpen={open} onClose={() => setOpen(false)} title="Notifications">
        <p className="mb-4 text-sm text-muted-foreground">
          {total > 0 ? `${total} ${total === 1 ? 'item needs' : 'items need'} attention` : 'You are all caught up'}
        </p>
        {ticketCount > 0 || hasEvents || transfers.length > 0 || approvalNews.length > 0 || followUps.length > 0 ? (
          <>
            <FollowUpNotices followUps={followUps} onNavigate={() => setOpen(false)} />
            <ApprovalNotices approvals={approvalNews} isApprover={approvalFeed.isApprover} onNavigate={() => setOpen(false)} />
            <TransferNotices transfers={transfers} onNavigate={() => setOpen(false)} />
            {ticketCount > 0 && (
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tickets</h3>
                <TicketNotificationsList data={data} onNavigate={() => setOpen(false)} />
              </section>
            )}
            <EventSection title="Birthdays · next 15 days" events={birthdays} onSelect={openCustomer} />
            <EventSection title="Anniversaries · next 15 days" events={anniversaries} onSelect={openCustomer} />
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-muted-foreground">
            <BellOff size={22} aria-hidden="true" />
            <p className="text-sm">No updates right now.</p>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
