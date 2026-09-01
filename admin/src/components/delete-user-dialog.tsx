import { useEffect, useState } from 'react';
import { Loader2, TriangleAlert } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/password-input';

export type DeleteUserKind =
  | 'student'
  | 'admin'
  | 'mentor'
  | 'quiz'
  | 'reflection'
  | 'assessment'
  | 'assessmentAttempt'
  | 'activity'
  | 'attendance'
  | 'specialization'
  | 'group';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: DeleteUserKind;
  name: string;
  email?: string;
  loading?: boolean;
  onConfirm: (password: string) => void | Promise<void>;
};

function consequences(kind: DeleteUserKind) {
  if (kind === 'student') {
    return 'This removes their sign-in sessions, attendance records, quiz attempts and answers, reflections, and individual activity scores.';
  }
  if (kind === 'mentor') {
    return 'This removes their sign-in sessions and unassigns their group. Attendance overrides they set stay on the roster.';
  }
  if (kind === 'admin') {
    return 'This removes their sign-in sessions. Attendance overrides they set stay on the roster.';
  }
  if (kind === 'quiz') {
    return 'This removes all questions, student attempts and answers, and reattempt grants. Leaderboards will no longer include this quiz.';
  }
  if (kind === 'reflection') {
    return 'This removes all questions, student submissions, answers, and review decisions.';
  }
  if (kind === 'assessment') {
    return 'This removes all statements, student attempts, answers, and personality reports.';
  }
  if (kind === 'assessmentAttempt') {
    return 'This removes the student\'s answers and personality report for this assessment. They can start again if the assessment window is still open.';
  }
  if (kind === 'attendance') {
    return 'This removes the session and all of its attendance records. Reports and Excel/CSV exports will no longer include them.';
  }
  if (kind === 'specialization') {
    return 'Assigned students keep their accounts; their specialization is cleared. Reports will no longer group them under this name.';
  }
  if (kind === 'group') {
    return 'Students in this group keep their accounts but will be unassigned and can select a new group. The assigned mentor stays signed in but loses this group, so they will no longer see its members, attendance, or scores. Group activity scores for this group are also removed.';
  }
  return 'This removes all individual and group scores. Leaderboards will no longer include this activity.';
}

function subjectLabel(kind: DeleteUserKind) {
  if (kind === 'student') return 'student';
  if (kind === 'mentor') return 'mentor';
  if (kind === 'admin') return 'admin';
  if (kind === 'quiz') return 'quiz';
  if (kind === 'reflection') return 'reflection';
  if (kind === 'assessment') return 'assessment';
  if (kind === 'assessmentAttempt') return 'attempt report';
  if (kind === 'attendance') return 'attendance session';
  if (kind === 'specialization') return 'specialization';
  if (kind === 'group') return 'group';
  return 'activity';
}

export function DeleteUserDialog({
  open,
  onOpenChange,
  kind,
  name,
  email,
  loading = false,
  onConfirm,
}: Props) {
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (!open) setPassword('');
  }, [open]);

  const label = subjectLabel(kind);
  const subject = email ? `${name} (${email})` : name;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="p-0">
        <div className="flex items-start gap-3 bg-warning-muted px-6 pt-6 text-warning-muted-foreground">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-card/80">
            <TriangleAlert className="size-5" />
          </span>
          <AlertDialogHeader className="flex-1 pb-4">
            <AlertDialogTitle>Delete {label} permanently?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-current">
              This cannot be undone. {subject} will be permanently deleted. {consequences(kind)}
            </AlertDialogDescription>
          </AlertDialogHeader>
        </div>
        <form
          className="flex flex-col gap-2 px-6 pt-4"
          autoComplete="off"
          onSubmit={(e) => e.preventDefault()}
        >
          <input
            type="text"
            tabIndex={-1}
            aria-hidden="true"
            autoComplete="off"
            name="prevent-username-autofill"
            defaultValue=""
            className="pointer-events-none absolute h-0 w-0 opacity-0"
          />
          <Label htmlFor="delete-user-admin-reauth">Your admin password</Label>
          <PasswordInput
            id="delete-user-admin-reauth"
            name="admin-delete-reauth"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disableAutofill
            disabled={loading}
          />
        </form>
        <AlertDialogFooter className="flex justify-between gap-2 px-6 pb-6 sm:justify-between">
          <Button
            type="button"
            variant="destructive"
            disabled={loading || !password.trim()}
            onClick={() => void Promise.resolve(onConfirm(password))}
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : null}
            Delete permanently
          </Button>
          <AlertDialogCancel autoFocus disabled={loading}>
            Cancel
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
