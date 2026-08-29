import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { StudentScoreTrend } from '@/components/student-score-trend';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';

type AttendanceDayMark = 'present' | 'absent' | 'na';
type ReflectionDayMark = 'submitted' | 'not_submitted' | 'na';
type QuizDayMark = 'attempted' | 'not_attempted' | 'na';
type ActivityDayMark = 'participated' | 'not_participated' | 'pending' | 'na';

export type StudentPerformanceHistory = {
  studentId: string;
  name: string;
  email: string;
  groupName: string | null;
  registeredAt: string;
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  days: {
    ymd: string;
    displayDate: string;
    weekday: string;
    attendanceMark: AttendanceDayMark;
    reflectionMark: ReflectionDayMark;
    quizMark: QuizDayMark;
    activityMark: ActivityDayMark;
    attendanceScore: number | null;
    reflectionScore: number | null;
    quizScore: number | null;
    activityScore: number | null;
  }[];
};

type BadgeStyle = {
  label: string;
  className?: string;
  variant: 'success' | 'outline' | 'secondary';
};

function attendanceBadge(mark: AttendanceDayMark): BadgeStyle {
  if (mark === 'present') return { label: 'Present', variant: 'success' };
  if (mark === 'absent') {
    return {
      label: 'Absent',
      className: 'border-destructive/40 bg-destructive text-destructive-foreground capitalize',
      variant: 'outline',
    };
  }
  return { label: 'N/A', className: 'text-muted-foreground', variant: 'outline' };
}

function reflectionBadge(mark: ReflectionDayMark): BadgeStyle {
  if (mark === 'submitted') return { label: 'Submitted', variant: 'success' };
  if (mark === 'not_submitted') {
    return {
      label: 'Not Submitted',
      className: 'border-destructive/40 bg-destructive text-destructive-foreground capitalize',
      variant: 'outline',
    };
  }
  return { label: 'N/A', className: 'text-muted-foreground', variant: 'outline' };
}

function quizBadge(mark: QuizDayMark): BadgeStyle {
  if (mark === 'attempted') return { label: 'Attempted', variant: 'success' };
  if (mark === 'not_attempted') {
    return {
      label: 'Not Attempted',
      className: 'border-destructive/40 bg-destructive text-destructive-foreground capitalize',
      variant: 'outline',
    };
  }
  return { label: 'N/A', className: 'text-muted-foreground', variant: 'outline' };
}

function activityBadge(mark: ActivityDayMark): BadgeStyle {
  if (mark === 'participated') return { label: 'Participated', variant: 'success' };
  if (mark === 'not_participated') {
    return {
      label: 'Not Participated',
      className: 'border-destructive/40 bg-destructive text-destructive-foreground capitalize',
      variant: 'outline',
    };
  }
  if (mark === 'pending') return { label: 'Pending', variant: 'secondary' };
  return { label: 'N/A', className: 'text-muted-foreground', variant: 'outline' };
}

function CategoricalBadge({ style }: { style: BadgeStyle }) {
  if (style.variant === 'outline' && style.className?.includes('text-muted-foreground')) {
    return <span className={style.className}>{style.label}</span>;
  }
  return (
    <Badge variant={style.variant} className={style.className}>
      {style.label}
    </Badge>
  );
}

export function StudentPerformanceHistoryDialog({
  studentId,
  fallbackName,
  onClose,
}: {
  studentId: string | null;
  fallbackName?: string;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ['reports-student-history', studentId],
    queryFn: () => api<StudentPerformanceHistory>(`/api/reports/student?studentId=${studentId}`),
    enabled: Boolean(studentId),
  });
  const data = q.data;
  const title = data?.name ?? fallbackName ?? 'Student';

  return (
    <Dialog open={Boolean(studentId)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[min(90vh,calc(100vh-4rem))] max-w-4xl flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {data
              ? `${data.groupName ?? 'Unassigned'} · Registered ${data.registeredAt}`
              : 'Day-wise performance from induction start through today.'}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto">
          {q.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : q.isError ? (
            <p className="text-sm text-destructive">
              {q.error instanceof ApiError ? q.error.message : 'Could not load performance history.'}
            </p>
          ) : (data?.days.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">No days in the induction window yet.</p>
          ) : (
            <div className="flex flex-col gap-4">
              <StudentScoreTrend fromYmd={data!.from} days={data!.days} />
              <div className="rounded-lg border">
                <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Attendance</TableHead>
                    <TableHead>Reflection</TableHead>
                    <TableHead>Quiz</TableHead>
                    <TableHead>Activity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.days ?? []).map((day) => (
                    <TableRow key={day.ymd}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span>{day.displayDate}</span>
                          <span className="text-xs text-muted-foreground">{day.weekday}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <CategoricalBadge style={attendanceBadge(day.attendanceMark)} />
                      </TableCell>
                      <TableCell>
                        <CategoricalBadge style={reflectionBadge(day.reflectionMark)} />
                      </TableCell>
                      <TableCell>
                        <CategoricalBadge style={quizBadge(day.quizMark)} />
                      </TableCell>
                      <TableCell>
                        <CategoricalBadge style={activityBadge(day.activityMark)} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
