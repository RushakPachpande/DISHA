import { type ReactNode, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ClipboardList,
  Clock,
  Hexagon,
  ListOrdered,
  MapPin,
  PenLine,
  QrCode,
  Timer,
  Trophy,
  Users,
} from 'lucide-react';
import { ActionCard, ActionCardStat } from '@/components/action-cards';
import { BentoGrid, BentoCell } from '@/components/bento-grid';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageShell } from '@/components/page-shell';
import { HomeSkeleton, PageError } from '@/components/page-state';
import { ProgramHero } from '@/components/program-hero';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { formatDisplayTimeRange } from '@/lib/format-datetime';
import { inductionProgramLabel } from '@/lib/program-label';
import { hasReflectionDraft } from '@/lib/reflection-drafts';
import { isStudentUser, type StudentUser } from '@/lib/types';
import { cn } from '@/lib/utils';

type GroupMember = { id: string; fullName: string };

type Dashboard = {
  student?: Pick<StudentUser, 'fullName' | 'course'>;
  group: {
    id: string;
    name: string;
    memberCount: number;
    capacity: number;
    members: GroupMember[];
  } | null;
  attendance: {
    sessionId: string;
    name: string;
    status: string;
    startsAt: string;
    endsAt: string;
    markMode?: 'qr' | 'check_in' | null;
  } | null;
  attendanceMarkedToday: boolean;
  quiz: {
    id: string;
    name: string;
    startsAt: string;
    endsAt: string;
    durationSeconds: number;
    requireAttendance: boolean;
    requireGeofence: boolean;
    attempt: { status: string; score: number | null } | null;
  } | null;
  assessment: {
    id: string;
    name: string;
    startsAt: string;
    endsAt: string;
    durationSeconds: number;
    requireAttendance: boolean;
    attempt: { id: string; status: string; complete?: boolean } | null;
  } | null;
  reflection: {
    id: string;
    title: string;
    startsAt: string;
    endsAt: string;
    status: string;
    window: 'upcoming' | 'live' | 'ended';
    questionCount: number;
    submitted: boolean;
    completed: boolean;
    submittedAt: string | null;
  } | null;
  ranks: { individualRank: number | null; groupRank: number | null };
  performance?: {
    quizPoints: number;
    activityPoints: number;
    total: number;
    overallRank: number | null;
    activities: { id: string; name: string; marks: number; maxMarks: number }[];
  };
};

type ActionKey = 'attendance' | 'quiz' | 'reflection' | 'assessment';

function inTimeWindow(startsAt: string, endsAt: string, now = Date.now()) {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  return now >= start && now <= end;
}

