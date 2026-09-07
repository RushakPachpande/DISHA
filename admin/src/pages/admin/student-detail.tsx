import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  CalendarCheck,
  ClipboardList,
  GraduationCap,
  Hexagon,
  Inbox,
  Mail,
  Pencil,
  Phone,
  Trash2,
  UserRound,
  Users,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { attendanceOverrideCopy } from '@/lib/attendance-override-copy';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { StudentEditDialog } from '@/components/student-edit-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { isMutatingAdminRole } from '@/lib/auth-utils';
import { formatDisplayDate, formatDisplayDateTime } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

type AttendanceSessionRow = {
  id: string;
  name: string;
  date: string;
  startsAt: string;
  endsAt: string;
  status: 'present' | 'absent' | null;
  source: 'qr' | 'admin' | null;
  scannedAt: string | null;
};

type Detail = {
  student: {
    id: string;
    fullName: string | null;
    email: string;
    collegeEmail: string | null;
    phone: string;
    isActive: boolean;
    isGhost?: boolean;
    chairmanVideoViewed: boolean;
    chairmanVideoFilename: string | null;
    chairmanVideoUrl: string | null;
    medicalCondition: string | null;
    specializationId: string | null;
    collegeId: string | null;
    courseId: string | null;
    groupId: string | null;
    group: { name: string } | null;
    specialization: { name: string } | null;
    college: { name: string } | null;
    course: { name: string; code: string } | null;
    attendanceRecords: {
      id: string;
      status: string;
      createdAt: string;
      session: { name: string };
    }[];
    attempts: {
      id: string;
      status: string;
      score: number | null;
      startedAt: string;
      disqualified?: boolean;
      quiz: { name: string };
    }[];
    assessmentAttempts?: {
      id: string;
      status: string;
      submittedAt: string | null;
      assessment: { id: string; name: string; type: string };
    }[];
  };
  attendanceSessions?: AttendanceSessionRow[];
};

type MarkTarget = { session: AttendanceSessionRow; nextStatus: 'present' | 'absent' };

function initialsFromName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function MetaChip({
  icon: Icon,
  children,
}: {
  icon?: typeof Building2;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/80 bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground">
      {Icon ? <Icon className="size-3.5 shrink-0 text-primary" aria-hidden /> : null}
      <span className="truncate">{children}</span>
    </span>
  );
}

