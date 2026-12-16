'use client';

// Feedback on the POS from the stores: what to change, in which module, why, the store's suggested solution and
// screenshots. Stores see and add their own; head office (super admin) sees every store and replies / sets status.
import { useState } from 'react';
import { useSelector } from 'react-redux';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronDown, ImagePlus, Loader2, MessageSquarePlus, Plus, RefreshCw, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { selectActiveStoreId, selectActiveStoreName } from '@/store/slices/storeSlice';
import { selectIsSuperAdmin } from '@/store/slices/authSlice';
import {
  FEEDBACK_MAX_SCREENSHOTS, FEEDBACK_MODULES, FEEDBACK_PRIORITIES, FEEDBACK_SCREENSHOT_TYPES, FEEDBACK_STATUSES, FEEDBACK_TYPES,
} from '@/lib/feedback/constants';
import { feedbackCreateSchema } from '@/validators/feedbackSchema';

async function request(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed: HTTP ${res.status}`);
  return data;
}
const jsonBody = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const when = (v) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(v));

const STATUS_TONE = {
  open: 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200',
  in_progress: 'bg-sky-100 text-sky-900 dark:bg-sky-950/50 dark:text-sky-200',
  done: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200',
  not_planned: 'bg-muted text-muted-foreground',
};
const PRIORITY_TONE = { urgent: 'text-red-700 dark:text-red-300', high: 'text-orange-700 dark:text-orange-300', medium: 'text-foreground', low: 'text-muted-foreground' };

const EMPTY = {
  module: '', type: '', priority: '', title: '', reference: '', current: '', expected: '', solution: '', impact: '', contact: '', screenshots: [],
};

function Field({ label, hint, htmlFor, children, className = '' }) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <Label htmlFor={htmlFor} className="text-sm font-medium">
        {label} <span className="text-destructive">*</span>
      </Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function PickOne({ id, value, onChange, placeholder, options }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="h-11 w-full"><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        {options.map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** The new-feedback form: every field and at least one screenshot are required. */
function NewFeedbackDialog({ open, onOpenChange, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [uploading, setUploading] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));

  const upload = async (files) => {
    const list = [...files].slice(0, FEEDBACK_MAX_SCREENSHOTS - form.screenshots.length);
    if (!list.length) return;
    setUploading(true);
    try {
      for (const file of list) {
        if (!FEEDBACK_SCREENSHOT_TYPES.includes(file.type)) {
          toast.error(`${file.name}: only JPG or PNG screenshots`);
          continue;
        }
        const fd = new FormData();
        fd.append('file', file);
        const saved = await request('/api/ticketing/files', { method: 'POST', body: fd });
        setForm((f) => ({ ...f, screenshots: [...f.screenshots, { id: saved.id, file_name: saved.file_name, type: saved.type }] }));
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  const save = useMutation({
    mutationFn: (payload) => request('/api/feedback', jsonBody('POST', payload)),
    onSuccess: () => {
      toast.success('Feedback sent to head office');
      setForm(EMPTY);
      onSaved();
      onOpenChange(false);
    },
    onError: (err) => toast.error(err.message),
  });

  const submit = () => {
    const parsed = feedbackCreateSchema.safeParse(form);
    if (!parsed.success) return toast.error(parsed.error.issues[0]?.message ?? 'Fill in every field');
    save.mutate(parsed.data);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New feedback</DialogTitle>
          <DialogDescription>
            Tell head office what needs to change in the POS. Every field is required, with at least one screenshot.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Module" htmlFor="fb-module" className="sm:col-span-2">
            <PickOne id="fb-module" value={form.module} onChange={set('module')} placeholder="Which part of the POS?" options={FEEDBACK_MODULES.map((m) => [m, m])} />
          </Field>
          <Field label="Type" htmlFor="fb-type">
            <PickOne id="fb-type" value={form.type} onChange={set('type')} placeholder="What kind of feedback?" options={Object.entries(FEEDBACK_TYPES)} />
          </Field>
          <Field label="Priority" htmlFor="fb-priority">
            <PickOne id="fb-priority" value={form.priority} onChange={set('priority')} placeholder="How urgent?" options={Object.entries(FEEDBACK_PRIORITIES)} />
          </Field>
          <Field label="Title" htmlFor="fb-title" hint="One line, e.g. “Quote shows karat as metal weight”" className="sm:col-span-2">
            <Input id="fb-title" className="h-11" maxLength={120} value={form.title} onChange={set('title')} />
          </Field>
          <Field label="Where it happened" htmlFor="fb-ref" hint="Ticket / order / invoice number, or the page name" className="sm:col-span-2">
            <Input id="fb-ref" className="h-11" maxLength={200} value={form.reference} onChange={set('reference')} placeholder="e.g. BO1-26-0006-1, Download quote" />
          </Field>
          <Field label="What is happening now" htmlFor="fb-current" className="sm:col-span-2">
            <Textarea id="fb-current" rows={3} maxLength={2000} value={form.current} onChange={set('current')} placeholder="What you see today, step by step" />
          </Field>
          <Field label="What should change" htmlFor="fb-expected" className="sm:col-span-2">
            <Textarea id="fb-expected" rows={3} maxLength={2000} value={form.expected} onChange={set('expected')} placeholder="What it should show or do instead" />
          </Field>
          <Field label="Suggested solution" htmlFor="fb-solution" className="sm:col-span-2">
            <Textarea id="fb-solution" rows={3} maxLength={2000} value={form.solution} onChange={set('solution')} placeholder="How you would like it to work" />
          </Field>
          <Field label="Impact" htmlFor="fb-impact" hint="Who it affects and how often">
            <Input id="fb-impact" className="h-11" maxLength={500} value={form.impact} onChange={set('impact')} placeholder="e.g. every quote, 5 customers this week" />
          </Field>
          <Field label="Contact person" htmlFor="fb-contact" hint="Who head office can call about it">
            <Input id="fb-contact" className="h-11" maxLength={120} value={form.contact} onChange={set('contact')} placeholder="Name and mobile" />
          </Field>

          <Field label={`Screenshots (1 to ${FEEDBACK_MAX_SCREENSHOTS})`} htmlFor="fb-shots" className="sm:col-span-2">
            <div className="flex flex-wrap gap-2">
              {form.screenshots.map((s) => (
                <div key={s.id} className="relative size-20 overflow-hidden rounded-lg border border-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/ticketing/files/${s.id}`} alt={s.file_name} className="size-full object-cover" />
                  <button
                    type="button"
                    aria-label={`Remove ${s.file_name}`}
                    className="absolute right-0.5 top-0.5 rounded-full bg-background/90 p-0.5"
                    onClick={() => setForm((f) => ({ ...f, screenshots: f.screenshots.filter((x) => x.id !== s.id) }))}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              ))}
              {form.screenshots.length < FEEDBACK_MAX_SCREENSHOTS && (
                <label
                  htmlFor="fb-shots"
                  className="flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-border text-[11px] text-muted-foreground hover:border-primary"
                >
                  {uploading ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={18} aria-hidden="true" />}
                  {uploading ? 'Uploading' : 'Add'}
                </label>
              )}
              <input id="fb-shots" type="file" accept="image/jpeg,image/png" multiple className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
            </div>
          </Field>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" className="h-11" disabled={save.isPending || uploading} onClick={submit}>
            {save.isPending ? 'Sending…' : 'Send feedback'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Head office: set the status and reply to the store. */
function ReplyBox({ item, onSaved }) {
  const [status, setStatus] = useState(item.status);
  const [reply, setReply] = useState('');
  const save = useMutation({
    mutationFn: () => request(`/api/feedback/${item.id}`, jsonBody('PATCH', { status, reply })),
    onSuccess: () => {
      toast.success('Feedback updated');
      setReply('');
      onSaved();
    },
    onError: (err) => toast.error(err.message),
  });
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Head office reply</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="sm:w-48">
          <PickOne id={`st-${item.id}`} value={status} onChange={setStatus} placeholder="Status" options={Object.entries(FEEDBACK_STATUSES)} />
        </div>
        <Textarea rows={2} className="flex-1" maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to the store (optional)" />
      </div>
      <div>
        {/* Nothing to save until the status changes or a reply is written (a blank history entry helps no one). */}
        <Button type="button" size="sm" className="h-9" disabled={save.isPending || (status === item.status && !reply.trim())} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  );
}

