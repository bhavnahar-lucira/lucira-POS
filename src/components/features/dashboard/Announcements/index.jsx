'use client';

import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Clock, Megaphone } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { selectAuthUser } from '@/store/slices/authSlice';
import { useAnnouncements, markAnnouncementSeen } from '@/hooks/dashboard/useAnnouncements';

// One-time announcements this tab has already shown and the operator closed, per login. Module-level so a refetch,
// leaving the dashboard and coming back, or a Strict Mode double render never shows the same one twice while the
// "seen" record is still on its way to the server.
const closed = new Set();
const shownLogged = new Set(); // "shown" is reported once per tab and login; the server keeps the first time
const closeKey = (username, a) => `${username}|${a.id}|${a.revision}`;

const ROTATE_MS = 10 * 1000;     // several pinned ones take turns in one slot
const MAX_TIMER_MS = 6 * 60 * 60 * 1000; // setTimeout can't take very long delays; re-arm instead
const LONG_MESSAGE = 220;        // characters before "Read more"

// Per priority (set in the admin). Info is the brand's own burgundy on cream; the other two are deliberately loud.
const TONES = {
  info: {
    label: null,
    card: 'border-brand-blush bg-brand-cream dark:border-border dark:bg-card',
    rail: 'bg-brand-primary text-primary-foreground',
    eyebrow: 'text-brand-accent',
    header: 'bg-brand-primary text-primary-foreground',
  },
  important: {
    label: 'Important',
    card: 'border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30',
    rail: 'bg-amber-500 text-white',
    eyebrow: 'text-amber-700 dark:text-amber-300',
    header: 'bg-amber-500 text-white',
  },
  urgent: {
    label: 'Urgent',
    card: 'border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30',
    rail: 'bg-red-600 text-white',
    eyebrow: 'text-red-700 dark:text-red-300',
    header: 'bg-red-600 text-white',
  },
};
const toneOf = (a) => TONES[a.priority] ?? TONES.info;

const IST = 'Asia/Kolkata';
const istDay = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: IST });
const postedOn = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST });
/** "today, 6:00 pm" / "tomorrow, 6:00 pm" / "24 Dec, 6:00 pm" — when an announcement stops showing. */
function untilLabel(iso, nowMs) {
  const at = Date.parse(iso);
  const time = new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: IST });
  if (istDay(at) === istDay(nowMs)) return `today, ${time}`;
  if (istDay(at) === istDay(nowMs + 24 * 60 * 60 * 1000)) return `tomorrow, ${time}`;
  return `${postedOn(at)}, ${time}`;
}

function UrgentDot() {
  return (
    <span className="relative flex size-2" aria-hidden="true">
      <span className="absolute inline-flex size-full rounded-full bg-red-400 opacity-75 motion-safe:animate-ping" />
      <span className="relative inline-flex size-2 rounded-full bg-red-500" />
    </span>
  );
}

/** "Head office · Urgent ……… Posted 21 Dec" */
function Eyebrow({ a, tone, className }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold tracking-[0.12em] uppercase', tone.eyebrow, className)}>
      {a.priority === 'urgent' && <UrgentDot />}
      <span>Head office{tone.label ? ` · ${tone.label}` : ''}</span>
      {a.createdAt && (
        <span className="ml-auto font-normal tracking-normal normal-case text-muted-foreground">Posted {postedOn(a.createdAt)}</span>
      )}
    </div>
  );
}

function UntilChip({ a, nowMs, className }) {
  if (!a.endsAt) return null;
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs text-muted-foreground', className)}>
      <Clock className="size-3.5" aria-hidden="true" />
      Until {untilLabel(a.endsAt, nowMs)}
    </span>
  );
}

