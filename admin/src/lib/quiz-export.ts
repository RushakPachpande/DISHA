import { api } from './api';

export const EXPORT_DISABLED_HINT =
  'Close the quiz and wait until at least one student has attempted.';

export function canExportQuiz(quiz: { status: string; _count: { attempts: number } }) {
  return quiz.status === 'closed' && quiz._count.attempts >= 1;
}

export function quizExportFilename(quiz: { scheduledDate: string; name: string }) {
  const day = quiz.scheduledDate.slice(0, 10);
  const slug = quiz.name.trim().replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '') || 'quiz';
  return `quiz-${day}-${slug}`;
}

export async function downloadQuizExport(
  quizId: string,
  filename: string,
  format: 'xlsx' | 'csv',
) {
  const blob = await api<Blob>(`/api/quizzes/admin/${quizId}/export?format=${format}`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}
