import { useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { useQuery } from '@tanstack/react-query';
import { PageEmpty, PageError } from '@/components/page-state';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/lib/api';

type MarkInfo = boolean | { present: boolean; status: string | null; source: string | null };

type Attendance = {
  date: string;
  sessions: { id: string; name: string; startsAt: string; endsAt: string; active: boolean }[];
  students: {
    id: string;
    fullName: string | null;
    email: string;
    marks: Record<string, MarkInfo>;
  }[];
};

function isPresent(mark: MarkInfo | undefined) {
  if (!mark) return false;
  if (typeof mark === 'boolean') return mark;
  return mark.present;
}

function isAdminMark(mark: MarkInfo | undefined) {
  return typeof mark === 'object' && mark?.source === 'admin';
}

function todayYmd() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function MentorStudentsPage() {
  const [date, setDate] = useState(todayYmd());
  const q = useQuery({
    queryKey: ['mentor-attendance', date],
    queryFn: () => api<Attendance>(`/api/mentor/attendance?date=${encodeURIComponent(date)}`),
  });

  return (
    <PageShell>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-extrabold">Group</h1>
          <p className="text-sm text-muted-foreground">Attendance for your assigned students.</p>
        </div>
        <Input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="w-full sm:w-44"
        />
      </div>
      {q.isPending ? (
        <Skeleton className="h-48" />
      ) : q.isError ? (
        <PageError
          message={q.error instanceof Error ? q.error.message : 'Could not load attendance.'}
        />
      ) : !q.data || q.data.students.length === 0 ? (
        <PageEmpty title="No students" description="Your group has no assigned students yet." />
      ) : q.data.sessions.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No sessions</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            There are no attendance sessions on this date. {q.data.students.length} group members.
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead align="start" wrap>
                  Student
                </TableHead>
                {q.data.sessions.map((session) => (
                  <TableHead key={session.id}>{session.name}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.students.map((student) => (
                <TableRow key={student.id}>
                  <TableCell align="start" wrap>
                    <p className="font-medium">{student.fullName || student.email}</p>
                    <p className="text-xs text-muted-foreground break-all">{student.email}</p>
                  </TableCell>
                  {q.data.sessions.map((session) => {
                    const mark = student.marks[session.id];
                    const present = isPresent(mark);
                    return (
                      <TableCell key={session.id}>
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          <Badge variant={present ? 'success' : 'outline'}>
                            {present ? 'Present' : 'Absent'}
                          </Badge>
                          {isAdminMark(mark) ? <Badge variant="outline">Admin</Badge> : null}
                        </div>
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
