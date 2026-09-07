import type { ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import type { QuizReviewState } from '@/lib/quiz-review-utils';
import { cn } from '@/lib/utils';

export function QuizReviewOption({
  children,
  reviewState = 'default',
}: {
  children: ReactNode;
  reviewState?: QuizReviewState;
}) {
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

  return (
    <div
      className={cn(
        'flex min-h-12 w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-base',
        reviewClasses,
      )}
    >
      <span
        className={cn(
          'flex size-6 shrink-0 items-center justify-center rounded-full border-2',
          iconClasses,
        )}
      >
        {reviewState === 'incorrect-selected' ? (
          <X className="size-3.5 stroke-[2.5]" />
        ) : reviewState === 'correct-selected' || reviewState === 'correct-missed' ? (
          <Check className="size-3.5 stroke-[2.5]" />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="min-w-0">{children}</span>
        {reviewLabel ? (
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
    </div>
  );
}
