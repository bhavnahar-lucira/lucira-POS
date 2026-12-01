'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight, Inbox, Truck } from 'lucide-react';

import { listStockRequests, actOnStockRequest } from '@/services/stockRequestService';
import { getErrorMessage } from '@/hooks/branchTransfer/useBranchTransfer';
import { formatAmountOrDash } from '@/lib/priceUtils';
import { formatDateTime } from '@/lib/dateUtils';
import EmptyState from '@/components/shared/EmptyState';
import ErrorState from '@/components/shared/ErrorState';
import ListRowsSkeleton from '@/components/shared/ListRowsSkeleton';
import PillTabs from '@/components/shared/PillTabs';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AgeBadge, Thumb, RequestStatusChip, Chip } from './stockRequestUi';

export const STOCK_REQUESTS_KEY = ['branch-transfer', 'stock-requests'];

export function useStockRequests() {
  return useQuery({ queryKey: STOCK_REQUESTS_KEY, queryFn: listStockRequests, staleTime: 60 * 1000, refetchInterval: 3 * 60 * 1000 });
}

/** What needs this viewer's action: incoming to accept, approved to send, and (HO) accepted to approve. */
export function pendingActionCount(data) {
  if (!data) return 0;
  const { requests = [], isApprover, companyId } = data;
  return requests.filter((r) => needsActionFrom(r, companyId, isApprover)).length;
}

const viaHo = (r) => r.transfer_mode === 'ho';

function needsActionFrom(r, companyId, isApprover) {
  if (r.to_company_id === companyId && r.status === 'requested') return true;
  if (r.to_company_id === companyId && r.status === 'approved' && !viaHo(r)) return true;
  if (isApprover && (r.status === 'store_accepted' || (r.status === 'approved' && viaHo(r)))) return true;
  return r.from_company_id === companyId && r.status === 'sent' && viaHo(r);
}

const ACTION_COPY = {
  accept: { title: 'Accept request', confirm: 'Accept', ok: 'Accepted — sent to HO for approval.' },
  decline: { title: 'Decline request', confirm: 'Decline', ok: 'Request declined.', required: true },
  approve: { title: 'Approve request', confirm: 'Approve', ok: 'Approved — the store can now send the pieces.' },
  reject: { title: 'Reject request', confirm: 'Reject', ok: 'Request rejected.', required: true },
  cancel: { title: 'Cancel request', confirm: 'Cancel request', ok: 'Request cancelled.' },
  mark_sent: {
    title: 'Mark as sent', confirm: 'Mark as sent', ok: 'Marked as sent — the store confirms when it arrives.', required: true,
    label: 'OrnaVerse document no. (e.g. the Consignment Return / transfer) or a note',
  },
  mark_received: { title: 'Mark received', confirm: 'Mark received', ok: 'Marked as received.' },
};

