'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Store, Hammer, ShoppingCart, Package, Receipt, MessageSquarePlus, XCircle, Clock,
} from 'lucide-react';

import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import InlineLoader from '@/components/shared/InlineLoader';
import ErrorState from '@/components/shared/ErrorState';
import PillTabs from '@/components/shared/PillTabs';

import {
  useFulfilmentLine, useFulfilmentHistory, useFulfilmentReasons, useSuggestedStores, useFulfilmentPermissions,
  useAddFulfilmentComment, useRejectFulfilmentItem, useRouteToStore, useFulfilmentAction,
} from '@/hooks/orders/useFulfilmentConsole';
import { useMyCompany } from '@/hooks/branchTransfer/useBranchTransfer';
import { useOrderHeaderConfig } from '@/hooks/checkout/useOrderHeaderConfig';
import {
  fulfilmentStage, FULFILMENT_ACTION_STATES, PARENT_STATE_LABELS,
  createWorkOrderForLine, createPurchaseOrderForLine, listKarigars, listPreferredSuppliers,
} from '@/services/orderFulfillmentService';
import { getCompanyLocations } from '@/services/branchTransferService';
import { nextDocumentNo } from '@/services/stockAllocationService';
import { resolveImageSrc } from '@/lib/resolveImageSrc';
import { formatAmountOrDash } from '@/lib/priceUtils';
import { formatDatePadded } from '@/lib/dateUtils';

const WORK_ORDER_DOC = 61;
const PURCHASE_ORDER_DOC = 17;

const allows = (action, line) => FULFILMENT_ACTION_STATES[action].includes(line?.parent_state);

function Field({ label, value }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium text-foreground">{value}</span>
    </div>
  );
}

function routingText(line, companyId) {
  if (!line?.fulfilment_company_id || !line.company_id || line.fulfilment_company_id === line.company_id) return null;
  if (line.company_id === companyId) return `Routed to ${line.fulfilment_company_name || 'another store'}`;
  if (line.fulfilment_company_id === companyId) return `Routed from ${line.origin_company_name || line.mailing_name || 'origin store'}`;
  return `Routed from ${line.origin_company_name || 'origin'} to ${line.fulfilment_company_name || 'store'}`;
}

function dueText(line) {
  if (!line?.delivery_date) return null;
  const due = new Date(line.delivery_date);
  if (Number.isNaN(due.getTime())) return null;
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(due) - day(new Date())) / 864e5);
  if (days > 3) return `Due ${formatDatePadded(line.delivery_date)}`;
  return days < 0 ? `${-days}d late` : days === 0 ? 'Due today' : `Due in ${days}d`;
}

