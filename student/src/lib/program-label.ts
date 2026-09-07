export function inductionProgramLabel(courseName?: string | null) {
  const name = courseName?.trim();
  return name ? `${name} Induction` : 'DISHA Induction';
}
