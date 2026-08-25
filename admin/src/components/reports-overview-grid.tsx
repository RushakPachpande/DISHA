import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ClipboardList, PenLine, Target, Users, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDisplayDate } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

export type OverviewSections = {
  student: {
    conducted: true;
    students: number;
    attendancePct: number | null;
    present: number | null;
    absent: number | null;
    hasSessions: boolean;
    rows: { name: string; email: string; group: string; percentage: number | null; individualRank: number | string }[];
  };
  quiz: {
    conducted: boolean;
    count: number;
    attempts: number;
    avgScorePct: number;
    items: { id: string; name: string; date: string; attempts: number; avgScorePct: number }[];
  };
  reflection: {
    conducted: boolean;
    count: number;
    completed: number;
    eligible: number;
    completionPct: number | null;
    items: { id: string; title: string; date: string; completed: number }[];
  };
  activity: {
    conducted: boolean;
    count: number;
    individualMarks: number;
    groupMarks: number;
    items: { id: string; name: string; type: string; date: string }[];
  };
};

function rangeLabel(from: string, to: string) {
  const start = formatDisplayDate(from);
  if (from === to) return start;
  return `${start} to ${formatDisplayDate(to)}`;
}

function notConductedCopy(kind: 'quiz' | 'reflection' | 'activity', from: string, to: string) {
  const when = from === to ? `on ${rangeLabel(from, to)}` : `from ${rangeLabel(from, to)}`;
  if (kind === 'activity') {
    return {
      title: 'Activity not conducted',
      description: `No active or completed activity was scheduled ${when}.`,
    };
  }
  if (kind === 'reflection') {
    return {
      title: 'Reflection not conducted',
      description: `No published or closed reflection was scheduled ${when}.`,
    };
  }
  return {
    title: 'Quiz not conducted',
    description: `No published or closed quiz was scheduled ${when}.`,
  };
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="truncate font-display text-lg font-semibold">{value}</p>
    </div>
  );
}

function ListRow({ primary, secondary }: { primary: string; secondary: string }) {
  return (
    <li className="flex items-center justify-between gap-3 border-b py-1.5 text-sm last:border-0">
      <span className="min-w-0 truncate font-medium">{primary}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{secondary}</span>
    </li>
  );
}

function SectionCard({
  title,
  icon: Icon,
  href,
  className,
  children,
}: {
  title: string;
  icon: LucideIcon;
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader className="flex shrink-0 flex-row items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
          <CardTitle className="truncate text-base">{title}</CardTitle>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link to={href}>View</Link>
        </Button>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">{children}</CardContent>
    </Card>
  );
}