function History({ id }) {
  const { data = [], isLoading, isError, refetch } = useFulfilmentHistory(id);
  if (isLoading) return <InlineLoader label="Loading history…" />;
  if (isError) return <ErrorState title="Couldn't load history." onRetry={refetch} />;
  if (!data.length) return <p className="py-4 text-center text-sm text-muted-foreground">No history yet.</p>;
  const groups = [];
  for (const row of data) {
    const last = groups[groups.length - 1];
    if (last && last[0].new_status_id === row.new_status_id) last.push(row);
    else groups.push([row]);
  }
  return (
    <ol className="flex flex-col gap-3 border-l border-border pl-4">
      {groups.map((g) => (
        <li key={g[0].fulfilment_item_history_id} className="relative">
          <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">
            {PARENT_STATE_LABELS[g[0].parent_state] ?? 'Status update'}
            {g[0].document_no ? <span className="ml-2 text-xs font-normal text-muted-foreground">{g[0].document_no}</span> : null}
          </p>
          {g[0].created_at && <p className="text-xs text-muted-foreground">{new Date(g[0].created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
          {g.filter((c) => c.comment?.trim()).map((c) => (
            <p key={`c-${c.fulfilment_item_history_id}`} className="mt-1 text-sm text-foreground">{c.comment}</p>
          ))}
        </li>
      ))}
    </ol>
  );
}

function ReasonCommentDialog({ mode, line, onClose }) {
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const reasons = useFulfilmentReasons(true);
  const addComment = useAddFulfilmentComment();
  const reject = useRejectFulfilmentItem();
  const isReject = mode === 'reject';
  const pending = addComment.isPending || reject.isPending;
  const submit = () => {
    if (!reason) return toast.error('Please select a reason.');
    if (!comment.trim()) return toast.error('Please enter a comment.');
    const done = { onSuccess: onClose };
    if (isReject) reject.mutate({ fulfilmentItemId: line.fulfilment_item_id, reasonStatusId: reason, comment: comment.trim() }, done);
    else addComment.mutate({ line, reasonStatusId: reason, comment: comment.trim() }, done);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isReject ? `Reject item · ${line.document_no}` : `Add comment · ${line.document_no}`}</DialogTitle>
          <DialogDescription>
            {isReject ? 'The item is rejected and reopened, so a replacement can be fulfilled.' : 'The comment is added to this line’s history in OrnaVerse.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label>Reason</Label>
            <Select value={reason} onValueChange={setReason} disabled={reasons.isLoading}>
              <SelectTrigger aria-label="Reason"><SelectValue placeholder={reasons.isLoading ? 'Loading…' : 'Select a reason'} /></SelectTrigger>
              <SelectContent>
                {(reasons.data ?? []).map((r) => (
                  <SelectItem key={r.reason_status_id} value={String(r.reason_status_id)}>
                    {r.reason_status_description ?? r.description ?? r.reason_status_name ?? `Reason ${r.reason_status_id}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ff-comment">Comment</Label>
            <Textarea id="ff-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant={isReject ? 'destructive' : 'default'} disabled={pending} onClick={submit}>
            {pending ? 'Saving…' : isReject ? 'Reject & reopen' : 'Add comment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RouteDialog({ line, onClose, onAlternate }) {
  const stores = useSuggestedStores(line, true);
  const route = useRouteToStore();
  const [target, setTarget] = useState(null);
  const [notes, setNotes] = useState('');
  const rows = stores.data ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Route to store</DialogTitle>
          <DialogDescription>{line.item_name ?? line.item_code} · stores holding this item and specification right now.</DialogDescription>
        </DialogHeader>
        {stores.isLoading ? <InlineLoader label="Loading available stores…" /> : stores.isError ? (
          <ErrorState title="Could not load store availability." onRetry={stores.refetch} />
        ) : rows.length === 0 ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">No store has this item and specification in stock. Raise a work order, a purchase order or allocate stock instead.</p>
            <div className="flex flex-wrap gap-2">
              {['workOrder', 'purchaseOrder', 'allocate'].map((a) => (
                <Button key={a} size="sm" variant="outline" onClick={() => onAlternate(a)}>
                  {a === 'workOrder' ? 'Work order' : a === 'purchaseOrder' ? 'Purchase order' : 'Allocate stock'}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div role="radiogroup" className="flex max-h-64 flex-col divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {rows.map((s) => (
                <button key={s.company_id} type="button" role="radio" aria-checked={target === s.company_id} onClick={() => setTarget(s.company_id)}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 text-left text-sm ${target === s.company_id ? 'bg-primary/5' : 'hover:bg-muted/40'}`}>
                  <span className="font-medium">{s.company_name}</span>
                  <span className="text-xs text-muted-foreground">{s.available_pieces} pcs · {Number(s.available_weight).toFixed(3)} g</span>
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ff-route-notes">Routing notes</Label>
              <Textarea id="ff-route-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!target || route.isPending}
            onClick={() => route.mutate({ fulfilmentItemIds: [line.fulfilment_item_id], targetCompanyId: target, notes }, { onSuccess: onClose })}>
            {route.isPending ? 'Routing…' : 'Route to store'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WorkOrderDialog({ line, onClose }) {
  const { companyId, company } = useMyCompany();
  const header = useOrderHeaderConfig(WORK_ORDER_DOC);
  const [locationId, setLocationId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const locations = useQuery({ queryKey: ['fulfilment', 'locations', companyId], queryFn: () => getCompanyLocations(companyId), enabled: !!companyId });
  const karigars = useQuery({
    queryKey: ['fulfilment', 'karigars', companyId, locationId],
    queryFn: () => listKarigars({ companyId, locationId: Number(locationId) }),
    enabled: !!companyId && !!locationId,
  });
  const create = useFulfilmentAction(
    () => createWorkOrderForLine({
      line, companyId, companyCode: company?.company_code, financialYearId: header.financialYearId,
      locationId: Number(locationId), employeeId: Number(employeeId), nextDocumentNo,
    }),
    'Work order created.',
  );
  const save = () => {
    if (!locationId) return toast.error('Please select Location before proceeding.');
    if (!employeeId) return toast.error('Please select Employee before proceeding.');
    if (!header.financialYearId) return toast.error('Store configuration is still loading — try again in a moment.');
    create.mutate(undefined, { onSuccess: onClose });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Work order · {line.document_no}</DialogTitle>
          <DialogDescription>One bag per piece is issued to the chosen karigar, as OrnaVerse’s “Generate all bags”.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label>Location</Label>
            <Select value={locationId} onValueChange={(v) => { setLocationId(v); setEmployeeId(''); }}>
              <SelectTrigger aria-label="Location"><SelectValue placeholder={locations.isLoading ? 'Loading…' : 'Select location'} /></SelectTrigger>
              <SelectContent>
                {(locations.data ?? []).map((l) => <SelectItem key={l.location_id} value={String(l.location_id)}>{l.location_name ?? l.location_code}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Employee (karigar)</Label>
            <Select value={employeeId} onValueChange={setEmployeeId} disabled={!locationId || karigars.isLoading}>
              <SelectTrigger aria-label="Employee"><SelectValue placeholder={!locationId ? 'Select a location first' : karigars.isLoading ? 'Loading…' : 'Select employee'} /></SelectTrigger>
              <SelectContent>
                {(karigars.data ?? []).map((k) => <SelectItem key={k.employee_id} value={String(k.employee_id)}>{k.employee_name}</SelectItem>)}
              </SelectContent>
            </Select>
            {locationId && !karigars.isLoading && !(karigars.data ?? []).length && (
              <p className="text-xs text-muted-foreground">No employees are mapped to this location in OrnaVerse.</p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={create.isPending} onClick={save}>{create.isPending ? 'Creating…' : 'Create work order'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PurchaseOrderDialog({ line, onClose }) {
  const { companyId, company } = useMyCompany();
  const header = useOrderHeaderConfig(PURCHASE_ORDER_DOC);
  const [supplierId, setSupplierId] = useState(null);
  const suppliers = useQuery({
    queryKey: ['fulfilment', 'suppliers', line.item_id, companyId],
    queryFn: () => listPreferredSuppliers({ itemId: line.item_id, companyId }),
    enabled: !!companyId,
  });
  const rows = suppliers.data ?? [];
  const supplier = rows.find((s) => s.party_id === supplierId) ?? null;
  const create = useFulfilmentAction(
    () => createPurchaseOrderForLine({
      line, supplier, companyId, companyCode: company?.company_code, financialYearId: header.financialYearId,
      isTaxApplicable: header.isTaxApplicable, autoPosting: header.autoPosting, ledgerId: header.ledgerId, nextDocumentNo,
    }),
    'Purchase order created.',
  );
  const save = () => {
    if (!supplier) return toast.error('Select a supplier.');
    if (!header.financialYearId || !header.ledgerId) return toast.error(header.isConfigMissing ? "Purchase orders aren't set up for this store in OrnaVerse." : 'Store configuration is still loading — try again in a moment.');
    create.mutate(undefined, { onSuccess: onClose });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Purchase order · {line.document_no}</DialogTitle>
          <DialogDescription>Pick the supplier. Rates come from the supplier’s price list, as in OrnaVerse.</DialogDescription>
        </DialogHeader>
        {suppliers.isLoading ? <InlineLoader label="Loading suppliers…" /> : suppliers.isError ? (
          <ErrorState title="Couldn't load suppliers." onRetry={suppliers.refetch} />
        ) : rows.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">No supplier is set up for this item in OrnaVerse.</p>
        ) : (
          <div role="radiogroup" className="flex max-h-64 flex-col divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {rows.map((s) => (
              <button key={`${s.party_id}-${s.price_list_id}`} type="button" role="radio" aria-checked={supplierId === s.party_id} onClick={() => setSupplierId(s.party_id)}
                className={`flex items-center justify-between gap-3 px-3 py-2.5 text-left text-sm ${supplierId === s.party_id ? 'bg-primary/5' : 'hover:bg-muted/40'}`}>
                <span className="font-medium">{s.party_name ?? s.supplier_name ?? `Supplier ${s.party_id}`}</span>
                {s.is_preferred && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">Preferred</span>}
              </button>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!supplier || create.isPending} onClick={save}>{create.isPending ? 'Creating…' : 'Create purchase order'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LineBody({ line, companyId }) {
  const router = useRouter();
  const perms = useFulfilmentPermissions();
  const [tab, setTab] = useState('details');
  const [dialog, setDialog] = useState(null);
  const docNo = line.document_no ?? '';
  const orderItemId = line.transaction_item_id;

  const allocate = () => {
    const q = new URLSearchParams({ tab: 'allocation', order_item: String(orderItemId), order_no: docNo });
    router.push(`/branch-transfer?${q}`);
  };
  const actions = [
    allows('invoice', line) && { key: 'invoice', label: 'Bill now', icon: Receipt, variant: 'premium', onClick: () => router.push(`/orders?order=${encodeURIComponent(docNo)}`) },
    allows('route', line) && { key: 'route', label: 'Route to store', icon: Store, onClick: () => setDialog('route') },
    allows('allocate', line) && perms.canAllocate && { key: 'allocate', label: 'Allocate stock', icon: Package, onClick: allocate },
    allows('workOrder', line) && perms.canWorkOrder && { key: 'wo', label: 'Work order', icon: Hammer, onClick: () => setDialog('workOrder') },
    allows('purchaseOrder', line) && perms.canPurchaseOrder && { key: 'po', label: 'Purchase order', icon: ShoppingCart, onClick: () => setDialog('purchaseOrder') },
    { key: 'comment', label: 'Add comment', icon: MessageSquarePlus, onClick: () => setDialog('comment') },
    line.parent_state !== 28 && { key: 'reject', label: 'Reject item', icon: XCircle, variant: 'outline-destructive', onClick: () => setDialog('reject') },
  ].filter(Boolean);

  const routed = routingText(line, companyId);
  const due = dueText(line);

  return (
    <>
      <div className="flex gap-3">
        {line.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={resolveImageSrc(line.image)} alt="" className="h-20 w-20 shrink-0 rounded-lg border border-border object-cover" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{line.item_name ?? line.item_code}</p>
          <p className="text-xs text-muted-foreground">{line.item_code}{line.attribute ? ` · ${line.attribute}` : ''}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{fulfilmentStage(line)}</span>
            {due && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"><Clock className="h-3 w-3" aria-hidden="true" />{due}</span>}
          </div>
        </div>
      </div>
      {routed && <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground"><Store className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />{routed}</p>}
      {line.current_comment && <p className="rounded-lg border border-border px-3 py-2 text-sm">{line.current_comment}</p>}

      <div className="grid grid-cols-2 gap-2">
        {actions.map((a) => (
          <Button key={a.key} size="sm" variant={a.variant === 'premium' ? 'premium' : 'outline'}
            className={`gap-1.5 ${a.variant === 'outline-destructive' ? 'text-destructive' : ''} ${a.variant === 'premium' ? 'col-span-2' : ''}`}
            onClick={a.onClick}>
            <a.icon className="h-4 w-4" aria-hidden="true" /> {a.label}
          </Button>
        ))}
      </div>
      {allows('route', line) && !perms.isLoading && !(perms.canAllocate && perms.canWorkOrder && perms.canPurchaseOrder) && (
        <p className="text-xs text-muted-foreground">Some actions are hidden because this login lacks the OrnaVerse permission for them.</p>
      )}

      <PillTabs tabs={[{ key: 'details', label: 'Details' }, { key: 'history', label: 'History' }]} value={tab} onChange={setTab}
        getKey={(t) => t.key} getLabel={(t) => t.label} variant="pill" />
      {tab === 'details' ? (
        <div className="flex flex-col gap-1.5">
          <Field label="Order date" value={line.document_date ? formatDatePadded(line.document_date) : null} />
          <Field label="Line no." value={line.item_line_no} />
          <Field label="Pieces" value={line.pieces} />
          <Field label="Gross weight" value={line.weight != null ? `${Number(line.weight).toFixed(3)} g` : null} />
          <Field label="Net weight" value={line.net_weight != null ? `${Number(line.net_weight).toFixed(3)} g` : null} />
          <Field label="Karat / colour" value={[line.karat_name, line.metal_color_name].filter(Boolean).join(' · ') || null} />
          <Field label="Sub total" value={line.sub_total != null ? formatAmountOrDash(line.sub_total) : null} />
          <Field label="Net amount" value={line.net_amount != null ? formatAmountOrDash(line.net_amount) : null} />
          <Field label="Customer" value={line.party_name} />
          <Field label="Mobile" value={line.mobile} />
          <Field label="Fulfilling store" value={line.fulfilment_company_name} />
          <Field label="Instructions" value={line.special_instructions ?? line.user_description} />
        </div>
      ) : <History id={line.fulfilment_item_id} />}

      {(dialog === 'comment' || dialog === 'reject') && <ReasonCommentDialog mode={dialog} line={line} onClose={() => setDialog(null)} />}
      {dialog === 'route' && (
        <RouteDialog line={line} onClose={() => setDialog(null)}
          onAlternate={(a) => (a === 'allocate' ? allocate() : setDialog(a))} />
      )}
      {dialog === 'workOrder' && <WorkOrderDialog line={line} onClose={() => setDialog(null)} />}
      {dialog === 'purchaseOrder' && <PurchaseOrderDialog line={line} onClose={() => setDialog(null)} />}
    </>
  );
}

/** One order line in OrnaVerse's fulfilment pipeline, with the same actions OrnaVerse's console offers. */
export default function FulfilmentLineSheet({ fulfilmentItemId, onClose }) {
  const { companyId } = useMyCompany();
  const { data: line, isLoading, isError, refetch } = useFulfilmentLine(fulfilmentItemId);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{line?.document_no ?? 'Order fulfilment'}</SheetTitle>
          <SheetDescription>{line?.party_name ?? ' '}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4 pb-6">
          {isLoading ? <InlineLoader label="Loading…" /> : isError || !line
            ? <ErrorState title="Couldn't load this order line." onRetry={refetch} />
            : <LineBody line={line} companyId={companyId} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}
