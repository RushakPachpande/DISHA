import type { ReactNode } from 'react';
import { Check, Timer, X } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';

export type QuizReviewState =
  'default' | 'correct-selected' | 'incorrect-selected' | 'correct-missed';

export function QuizTimer({ label, remainingMs }: { label: string; remainingMs: number | null }) {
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

export function QuizProgress({
  current,
  total,
  answered,
}: {
  current: number;
  total: number;
  answered: number;
}) {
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

  const reviewLabel =
    reviewState === 'correct-selected'
      ? 'Your answer · Correct'
      : reviewState === 'incorrect-selected'
        ? 'Your answer · Incorrect'
        : reviewState === 'correct-missed'
          ? 'Correct answer'
          : null;

  const reviewClasses =
    reviewState === 'correct-selected'
      ? 'border-2 border-brand-green bg-brand-green/15 font-medium text-foreground shadow-sm ring-2 ring-brand-green/20'
      : reviewState === 'incorrect-selected'
        ? 'border-2 border-destructive bg-destructive/15 font-semibold text-destructive shadow-sm ring-2 ring-destructive/25'
        : reviewState === 'correct-missed'
          ? 'border-2 border-dashed border-brand-green bg-brand-green/5 text-foreground'
          : 'border border-border/80 bg-muted/20 text-muted-foreground';

  const iconClasses =
    reviewState === 'correct-selected'
      ? 'border-brand-green bg-brand-green text-brand-green-foreground'
      : reviewState === 'incorrect-selected'
        ? 'border-destructive bg-destructive text-destructive-foreground'
        : reviewState === 'correct-missed'
          ? 'border-brand-green bg-brand-green/20 text-brand-green'
          : 'border-muted-foreground/30 bg-muted/40 text-muted-foreground';

  const content = (
    <>
      <span
        className={cn(
          'flex size-6 shrink-0 items-center justify-center rounded-full border-2',
          isReview
            ? iconClasses
            : selected
              ? 'border-brand-green bg-brand-green text-brand-green-foreground'
              : 'border-input',
        )}
      >
        {isReview && reviewState === 'incorrect-selected' ? (
          <X className="size-3.5 stroke-[2.5]" />
        ) : (isReview && reviewState === 'correct-selected') ||
          (isReview && reviewState === 'correct-missed') ||
          (!isReview && selected) ? (
          <Check className="size-3.5 stroke-[2.5]" />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="min-w-0">{children}</span>
        {isReview && reviewLabel ? (
          <span
            className={cn(
              'text-xs font-medium',
              reviewState === 'incorrect-selected' && 'text-destructive',
              reviewState === 'correct-selected' && 'text-brand-green',
              reviewState === 'correct-missed' && 'text-brand-green',
            )}
          >
            {reviewLabel}
          </span>
        ) : null}
      </span>
    </>
  );

  if (isReview) {
    return (
      <div
        className={cn(
          'flex min-h-12 w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-base',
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
