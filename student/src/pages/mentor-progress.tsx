import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { EnneagramReport, type EnneagramResult } from '@/components/enneagram-report';
import { PageEmpty, PageError } from '@/components/page-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate, formatDisplayTime } from '@/lib/format-datetime';

type Member = { id: string; fullName: string | null; email: string };

type Quizzes = {
  quizzes: {
    id: string;
    name: string;
    status: string;
    scheduledDate: string;
    startsAt: string;
    endsAt: string;
    students: (Member & {
      attempted: boolean;
      status: string | null;
      score: number | null;
      maxScore: number | null;
      disqualified?: boolean;
    })[];
  }[];
};

type Reflections = {
  reflections: {
    id: string;
    title: string;
    status: string;
    scheduledDate: string;
    startsAt: string;
    endsAt: string;
    students: (Member & { started: boolean; completed: boolean })[];
  }[];
};

type Assessments = {
  assessments: {
    id: string;
    name: string;
    status: string;
    scheduledDate: string;
    startsAt: string;
    endsAt: string;
    students: (Member & {
      attemptId: string | null;
      attempted: boolean;
      status: string | null;
      submittedAt: string | null;
      complete: boolean;
    })[];
  }[];
};

type Activities = {
  activities: {
    id: string;
    name: string;
    type: string;
    activityDate: string;
    status: string;
    group: { marks: number | null; maxMarks: number } | null;
    students: (Member & { marks: number | null; maxMarks: number })[];
  }[];
};

function windowLabel(row: { scheduledDate: string; startsAt: string; endsAt: string }) {
  return `${formatDisplayDate(row.startsAt)} · ${formatDisplayTime(row.startsAt)}–${formatDisplayTime(row.endsAt)}`;
}

