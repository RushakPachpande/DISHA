import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, LogOut, Mail, Phone, Trophy, UserRound, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { BentoCell, BentoGrid } from '@/components/bento-grid';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageShell } from '@/components/page-shell';
import { PageEmpty } from '@/components/page-state';
import { inductionProgramLabel } from '@/components/program-hero';
import { SectionHeader } from '@/components/section-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/use-auth';
import { api } from '@/lib/api';
import { isStudentUser, type StudentUser } from '@/lib/types';
import { cn } from '@/lib/utils';

type AttendanceRow = {
  id: string;
  name: string;
  present: boolean;
};

type HistoryAttempt = {
  id: string;
  quizName: string;
  status: string;
  score: number | null;
  maxScore: number;
  scoreHidden?: boolean;
};

type HistoryActivity = {
  id: string;
  name: string;
  marks: number;
  maxMarks: number;
};

function MetaChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/70 bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur-sm">
      {children}
    </span>
  );
}

function RankTile({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Trophy;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-background/70 px-2.5 py-3 shadow-sm backdrop-blur-sm sm:px-3">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
        <Icon className="size-3.5 shrink-0 text-primary" />
        <span className="truncate">{label}</span>
      </p>
      <p className="font-display mt-1 text-2xl font-extrabold tabular-nums text-foreground sm:text-3xl">
        {value}
      </p>
    </div>
  );
}

