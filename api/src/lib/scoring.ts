export function scoreMcq(
  correctIds: string[],
  selectedIds: string[],
): { isCorrect: boolean; marks: number } {
  const correct = [...correctIds].sort();
  const selected = [...selectedIds].sort();
  if (correct.length === 0) return { isCorrect: false, marks: 0 };
  if (correct.length !== selected.length) return { isCorrect: false, marks: 0 };
  const match = correct.every((id, i) => id === selected[i]);
  return { isCorrect: match, marks: match ? 1 : 0 };
}
