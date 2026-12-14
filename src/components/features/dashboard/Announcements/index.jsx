'use client';

import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useQueryClient } from '@tanstack/react-query';
import { Megaphone } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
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
const postedOn = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/**
 * Admin announcements on the dashboard (written in lucira-pos-admin):
 *   pinned → a banner here until the admin turns it off
 *   once   → a popup, one at a time. It appearing is recorded ("shown"); the ONLY way to close it is "Got it"
 *            (no ×, Esc or click outside), which records the acknowledgement with time, store, login and device —
 *            the admin lists both, so a store can't say it never saw it. Not acknowledged = it pops up again next
 *            time. One the admin turns off or edits while it's open just disappears (not recorded).
 * Messages are plain text — rendered as text, never as HTML.
 */
export default function Announcements({ className }) {
  const queryClient = useQueryClient();
  const username = useSelector(selectAuthUser)?.username ?? '';
  const { data } = useAnnouncements();
  const [, rerender] = useState(0);

  const items = data ?? [];
  const pinned = items.filter((a) => a.mode === 'pinned');
  const popup = items.find((a) => a.mode === 'once' && !closed.has(closeKey(username, a))) ?? null;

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

  return (
    <>
      {pinned.length > 0 && (
        <section aria-label="Announcements from head office" className={cn('flex flex-col gap-3', className)}>
          {pinned.map((a) => (
            // role="status", not the Alert default "alert": a pinned notice shouldn't interrupt a screen reader on every load.
            <Alert key={a.id} role="status" className="border-l-4 border-l-primary px-5 py-4 shadow-xs">
              <Megaphone className="text-primary" aria-hidden="true" />
              <AlertTitle className="flex flex-wrap items-center gap-2">
                Announcement from head office
                {a.createdAt && <Badge variant="secondary">{postedOn(a.createdAt)}</Badge>}
              </AlertTitle>
              <AlertDescription className="mt-1 whitespace-pre-wrap break-words text-foreground/80">{a.message}</AlertDescription>
            </Alert>
          ))}
        </section>
      )}

      {/* Only "Got it" closes it: no ×, and Esc / clicking outside are ignored. */}
      <Dialog open={!!popup}>
        {popup && (
          <DialogContent
            key={`${popup.id}-${popup.revision}`}
            className="sm:max-w-md"
            showCloseButton={false}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
          >
            <DialogHeader>
              <div className="mb-1 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Megaphone className="size-5" aria-hidden="true" />
              </div>
              <DialogTitle className="flex flex-wrap items-center gap-2">
                Announcement from head office
                {popup.createdAt && <Badge variant="secondary">{postedOn(popup.createdAt)}</Badge>}
              </DialogTitle>
              <DialogDescription className="whitespace-pre-wrap break-words text-foreground/80">
                {popup.message}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={acknowledge} className="w-full">Got it</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