function FeedbackCard({ item, showStore, isSuperAdmin, onSaved }) {
  const [open, setOpen] = useState(false);
  const rows = [
    ['Where it happened', item.reference],
    ['What is happening now', item.current],
    ['What should change', item.expected],
    ['Suggested solution', item.solution],
    ['Impact', item.impact],
    ['Contact person', item.contact],
  ];
  return (
    <div className="rounded-xl border border-border bg-card">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-start gap-3 p-4 text-left" aria-expanded={open}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">{item.title}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[item.status]}`}>{FEEDBACK_STATUSES[item.status]}</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{item.module}</span> · {FEEDBACK_TYPES[item.type]} ·{' '}
            <span className={`font-medium ${PRIORITY_TONE[item.priority]}`}>{FEEDBACK_PRIORITIES[item.priority]?.split(':')[0]}</span>
            {showStore && item.store?.name ? ` · ${item.store.name}` : ''} · {item.submitted_by} · {when(item.submitted_at)}
          </p>
        </div>
        <ChevronDown size={18} aria-hidden="true" className={`mt-1 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-border p-4 text-sm">
          <dl className="grid gap-3 sm:grid-cols-2">
            {rows.map(([k, v]) => (
              <div key={k} className={k.startsWith('What') || k === 'Suggested solution' ? 'sm:col-span-2' : ''}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="whitespace-pre-wrap text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            {item.screenshots.map((s) => (
              <a key={s.id} href={s.url} target="_blank" rel="noreferrer" className="size-24 overflow-hidden rounded-lg border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url} alt={s.file_name} className="size-full object-cover" />
              </a>
            ))}
          </div>
          {item.replies?.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {item.replies.map((r, i) => (
                <li key={i} className="rounded-lg bg-muted/40 p-2 text-xs">
                  <span className="font-semibold">{FEEDBACK_STATUSES[r.status]}</span> · {r.by} · {when(r.at)}
                  {r.reply && <p className="mt-0.5 whitespace-pre-wrap text-foreground">{r.reply}</p>}
                </li>
              ))}
            </ul>
          )}
          {isSuperAdmin && <ReplyBox item={item} onSaved={onSaved} />}
        </div>
      )}
    </div>
  );
}