function IdentityPlate({
  student,
  individualRank,
  groupRank,
  showIndividual,
  showGroup,
}: {
  student: StudentUser | null;
  individualRank: number | null | undefined;
  groupRank: number | null | undefined;
  showIndividual: boolean;
  showGroup: boolean;
}) {
  const program = inductionProgramLabel(student?.course?.name);
  const showRanks = showIndividual || showGroup;

  return (
    <Card className="program-hero relative overflow-hidden border-primary/20 shadow-card">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-1 h-1 bg-linear-to-r from-brand-green via-primary to-brand-green/70"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -top-24 -right-16 size-56 rounded-full bg-primary/10 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-28 -left-20 size-64 rounded-full bg-brand-green/10 blur-3xl"
        aria-hidden
      />
      <CardContent className="relative z-1 flex flex-col gap-6 pt-6 md:pt-8">
        <div className="min-w-0">
          <p className="font-display text-sm font-extrabold tracking-[0.14em] text-brand-green uppercase md:text-base">
            {program}
          </p>
          <h1 className="font-display mt-2 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl">
            {student?.fullName ?? 'Your profile'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {student?.specialization?.name ?? 'Specialization pending'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <MetaChip>{student?.college?.name ?? 'College pending'}</MetaChip>
            <MetaChip>
              <Users className="size-3.5 text-primary" />
              {student?.group?.name ?? 'No group'}
            </MetaChip>
          </div>
        </div>
        {showRanks ? (
          <BentoGrid
            className={cn(
              'gap-2 sm:gap-4',
              showIndividual && showGroup ? 'grid-cols-2' : 'grid-cols-1',
            )}
          >
            {showIndividual ? (
              <BentoCell>
                <RankTile
                  icon={Trophy}
                  label="Your rank"
                  value={individualRank ? `#${individualRank}` : '—'}
                />
              </BentoCell>
            ) : null}
            {showGroup ? (
              <BentoCell>
                <RankTile
                  icon={Users}
                  label="Group rank"
                  value={groupRank ? `#${groupRank}` : '—'}
                />
              </BentoCell>
            ) : null}
          </BentoGrid>
        ) : null}
      </CardContent>
    </Card>
  );
}

function AttendancePanel({ pending, rows }: { pending: boolean; rows: AttendanceRow[] }) {
  return (
    <Card className="lift-card hover-glow flex h-full flex-col">
      <CardHeader>
        <SectionHeader
          title="Attendance"
          description="Recent sessions from your induction calendar"
          icon={CalendarCheck}
        />
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {pending ? (
          <Skeleton className="h-28" />
        ) : rows.length === 0 ? (
          <PageEmpty
            icon={CalendarCheck}
            title="No attendance yet"
            description="Opened sessions will appear here."
          />
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {rows.slice(0, 5).map((row) => (
                <li
                  key={row.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2.5"
                >
                  <span className="min-w-0 truncate text-sm font-medium">{row.name}</span>
                  <Badge variant={row.present ? 'success' : 'outline'} className="shrink-0">
                    {row.present ? 'Present' : 'Absent'}
                  </Badge>
                </li>
              ))}
            </ul>
            <Button variant="outline" className="mt-auto" asChild>
              <Link to="/attendance/history">View all attendance</Link>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ScoreRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2.5">
      <span className="min-w-0 truncate text-sm font-medium">{label}</span>
      <span className="shrink-0 font-display text-sm font-bold tabular-nums">{value}</span>
    </div>
  );
}

function ScorePanel({
  pending,
  attempts,
  activities,
}: {
  pending: boolean;
  attempts: HistoryAttempt[];
  activities: HistoryActivity[];
}) {
  const empty = attempts.length === 0 && activities.length === 0;
  return (
    <Card className="lift-card hover-glow flex h-full flex-col">
      <CardHeader>
        <SectionHeader
          title="Score history"
          description="Latest quiz and activity marks"
          icon={Trophy}
        />
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {pending ? (
          <Skeleton className="h-28" />
        ) : empty ? (
          <PageEmpty
            title="No scores yet"
            description="Quiz and activity marks will appear here."
          />
        ) : (
          <>
            <div className="flex flex-col gap-2">
              {attempts.slice(0, 3).map((a) => (
                <ScoreRow
                  key={a.id}
                  label={a.quizName}
                  value={
                    a.score != null
                      ? `${a.score}/${a.maxScore}`
                      : a.scoreHidden
                        ? 'Hidden'
                        : a.status
                  }
                />
              ))}
              {activities.slice(0, 3).map((a) => (
                <ScoreRow key={a.id} label={a.name} value={`${a.marks}/${a.maxMarks}`} />
              ))}
            </div>
            <Button variant="outline" className="mt-auto" asChild>
              <Link to="/scores/history">View full score history</Link>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function AccountField({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Mail;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          {label}
        </p>
        <p className={cn('mt-0.5 text-sm font-medium wrap-break-word')}>{value}</p>
      </div>
    </div>
  );
}

function AccountPanel({
  student,
  onLogout,
}: {
  student: StudentUser | null;
  onLogout: () => void;
}) {
  const mentor = student?.mentor
    ? `${student.mentor.name} (${student.mentor.email})`
    : 'Not assigned';

  return (
    <Card className="lift-card hover-glow">
      <CardHeader>
        <SectionHeader
          title="Account"
          description="How we reach you during induction"
          icon={UserRound}
        />
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <AccountField icon={Mail} label="Email" value={student?.email ?? '—'} />
          {student?.collegeEmail ? (
            <AccountField icon={Mail} label="College email" value={student.collegeEmail} />
          ) : null}
          <AccountField icon={Phone} label="Phone" value={student?.phone ?? '—'} />
          <AccountField icon={UserRound} label="Mentor" value={mentor} />
        </div>
        <Separator />
        <Button variant="outline" className="w-full sm:w-auto" onClick={onLogout}>
          <LogOut data-icon="inline-start" />
          Logout
        </Button>
      </CardContent>
    </Card>
  );
}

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
        attempts: HistoryAttempt[];
        activities: HistoryActivity[];
      }>('/api/students/me/history'),
  });
  const attendance = useQuery({
    queryKey: ['attendance-history'],
    queryFn: () => api<{ sessions: AttendanceRow[] }>('/api/attendance/history'),
  });
  const ranks = dash.data?.ranks;
  const showIndividual = features.leaderboardEnabled && features.individualLeaderboardEnabled;
  const showGroup = features.leaderboardEnabled && features.groupLeaderboardEnabled;

  return (
    <PageShell>
      <IdentityPlate
        student={student}
        individualRank={ranks?.individualRank}
        groupRank={ranks?.groupRank}
        showIndividual={showIndividual}
        showGroup={showGroup}
      />

      <BentoGrid className="md:grid-cols-2">
        <BentoCell>
          <AttendancePanel pending={attendance.isPending} rows={attendance.data?.sessions ?? []} />
        </BentoCell>
        <BentoCell>
          <ScorePanel
            pending={hist.isPending}
            attempts={hist.data?.attempts ?? []}
            activities={hist.data?.activities ?? []}
          />
        </BentoCell>
      </BentoGrid>

      <AccountPanel student={student} onLogout={() => setLogoutOpen(true)} />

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
