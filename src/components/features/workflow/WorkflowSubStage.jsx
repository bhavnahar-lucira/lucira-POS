import { cn } from '@/lib/utils';

/**
 * Where an order is inside its current stage — e.g. "Casting · 2/9 · Vendor A · 3d delay".
 * @param {{ subStage: { label: string, detail?: string|null, step?: {index,total}|null, delayed?: boolean }|null }} props
 */
export default function WorkflowSubStage({ subStage, className }) {
  if (!subStage?.label) return null;
  return (
    <span className={cn('inline-flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs', className)}>
      <span className="font-medium text-foreground/80">{subStage.label}</span>
      {subStage.step && (
        <span className="tabular-nums text-muted-foreground">{subStage.step.index}/{subStage.step.total}</span>
      )}
      {subStage.detail && (
        <span className={cn('min-w-0 break-words', subStage.delayed ? 'text-status-error' : 'text-muted-foreground')}>
          · {subStage.detail}
        </span>
      )}
    </span>
  );
}