function StatTile({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: typeof CalendarCheck;
}) {
  return (
    <Card className="shadow-none">
      <CardContent className="flex items-start gap-3 p-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
            {label}
          </p>
          <p className="font-display mt-0.5 text-2xl font-bold tabular-nums tracking-tight">
            {value}
          </p>
          {hint ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:pt-0.5">
        {label}
      </dt>
      <dd className="min-w-0 text-sm wrap-break-word text-foreground">{children}</dd>
    </div>
  );
}

function ListRow({
  title,
  subtitle,
  trailing,
}: {
  title: string;
  subtitle?: string;
  trailing: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/70 bg-muted/15 px-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {subtitle ? <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p> : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{trailing}</div>
    </div>
  );
}

function SectionCard({
  title,
  description,
  icon: Icon,
  children,
  scroll = false,
  className,
}: {
  title: string;
  description?: string;
  icon: typeof Mail;
  children: ReactNode;
  scroll?: boolean;
  className?: string;
}) {
  return (
    <Card className={cn('flex min-h-0 flex-col', className)}>
      <CardHeader className="shrink-0 border-b border-border/60 pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="size-4 text-primary" aria-hidden />
          {title}
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent
        className={cn(
          'flex flex-col gap-2 pt-4',
          scroll &&
            'max-h-80 overflow-y-auto overscroll-contain scrollbar-gutter-stable',
        )}
      >
        {children}
      </CardContent>
    </Card>
  );
}

export function StudentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const canMutate = isMutatingAdminRole(user?.role);
  const q = useQuery({
    queryKey: ['student', id],
    queryFn: () => api<Detail>(`/api/students/${id}`),
  });
  const [markTarget, setMarkTarget] = useState<MarkTarget | null>(null);
  const [marking, setMarking] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const s = q.data?.student;
  const sessions = useMemo(
    () => q.data?.attendanceSessions ?? [],
    [q.data?.attendanceSessions],
  );
  const displayName = s?.fullName ?? s?.email ?? 'This student';

  const stats = useMemo(() => {
    if (!s) {
      return { present: 0, sessionCount: 0, quizCount: 0, assessmentCount: 0 };
    }
    const present = sessions.filter((row) => row.status === 'present').length;
    return {
      present,
      sessionCount: sessions.length,
      quizCount: s.attempts.length,
      assessmentCount: (s.assessmentAttempts ?? []).length,
    };
  }, [s, sessions]);

  async function onOverride() {
    if (!markTarget || !id) return;
    setMarking(true);
    try {
      await api(`/api/attendance/admin/${markTarget.session.id}/records/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: markTarget.nextStatus }),
      });
      toast.success(
        markTarget.nextStatus === 'present'
          ? `${displayName} marked present`
          : `${displayName} marked absent`,
      );
      setMarkTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['student', id] }),
        qc.invalidateQueries({ queryKey: ['att-status'] }),
        qc.invalidateQueries({ queryKey: ['att-status-roster'] }),
        qc.invalidateQueries({ queryKey: ['att-admin'] }),
        qc.invalidateQueries({ queryKey: ['reports-student'] }),
        qc.invalidateQueries({ queryKey: ['reports-attendance'] }),
        qc.invalidateQueries({ queryKey: ['admin-dash'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not update attendance');
    } finally {
      setMarking(false);
    }
  }

  async function deleteStudent(password: string) {
    if (!id || !s) return;
    setDeleting(true);
    try {
      await api(`/api/students/${id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      toast.success('Student deleted');
      setDeleteOpen(false);
      await qc.invalidateQueries({ queryKey: ['students'] });
      navigate('/admin/students');
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not delete. Refresh the page and try again.',
      );
    } finally {
      setDeleting(false);
    }
  }

  if (q.isPending) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-9 w-28" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (!s) {
    return (
      <div className="flex flex-col gap-4">
        <Button variant="ghost" className="w-fit" asChild>
          <Link to="/admin/students">
            <ArrowLeft /> Back
          </Link>
        </Button>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <UserRound />
            </EmptyMedia>
            <EmptyTitle>Student not found</EmptyTitle>
            <EmptyDescription>This student may have been deleted or is out of scope.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const titleName = s.fullName ?? s.email;
  const hasMedical = Boolean(s.medicalCondition?.trim());

  return (
    <div className="flex flex-col gap-5">
      <Button variant="ghost" size="sm" className="w-fit text-muted-foreground" asChild>
        <Link to="/admin/students">
          <ArrowLeft />
          Back to students
        </Link>
      </Button>

      <Card className="overflow-hidden border-primary/15">
        <CardContent className="relative p-0">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-linear-to-r from-brand-green via-primary to-brand-green/70"
            aria-hidden
          />
          <div className="flex flex-col gap-5 p-5 md:flex-row md:items-start md:justify-between md:p-6">
            <div className="flex min-w-0 flex-1 gap-4">
              <div
                className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 font-display text-lg font-extrabold tracking-wide text-primary md:size-16 md:text-xl"
                aria-hidden
              >
                {initialsFromName(titleName)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-2xl font-extrabold tracking-tight md:text-3xl">
                    {titleName}
                  </h1>
                  {s.isGhost ? <Badge variant="warning">Test</Badge> : null}
                  <Badge variant={s.isActive ? 'success' : 'outline'}>
                    {s.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
                <p className="mt-1 truncate text-sm text-muted-foreground">{s.email}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <MetaChip icon={GraduationCap}>
                    {s.specialization?.name ?? 'No specialization'}
                  </MetaChip>
                  <MetaChip icon={Building2}>{s.college?.name ?? 'No college'}</MetaChip>
                  <MetaChip icon={ClipboardList}>
                    {s.course?.name ?? 'No course'}
                    {s.course?.code ? ` (${s.course.code})` : ''}
                  </MetaChip>
                  <MetaChip icon={Users}>{s.group?.name ?? 'Unassigned'}</MetaChip>
                </div>
              </div>
            </div>
            {canMutate ? (
              <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
                <Button variant="outline" onClick={() => setEditOpen(true)}>
                  <Pencil className="size-4" />
                  Edit
                </Button>
                <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
                  <Trash2 className="size-4" />
                  Delete permanently
                </Button>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          icon={CalendarCheck}
          label="Attendance"
          value={`${stats.present}/${stats.sessionCount || '—'}`}
          hint={stats.sessionCount ? 'Present of sessions' : 'No sessions yet'}
        />
        <StatTile
          icon={ClipboardList}
          label="Quiz attempts"
          value={stats.quizCount}
          hint={stats.quizCount ? 'All recorded attempts' : 'None started'}
        />
        <StatTile
          icon={Hexagon}
          label="Assessments"
          value={stats.assessmentCount}
          hint={stats.assessmentCount ? 'Attempts on file' : 'None started'}
        />
        <StatTile
          icon={Users}
          label="Group"
          value={s.group?.name ? 'Assigned' : '—'}
          hint={s.group?.name ?? 'Not in a group'}
        />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <SectionCard
            icon={Mail}
            title="Contact"
            description="Reach this student for induction follow-ups."
          >
            <dl className="flex flex-col gap-3">
              <DetailRow label="Email">
                <a
                  className="text-primary underline-offset-2 hover:underline"
                  href={`mailto:${s.email}`}
                >
                  {s.email}
                </a>
              </DetailRow>
              {s.collegeEmail ? (
                <DetailRow label="College email">
                  <a
                    className="text-primary underline-offset-2 hover:underline"
                    href={`mailto:${s.collegeEmail}`}
                  >
                    {s.collegeEmail}
                  </a>
                </DetailRow>
              ) : null}
              <DetailRow label="Phone">
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="size-3.5 text-muted-foreground" aria-hidden />
                  <a
                    className="text-primary underline-offset-2 hover:underline"
                    href={`tel:${s.phone}`}
                  >
                    {s.phone}
                  </a>
                </span>
              </DetailRow>
            </dl>
          </SectionCard>

          <SectionCard
            icon={GraduationCap}
            title="Program"
            description="College, course, and specialization assignment."
          >
            <dl className="flex flex-col gap-3">
              <DetailRow label="College">{s.college?.name ?? '—'}</DetailRow>
              <DetailRow label="Course">
                {s.course?.name ?? '—'}
                {s.course?.code ? (
                  <span className="text-muted-foreground"> · {s.course.code}</span>
                ) : null}
              </DetailRow>
              <DetailRow label="Specialization">
                {s.specialization?.name ?? 'Not set'}
              </DetailRow>
              <DetailRow label="Group">{s.group?.name ?? 'Unassigned'}</DetailRow>
            </dl>
          </SectionCard>

          <SectionCard
            icon={Video}
            title="Induction checklist"
            description="Onboarding signals recorded for this student."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-border/70 bg-muted/15 px-3 py-3">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Chairman video
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Badge variant={s.chairmanVideoViewed ? 'success' : 'outline'}>
                    {s.chairmanVideoViewed ? 'Viewed' : 'Not viewed'}
                  </Badge>
                  {s.chairmanVideoFilename ? (
                    <span className="truncate text-xs text-muted-foreground">
                      {s.chairmanVideoFilename}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/15 px-3 py-3">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Medical condition
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Badge variant={hasMedical ? 'warning' : 'outline'}>
                    {hasMedical ? 'Declared' : 'None declared'}
                  </Badge>
                </div>
              </div>
            </div>
            {hasMedical ? (
              <>
                <Separator className="my-1" />
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                  {s.medicalCondition}
                </p>
              </>
            ) : null}
          </SectionCard>

          <SectionCard
            icon={Users}
            title="Group assignment"
            description="Squad membership for leaderboards and mentoring."
          >
            {s.group?.name ? (
              <div className="rounded-lg border border-border/70 bg-muted/15 px-4 py-5">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Current group
                </p>
                <p className="font-display mt-1 text-xl font-bold tracking-tight">{s.group.name}</p>
              </div>
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Users />
                  </EmptyMedia>
                  <EmptyTitle>Unassigned</EmptyTitle>
                  <EmptyDescription>This student is not in a group yet.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </SectionCard>
        </div>

        <div className="flex flex-col gap-4">
          <SectionCard
            scroll
            icon={CalendarCheck}
            title="Attendance sessions"
            description="Course sessions and this student’s present / absent status."
          >
            {sessions.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Inbox />
                  </EmptyMedia>
                  <EmptyTitle>No attendance sessions</EmptyTitle>
                  <EmptyDescription>
                    Create a session to mark this student present or absent.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              sessions.map((session) => {
                const present = session.status === 'present';
                return (
                  <ListRow
                    key={session.id}
                    title={session.name}
                    subtitle={formatDisplayDate(session.date)}
                    trailing={
                      <>
                        {session.source === 'admin' ? <Badge variant="outline">Admin</Badge> : null}
                        <Badge variant={present ? 'success' : 'outline'}>
                          {present ? 'Present' : 'Absent'}
                        </Badge>
                        {s.isGhost || !canMutate ? null : present ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setMarkTarget({ session, nextStatus: 'absent' })}
                          >
                            Mark absent
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setMarkTarget({ session, nextStatus: 'present' })}
                          >
                            Mark present
                          </Button>
                        )}
                      </>
                    }
                  />
                );
              })
            )}
          </SectionCard>

          <SectionCard
            scroll
            icon={ClipboardList}
            title="Quiz attempts"
            description="Scores and status for quizzes this student has taken."
          >
            {s.attempts.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <ClipboardList />
                  </EmptyMedia>
                  <EmptyTitle>No quiz attempts</EmptyTitle>
                  <EmptyDescription>This student has not started a quiz yet.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              s.attempts.map((a) => (
                <ListRow
                  key={a.id}
                  title={a.quiz.name}
                  subtitle={formatDisplayDateTime(a.startedAt)}
                  trailing={
                    <>
                      {a.disqualified ? <Badge variant="warning">Disqualified</Badge> : null}
                      <Badge variant="outline" className="tabular-nums">
                        {a.score != null ? a.score : a.status.replaceAll('_', ' ')}
                      </Badge>
                    </>
                  }
                />
              ))
            )}
          </SectionCard>

          <SectionCard
            scroll
            icon={Hexagon}
            title="Assessments"
            description="Personality and profile assessment attempts."
          >
            {(s.assessmentAttempts ?? []).length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Inbox />
                  </EmptyMedia>
                  <EmptyTitle>No assessments</EmptyTitle>
                  <EmptyDescription>
                    Attempts will appear here after this student starts an assessment.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              (s.assessmentAttempts ?? []).map((row) => (
                <ListRow
                  key={row.id}
                  title={row.assessment.name}
                  subtitle={
                    row.submittedAt
                      ? `Submitted ${formatDisplayDateTime(row.submittedAt)}`
                      : row.assessment.type
                  }
                  trailing={
                    <Badge
                      variant={row.status === 'submitted' ? 'success' : 'outline'}
                      className={cn('capitalize')}
                    >
                      {row.status.replaceAll('_', ' ')}
                    </Badge>
                  }
                />
              ))
            )}
          </SectionCard>
        </div>
      </div>

      <StudentEditDialog student={s} open={editOpen} onOpenChange={setEditOpen} />
      <ConfirmDialog
        open={Boolean(markTarget)}
        onOpenChange={(open) => {
          if (!open) setMarkTarget(null);
        }}
        title={markTarget?.nextStatus === 'present' ? 'Mark present?' : 'Mark absent?'}
        description={
          markTarget
            ? attendanceOverrideCopy(markTarget.nextStatus, displayName, markTarget.session.name)
            : null
        }
        confirmLabel={markTarget?.nextStatus === 'present' ? 'Mark present' : 'Mark absent'}
        variant="warning"
        loading={marking}
        onConfirm={() => void onOverride()}
      />
      <DeleteUserDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteOpen(false);
        }}
        kind="student"
        name={s.fullName ?? s.email}
        email={s.email}
        loading={deleting}
        onConfirm={(password) => void deleteStudent(password)}
      />
    </div>
  );
}
