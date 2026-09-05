import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

type HistoryMark = 'P' | 'A' | 'NR' | 'sunday' | null;

export type AttendanceStudentHistory = {
  studentId: string;
  name: string;
  groupName: string | null;
  registeredAt: string;
  days: {
    ymd: string;
    label: string;
    weekday: string;
    relative: 'Today' | 'Yesterday' | null;
    isSunday: boolean;
    hasSession: boolean;
    mark: HistoryMark;
  }[];
};

function statusCopy(mark: HistoryMark) {
  if (mark === 'P')
    return {
      label: 'Present',
      className: undefined as string | undefined,
      variant: 'success' as const,
    };
  if (mark === 'A') {
    return {
      label: 'Absent',
      className: 'border-destructive/40 bg-destructive text-destructive-foreground capitalize',
      variant: 'outline' as const,
    };
  }
  if (mark === 'NR')
    return { label: 'N/A', className: 'text-muted-foreground', variant: 'outline' as const };
  if (mark === 'sunday')
    return { label: 'Sunday', className: 'text-muted-foreground', variant: 'secondary' as const };
  return { label: '—', className: 'text-muted-foreground', variant: 'outline' as const };
}

export function AttendanceDayHistoryDialog({
  studentId,
  fallbackName,
  onClose,
}: {
  studentId: string | null;
  fallbackName?: string;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ['reports-attendance-history', studentId],
    queryFn: () => api<AttendanceStudentHistory>(`/api/reports/attendance?studentId=${studentId}`),
    enabled: Boolean(studentId),
  });
  const data = q.data;
  const title = data?.name ?? fallbackName ?? 'Student';

  return (
    <Dialog
      open={Boolean(studentId)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex max-h-[min(36rem,calc(100vh-4rem))] max-w-lg flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {data
              ? `${data.groupName ?? 'Unassigned'} · Registered ${data.registeredAt}`
              : 'Day-wise attendance from induction start through today.'}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto">
          {q.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : q.isError ? (
            <p className="text-sm text-destructive">
              {q.error instanceof ApiError ? q.error.message : 'Could not load attendance history.'}
            </p>
          ) : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead align="start">Date</TableHead>
                    <TableHead align="start">Day</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.days ?? []).map((day) => {
                    const status = statusCopy(day.mark);
                    return (
                      <TableRow
                        key={day.ymd}
                        className={cn(day.mark === 'sunday' && 'bg-muted/40 text-muted-foreground')}
                      >
                        <TableCell align="start">
                          <div className="flex flex-col">
                            <span>{day.label}</span>
                            {day.relative ? (
                              <span className="text-xs text-muted-foreground">{day.relative}</span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell align="start">{day.weekday}</TableCell>
                        <TableCell>
                          {day.mark === 'P' || day.mark === 'A' ? (
                            <Badge variant={status.variant} className={status.className}>
                              {status.label}
                            </Badge>
                          ) : (
                            <span className={status.className}>{status.label}</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