function NotConducted({
  kind,
  from,
  to,
  icon: Icon,
}: {
  kind: 'quiz' | 'reflection' | 'activity';
  from: string;
  to: string;
  icon: LucideIcon;
}) {
  const copy = notConductedCopy(kind, from, to);
  return (
    <Empty className="min-h-44 flex-1 justify-center border-0 p-6">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle className="text-base">{copy.title}</EmptyTitle>
        <EmptyDescription>{copy.description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function StudentTable({ rows }: { rows: OverviewSections['student']['rows'] }) {
  return (
    <div className="h-80 min-h-0 overflow-auto">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Rank</TableHead>
              <TableHead>Student</TableHead>
              <TableHead>Group</TableHead>
              <TableHead>Percentage</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.email}>
                <TableCell>{row.individualRank || '—'}</TableCell>
                <TableCell>
                  <div className="flex min-w-0 flex-col">
                    <span className="font-medium">{row.name || row.email}</span>
                    <span className="text-xs text-muted-foreground">{row.email}</span>
                  </div>
                </TableCell>
                <TableCell className="text-primary">{row.group || '—'}</TableCell>
                <TableCell>{row.percentage == null ? '—' : `${row.percentage}%`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function StudentBody({ section }: { section: OverviewSections['student'] }) {
  const attendance = section.attendancePct == null ? '—' : `${section.attendancePct}%`;
  const third = section.hasSessions
    ? { label: 'Present / Absent', value: `${section.present ?? 0} / ${section.absent ?? 0}` }
    : { label: 'Attendance sessions', value: 'None' };
  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="grid shrink-0 grid-cols-3 gap-2">
        <Stat label="Students" value={section.students} />
        <Stat label="Attendance" value={attendance} />
        <Stat label={third.label} value={third.value} />
      </div>
      {!section.hasSessions ? (
        <p className="shrink-0 text-xs text-muted-foreground">No attendance session in this range</p>
      ) : null}
      {section.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No students registered as of this date.</p>
      ) : (
        <StudentTable rows={section.rows} />
      )}
    </div>
  );
}

function QuizBody({ section }: { section: OverviewSections['quiz'] }) {
  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Quizzes" value={section.count} />
        <Stat label="Attempts" value={section.attempts} />
        <Stat label="Avg score" value={`${section.avgScorePct}%`} />
      </div>
      <ul>
        {section.items.map((row) => (
          <ListRow
            key={row.id}
            primary={row.name}
            secondary={`${formatDisplayDate(row.date)} · ${row.avgScorePct}%`}
          />
        ))}
      </ul>
    </div>
  );
}

function ReflectionBody({ section }: { section: OverviewSections['reflection'] }) {
  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Reflections" value={section.count} />
        <Stat label="Completed" value={`${section.completed} / ${section.eligible}`} />
        <Stat label="Completion" value={section.completionPct == null ? '—' : `${section.completionPct}%`} />
      </div>
      <ul>
        {section.items.map((row) => (
          <ListRow
            key={row.id}
            primary={row.title}
            secondary={`${formatDisplayDate(row.date)} · ${row.completed} completed`}
          />
        ))}
      </ul>
    </div>
  );
}

function ActivityBody({ section }: { section: OverviewSections['activity'] }) {
  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Activities" value={section.count} />
        <Stat label="Individual marks" value={section.individualMarks} />
        <Stat label="Group marks" value={section.groupMarks} />
      </div>
      <ul>
        {section.items.map((row) => (
          <ListRow
            key={row.id}
            primary={row.name}
            secondary={`${row.type} · ${formatDisplayDate(row.date)}`}
          />
        ))}
      </ul>
    </div>
  );
}

export function ReportsOverviewGridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {['s', 'q', 'r', 'a'].map((key) => (
        <Skeleton key={key} className="min-h-72 w-full" />
      ))}
    </div>
  );
}

export function ReportsOverviewGrid({
  from,
  to,
  sections,
}: {
  from: string;
  to: string;
  sections: OverviewSections;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <SectionCard title="Student Report" icon={Users} href="/admin/reports?tab=students" className="min-h-0">
        <StudentBody section={sections.student} />
      </SectionCard>
      <SectionCard title="Quiz Report" icon={ClipboardList} href="/admin/reports?tab=quizzes" className="min-h-72">
        {sections.quiz.conducted ? (
          <QuizBody section={sections.quiz} />
        ) : (
          <NotConducted kind="quiz" from={from} to={to} icon={ClipboardList} />
        )}
      </SectionCard>
      <SectionCard title="Reflection Report" icon={PenLine} href="/admin/reflections" className="min-h-72">
        {sections.reflection.conducted ? (
          <ReflectionBody section={sections.reflection} />
        ) : (
          <NotConducted kind="reflection" from={from} to={to} icon={PenLine} />
        )}
      </SectionCard>
      <SectionCard title="Activity Report" icon={Target} href="/admin/activities" className="min-h-72">
        {sections.activity.conducted ? (
          <ActivityBody section={sections.activity} />
        ) : (
          <NotConducted kind="activity" from={from} to={to} icon={Target} />
        )}
      </SectionCard>
    </div>
  );
}
