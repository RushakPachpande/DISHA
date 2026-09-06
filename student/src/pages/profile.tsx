import { useQuery } from '@tanstack/react-query';
import { PageShell } from '@/components/page-shell';
import { CalendarCheck, LogOut, Trophy, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PageEmpty } from '@/components/page-state';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { isStudentUser } from '@/lib/types';

type AttendanceRow = {
  id: string;
  name: string;
  present: boolean;
};

export function ProfilePage() {
  const { user, logout, features } = useAuth();
  const student = isStudentUser(user) ? user : null;
  const navigate = useNavigate();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const dash = useQuery({
    queryKey: ['dashboard'],
    queryFn: () =>
      api<{ ranks: { individualRank: number | null; groupRank: number | null } }>(
        '/api/students/me/dashboard',
      ),
  });
  const hist = useQuery({
    queryKey: ['history'],
    queryFn: () =>
      api<{
        attempts: {
          id: string;
          quizName: string;
          status: string;
          score: number | null;
          maxScore: number;
          scoreHidden?: boolean;
          submittedAt?: string | null;
          startedAt?: string;
        }[];
        activities: {
          id: string;
          name: string;
          marks: number;
          maxMarks: number;
          recordedAt: string;
        }[];
      }>('/api/students/me/history'),
  });
  const attendance = useQuery({
    queryKey: ['attendance-history'],
    queryFn: () => api<{ sessions: AttendanceRow[] }>('/api/attendance/history'),
  });
  const ranks = dash.data?.ranks;
  const attempts = hist.data?.attempts ?? [];
  const activities = hist.data?.activities ?? [];
  const attendanceRows = attendance.data?.sessions ?? [];

  return (
    <PageShell>
      <Card>
        <CardHeader>
          <CardTitle className="font-display text-2xl">{student?.fullName}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {student?.specialization?.name ?? 'Specialization pending'}
          </p>
          <p className="text-sm text-muted-foreground">
            {student?.college?.name ?? 'College pending'}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-4 text-sm">
            <span className="flex items-center gap-1.5">
              <Users /> {student?.group?.name ?? 'No group'}
            </span>
            {features.leaderboardEnabled && features.individualLeaderboardEnabled ? (
              <span className="flex items-center gap-1.5">
                <Trophy /> Individual {ranks?.individualRank ? `#${ranks.individualRank}` : '—'}
              </span>
            ) : null}
            {features.leaderboardEnabled && features.groupLeaderboardEnabled ? (
              <span>Group {ranks?.groupRank ? `#${ranks.groupRank}` : '—'}</span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Attendance</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {attendance.isPending ? (
            <Skeleton className="h-16" />
          ) : attendanceRows.length === 0 ? (
            <PageEmpty
              icon={CalendarCheck}
              title="No attendance yet"
              description="Opened sessions will appear here."
            />
          ) : (
            <>
              {attendanceRows.slice(0, 5).map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{row.name}</span>
                  <Badge variant={row.present ? 'success' : 'outline'}>
                    {row.present ? 'Present' : 'Absent'}
                  </Badge>
                </div>
              ))}
              <Button variant="outline" asChild>
                <Link to="/attendance/history">View all attendance</Link>
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Score history</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {hist.isPending ? (
            <Skeleton className="h-16" />
          ) : attempts.length === 0 && activities.length === 0 ? (
            <PageEmpty
              title="No scores yet"
              description="Quiz and activity marks will appear here."
            />
          ) : (
            <>
              {attempts.slice(0, 3).map((a) => (
                <div key={a.id} className="flex justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{a.quizName}</span>
                  <span className="shrink-0 font-semibold">
                    {a.score != null
                      ? `${a.score}/${a.maxScore}`
                      : a.scoreHidden
                        ? 'Hidden'
                        : a.status}
                  </span>
                </div>
              ))}
              {activities.slice(0, 3).map((a) => (
                <div key={a.id} className="flex justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{a.name}</span>
                  <span className="shrink-0 font-semibold">
                    {a.marks}/{a.maxMarks}
                  </span>
                </div>
              ))}
              <Button variant="outline" asChild>
                <Link to="/scores/history">View full score history</Link>
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>{student?.email}</p>
          {student?.collegeEmail ? <p>College email: {student.collegeEmail}</p> : null}
          {student?.mentor ? (
            <p>
              Mentor: {student.mentor.name} ({student.mentor.email})
            </p>
          ) : (
            <p>Mentor: Not assigned</p>
          )}
          <p>{student?.phone}</p>
          <Separator />
          <Button variant="outline" onClick={() => setLogoutOpen(true)}>
            <LogOut data-icon="inline-start" />
            Logout
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={logoutOpen}
        onOpenChange={setLogoutOpen}
        title="Sign out?"
        description="You will need to sign in again to continue."
        confirmLabel="Sign out"
        variant="warning"
        onConfirm={async () => {
          await logout();
          navigate('/login');
        }}
      />
    </PageShell>
  );
}
