import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Download, FilterX, Layers, Search, Trophy, UserCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPagination } from '@/components/admin-pagination';
import { FilterTimeline, todayRange, type TimelineValue } from '@/components/filter-timeline';
import { KpiCard } from '@/components/kpi-card';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { SortableHead } from '@/components/sortable-head';
import { TableSortSelect } from '@/components/table-sort-select';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { ReportsOverviewGrid, ReportsOverviewGridSkeleton, type OverviewSections } from '@/components/reports-overview-grid';
import { ReportsTabsList, navigateReportsTab } from '@/components/reports-tabs-nav';
import { useTableSort } from '@/hooks/use-table-sort';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';
import { leaderboardDisplayPath } from '@/lib/leaderboard-display-window';
import { downloadReportExport } from '@/lib/reports-export';
import { sortRecords } from '@/lib/sort-records';
import { ReportsAttendanceTab } from '@/pages/admin/reports-attendance-tab';
import { ReportsStudentTab } from '@/pages/admin/reports-student-tab';

type Overview = {
  kpis: {
    registeredStudents: number;
    attendancePct: number | null;
    quizAttempts: number;
    topScore: number | null;
    topGroupScore: number | null;
    topGroupName: string | null;
    topIndividualName: string | null;
  };
  attendance: {
    sessionName: string | null;
    present: number;
    absent: number;
    registered: number;
    todaySessions: { name: string; present: number }[];
  };
  quizSeries: { id: string; name: string; date: string; attempts: number; avgScorePct: number }[];
  topGroups: { groupId: string; groupName: string; score: number; memberCount: number; rank: number }[];
  students: {
    name: string;
    email: string;
    specialization: string;
    group: string;
    attendanceCount: number;
    sessionCount: number;
    attendancePct: number;
    quizCount: number;
    totalScore: number;
    overallTotal: number;
    percentage: number | null;
    individualRank: number | string;
  }[];
  groups: {
    id: string;
    code: string;
    name: string;
    members: number;
    capacity: number;
    mentorName: string | null;
    overallScore: number;
    overallTotal: number;
    percentage: number | null;
    overallRank: number | string;
  }[];
  sessionCount: number;
  sections: OverviewSections;
};

const exportTypes = [
  [
    'students',
    'Student roster',
    'Every student: contact, college, group, attendance count, quiz count, total score, rank, re-attempt notes, active.',
  ],
  [
    'groups',
    'Group roster',
    'Each group: code, members, capacity, overall group score and rank.',
  ],
  [
    'attendance',
    'Attendance matrix',
    'One row per student and one column per session (Present/Absent) in the selected range.',
  ],
  [
    'quizzes',
    'All quiz attempts',
    'One row per student per quiz: status, correct/wrong, score, times, re-attempt notes.',
  ],
  [
    'reattempts',
    'Re-attempt grant log',
    'Who was granted a re-attempt, which quiz, note, granted and consumed times.',
  ],
  [
    'activity-marks',
    'Activity marks list',
    'Flat list of every individual and group mark entered.',
  ],
  [
    'student-performance',
    'Individual leaderboard totals',
    'Quiz points + individual activity points + total + rank (same math as overall individual).',
  ],
  [
    'group-performance',
    'Group leaderboard totals',
    'Member points + quiz slice + group activity points + total + rank (same math as overall group).',
  ],
  [
    'activity-performance',
    'Ranked activity results',
    'Per activity, ranked students or groups with marks and percentage.',
  ],
  [
    'reflection-grading',
    'Reflection answers (long)',
    'One row per student per question: expected answer, student answer, match %, status, review notes.',
  ],
] as const;

type SummarySort = 'name' | 'group' | 'attendance' | 'quizzes' | 'total' | 'score' | 'percentage' | 'rank';
type GroupSort = 'rank' | 'name' | 'code' | 'members' | 'mentor' | 'total' | 'score' | 'percentage';
type QuizSeriesSort = 'name' | 'date' | 'attempts' | 'avg';
type ReportTab = 'overview' | 'students' | 'groups' | 'attendance' | 'quizzes';

