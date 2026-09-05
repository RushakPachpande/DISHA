import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api, ApiError } from '@/lib/api';

type PruneTarget =
  | 'students'
  | 'reports'
  | 'attendance'
  | 'leaderboards'
  | 'reattempts'
  | 'reflections'
  | 'assessments'
  | 'all';

type PruneResult = { target: PruneTarget; deleted: Record<string, number> };

const actions: {
  target: PruneTarget;
  title: string;
  description: string;
  confirmTitle: string;
  confirmDescription: string;
  confirmLabel: string;
}[] = [
  {
    target: 'students',
    title: 'Prune students',
    description:
      'Deletes all students and their quiz activity, re-attempt grants, and attendance records. Groups, quizzes, sessions, and chairman mappings stay.',
    confirmTitle: 'Prune students?',
    confirmDescription:
      'This deletes every student account and cascaded quiz/attendance data tied to them. Groups, quizzes, attendance sessions, specializations, and chairman mappings are kept.',
    confirmLabel: 'Prune students',
  },
  {
    target: 'reports',
    title: 'Prune reports',
    description:
      'Deletes attendance sessions/records, quiz attempts, answers, and re-attempt grants. Reports and dashboard activity go empty.',
    confirmTitle: 'Prune reports data?',
    confirmDescription:
      'This deletes all attendance records and quiz activity used by reports. Students, groups, specializations, chairman mappings, and quiz definitions are kept.',
    confirmLabel: 'Prune reports',
  },
  {
    target: 'attendance',
    title: 'Prune attendance',
    description:
      'Deletes all attendance sessions and present/absent records. Quiz scores are kept.',
    confirmTitle: 'Prune attendance?',
    confirmDescription:
      'This deletes every attendance session and record. Students and quiz data are kept. Students will need to mark attendance again before starting a quiz.',
    confirmLabel: 'Prune attendance',
  },
  {
    target: 'leaderboards',
    title: 'Prune leaderboards',
    description:
      'Deletes all quiz attempts and answers, then resets leaderboard visibility/release flags. Attendance and re-attempt grants stay.',
    confirmTitle: 'Prune leaderboards?',
    confirmDescription:
      'This deletes all quiz attempts and answers, and resets leaderboard release flags. Attendance, re-attempt grants, students, and quiz definitions are kept.',
    confirmLabel: 'Prune leaderboards',
  },
  {
    target: 'reattempts',
    title: 'Prune re-attempts',
    description:
      'Deletes re-attempt grants and re-attempt attempts, then restores the original authoritative scores.',
    confirmTitle: 'Prune re-attempts?',
    confirmDescription:
      'This deletes re-attempt grants and any re-attempt attempts, then restores original quiz scores as authoritative. Attendance and primary attempts are kept.',
    confirmLabel: 'Prune re-attempts',
  },
  {
    target: 'reflections',
    title: 'Prune reflections',
    description:
      'Deletes all reflections, questions, student answers, and grading/review data. Students and quizzes are kept.',
    confirmTitle: 'Prune reflections?',
    confirmDescription:
      'This deletes every reflection, question, expected answer, student submission, and AI/manual review status. Students, quizzes, and attendance are kept.',
    confirmLabel: 'Prune reflections',
  },
  {
    target: 'assessments',
    title: 'Prune assessment attempts',
    description:
      'Deletes all assessment attempts and Yes/No answers. Assessment definitions and statements stay.',
    confirmTitle: 'Prune assessment attempts?',
    confirmDescription:
      'This deletes every assessment attempt and saved answer. Enneagram statements and assessment settings are kept. Students can take assessments again.',
    confirmLabel: 'Prune assessments',
  },
  {
    target: 'all',
    title: 'Prune all',
    description:
      'Runs students + attendance + leaderboards + re-attempts + reports + assessment attempts. Keeps quizzes, groups, chairman mappings, admin users, specializations, and settings.',
    confirmTitle: 'Prune all listed data?',
    confirmDescription:
      'This deletes students, attendance sessions/records, quiz attempts/answers, re-attempt grants, assessment attempts, and resets leaderboard flags. Quizzes, groups, chairman mappings, admin accounts, specializations, and system settings are kept.',
    confirmLabel: 'Prune all',
  },
];

function formatDeleted(deleted: Record<string, number>) {
  const parts = Object.entries(deleted)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => `${key}: ${count}`);
  return parts.length > 0 ? parts.join(', ') : 'nothing to delete';
}

export function DevToolsPage() {
  const qc = useQueryClient();
  const [pending, setPending] = useState<PruneTarget | null>(null);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const action = actions.find((item) => item.target === pending) ?? null;

  function closeDialog() {
    if (loading) return;
    setPending(null);
    setPassword('');
  }

  async function runPrune() {
    if (!pending) return;
    setLoading(true);
    try {
      const data = await api<{ ok: true; result: PruneResult }>(`/api/dev/prune/${pending}`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      toast.success(`Pruned ${data.result.target} (${formatDeleted(data.result.deleted)})`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin-dash'] }),
        qc.invalidateQueries({ queryKey: ['reports-student'] }),
        qc.invalidateQueries({ queryKey: ['reports-attendance'] }),
        qc.invalidateQueries({ queryKey: ['admin-lb'] }),
        qc.invalidateQueries({ queryKey: ['att-admin'] }),
        qc.invalidateQueries({ queryKey: ['att-status'] }),
        qc.invalidateQueries({ queryKey: ['quizzes'] }),
        qc.invalidateQueries({ queryKey: ['admin-quizzes-list'] }),
        qc.invalidateQueries({ queryKey: ['students'] }),
        qc.invalidateQueries({ queryKey: ['groups'] }),
        qc.invalidateQueries({ queryKey: ['chairman-videos'] }),
        qc.invalidateQueries({ queryKey: ['reflections'] }),
        qc.invalidateQueries({ queryKey: ['reflection'] }),
        qc.invalidateQueries({ queryKey: ['reflection-responses'] }),
        qc.invalidateQueries({ queryKey: ['assessments'] }),
        qc.invalidateQueries({ queryKey: ['assessment'] }),
        qc.invalidateQueries({ queryKey: ['assessment-results'] }),
      ]);
      setPending(null);
      setPassword('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Prune failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Dev Tools"
        description="Destructive prune actions for local testing. Hidden in production builds."
      />
      <Alert variant="destructive">
        <CircleAlert className="mt-0.5 size-4 shrink-0" />
        <div>
          <AlertTitle>Development only — destructive actions</AlertTitle>
          <AlertDescription>
            These buttons permanently delete data. Partial actions never remove quizzes, groups,
            specializations, or chairman mappings. <strong>Prune all</strong> is students,
            attendance, leaderboards, re-attempts, reports, and assessment attempts.
          </AlertDescription>
        </div>
      </Alert>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {actions.map((item) => (
          <Card
            key={item.target}
            className={item.target === 'all' ? 'sm:col-span-2 xl:col-span-2' : undefined}
          >
            <CardHeader>
              <CardTitle>{item.title}</CardTitle>
              <CardDescription>{item.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="destructive" onClick={() => setPending(item.target)}>
                {item.title}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        title={action?.confirmTitle ?? 'Prune data?'}
        description={action?.confirmDescription ?? ''}
        confirmLabel={action?.confirmLabel ?? 'Prune'}
        variant="destructive"
        loading={loading}
        requirePassword
        password={password}
        onPasswordChange={setPassword}
        onConfirm={() => void runPrune()}
      />
    </PageShell>
  );
}
