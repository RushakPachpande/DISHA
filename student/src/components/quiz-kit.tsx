import type { ReactNode } from 'react';
import { Check, Timer, X } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';

export type QuizReviewState = 'default' | 'correct-selected' | 'incorrect-selected' | 'correct-missed';

export function QuizTimer({
  label,
  remainingMs,
}: {
  label: string;
  remainingMs: number | null;
}) {
  const urgent = remainingMs != null && remainingMs <= 2 * 60_000;
  const warning = remainingMs != null && remainingMs <= 5 * 60_000 && !urgent;
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-xl border px-3 py-2',
        urgent && 'border-destructive bg-destructive/10 text-destructive',
        warning && 'border-warning bg-warning-muted text-warning-muted-foreground',
        !urgent && !warning && 'border-border bg-card',
        (urgent || warning) && 'live-pulse',
      )}
    >
      <Timer />
      <span className="font-display text-2xl font-extrabold tabular-nums">{label}</span>
    </div>
  );
}

export function QuizProgress({ current, total, answered }: { current: number; total: number; answered: number }) {
  const pct = total > 0 ? Math.round((current / total) * 100) : 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold">
          Question {current} of {total}
        </span>
        <span className="text-muted-foreground">{answered} answered</span>
      </div>
      <Progress value={pct} />
    </div>
  );
}

export function QuizOption({
  selected,
  onSelect,
  children,
  mode = 'take',
  reviewState = 'default',
}: {
  selected: boolean;
  onSelect?: () => void;
  children: ReactNode;
  mode?: 'take' | 'review';
  reviewState?: QuizReviewState;
}) {
  const isReview = mode === 'review';

  const reviewClasses =
    reviewState === 'correct-selected'
      ? 'border-brand-green bg-brand-green/10 font-medium'
      : reviewState === 'incorrect-selected'
        ? 'border-destructive bg-destructive/10 font-medium'
        : reviewState === 'correct-missed'
          ? 'border-brand-green/50 bg-brand-green/5'
          : 'border-border bg-muted/30';

  const iconClasses =
    reviewState === 'correct-selected'
      ? 'border-brand-green bg-brand-green text-brand-green-foreground'
      : reviewState === 'incorrect-selected'
        ? 'border-destructive bg-destructive text-destructive-foreground'
        : reviewState === 'correct-missed'
          ? 'border-brand-green/50 bg-transparent text-brand-green'
          : selected
            ? 'border-brand-green bg-brand-green text-brand-green-foreground'
            : 'border-input';

  const content = (
    <>
      <span
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-full border',
          isReview ? iconClasses : selected ? 'border-brand-green bg-brand-green text-brand-green-foreground' : 'border-input',
        )}
      >
        {isReview && reviewState === 'incorrect-selected' ? (
          <X className="size-3" />
        ) : (isReview && reviewState === 'correct-selected') || (isReview && reviewState === 'correct-missed') || (!isReview && selected) ? (
          <Check className="size-3" />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </>
  );

  if (isReview) {
    return (
      <div
        className={cn(
          'flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-base',
          reviewClasses,
        )}
      >
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-base transition-[border-color,background-color,box-shadow] duration-150',
        selected ? 'ring-brand-gradient bg-brand-green/10 font-medium' : 'hover:border-primary/30',
      )}
    >
      {content}
    </button>
  );
}

export function optionReviewState(
  option: { id: string; isCorrect?: boolean },
  selectedOptionIds: string[],
): QuizReviewState {
  const selected = selectedOptionIds.includes(option.id);
  const correct = option.isCorrect === true;
  if (selected && correct) return 'correct-selected';
  if (selected && !correct) return 'incorrect-selected';
  if (!selected && correct) return 'correct-missed';
  return 'default';
}