function isReportTab(value: string | null): value is ReportTab {
  return value === 'overview' || value === 'students' || value === 'groups' || value === 'attendance' || value === 'quizzes';
}

const TAB_COPY: Record<ReportTab, { title: string; crumb: string; exportType: string; exportName: string }> = {
  overview: { title: 'Overview', crumb: 'Reports > Overview', exportType: 'students', exportName: 'students' },
  students: { title: 'Student Report', crumb: 'Reports > Student Report', exportType: 'student-report', exportName: 'student-report' },
  groups: { title: 'Group Report', crumb: 'Reports > Group Report', exportType: 'groups', exportName: 'groups' },
  attendance: { title: 'Attendance Report', crumb: 'Reports > Attendance Report', exportType: 'attendance-report', exportName: 'attendance-report' },
  quizzes: { title: 'Quiz Report', crumb: 'Reports > Quiz Report', exportType: 'quizzes', exportName: 'quizzes' },
};

const SUMMARY_SORT_OPTIONS: { value: SummarySort; label: string }[] = [
  { value: 'name', label: 'Student' },
  { value: 'group', label: 'Group' },
  { value: 'attendance', label: 'Attendance' },
  { value: 'quizzes', label: 'Quizzes' },
  { value: 'total', label: 'Total' },
  { value: 'score', label: 'Score' },
  { value: 'percentage', label: 'Percentage' },
  { value: 'rank', label: 'Rank' },
];
const GROUP_SORT_OPTIONS: { value: GroupSort; label: string }[] = [
  { value: 'rank', label: 'Rank' },
  { value: 'name', label: 'Group' },
  { value: 'code', label: 'Code' },
  { value: 'members', label: 'Members' },
  { value: 'mentor', label: 'Mentor' },
  { value: 'total', label: 'Total' },
  { value: 'score', label: 'Score' },
  { value: 'percentage', label: 'Percentage' },
];
const QUIZ_SERIES_SORT_OPTIONS: { value: QuizSeriesSort; label: string }[] = [
  { value: 'name', label: 'Quiz' },
  { value: 'date', label: 'Date' },
  { value: 'attempts', label: 'Attempts' },
  { value: 'avg', label: 'Avg score' },
];

type GroupOption = { id: string; name: string };

function overviewPath(from: string, to: string, groupId: string) {
  const params = new URLSearchParams({ from, to });
  if (groupId) params.set('groupId', groupId);
  return `/api/reports/overview?${params}`;
}

function Donut({ present, absent }: { present: number; absent: number }) {
  const total = present + absent;
  const pct = total > 0 ? present / total : 0;
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center sm:gap-6">
      <svg viewBox="0 0 140 140" className="size-36 shrink-0">
        <circle cx="70" cy="70" r={r} fill="none" className="stroke-muted" strokeWidth="16" />
        <circle
          cx="70"
          cy="70"
          r={r}
          fill="none"
          className="stroke-brand-green"
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={`${pct * c} ${c}`}
          transform="rotate(-90 70 70)"
        />
        <text x="70" y="66" textAnchor="middle" className="fill-foreground text-xl font-semibold">
          {total > 0 ? `${Math.round(pct * 100)}%` : '—'}
        </text>
        <text x="70" y="86" textAnchor="middle" className="fill-muted-foreground text-[10px]">
          Present
        </text>
      </svg>
      <ul className="flex flex-col gap-2 text-sm">
        <li className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-brand-green" />
          Present · {present}
        </li>
        <li className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-muted-foreground/40" />
          Absent / unmarked · {absent}
        </li>
      </ul>
    </div>
  );
}

