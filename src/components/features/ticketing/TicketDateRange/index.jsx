'use client';

import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { todayDateString } from '@/lib/dateUtils';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function monthRange(offset) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const last = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  return { from: ymd(first), to: offset === 0 ? todayDateString() : ymd(last) };
}

const PRESETS = {
  all: { label: 'All time', range: () => ({ from: '', to: '' }) },
  this_month: { label: 'This month', range: () => monthRange(0) },
  last_month: { label: 'Last month', range: () => monthRange(-1) },
};
const CUSTOM = 'custom';

/** Created-date range for the ticket list: a quick period plus From/To dates. */
export default function TicketDateRange({ value, onChange }) {
  const today = todayDateString();
  const period = Object.entries(PRESETS).find(([, p]) => {
    const r = p.range();
    return r.from === value.from && r.to === value.to;
  })?.[0] ?? CUSTOM;

  return (
    <div className="grid w-full grid-cols-2 gap-2 md:flex md:w-auto md:items-center">
      <Select value={period} onValueChange={(v) => v !== CUSTOM && onChange(PRESETS[v].range())}>
        <SelectTrigger className="col-span-2 h-10 w-full md:h-9 md:w-36" aria-label="Created period">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(PRESETS).map(([key, p]) => <SelectItem key={key} value={key}>{p.label}</SelectItem>)}
          <SelectItem value={CUSTOM} disabled={period !== CUSTOM}>Custom range</SelectItem>
        </SelectContent>
      </Select>
      <Input
        type="date"
        value={value.from}
        max={value.to || today}
        onChange={(e) => onChange({ ...value, from: e.target.value })}
        aria-label="Created from"
        className="h-10 min-w-0 md:h-9 md:w-37.5"
      />
      <Input
        type="date"
        value={value.to}
        min={value.from || undefined}
        max={today}
        onChange={(e) => onChange({ ...value, to: e.target.value })}
        aria-label="Created to"
        className="h-10 min-w-0 md:h-9 md:w-37.5"
      />
    </div>
  );
}