export function MentorProgressPage() {
  const [report, setReport] = useState<{
    name: string;
    analyzedAt?: string;
    result: EnneagramResult;
  } | null>(null);
  const quizzes = useQuery({
    queryKey: ['mentor-quizzes'],
    queryFn: () => api<Quizzes>('/api/mentor/quizzes'),
  });
  const reflections = useQuery({
    queryKey: ['mentor-reflections'],
    queryFn: () => api<Reflections>('/api/mentor/reflections'),
  });
  const assessments = useQuery({
    queryKey: ['mentor-assessments'],
    queryFn: () => api<Assessments>('/api/mentor/assessments'),
  });
  const activities = useQuery({
    queryKey: ['mentor-activities'],
    queryFn: () => api<Activities>('/api/mentor/activities'),
  });

  async function openReport(assessmentId: string, student: Member) {
    try {
      const res = await api<{
        attempt: { submittedAt: string | null; result: EnneagramResult | null };
      }>(`/api/mentor/assessments/${assessmentId}/students/${student.id}`);
      if (!res.attempt.result) return;
      setReport({
        name: student.fullName || student.email,
        analyzedAt: res.attempt.submittedAt
          ? formatDisplayDate(res.attempt.submittedAt)
          : undefined,
        result: res.attempt.result,
      });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not load report');
    }
  }

  return (
    <div className="enter-up flex flex-col gap-4">
      <div>
        <h1 className="font-display text-3xl font-extrabold">Progress</h1>
        <p className="text-sm text-muted-foreground">
          Quizzes, assessments, reflections, and activities for your group.
        </p>
      </div>
      <Tabs defaultValue="quizzes">
        <TabsList>
          <TabsTrigger value="quizzes">Quizzes</TabsTrigger>
          <TabsTrigger value="assessments">Assessments</TabsTrigger>
          <TabsTrigger value="reflections">Reflections</TabsTrigger>
          <TabsTrigger value="activities">Activities</TabsTrigger>
        </TabsList>
        <TabsContent value="quizzes" className="flex flex-col gap-3">
          {quizzes.isPending ? (
            <Skeleton className="h-40" />
          ) : quizzes.isError ? (
            <PageError message="Could not load quizzes." />
          ) : (quizzes.data?.quizzes.length ?? 0) === 0 ? (
            <PageEmpty title="No quizzes" description="Published quizzes will appear here." />
          ) : (
            quizzes.data?.quizzes.map((quiz) => (
              <Card key={quiz.id}>
                <CardHeader>
                  <CardTitle className="text-base">{quiz.name}</CardTitle>
                  <p className="text-sm text-muted-foreground">{windowLabel(quiz)}</p>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {quiz.students.map((student) => (
                    <div
                      key={student.id}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="min-w-0 truncate">{student.fullName || student.email}</span>
                      {student.attempted ? (
                        <span className="flex shrink-0 items-center gap-2">
                          {student.disqualified ? (
                            <Badge variant="warning">Disqualified</Badge>
                          ) : null}
                          <span className="font-semibold">
                            {student.score != null
                              ? `${student.score}/${student.maxScore}`
                              : student.status}
                          </span>
                        </span>
                      ) : (
                        <Badge variant="outline">Not attempted</Badge>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>
        <TabsContent value="assessments" className="flex flex-col gap-3">
          {assessments.isPending ? (
            <Skeleton className="h-40" />
          ) : assessments.isError ? (
            <PageError message="Could not load assessments." />
          ) : (assessments.data?.assessments.length ?? 0) === 0 ? (
            <PageEmpty
              title="No assessments"
              description="Published assessments will appear here."
            />
          ) : (
            assessments.data?.assessments.map((row) => (
              <Card key={row.id}>
                <CardHeader>
                  <CardTitle className="text-base">{row.name}</CardTitle>
                  <p className="text-sm text-muted-foreground">{windowLabel(row)}</p>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {row.students.map((student) => (
                    <div
                      key={student.id}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="min-w-0 truncate">{student.fullName || student.email}</span>
                      {student.complete ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void openReport(row.id, student)}
                        >
                          View report
                        </Button>
                      ) : (
                        <Badge variant="outline">
                          {student.status === 'in_progress'
                            ? 'In progress'
                            : student.attempted
                              ? 'Incomplete'
                              : 'Not started'}
                        </Badge>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>
        <TabsContent value="reflections" className="flex flex-col gap-3">
          {reflections.isPending ? (
            <Skeleton className="h-40" />
          ) : reflections.isError ? (
            <PageError message="Could not load reflections." />
          ) : (reflections.data?.reflections.length ?? 0) === 0 ? (
            <PageEmpty
              title="No reflections"
              description="Published reflections will appear here."
            />
          ) : (
            reflections.data?.reflections.map((reflection) => (
              <Card key={reflection.id}>
                <CardHeader>
                  <CardTitle className="text-base">{reflection.title}</CardTitle>
                  <p className="text-sm text-muted-foreground">{windowLabel(reflection)}</p>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {reflection.students.map((student) => (
                    <div
                      key={student.id}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="min-w-0 truncate">{student.fullName || student.email}</span>
                      <Badge
                        variant={
                          student.completed ? 'success' : student.started ? 'outline' : 'outline'
                        }
                      >
                        {student.completed
                          ? 'Submitted'
                          : student.started
                            ? 'In progress'
                            : 'Not started'}
                      </Badge>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>
        <TabsContent value="activities" className="flex flex-col gap-3">
          {activities.isPending ? (
            <Skeleton className="h-40" />
          ) : activities.isError ? (
            <PageError message="Could not load activities." />
          ) : (activities.data?.activities.length ?? 0) === 0 ? (
            <PageEmpty
              title="No activities"
              description="Activities for your group will appear here."
            />
          ) : (
            activities.data?.activities.map((activity) => (
              <Card key={activity.id}>
                <CardHeader>
                  <CardTitle className="text-base">{activity.name}</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    {formatDisplayDate(activity.activityDate)} · {activity.type}
                    {activity.group
                      ? ` · Group ${activity.group.marks ?? '—'}/${activity.group.maxMarks}`
                      : ''}
                  </p>
                </CardHeader>
                {activity.students.length > 0 ? (
                  <CardContent className="flex flex-col gap-2">
                    {activity.students.map((student) => (
                      <div
                        key={student.id}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="min-w-0 truncate">
                          {student.fullName || student.email}
                        </span>
                        <span className="shrink-0 font-semibold">
                          {student.marks != null ? `${student.marks}/${student.maxMarks}` : '—'}
                        </span>
                      </div>
                    ))}
                  </CardContent>
                ) : null}
              </Card>
            ))
          )}
        </TabsContent>
      </Tabs>
      <Dialog
        open={Boolean(report)}
        onOpenChange={(open) => {
          if (!open) setReport(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Personality report</DialogTitle>
          </DialogHeader>
          {report ? (
            <EnneagramReport
              name={report.name}
              analyzedAt={report.analyzedAt}
              result={report.result}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