function statusLabel(status: string) {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function attendanceStatTone(
  status: string | undefined,
): 'success' | 'warning' | 'muted' | 'default' {
  if (status === 'present') return 'success';
  if (status === 'pending') return 'warning';
  if (status === 'closed' || status === 'unavailable') return 'muted';
  return 'default';
}

export function HomePage() {
  const { user, features } = useAuth();
  const student = isStudentUser(user) ? user : null;
  const studentId = student?.id ?? null;
  const navigate = useNavigate();
  const [attendanceBlock, setAttendanceBlock] = useState(false);
  const q = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<Dashboard>('/api/students/me/dashboard'),
  });
  const d = q.data;
  const showRanks = features.leaderboardEnabled;
  const showGroupRank = showRanks && features.groupLeaderboardEnabled;
  const showIndividualRank = showRanks && features.individualLeaderboardEnabled;

  const att = d?.attendance;
  const quiz = d?.quiz;
  const assessment = d?.assessment;
  const reflection = d?.reflection;
  const attPending = att?.status === 'pending';
  const isCheckIn = att?.markMode === 'check_in';
  const quizInProgress = quiz?.attempt?.status === 'in_progress';
  const quizInWindow = Boolean(quiz && inTimeWindow(quiz.startsAt, quiz.endsAt));
  const quizLive = Boolean(quiz && quizInWindow && (!quiz.attempt || quizInProgress));
  const quizNeedsAttendance =
    Boolean(quiz?.requireAttendance) && !quizInProgress && !d?.attendanceMarkedToday;
  const assessmentInProgress = assessment?.attempt?.status === 'in_progress';
  const assessmentInWindow = Boolean(
    assessment && inTimeWindow(assessment.startsAt, assessment.endsAt),
  );
  const assessmentLive = Boolean(
    assessment && assessmentInWindow && (assessmentInProgress || !assessment.attempt),
  );
  const assessmentNeedsAttendance =
    Boolean(assessment?.requireAttendance) &&
    !assessmentInProgress &&
    !assessment?.attempt &&
    !d?.attendanceMarkedToday;
  const reflectionLive = Boolean(
    reflection && reflection.window === 'live' && !reflection.completed,
  );
  const reflectionDraft =
    Boolean(studentId && reflection && hasReflectionDraft(studentId, reflection.id)) ||
    Boolean(reflection?.submittedAt && !reflection.completed);

  const courseName = d?.student?.course?.name ?? student?.course?.name;
  const displayName = d?.student?.fullName ?? student?.fullName ?? 'student';

  const orderedActionKeys = useMemo(() => {
    const active: Partial<Record<ActionKey, boolean>> = {
      attendance: attPending,
      quiz: quizLive,
      reflection: reflectionLive,
      assessment: assessmentLive,
    };
    const base: ActionKey[] = ['attendance', 'quiz', 'reflection', 'assessment'];
    const visible = base.filter((key) => {
      if (key === 'assessment') return Boolean(assessment);
      return true;
    });
    return [...visible].sort((a, b) => {
      const aActive = active[a] ? 0 : 1;
      const bActive = active[b] ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return visible.indexOf(a) - visible.indexOf(b);
    });
  }, [attPending, quizLive, reflectionLive, assessmentLive, assessment]);

  if (q.isPending) return <HomeSkeleton />;
  if (q.isError) {
    return (
      <PageError
        message={q.error instanceof Error ? q.error.message : 'Could not load your dashboard.'}
      />
    );
  }

  const actionCards: Record<ActionKey, ReactNode> = {
    attendance: (
      <ActionCard
        accent={att?.status === 'present' ? 'success' : attPending ? 'warning' : 'muted'}
        icon={isCheckIn ? <MapPin /> : <QrCode />}
        title="Today's attendance"
        description={att?.name ?? 'No session today'}
        badge={
          attPending ? (
            <Badge variant="warning" className={cn('live-pulse')}>
              Open now
            </Badge>
          ) : null
        }
        footer={
          <Button className="w-full sm:w-auto" variant="outline" size="lg" asChild>
            <Link to="/attendance/history">View all attendance</Link>
          </Button>
        }
      >
        <ActionCardStat
          label="Status"
          tone={attendanceStatTone(att?.status)}
          value={
            <Badge
              variant={att?.status === 'present' ? 'success' : attPending ? 'warning' : 'outline'}
            >
              {att?.status ? statusLabel(att.status) : 'Unavailable'}
            </Badge>
          }
        />
        {attPending ? (
          <Button className="w-full sm:w-auto" variant="success" size="lg" asChild>
            <Link to="/attendance">
              {isCheckIn ? (
                <MapPin data-icon="inline-start" />
              ) : (
                <QrCode data-icon="inline-start" />
              )}
              {isCheckIn ? 'Check in' : 'Scan QR'}
            </Link>
          </Button>
        ) : att?.status === 'present' ? (
          <p className="text-sm text-brand-green">You're checked in for {att.name}.</p>
        ) : (
          <p className="text-sm text-muted-foreground">Attendance is not open right now.</p>
        )}
      </ActionCard>
    ),
    quiz: (
      <ActionCard
        accent={quizLive ? 'success' : 'muted'}
        icon={<ClipboardList />}
        title="Today's quiz"
        description={quiz?.name ?? 'No quiz scheduled'}
        badge={
          quizLive ? (
            <Badge variant="success" className="live-pulse">
              Open now
            </Badge>
          ) : null
        }
      >
        {quiz ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <ActionCardStat
                label="Window"
                icon={<Clock />}
                value={formatDisplayTimeRange(quiz.startsAt, quiz.endsAt)}
                tone={quizLive ? 'success' : 'default'}
              />
              <ActionCardStat
                label="Duration"
                icon={<Timer />}
                value={`${Math.round(quiz.durationSeconds / 60)} min`}
              />
            </div>
            {quizNeedsAttendance ? (
              <Button
                className="w-full sm:w-auto"
                variant={quizLive ? 'success' : 'default'}
                size="lg"
                onClick={() => setAttendanceBlock(true)}
              >
                <ClipboardList data-icon="inline-start" />
                Open quiz
              </Button>
            ) : (
              <Button
                className="w-full sm:w-auto"
                variant={quizLive ? 'success' : 'default'}
                size="lg"
                asChild
              >
                <Link to="/quiz">
                  <ClipboardList data-icon="inline-start" />
                  {quizInProgress ? 'Resume quiz' : 'Open quiz'}
                </Link>
              </Button>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Today's challenge hasn't been published.</p>
        )}
      </ActionCard>
    ),
    reflection: (
      <ActionCard
        accent={reflection?.completed ? 'muted' : reflectionLive ? 'success' : 'muted'}
        icon={reflection?.completed ? <PenLine /> : reflectionLive ? <PenLine /> : <Clock />}
        title="Today's reflection"
        description={reflection?.title ?? 'No reflection scheduled'}
        badge={
          reflection?.completed ? (
            <Badge variant="success">Submitted</Badge>
          ) : reflectionLive ? (
            <Badge variant="success" className="live-pulse">
              Open now
            </Badge>
          ) : reflection?.window === 'upcoming' ? (
            <Badge variant="default">Upcoming</Badge>
          ) : reflection ? (
            <Badge variant="secondary">Ended</Badge>
          ) : null
        }
      >
        {reflection ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <ActionCardStat
                label="Questions"
                icon={<ListOrdered />}
                value={reflection.questionCount}
              />
              <ActionCardStat
                label="Window"
                icon={<Clock />}
                value={formatDisplayTimeRange(reflection.startsAt, reflection.endsAt)}
                tone={reflectionLive ? 'success' : 'default'}
              />
            </div>
            {reflection.completed ? (
              <Button className="w-full sm:w-auto" variant="outline" size="lg" asChild>
                <Link to={`/reflection/${reflection.id}`}>View answers</Link>
              </Button>
            ) : reflectionLive ? (
              <Button className="w-full sm:w-auto" variant="success" size="lg" asChild>
                <Link to={`/reflection/${reflection.id}`}>
                  <PenLine data-icon="inline-start" />
                  {reflectionDraft ? 'Continue' : 'Open reflection'}
                </Link>
              </Button>
            ) : reflection.window === 'upcoming' ? (
              <p className="text-sm text-muted-foreground">Reflection opens later today.</p>
            ) : (
              <p className="text-sm text-muted-foreground">This reflection has ended.</p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Today's reflection hasn't been published.</p>
        )}
      </ActionCard>
    ),
    assessment: assessment ? (
      <ActionCard
        accent={assessmentLive ? 'success' : 'muted'}
        icon={<Hexagon />}
        title="Today's assessment"
        description={assessment.name}
        badge={
          assessmentLive ? (
            <Badge variant="success" className="live-pulse">
              Open now
            </Badge>
          ) : null
        }
      >
        <div className="grid grid-cols-2 gap-2">
          <ActionCardStat
            label="Window"
            icon={<Clock />}
            value={formatDisplayTimeRange(assessment.startsAt, assessment.endsAt)}
            tone={assessmentLive ? 'success' : 'default'}
          />
          <ActionCardStat
            label="Duration"
            icon={<Timer />}
            value={`${Math.round(assessment.durationSeconds / 60)} min`}
          />
        </div>
        {assessmentNeedsAttendance ? (
          <Button
            className="w-full sm:w-auto"
            variant="success"
            size="lg"
            onClick={() => setAttendanceBlock(true)}
          >
            <Hexagon data-icon="inline-start" />
            Open assessment
          </Button>
        ) : (
          <Button className="w-full sm:w-auto" variant="success" size="lg" asChild>
            <Link
              to={
                assessmentInProgress && assessment.attempt
                  ? `/assessment/${assessment.attempt.id}`
                  : '/assessment'
              }
            >
              <Hexagon data-icon="inline-start" />
              {assessmentInProgress
                ? 'Resume assessment'
                : assessment.attempt?.complete
                  ? 'View report'
                  : assessment.attempt
                    ? 'View assessment'
                    : 'Open assessment'}
            </Link>
          </Button>
        )}
      </ActionCard>
    ) : null,
  };

  return (
    <PageShell>
      <ProgramHero
        name={displayName}
        programLabel={inductionProgramLabel(courseName)}
        groupName={d?.group?.name}
        individualRank={showIndividualRank ? d?.ranks.individualRank : null}
        groupRank={showGroupRank ? d?.ranks.groupRank : null}
        showRanks={showRanks && (showIndividualRank || showGroupRank)}
        showGroupRank={showGroupRank}
      />

      <BentoGrid className="md:grid-cols-2">
        {orderedActionKeys.map((key) => {
          const card = actionCards[key];
          if (!card) return null;
          return <BentoCell key={key}>{card}</BentoCell>;
        })}
      </BentoGrid>

      <BentoGrid className="md:grid-cols-2">
        <BentoCell>
          <ActionCard icon={<Users />} title="Your group">
            {d?.group ? (
              <>
                <p className="font-display text-xl font-bold">{d.group.name}</p>
                <p className="text-sm text-muted-foreground">
                  {d.group.memberCount} / {d.group.capacity} members
                  {showGroupRank && d.ranks.groupRank ? ` · Rank #${d.ranks.groupRank}` : ''}
                </p>
                {d.group.members.length > 0 ? (
                  <ul className="flex flex-col gap-1.5 border-t pt-3">
                    {d.group.members.map((member) => {
                      const isSelf = member.id === user?.id;
                      return (
                        <li
                          key={member.id}
                          className="flex items-center justify-between gap-2 text-sm"
                        >
                          <span className={isSelf ? 'font-medium text-primary' : 'text-foreground'}>
                            {member.fullName}
                          </span>
                          {isSelf ? (
                            <Badge variant="secondary" className="shrink-0 text-xs">
                              You
                            </Badge>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Choose your group to unlock group competition.
              </p>
            )}
          </ActionCard>
        </BentoCell>
        {showRanks ? (
          <BentoCell>
            <ActionCard
              icon={<Trophy />}
              title="Your ranking"
              footer={
                <Button className="w-full sm:w-auto" variant="outline" asChild>
                  <Link to="/leaderboard">View leaderboard</Link>
                </Button>
              }
            >
              <p className="font-display text-2xl font-extrabold tabular-nums">
                {d?.ranks.individualRank ? `#${d.ranks.individualRank}` : '—'}
              </p>
              <p className="text-sm text-muted-foreground">
                Individual rank on today's daily board.
              </p>
            </ActionCard>
          </BentoCell>
        ) : null}
      </BentoGrid>

      {d?.performance ? (
        <ActionCard
          icon={<Trophy />}
          title="Your performance"
          footer={
            <Button className="w-full sm:w-auto" variant="outline" asChild>
              <Link to="/scores/history">View score history</Link>
            </Button>
          }
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <ActionCardStat
              label="Quiz attempts"
              value={
                <span className="font-display text-xl font-bold tabular-nums">
                  {d.performance.quizPoints}
                </span>
              }
            />
            <ActionCardStat
              label="Individual activities"
              value={
                <span className="font-display text-xl font-bold tabular-nums">
                  {d.performance.activityPoints}
                </span>
              }
            />
            <ActionCardStat
              label="Total"
              tone="success"
              value={
                <span className="font-display text-xl font-bold tabular-nums text-brand-green">
                  {d.performance.total}
                </span>
              }
            />
            <ActionCardStat
              label="Overall rank"
              value={
                <span className="font-display text-xl font-bold tabular-nums">
                  {d.performance.overallRank != null ? `#${d.performance.overallRank}` : '—'}
                </span>
              }
            />
          </div>
          {d.performance.activities.length > 0 ? (
            <ul className="mt-2 space-y-1.5 border-t pt-3">
              {d.performance.activities.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate text-muted-foreground">{a.name}</span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {a.marks} / {a.maxMarks}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </ActionCard>
      ) : null}

      <ConfirmDialog
        open={attendanceBlock}
        onOpenChange={setAttendanceBlock}
        title="Attendance required"
        description={
          isCheckIn
            ? "You must mark today's attendance before starting. Check in at the venue, then return here."
            : "You must mark today's attendance before starting. Scan the QR displayed in the hall, then return here."
        }
        confirmLabel={isCheckIn ? 'Check in' : 'Scan QR'}
        cancelLabel="Close"
        variant="warning"
        onConfirm={() => {
          setAttendanceBlock(false);
          navigate('/attendance');
        }}
      />
    </PageShell>
  );
}
