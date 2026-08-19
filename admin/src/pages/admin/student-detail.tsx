import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ClipboardList, Inbox, Users } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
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
import { api } from '@/lib/api';

type Detail = {
  student: {
    id: string;
    fullName: string | null;
    email: string;
    phone: string;
    isActive: boolean;
    isGhost?: boolean;
    chairmanVideoViewed: boolean;
    medicalCondition: string | null;
    group: { name: string } | null;
    specialization: { name: string } | null;
    college: { name: string } | null;
    attendanceRecords: { id: string; status: string; createdAt: string; session: { name: string } }[];
    attempts: { id: string; status: string; score: number | null; startedAt: string; quiz: { name: string } }[];
  };
};

export function StudentDetailPage() {
  const { id } = useParams();
  const q = useQuery({
    queryKey: ['student', id],
    queryFn: () => api<Detail>(`/api/students/${id}`),
  });
  const s = q.data?.student;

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
        description={`${s.specialization?.name ?? 'No specialization'} · ${s.college?.name ?? 'No college'} · ${s.group?.name ?? 'No group'}`}
        actions={
          <div className="flex flex-wrap items-center gap-1">
            {s.isGhost ? <Badge variant="warning">Test</Badge> : null}
            <Badge variant={s.isActive ? 'success' : 'outline'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
          </div>
        }
      />
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="quizzes">Quizzes</TabsTrigger>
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
              {s.attendanceRecords.length === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Inbox />
                    </EmptyMedia>
                    <EmptyTitle>No attendance records</EmptyTitle>
                    <EmptyDescription>This student has not been marked present yet.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                s.attendanceRecords.map((r) => (
                  <div key={r.id} className="flex justify-between text-sm">
                    <span>{r.session.name}</span>
                    <span>{r.status}</span>
                  </div>
                ))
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
                  <div key={a.id} className="flex justify-between text-sm">
                    <span>{a.quiz.name}</span>
                    <span>{a.score != null ? a.score : a.status}</span>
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
    </div>
  );
}