export function ReportsPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const rawTab = params.get('tab');
  const tab: ReportTab = isReportTab(rawTab) ? rawTab : 'overview';
  const [timeline, setTimeline] = useState<TimelineValue>(todayRange);
  const [groupId, setGroupId] = useState('');
  const [q, setQ] = useState('');
  const [exporting, setExporting] = useState(false);
  const [studentExportExtra, setStudentExportExtra] = useState<Record<string, string | undefined>>({});
  const [attendanceExportExtra, setAttendanceExportExtra] = useState<Record<string, string | undefined>>({});
  const [groupPage, setGroupPage] = useState(1);
  const [groupPageSize, setGroupPageSize] = useState(10);
  const summarySort = useTableSort<SummarySort>();
  const groupsSort = useTableSort<GroupSort>();
  const quizzesSort = useTableSort<QuizSeriesSort>();

  const groupsQuery = useQuery({
    queryKey: ['reports-groups'],
    queryFn: () => api<{ groups: GroupOption[] }>('/api/groups/'),
  });

  const overview = useQuery({
    queryKey: ['reports-overview', timeline.from, timeline.to],
    queryFn: () => api<Overview>(overviewPath(timeline.from, timeline.to, '')),
  });
  const d = overview.data;
  const groups = groupsQuery.data?.groups ?? [];
  const copy = TAB_COPY[tab];

  function openQuizHall(quizId: string) {
    navigate(
      leaderboardDisplayPath({
        period: 'daily',
        kind: 'individual',
        quizId,
      }),
    );
  }

  const filteredStudents = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (d?.students ?? []).filter((s) => {
      if (!term) return true;
      return `${s.name} ${s.email} ${s.group} ${s.specialization}`.toLowerCase().includes(term);
    });
  }, [d?.students, q]);

  const summaryRows = useMemo(
    () =>
      (summarySort.sortBy
        ? sortRecords(filteredStudents, summarySort.sortBy, summarySort.sortDir, {
            name: (s) => s.name || s.email,
            group: (s) => s.group,
            attendance: (s) => s.attendancePct,
            quizzes: (s) => s.quizCount,
            total: (s) => s.overallTotal,
            score: (s) => s.totalScore,
            percentage: (s) => s.percentage,
            rank: (s) => s.individualRank,
          })
        : filteredStudents
      ).slice(0, 12),
    [filteredStudents, summarySort.sortBy, summarySort.sortDir],
  );
  const groupRows = useMemo(
    () =>
      groupsSort.sortBy
        ? sortRecords(d?.groups ?? [], groupsSort.sortBy, groupsSort.sortDir, {
            rank: (g) => g.overallRank,
            name: (g) => g.name,
            code: (g) => g.code,
            members: (g) => g.members,
            mentor: (g) => g.mentorName,
            total: (g) => g.overallTotal,
            score: (g) => g.overallScore,
            percentage: (g) => g.percentage,
          })
        : (d?.groups ?? []),
    [d?.groups, groupsSort.sortBy, groupsSort.sortDir],
  );
  const quizRows = useMemo(
    () =>
      quizzesSort.sortBy
        ? sortRecords(d?.quizSeries ?? [], quizzesSort.sortBy, quizzesSort.sortDir, {
            name: (s) => s.name,
            date: (s) => s.date,
            attempts: (s) => s.attempts,
            avg: (s) => s.avgScorePct,
          })
        : (d?.quizSeries ?? []),
    [d?.quizSeries, quizzesSort.sortBy, quizzesSort.sortDir],
  );

  const groupPages = Math.max(1, Math.ceil(groupRows.length / groupPageSize));
  const safeGroupPage = Math.min(groupPage, groupPages);
  const pagedGroups = groupRows.slice((safeGroupPage - 1) * groupPageSize, safeGroupPage * groupPageSize);

  const onStudentExportExtra = useCallback((extra: Record<string, string | undefined>) => {
    setStudentExportExtra(extra);
  }, []);
  const onAttendanceExportExtra = useCallback((extra: Record<string, string | undefined>) => {
    setAttendanceExportExtra(extra);
  }, []);

  function rangeQuery(extra?: Record<string, string | undefined>) {
    return {
      from: timeline.from,
      to: timeline.to,
      ...extra,
    };
  }

  async function download(type: string, format: 'xlsx' | 'csv', filenameBase = type, extra?: Record<string, string | undefined>) {
    setExporting(true);
    try {
      await downloadReportExport(type, format, filenameBase, rangeQuery(extra));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export report');
    } finally {
      setExporting(false);
    }
  }

  const maxQuizPct = Math.max(1, ...(d?.quizSeries.map((s) => s.avgScorePct) ?? [1]));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={copy.title}
        description={copy.crumb}
        actions={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <FilterTimeline
              value={timeline}
              onApply={setTimeline}
              displayDates
              className="w-auto min-w-42 sm:w-auto"
            />
            <Button
              disabled={exporting}
              onClick={() =>
                void download(
                  copy.exportType,
                  'xlsx',
                  copy.exportName,
                  tab === 'students' ? studentExportExtra : tab === 'attendance' ? attendanceExportExtra : undefined,
                )
              }
            >
              <Download />
              Export Report
            </Button>
          </div>
        }
      />

      <Tabs
        value={tab}
        onValueChange={(value) => navigateReportsTab(navigate, value)}
        className="flex flex-col"
      >
        <ReportsTabsList />

        <TabsContent value="overview" className="flex flex-col gap-4">
          {overview.isPending && !d ? (
            <ReportsOverviewGridSkeleton />
          ) : d?.sections ? (
            <ReportsOverviewGrid from={timeline.from} to={timeline.to} sections={d.sections} />
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <KpiCard
              label="Total students"
              value={d?.kpis.registeredStudents ?? '—'}
              hint="Registered as of To"
              icon={Users}
              tone="bg-primary/10 text-primary"
            />
            <KpiCard
              label="Attendance"
              value={d?.kpis.attendancePct != null ? `${d.kpis.attendancePct}%` : '—'}
              hint={d?.attendance.sessionName ?? 'No session in range'}
              icon={UserCheck}
              tone="bg-brand-green/15 text-brand-green"
            />
            <KpiCard
              label="Quiz attempts"
              value={d?.kpis.quizAttempts ?? '—'}
              hint="Authoritative submissions"
              icon={ClipboardList}
              tone="bg-primary/10 text-primary"
            />
            <KpiCard
              label="Top score"
              value={d?.kpis.topScore ?? '—'}
              hint={d?.kpis.topIndividualName ?? undefined}
              icon={Trophy}
              tone="bg-warning-muted text-warning-muted-foreground"
            />
            <KpiCard
              label="Top group"
              value={d?.kpis.topGroupScore ?? '—'}
              hint={d?.kpis.topGroupName ?? undefined}
              icon={Layers}
              tone="bg-brand-green/15 text-brand-green"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Attendance overview</CardTitle>
              </CardHeader>
              <CardContent>
                <Donut present={d?.attendance.present ?? 0} absent={d?.attendance.absent ?? 0} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Quiz average score</CardTitle>
              </CardHeader>
              <CardContent>
                {(d?.quizSeries.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">No published quizzes in this range.</p>
                ) : (
                  <div className="flex h-40 items-end gap-2">
                    {d!.quizSeries.map((s) => (
                      <div key={s.id} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                        <div
                          className="w-full rounded-t-md bg-primary"
                          style={{ height: `${Math.max(8, (s.avgScorePct / maxQuizPct) * 100)}%` }}
                          title={`${s.avgScorePct}%`}
                        />
                        <span className="truncate text-[10px] text-muted-foreground">{formatDisplayDate(s.date)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Top groups</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {(d?.topGroups ?? []).map((g) => (
                  <div key={g.groupId} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
                    <span>
                      #{g.rank} {g.groupName}
                    </span>
                    <span className="text-muted-foreground">
                      {g.score} pts · {g.memberCount} members
                    </span>
                  </div>
                ))}
                {(d?.topGroups.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">No group scores yet.</p>
                ) : null}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Student summary</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="w-full pl-9"
                      placeholder="Search students"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                    />
                  </div>
                  <TableSortSelect
                    sortBy={summarySort.sortBy}
                    sortDir={summarySort.sortDir}
                    onSort={summarySort.onSort}
                    onSetSort={summarySort.setSort}
                    onClear={() => summarySort.setSort('')}
                    options={SUMMARY_SORT_OPTIONS}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    disabled={!q.trim()}
                    aria-label="Clear filters"
                    title="Clear filters"
                    onClick={() => setQ('')}
                  >
                    <FilterX className="size-4" />
                  </Button>
                </div>
                <ResponsiveRecordList
                  table={
                    <div className="overflow-x-auto rounded-lg border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <SortableHead label="Student" column="name" sortBy={summarySort.sortBy} sortDir={summarySort.sortDir} onSort={summarySort.onSort} />
                            <SortableHead label="Group" column="group" sortBy={summarySort.sortBy} sortDir={summarySort.sortDir} onSort={summarySort.onSort} />
                            <SortableHead label="Attendance" column="attendance" sortBy={summarySort.sortBy} sortDir={summarySort.sortDir} onSort={summarySort.onSort} />
                            <SortableHead label="Quizzes" column="quizzes" sortBy={summarySort.sortBy} sortDir={summarySort.sortDir} onSort={summarySort.onSort} />
                            <SortableHead label="Total" column="total" sortBy={summarySort.sortBy} sortDir={summarySort.sortDir} onSort={summarySort.onSort} />
                            <SortableHead label="Score" column="score" sortBy={summarySort.sortBy} sortDir={summarySort.sortDir} onSort={summarySort.onSort} />
                            <SortableHead label="Percentage" column="percentage" sortBy={summarySort.sortBy} sortDir={summarySort.sortDir} onSort={summarySort.onSort} />
                            <SortableHead label="Rank" column="rank" sortBy={summarySort.sortBy} sortDir={summarySort.sortDir} onSort={summarySort.onSort} />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {summaryRows.map((s) => (
                            <TableRow key={s.email}>
                              <TableCell>
                                <div className="flex flex-col">
                                  <span>{s.name || s.email}</span>
                                  <span className="text-xs text-muted-foreground">{s.email}</span>
                                </div>
                              </TableCell>
                              <TableCell className="text-primary">{s.group || '—'}</TableCell>
                              <TableCell>
                                {s.attendanceCount}/{s.sessionCount} ({s.attendancePct}%)
                              </TableCell>
                              <TableCell>{s.quizCount}</TableCell>
                              <TableCell>{s.overallTotal}</TableCell>
                              <TableCell>{s.totalScore}</TableCell>
                              <TableCell>{s.percentage == null ? '—' : `${s.percentage}%`}</TableCell>
                              <TableCell>{s.individualRank || '—'}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  }
                  cards={summaryRows.map((s) => (
                    <RecordCard key={s.email}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">{s.name || s.email}</p>
                          <p className="text-xs text-muted-foreground">{s.group || 'No group'}</p>
                        </div>
                        <p className="font-semibold">
                          {s.percentage == null ? s.totalScore : `${s.percentage}%`}
                        </p>
                      </div>
                    </RecordCard>
                  ))}
                />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Export reports</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 sm:grid-cols-2">
              {exportTypes.map(([type, label, description]) => (
                <div key={type} className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{label}</p>
                    <p className="text-xs text-muted-foreground">{description}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button size="sm" variant="outline" disabled={exporting} onClick={() => void download(type, 'xlsx')}>
                      Excel
                    </Button>
                    <Button size="sm" variant="outline" disabled={exporting} onClick={() => void download(type, 'csv')}>
                      CSV
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="students">
          <ReportsStudentTab
            timeline={timeline}
            onTimeline={setTimeline}
            groupId={groupId}
            onGroupId={setGroupId}
            groups={groups}
            exporting={exporting}
            onExportTable={(extra) => void download('student-report', 'csv', 'student-report', extra)}
            onExportExtra={onStudentExportExtra}
          />
        </TabsContent>

        <TabsContent value="groups">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Group roster ({groupRows.length})</CardTitle>
                <p className="text-xs text-muted-foreground">Members, mentor, as-of score, total, percentage, and rank.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <TableSortSelect
                  sortBy={groupsSort.sortBy}
                  sortDir={groupsSort.sortDir}
                  onSort={groupsSort.onSort}
                  onSetSort={groupsSort.setSort}
                  onClear={() => groupsSort.setSort('')}
                  options={GROUP_SORT_OPTIONS}
                />
                <Button size="sm" variant="outline" disabled={exporting} onClick={() => void download('groups', 'csv', 'groups')}>
                  <Download />
                  Export Table
                </Button>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <ResponsiveRecordList
                table={
                  <div className="overflow-x-auto rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <SortableHead label="Rank" column="rank" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                          <SortableHead label="Group" column="name" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                          <SortableHead label="Code" column="code" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                          <SortableHead label="Mentor" column="mentor" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                          <SortableHead label="Members" column="members" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                          <SortableHead label="Total" column="total" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                          <SortableHead label="Score" column="score" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                          <SortableHead label="Percentage" column="percentage" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedGroups.map((g) => (
                          <TableRow key={g.id || g.code}>
                            <TableCell>{g.overallRank || '—'}</TableCell>
                            <TableCell className="text-primary font-medium">{g.name}</TableCell>
                            <TableCell>{g.code}</TableCell>
                            <TableCell>{g.mentorName ?? '—'}</TableCell>
                            <TableCell>
                              {g.members}/{g.capacity}
                            </TableCell>
                            <TableCell>{g.overallTotal}</TableCell>
                            <TableCell>{g.overallScore}</TableCell>
                            <TableCell>{g.percentage == null ? '—' : `${g.percentage}%`}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                }
                cards={pagedGroups.map((g) => (
                  <RecordCard key={g.id || g.code}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">{g.name}</p>
                        <p className="text-xs text-muted-foreground">{g.mentorName ?? 'No mentor'}</p>
                      </div>
                      <p className="font-semibold">{g.percentage == null ? `${g.overallScore}` : `${g.percentage}%`}</p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {g.members}/{g.capacity} members · {g.overallScore} / {g.overallTotal}
                    </p>
                  </RecordCard>
                ))}
              />
              <AdminPagination
                page={safeGroupPage}
                pageSize={groupPageSize}
                total={groupRows.length}
                onPageChange={setGroupPage}
                onPageSizeChange={setGroupPageSize}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="attendance">
          <ReportsAttendanceTab
            timeline={timeline}
            groupId={groupId}
            onGroupId={setGroupId}
            groups={groups}
            exporting={exporting}
            onExportTable={(extra) => void download('attendance-report', 'csv', 'attendance-report', extra)}
            onExportExtra={onAttendanceExportExtra}
          />
        </TabsContent>

        <TabsContent value="quizzes">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Quizzes in range</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Click a quiz to open Top 5 and Bottom 5 on the hall display.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <TableSortSelect
                  sortBy={quizzesSort.sortBy}
                  sortDir={quizzesSort.sortDir}
                  onSort={quizzesSort.onSort}
                  onSetSort={quizzesSort.setSort}
                  onClear={() => quizzesSort.setSort('')}
                  options={QUIZ_SERIES_SORT_OPTIONS}
                />
                <Button size="sm" variant="outline" disabled={exporting} onClick={() => void download('quizzes', 'csv', 'quizzes')}>
                  <Download />
                  Export Table
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <SortableHead label="Quiz" column="name" sortBy={quizzesSort.sortBy} sortDir={quizzesSort.sortDir} onSort={quizzesSort.onSort} />
                      <SortableHead label="Date" column="date" sortBy={quizzesSort.sortBy} sortDir={quizzesSort.sortDir} onSort={quizzesSort.onSort} />
                      <SortableHead label="Attempts" column="attempts" sortBy={quizzesSort.sortBy} sortDir={quizzesSort.sortDir} onSort={quizzesSort.onSort} />
                      <SortableHead label="Avg score" column="avg" sortBy={quizzesSort.sortBy} sortDir={quizzesSort.sortDir} onSort={quizzesSort.onSort} />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {quizRows.map((s) => (
                      <TableRow
                        key={s.id}
                        className="cursor-pointer"
                        role="link"
                        tabIndex={0}
                        onClick={() => openQuizHall(s.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            openQuizHall(s.id);
                          }
                        }}
                      >
                        <TableCell className="text-primary">{s.name}</TableCell>
                        <TableCell>{formatDisplayDate(s.date)}</TableCell>
                        <TableCell>{s.attempts}</TableCell>
                        <TableCell>{s.avgScorePct}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
