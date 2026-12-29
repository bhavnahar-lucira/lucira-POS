'use client';

// The period at a glance: how many losses were recorded, and the most common answers to each choice question.

import { CHOICE_TYPES, OTHER, choicesOf } from '@/lib/lossOfSale/questions';

const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

function RankedCard({ title, items }) {
  const total = items.reduce((n, i) => n + i.count, 0);
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {items.length ? (
        <ul className="flex flex-col gap-2.5">
          {items.slice(0, 5).map((i) => (
            <li key={i.value} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-foreground">{i.value}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{i.count} · {pct(i.count, total)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div className="h-full rounded-full bg-primary" style={{ width: `${pct(i.count, total)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No answers yet.</p>
      )}
    </div>
  );
}

export default function LossOfSaleSummary({ summary, questions }) {
  if (!summary) return null;
  const choiceQuestions = questions.filter((q) => !q.hidden && CHOICE_TYPES.includes(q.type));
  const ranked = (q) => {
    const counts = summary.counts?.[q.id] ?? {};
    const known = new Set(choicesOf(q));
    // Answers to choices since removed in the admin are still counted, after the current ones.
    const values = [...choicesOf(q), ...Object.keys(counts).filter((v) => !known.has(v) && v !== OTHER)];
    return values.map((value) => ({ value, count: counts[value] ?? 0 })).filter((i) => i.count).sort((a, b) => b.count - a.count);
  };

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <div className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Losses recorded</p>
        <p className="text-3xl font-bold tabular-nums text-foreground">{summary.total}</p>
      </div>
      {choiceQuestions.map((q) => <RankedCard key={q.id} title={q.text} items={ranked(q)} />)}
    </div>
  );
}
