import type { QuizReviewState } from '@/components/quiz-kit';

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