export default function FeedbackPage() {
  const activeStoreId = useSelector(selectActiveStoreId);
  const activeStoreName = useSelector(selectActiveStoreName);
  const isSuperAdmin = useSelector(selectIsSuperAdmin);
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);

  const enabled = isSuperAdmin || !!activeStoreId;
  const query = useQuery({
    queryKey: ['store-feedback', status, isSuperAdmin ? 'all' : activeStoreId],
    queryFn: () => request(`/api/feedback?limit=100${status ? `&status=${status}` : ''}`),
    enabled,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['store-feedback'] });
  const counts = query.data?.counts ?? {};
  const all = Object.values(counts).reduce((a, b) => a + b, 0);

  if (!enabled) {
    return (
      <div className="p-4 md:p-6">
        <div className="rounded-xl border border-border p-6 text-center text-sm text-muted-foreground">Switch to a store to send or see feedback.</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-foreground">Feedback</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Changes the stores need in the POS · {isSuperAdmin ? 'all stores' : activeStoreName}
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" onClick={() => query.refetch()} disabled={query.isFetching} aria-label="Refresh">
            <RefreshCw size={16} className={query.isFetching ? 'animate-spin' : ''} aria-hidden="true" />
          </Button>
          {activeStoreId && (
            <Button type="button" className="h-11 flex-1 gap-1.5 sm:flex-none" onClick={() => setCreating(true)}>
              <Plus size={16} aria-hidden="true" /> New feedback
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter by status">
        {[['', 'All', all], ...Object.entries(FEEDBACK_STATUSES).map(([k, l]) => [k, l, counts[k] ?? 0])].map(([k, label, n]) => (
          <button
            key={k || 'all'}
            type="button"
            role="tab"
            aria-selected={status === k}
            onClick={() => setStatus(k)}
            className={`h-9 rounded-full border px-3 text-sm font-medium ${status === k ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'}`}
          >
            {label} <span className="opacity-70">{n}</span>
          </button>
        ))}
      </div>

      {query.isLoading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Loading feedback…</div>}
      {query.isError && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{query.error.message}</div>}
      {!query.isLoading && !query.isError && (query.data?.rows ?? []).length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-10 text-center">
          <MessageSquarePlus size={28} className="text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">No feedback here yet.</p>
        </div>
      )}
      <div className="flex flex-col gap-3">
        {(query.data?.rows ?? []).map((item) => (
          <FeedbackCard key={item.id} item={item} showStore={isSuperAdmin} isSuperAdmin={isSuperAdmin} onSaved={refresh} />
        ))}
      </div>

      <NewFeedbackDialog open={creating} onOpenChange={setCreating} onSaved={refresh} />
    </div>
  );
}
