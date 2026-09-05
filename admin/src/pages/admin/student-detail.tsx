import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ClipboardList, Inbox, Pencil, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { attendanceOverrideCopy } from '@/components/attendance-marks-dialog';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { StudentEditDialog } from '@/components/student-edit-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';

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

export function StudentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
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
  const sessions = q.data?.attendanceSessions ?? [];
  const displayName = s?.fullName ?? s?.email ?? 'This student';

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
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  if (q.isPending) return <Skeleton className="h-64" />;
  if (!s) return <p className="text-sm text-muted-foreground">Student not found.</p>;

  return (
    <div className="flex flex-col gap-4">
      <Button variant="ghost" className="w-fit" asChild>
        <Link to="/admin/students">
          <ArrowLeft /> Back
        </Link>
      </Button>
      <PageHeader
        title={s.fullName ?? s.email}
        description={`${s.specialization?.name ?? 'No specialization'} · ${s.college?.name ?? 'No college'} · ${s.course?.name ?? 'No course'} · ${s.group?.name ?? 'No group'}`}
        titleAddon={
          <>
            {s.isGhost ? <Badge variant="warning">Test</Badge> : null}
            <Badge variant={s.isActive ? 'success' : 'outline'}>
              {s.isActive ? 'Active' : 'Inactive'}
            </Badge>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil className="size-4" />
              Edit
            </Button>
            <Button
              variant="outline"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="size-4" />
              Delete permanently
            </Button>
          </div>
        }
      />
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="quizzes">Quizzes</TabsTrigger>
          <TabsTrigger value="assessments">Assessments</TabsTrigger>
          <TabsTrigger value="group">Group</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <Card>
            <CardHeader>
              <CardTitle>Contact</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1 text-sm">
              <p>{s.email}</p>
              <p>{s.phone}</p>
              <p>Chairman video: {s.chairmanVideoViewed ? 'Viewed' : 'Not viewed'}</p>
              <p>Medical condition: {s.medicalCondition?.trim() ? 'Yes' : 'No'}</p>
              {s.medicalCondition?.trim() ? (
                <p className="whitespace-pre-wrap text-muted-foreground">{s.medicalCondition}</p>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="attendance">
          <Card>
            <CardContent className="flex flex-col gap-2 pt-4">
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
                    <div
                      key={session.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{session.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDisplayDate(session.date)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {session.source === 'admin' ? <Badge variant="outline">Admin</Badge> : null}
                        <Badge variant={present ? 'success' : 'outline'}>
                          {present ? 'Present' : 'Absent'}
                        </Badge>
                        {s.isGhost ? null : present ? (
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
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="quizzes">
          <Card>
            <CardContent className="flex flex-col gap-2 pt-4">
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
                  <div key={a.id} className="flex justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">{a.quiz.name}</span>
                    <span className="flex shrink-0 items-center gap-2">
                      {a.disqualified ? <Badge variant="warning">Disqualified</Badge> : null}
                      <span>{a.score != null ? a.score : a.status}</span>
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="assessments">
          <Card>
            <CardContent className="flex flex-col gap-2 pt-4">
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
                  <div key={row.id} className="flex justify-between gap-2 text-sm">
                    <span>{row.assessment.name}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {row.status.replace('_', ' ')}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="group">
          <Card>
            <CardContent className="pt-4 text-sm">
              {s.group?.name ?? (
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
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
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
