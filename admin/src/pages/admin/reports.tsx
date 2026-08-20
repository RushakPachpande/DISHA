import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Layers, Trophy, UserCheck, Users } from 'lucide-react';
import { KpiCard } from '@/components/kpi-card';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { SortableHead } from '@/components/sortable-head';
import { TableSortSelect } from '@/components/table-sort-select';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTableSort } from '@/hooks/use-table-sort';
import { api } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';
import { leaderboardDisplayPath } from '@/lib/leaderboard-display-window';
import { sortRecords } from '@/lib/sort-records';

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
    individualRank: number | string;
  }[];
  groups: {
    code: string;
    name: string;
    members: number;
    capacity: number;
    overallScore: number;
    overallRank: number | string;
  }[];
  sessionCount: number;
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
    'One row per student and one column per session (Present/Absent) — all sessions, not only today.',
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

type SummarySort = 'name' | 'group' | 'attendance' | 'quizzes' | 'score' | 'rank';
type StudentExportSort = 'name' | 'email' | 'group' | 'specialization' | 'rank' | 'score';
type GroupSort = 'rank' | 'name' | 'code' | 'members' | 'score';
type QuizSeriesSort = 'name' | 'date' | 'attempts' | 'avg';

const SUMMARY_SORT_OPTIONS: { value: SummarySort; label: string }[] = [
  { value: 'name', label: 'Student' },
  { value: 'group', label: 'Group' },
  { value: 'attendance', label: 'Attendance' },
  { value: 'quizzes', label: 'Quizzes' },
  { value: 'score', label: 'Score' },
  { value: 'rank', label: 'Rank' },
];
const STUDENT_EXPORT_SORT_OPTIONS: { value: StudentExportSort; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'email', label: 'Email' },
  { value: 'group', label: 'Group' },
  { value: 'specialization', label: 'Specialization' },
  { value: 'rank', label: 'Rank' },
  { value: 'score', label: 'Score' },
];
const GROUP_SORT_OPTIONS: { value: GroupSort; label: string }[] = [
  { value: 'rank', label: 'Rank' },
  { value: 'name', label: 'Group' },
  { value: 'code', label: 'Code' },
  { value: 'members', label: 'Members' },
  { value: 'score', label: 'Score' },
];
const QUIZ_SERIES_SORT_OPTIONS: { value: QuizSeriesSort; label: string }[] = [
  { value: 'name', label: 'Quiz' },
  { value: 'date', label: 'Date' },
  { value: 'attempts', label: 'Attempts' },
  { value: 'avg', label: 'Avg score' },
];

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
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('all');
  const summarySort = useTableSort<SummarySort>();
  const studentsSort = useTableSort<StudentExportSort>();
  const groupsSort = useTableSort<GroupSort>();
  const quizzesSort = useTableSort<QuizSeriesSort>();
  const overview = useQuery({
    queryKey: ['reports-overview'],
    queryFn: () => api<Overview>('/api/reports/overview'),
  });
  const d = overview.data;

  function openQuizHall(quizId: string) {
    navigate(
      leaderboardDisplayPath({
        period: 'daily',
        kind: 'individual',
        quizId,
      }),
    );
  }

  const groupNames = useMemo(() => {
    const set = new Set((d?.students ?? []).map((s) => s.group).filter(Boolean));
    return [...set].sort();
  }, [d?.students]);

  const filteredStudents = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (d?.students ?? []).filter((s) => {
      if (group !== 'all' && s.group !== group) return false;
      if (!term) return true;
      return `${s.name} ${s.email} ${s.group} ${s.specialization}`.toLowerCase().includes(term);
    });
  }, [d?.students, group, q]);

  const summaryRows = useMemo(
    () =>
      (summarySort.sortBy
        ? sortRecords(filteredStudents, summarySort.sortBy, summarySort.sortDir, {
            name: (s) => s.name || s.email,
            group: (s) => s.group,
            attendance: (s) => s.attendancePct,
            quizzes: (s) => s.quizCount,
            score: (s) => s.totalScore,
            rank: (s) => s.individualRank,
          })
        : filteredStudents
      ).slice(0, 12),
    [filteredStudents, summarySort.sortBy, summarySort.sortDir],
  );
  const studentRows = useMemo(
    () =>
      studentsSort.sortBy
        ? sortRecords(d?.students ?? [], studentsSort.sortBy, studentsSort.sortDir, {
            name: (s) => s.name,
            email: (s) => s.email,
            group: (s) => s.group,
            specialization: (s) => s.specialization,
            rank: (s) => s.individualRank,
            score: (s) => s.totalScore,
          })
        : (d?.students ?? []),
    [d?.students, studentsSort.sortBy, studentsSort.sortDir],
  );
  const groupRows = useMemo(
    () =>
      groupsSort.sortBy
        ? sortRecords(d?.groups ?? [], groupsSort.sortBy, groupsSort.sortDir, {
            rank: (g) => g.overallRank,
            name: (g) => g.name,
            code: (g) => g.code,
            members: (g) => g.members,
            score: (g) => g.overallScore,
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

  async function download(type: string, format: 'xlsx' | 'csv') {
    const qs = new URLSearchParams({ type, format });
    const blob = await api<Blob>(`/api/reports/export?${qs.toString()}`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${type}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const maxQuizPct = Math.max(1, ...(d?.quizSeries.map((s) => s.avgScorePct) ?? [1]));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Reports" description="View, analyze and export induction data." />

      <Tabs defaultValue="overview" className="flex flex-col">
        <TabsList className="lg:grid lg:grid-cols-5">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="students">Students</TabsTrigger>
          <TabsTrigger value="groups">Groups</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="quizzes">Quizzes</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <KpiCard
              label="Total students"
              value={d?.kpis.registeredStudents ?? '—'}
              hint="Registered"
              icon={Users}
              tone="bg-primary/10 text-primary"
            />
            <KpiCard
              label="Attendance"
              value={d?.kpis.attendancePct != null ? `${d.kpis.attendancePct}%` : '—'}
              hint={d?.attendance.sessionName ?? 'No session today'}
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
                  <p className="text-sm text-muted-foreground">No published quizzes yet.</p>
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
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input placeholder="Search students" value={q} onChange={(e) => setQ(e.target.value)} />
                  <Select value={group} onValueChange={setGroup}>
                    <SelectTrigger className="sm:w-52">
                      <SelectValue placeholder="All groups" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="all">All groups</SelectItem>
                        {groupNames.map((name) => (
                          <SelectItem key={name} value={name}>
                            {name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <TableSortSelect
                    sortBy={summarySort.sortBy}
                    sortDir={summarySort.sortDir}
                    onSort={summarySort.onSort}
                    onSetSort={summarySort.setSort}
                    onClear={() => summarySort.setSort('')}
                    options={SUMMARY_SORT_OPTIONS}
                  />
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
                      <SortableHead label="Score" column="score" sortBy={summarySort.sortBy} sortDir={summarySort.sortDir} onSort={summarySort.onSort} />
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
                        <TableCell>{s.group || '—'}</TableCell>
                        <TableCell>
                          {s.attendanceCount}/{s.sessionCount} ({s.attendancePct}%)
                        </TableCell>
                        <TableCell>{s.quizCount}</TableCell>
                        <TableCell>{s.totalScore}</TableCell>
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
                        <p className="font-semibold">{s.totalScore}</p>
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
                    <Button size="sm" variant="outline" onClick={() => void download(type, 'xlsx')}>
                      Excel
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void download(type, 'csv')}>
                      CSV
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="students">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Student roster</CardTitle>
                <p className="text-xs text-muted-foreground">Contact, college, group, attendance and quiz counts, total score, rank.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <TableSortSelect
                  sortBy={studentsSort.sortBy}
                  sortDir={studentsSort.sortDir}
                  onSort={studentsSort.onSort}
                  onSetSort={studentsSort.setSort}
                  onClear={() => studentsSort.setSort('')}
                  options={STUDENT_EXPORT_SORT_OPTIONS}
                />
                <Button size="sm" variant="outline" onClick={() => void download('students', 'xlsx')}>
                  Excel
                </Button>
                <Button size="sm" variant="outline" onClick={() => void download('students', 'csv')}>
                  CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <ResponsiveRecordList
                table={
                  <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortableHead label="Name" column="name" sortBy={studentsSort.sortBy} sortDir={studentsSort.sortDir} onSort={studentsSort.onSort} />
                    <SortableHead label="Email" column="email" sortBy={studentsSort.sortBy} sortDir={studentsSort.sortDir} onSort={studentsSort.onSort} />
                    <SortableHead label="Group" column="group" sortBy={studentsSort.sortBy} sortDir={studentsSort.sortDir} onSort={studentsSort.onSort} />
                    <SortableHead label="Specialization" column="specialization" sortBy={studentsSort.sortBy} sortDir={studentsSort.sortDir} onSort={studentsSort.onSort} />
                    <SortableHead label="Rank" column="rank" sortBy={studentsSort.sortBy} sortDir={studentsSort.sortDir} onSort={studentsSort.onSort} />
                    <SortableHead label="Score" column="score" sortBy={studentsSort.sortBy} sortDir={studentsSort.sortDir} onSort={studentsSort.onSort} />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(studentRows).map((s) => (
                    <TableRow key={s.email}>
                      <TableCell>{s.name || '—'}</TableCell>
                      <TableCell>{s.email}</TableCell>
                      <TableCell>{s.group || '—'}</TableCell>
                      <TableCell>{s.specialization || '—'}</TableCell>
                      <TableCell>{s.individualRank || '—'}</TableCell>
                      <TableCell>{s.totalScore}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
                  </div>
                }
                cards={studentRows.map((s) => (
                  <RecordCard key={s.email}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">{s.name || '—'}</p>
                        <p className="text-xs text-muted-foreground">{s.email}</p>
                      </div>
                      <p className="font-semibold">{s.totalScore}</p>
                    </div>
                    <p className="text-xs text-muted-foreground">{s.group || 'No group'}</p>
                  </RecordCard>
                ))}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="groups">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Group roster</CardTitle>
                <p className="text-xs text-muted-foreground">Code, members, capacity, overall group score and rank.</p>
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
                <Button size="sm" variant="outline" onClick={() => void download('groups', 'xlsx')}>
                  Excel
                </Button>
                <Button size="sm" variant="outline" onClick={() => void download('groups', 'csv')}>
                  CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <ResponsiveRecordList
                table={
                  <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortableHead label="Rank" column="rank" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                    <SortableHead label="Group" column="name" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                    <SortableHead label="Code" column="code" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                    <SortableHead label="Members" column="members" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                    <SortableHead label="Score" column="score" sortBy={groupsSort.sortBy} sortDir={groupsSort.sortDir} onSort={groupsSort.onSort} />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groupRows.map((g) => (
                    <TableRow key={g.code}>
                      <TableCell>{g.overallRank || '—'}</TableCell>
                      <TableCell>{g.name}</TableCell>
                      <TableCell>{g.code}</TableCell>
                      <TableCell>
                        {g.members}/{g.capacity}
                      </TableCell>
                      <TableCell>{g.overallScore}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
                  </div>
                }
                cards={groupRows.map((g) => (
                  <RecordCard key={g.code}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">{g.name}</p>
                        <p className="text-xs text-muted-foreground">{g.code}</p>
                      </div>
                      <p className="font-semibold">{g.overallScore}</p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {g.members}/{g.capacity} members
                    </p>
                  </RecordCard>
                ))}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="attendance">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Attendance matrix</CardTitle>
                <p className="text-xs text-muted-foreground">All sessions (Present/Absent), not only today.</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void download('attendance', 'xlsx')}>
                  Excel
                </Button>
                <Button size="sm" variant="outline" onClick={() => void download('attendance', 'csv')}>
                  CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Donut present={d?.attendance.present ?? 0} absent={d?.attendance.absent ?? 0} />
              <p className="text-sm text-muted-foreground">
                {d?.attendance.todaySessions?.length
                  ? `Today: ${d.attendance.todaySessions.map((s) => `${s.name} (${s.present})`).join(', ')}. Full session matrix is in the Excel/CSV export.`
                  : 'No attendance session today. Historical matrix is in the Excel/CSV export.'}
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="quizzes">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>All quiz attempts</CardTitle>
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
                <Button size="sm" variant="outline" onClick={() => void download('quizzes', 'xlsx')}>
                  Excel
                </Button>
                <Button size="sm" variant="outline" onClick={() => void download('quizzes', 'csv')}>
                  CSV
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
                      <TableCell>{s.name}</TableCell>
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