/** The pinned announcements: one card, several take turns (arrows, or every 10 s until staff touch it). */
function PinnedBanner({ items, nowMs, className }) {
  const [index, setIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [paused, setPaused] = useState(false);       // hover / focus
  const [userMoved, setUserMoved] = useState(false); // once they use the arrows, stop rotating for good

  const count = items.length;
  const current = items[Math.min(index, count - 1)];
  const rotating = count > 1 && !paused && !userMoved && !expanded;

  useEffect(() => {
    if (!rotating) return undefined;
    const t = setInterval(() => setIndex((i) => (i + 1) % count), ROTATE_MS);
    return () => clearInterval(t);
  }, [rotating, count]);

  if (!current) return null;
  const tone = toneOf(current);
  const long = current.message.length > LONG_MESSAGE || current.message.split('\n').length > 3;
  const go = (step) => {
    setUserMoved(true);
    setExpanded(false);
    setIndex((i) => (Math.min(i, count - 1) + step + count) % count);
  };

  return (
    <section
      aria-label="Announcements from head office"
      aria-roledescription={count > 1 ? 'carousel' : undefined}
      className={cn('min-w-0', className)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      {/* role="status", not "alert": a pinned notice shouldn't interrupt a screen reader on every load. */}
      <article
        key={current.id}
        role="status"
        aria-roledescription={count > 1 ? 'slide' : undefined}
        aria-label={count > 1 ? `${Math.min(index, count - 1) + 1} of ${count}` : undefined}
        className={cn('flex overflow-hidden rounded-xl border shadow-xs motion-safe:animate-in motion-safe:fade-in-0', tone.card)}
      >
        <div className={cn('flex w-12 shrink-0 items-center justify-center sm:w-14', tone.rail)}>
          <Megaphone className="size-5 -rotate-12 sm:size-6" aria-hidden="true" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1 px-4 py-3">
          <Eyebrow a={current} tone={tone} />
          {current.title && <h3 className="text-base leading-snug font-semibold break-words text-foreground">{current.title}</h3>}
          <p className={cn('text-sm whitespace-pre-wrap break-words text-foreground/85', long && !expanded && 'line-clamp-3')}>
            {current.message}
          </p>

          {(long || current.endsAt || count > 1) && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              {long && (
                <button type="button" onClick={() => setExpanded((e) => !e)} className={cn('text-xs font-semibold underline-offset-2 hover:underline', tone.eyebrow)}>
                  {expanded ? 'Show less' : 'Read more'}
                </button>
              )}
              <UntilChip a={current} nowMs={nowMs} />
              {count > 1 && (
                <div className="ml-auto flex items-center gap-1">
                  <Button type="button" variant="ghost" size="icon-sm" onClick={() => go(-1)} aria-label="Previous announcement">
                    <ChevronLeft />
                  </Button>
                  <span className="min-w-10 text-center text-xs tabular-nums text-muted-foreground">
                    {Math.min(index, count - 1) + 1} / {count}
                  </span>
                  <Button type="button" variant="ghost" size="icon-sm" onClick={() => go(1)} aria-label="Next announcement">
                    <ChevronRight />
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </article>
    </section>
  );
}

/**
 * Admin announcements on the dashboard (written in lucira-pos-admin):
 *   pinned → a banner here (several take turns in one slot) until it ends or the admin turns it off
 *   once   → a popup, one at a time. It appearing is recorded ("shown"); the ONLY way to close it is "Got it"
 *            (no ×, Esc or click outside), which records the acknowledgement with time, store, login and device —
 *            the admin lists both, so a store can't say it never saw it. Not acknowledged = it pops up again next
 *            time. One the admin turns off or edits while it's open just disappears (not recorded).
 * Urgent first, then important, then info. One with an end time disappears at that time, judged on the server's
 * clock, even between refreshes. Messages are plain text — rendered as text, never as HTML.
 */
export default function Announcements({ className }) {
  const queryClient = useQueryClient();
  const username = useSelector(selectAuthUser)?.username ?? '';
  const { data } = useAnnouncements();
  const [, rerender] = useState(0);

  // "Now" on the server's clock, moved on exactly when the next announcement on screen is due to end.
  const offset = data?.clockOffsetMs ?? 0;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const items = data?.items ?? [];
  const nextEnd = items.reduce((min, a) => {
    const end = a.endsAt ? Date.parse(a.endsAt) : Infinity;
    return end > nowMs + offset && end < min ? end : min;
  }, Infinity);
  useEffect(() => {
    if (nextEnd === Infinity) return undefined;
    const wait = Math.min(Math.max(nextEnd - (Date.now() + offset), 0) + 250, MAX_TIMER_MS);
    const t = setTimeout(() => setNowMs(Date.now()), wait);
    return () => clearTimeout(t);
  }, [nextEnd, offset]);

  const live = items.filter((a) => !a.endsAt || Date.parse(a.endsAt) > nowMs + offset);
  const pinned = live.filter((a) => a.mode === 'pinned');
  const pending = live.filter((a) => a.mode === 'once' && !closed.has(closeKey(username, a)));
  const popup = pending[0] ?? null;

  const popupKey = popup ? closeKey(username, popup) : null;
  useEffect(() => {
    if (!popup || shownLogged.has(popupKey)) return;
    shownLogged.add(popupKey);
    markAnnouncementSeen(popup, 'shown').catch((err) => console.warn('[Announcements] could not record as shown', err));
  }, [popup, popupKey]);

  const acknowledge = () => {
    if (!popup) return;
    closed.add(closeKey(username, popup));
    rerender((n) => n + 1);
    markAnnouncementSeen(popup, 'acknowledged')
      .then(() => queryClient.invalidateQueries({ queryKey: ['announcements'] }))
      .catch((err) => console.warn('[Announcements] could not record the acknowledgement', err));
  };

  const tone = popup ? toneOf(popup) : TONES.info;

  return (
    <>
      {pinned.length > 0 && <PinnedBanner items={pinned} nowMs={nowMs + offset} className={className} />}

      {/* Only "Got it" closes it: no ×, and Esc / clicking outside are ignored. */}
      <Dialog open={!!popup}>
        {popup && (
          <DialogContent
            key={`${popup.id}-${popup.revision}`}
            className="gap-0 overflow-hidden p-0 sm:max-w-lg"
            showCloseButton={false}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
          >
            <div className={cn('flex items-center gap-3 px-6 py-5', tone.header)}>
              <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/25">
                <Megaphone className="size-5 -rotate-12" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.12em] uppercase opacity-90">
                  Announcement from head office{tone.label ? ` · ${tone.label}` : ''}
                </p>
                <DialogTitle className="mt-1 text-lg leading-snug font-semibold break-words">
                  {popup.title || 'Please read'}
                </DialogTitle>
              </div>
            </div>

            <div className="flex flex-col gap-3 px-6 py-5">
              <DialogDescription className="max-h-[50vh] overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground/85">
                {popup.message}
              </DialogDescription>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {popup.createdAt && <span>Posted {postedOn(popup.createdAt)}</span>}
                <UntilChip a={popup} nowMs={nowMs + offset} />
                {pending.length > 1 && <span className="ml-auto font-medium">1 of {pending.length} new</span>}
              </div>
            </div>

            <DialogFooter className="border-t px-6 py-4">
              <Button onClick={acknowledge} className="w-full sm:w-auto sm:min-w-32">Got it</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
