'use client';

import { useState } from 'react';
import { Boxes } from 'lucide-react';

import { resolveImageSrc } from '@/lib/resolveImageSrc';

export const STOCK_CATEGORIES = [
  { id: 11, label: 'Jewellery' },
  { id: 12, label: 'Metal' },
  { id: 13, label: 'Stone' },
  { id: 14, label: 'Others' },
];

export const ageTone = (days) => (days > 180
  ? 'bg-destructive/15 text-destructive'
  : days > 90 ? 'bg-status-made-order/15 text-status-made-order' : 'bg-status-in-stock/15 text-status-in-stock');

export function AgeBadge({ days, title }) {
  if (days == null) return null;
  return (
    <span title={title} className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${ageTone(days)}`}>
      {days} day{days === 1 ? '' : 's'}
    </span>
  );
}

export function Thumb({ src, alt = '' }) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveImageSrc(src);
  if (!resolved || failed) {
    return (
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground" aria-hidden="true">
        <Boxes className="h-4 w-4" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small fixed thumbnail
    <img src={resolved} alt={alt} loading="lazy" onError={() => setFailed(true)} className="h-12 w-12 shrink-0 rounded-md border border-border bg-muted object-cover" />
  );
}

const TONES = {
  muted: 'bg-muted text-muted-foreground',
  amber: 'bg-status-made-order/15 text-status-made-order',
  green: 'bg-status-in-stock/15 text-status-in-stock',
  red: 'bg-destructive/15 text-destructive',
  blue: 'bg-primary/10 text-primary',
};

export function Chip({ tone = 'muted', children }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${TONES[tone]}`}>{children}</span>;
}

export const REQUEST_STATUS_UI = {
  requested: { label: 'Awaiting store', tone: 'amber' },
  store_accepted: { label: 'Awaiting HO', tone: 'amber' },
  store_declined: { label: 'Declined by store', tone: 'red' },
  approved: { label: 'Approved – to send', tone: 'blue' },
  rejected: { label: 'Rejected by HO', tone: 'red' },
  sent: { label: 'In transit', tone: 'blue' },
  received: { label: 'Received', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  expired: { label: 'Expired', tone: 'muted' },
};

export function RequestStatusChip({ status }) {
  const ui = REQUEST_STATUS_UI[status] ?? { label: status, tone: 'muted' };
  return <Chip tone={ui.tone}>{ui.label}</Chip>;
}