function ActionDialog({ pending, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const copy = pending ? ACTION_COPY[pending.action] : null;
  const run = async () => {
    setBusy(true);
    try {
      await actOnStockRequest(pending.request.id, { action: pending.action, ...(reason.trim() ? { reason: reason.trim() } : {}) });
      toast.success(copy.ok);
      setReason('');
      onDone();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!pending} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{copy?.title} {pending?.request.request_no}</DialogTitle>
          <DialogDescription>
            {pending?.request.items.length} piece{pending?.request.items.length === 1 ? '' : 's'} · {pending?.request.to_company_code} → {pending?.request.from_company_code}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="str-action-reason">{copy?.label ?? (copy?.required ? 'Reason' : 'Note (optional)')}{copy?.required && <span className="text-destructive"> *</span>}</Label>
          <Textarea id="str-action-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Back</Button>
          <Button variant={copy?.required || pending?.action === 'cancel' ? 'destructive' : 'default'} onClick={run}
            disabled={busy || (copy?.required && reason.trim().length < 3)}>
            {busy ? 'Saving…' : copy?.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const HISTORY_LABELS = {
  requested: 'Requested', accept: 'Accepted by store', decline: 'Declined by store', approve: 'Approved by HO',
  reject: 'Rejected by HO', cancel: 'Cancelled', link_branch_out: 'Sent', received: 'Received', expired: 'Expired',
  mark_sent: 'Sent by HO', mark_received: 'Received',
};

function RequestCard({ r, companyId, isApprover, onAction, onCreateTransfer }) {
  const incoming = r.to_company_id === companyId;
  const outgoing = r.from_company_id === companyId;
  const total = r.items.reduce((s, i) => s + (Number(i.price) || 0), 0);
  const actions = [];
  if (incoming && r.status === 'requested') actions.push(['accept', 'Accept'], ['decline', 'Decline']);
  if (isApprover && r.status === 'store_accepted') actions.push(['approve', 'Approve'], ['reject', 'Reject']);
  if (isApprover && r.status === 'approved' && viaHo(r)) actions.push(['mark_sent', 'Mark as sent']);
  if ((outgoing || isApprover) && r.status === 'sent' && viaHo(r)) actions.push(['mark_received', 'Mark received']);
  if (outgoing && ['requested', 'store_accepted', 'approved'].includes(r.status)) actions.push(['cancel', 'Cancel']);
  const lastNote = [...(r.history ?? [])].reverse().find((h) => h.reason);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-foreground">{r.request_no}</p>
            <RequestStatusChip status={r.status} />
            {viaHo(r) && <Chip tone="amber">HO moves it</Chip>}
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            {r.to_company_code} <ArrowRight className="h-3 w-3" aria-hidden="true" /> {r.from_company_code}
            <span>· by {r.created_by} · {formatDateTime(r.created_at)}</span>
          </p>
        </div>
        {total > 0 && <p className="text-sm font-semibold tabular-nums">{formatAmountOrDash(total)}</p>}
      </div>

      <ul className="flex flex-col gap-2">
        {r.items.map((i) => (
          <li key={i.sku} className="flex items-center gap-3">
            <Thumb src={i.image} alt={i.item_name ?? ''} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-foreground">{i.item_name || i.item_code}</p>
              <p className="truncate text-xs text-muted-foreground">{i.sku}{i.karat_name ? ` · ${i.karat_name}` : ''} · {Number(i.weight ?? 0).toFixed(3)} g</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {i.price != null && <span className="text-xs tabular-nums">{formatAmountOrDash(i.price)}</span>}
              <AgeBadge days={i.age_days} />
            </div>
          </li>
        ))}
      </ul>

      <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-foreground"><span className="font-medium">Reason:</span> {r.reason}</p>
      {lastNote && lastNote.action !== 'requested' && (
        <p className="text-xs text-muted-foreground">{HISTORY_LABELS[lastNote.action] ?? lastNote.action} by {lastNote.by}: {lastNote.reason}</p>
      )}
      {viaHo(r) && r.status === 'approved' && (
        <p className="text-xs text-muted-foreground">
          {isApprover
            ? `Franchise stock: move it in OrnaVerse (${r.to_company_code} → ${r.from_company_code}), then press Mark as sent with the document no.`
            : 'Franchise stock: HO moves this piece in OrnaVerse and marks it sent here.'}
        </p>
      )}
      {r.manual_transfer?.reference && (
        <p className="text-xs text-muted-foreground">Sent by {r.manual_transfer.by}: {r.manual_transfer.reference}{r.status === 'sent' && outgoing ? ' · press Mark received when it arrives' : ''}</p>
      )}
      {r.branch_out?.document_no && (
        <p className="text-xs text-muted-foreground">
          Transfer {r.branch_out.document_no}{r.branch_in?.document_no ? ` → ${r.branch_in.document_no}` : ''}
          {r.status === 'sent' && outgoing ? ' · authorise it in Receive when the pieces arrive (HO approval already given)' : ''}
        </p>
      )}
      <p className="text-[11px] text-muted-foreground">
        {(r.history ?? []).map((h) => `${HISTORY_LABELS[h.action] ?? h.action}${h.by ? ` (${h.by})` : ''} ${formatDateTime(h.at)}`).join(' → ')}
      </p>

      {(actions.length > 0 || (incoming && r.status === 'approved' && !viaHo(r))) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          {actions.map(([action, label]) => (
            <Button key={action} size="sm" variant={['decline', 'reject', 'cancel'].includes(action) ? 'outline' : 'default'}
              onClick={() => onAction({ action, request: r })}>
              {label}
            </Button>
          ))}
          {incoming && r.status === 'approved' && !viaHo(r) && (
            <Button size="sm" onClick={() => onCreateTransfer(r)}><Truck className="h-3.5 w-3.5" /> Create transfer</Button>
          )}
        </div>
      )}
    </div>
  );
}

const VIEWS = [
  { key: 'action', label: 'Needs action' },
  { key: 'outgoing', label: 'My requests' },
  { key: 'incoming', label: 'Asked of my store' },
  { key: 'all', label: 'All' },
];

export default function StockRequestsTab({ onCreateTransfer }) {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useStockRequests();
  const [view, setView] = useState('action');
  const [pending, setPending] = useState(null);
  const requests = data?.requests ?? [];
  const companyId = data?.companyId;
  const isApprover = !!data?.isApprover;

  const needsAction = (r) => needsActionFrom(r, companyId, isApprover);
  const filters = {
    action: needsAction,
    outgoing: (r) => r.from_company_id === companyId,
    incoming: (r) => r.to_company_id === companyId,
    all: () => true,
  };
  const rows = requests.filter(filters[view]);
  const counts = Object.fromEntries(VIEWS.map((v) => [v.key, requests.filter(filters[v.key]).length]));

  return (
    <div className="flex flex-col gap-3">
      <PillTabs tabs={VIEWS} value={view} onChange={setView} getKey={(t) => t.key}
        getLabel={(t) => `${t.label}${counts[t.key] ? ` · ${counts[t.key]}` : ''}`} scrollable />
      {isLoading ? <ListRowsSkeleton rows={3} lines={4} /> : isError ? (
        <ErrorState className="py-10" title="Couldn't load requests." onRetry={refetch} />
      ) : !rows.length ? (
        <EmptyState icon={Inbox} title={view === 'action' ? 'Nothing waiting on you.' : 'No requests here yet.'}
          description="Requests are raised from the Find stock tab." />
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {rows.map((r) => (
            <RequestCard key={r.id} r={r} companyId={companyId} isApprover={isApprover} onAction={setPending} onCreateTransfer={onCreateTransfer} />
          ))}
        </div>
      )}
      <ActionDialog pending={pending} onClose={() => setPending(null)}
        onDone={() => { setPending(null); queryClient.invalidateQueries({ queryKey: ['branch-transfer'] }); }} />
    </div>
  );
}
