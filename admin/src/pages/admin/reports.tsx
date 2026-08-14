import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Layers, Trophy, UserCheck, Users } from 'lucide-react';
import { KpiCard } from '@/components/kpi-card';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';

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
  attendance: { sessionName: string | null; present: number; absent: number; registered: number };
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
  ['students', 'Student report'],
  ['groups', 'Group report'],
  ['attendance', 'Attendance report'],
  ['quizzes', 'Quiz report'],
] as const;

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
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('all');
  const overview = useQuery({
    queryKey: ['reports-overview'],
    queryFn: () => api<Overview>('/api/reports/overview'),
  });
  const d = overview.data;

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
        <TabsList className="flex w-full lg:grid lg:grid-cols-5">
          <TabsTrigger value="overview" className="lg:w-full">
            Overview
          </TabsTrigger>
          <TabsTrigger value="students" className="lg:w-full">
            Students
          </TabsTrigger>
          <TabsTrigger value="groups" className="lg:w-full">
            Groups
          </TabsTrigger>
          <TabsTrigger value="attendance" className="lg:w-full">
            Attendance
          </TabsTrigger>
          <TabsTrigger value="quizzes" className="lg:w-full">
            Quizzes
          </TabsTrigger>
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
                        <span className="truncate text-[10px] text-muted-foreground">{s.date.slice(5)}</span>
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
                </div>
                <ResponsiveRecordList
                  table={
                    <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Group</TableHead>
                      <TableHead>Attendance</TableHead>
                      <TableHead>Quizzes</TableHead>
                      <TableHead>Score</TableHead>
                      <TableHead>Rank</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredStudents.slice(0, 12).map((s) => (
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
                  cards={filteredStudents.slice(0, 12).map((s) => (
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
              {exportTypes.map(([type, label]) => (
                <div key={type} className="flex items-center justify-between rounded-lg border px-3 py-2">
                  <span className="text-sm">{label}</span>
                  <div className="flex gap-2">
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
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>Students</CardTitle>
              <div className="flex gap-2">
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
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Group</TableHead>
                    <TableHead>Specialization</TableHead>
                    <TableHead>Rank</TableHead>
                    <TableHead>Score</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(d?.students ?? []).map((s) => (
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
                cards={(d?.students ?? []).map((s) => (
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
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>Groups</CardTitle>
              <div className="flex gap-2">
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
                    <TableHead>Rank</TableHead>
                    <TableHead>Group</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Members</TableHead>
                    <TableHead>Score</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(d?.groups ?? []).map((g) => (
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
                cards={(d?.groups ?? []).map((g) => (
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
              <CardTitle>Attendance</CardTitle>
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
                {d?.attendance.sessionName
                  ? `Today: ${d.attendance.sessionName}. Full day-by-day matrix is in the Excel/CSV export.`
                  : 'No attendance session today. Historical matrix is in the Excel/CSV export.'}
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="quizzes">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>Quizzes</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void download('quizzes', 'xlsx')}>
                  Excel
                </Button>
                <Button size="sm" variant="outline" onClick={() => void download('quizzes', 'csv')}>
                  CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Quiz</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Attempts</TableHead>
                    <TableHead>Avg score</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(d?.quizSeries ?? []).map((s) => (
                    <TableRow key={s.id}>
                      <TableCell>{s.name}</TableCell>
                      <TableCell>{s.date}</TableCell>
                      <TableCell>{s.attempts}</TableCell>
                      <TableCell>{s.avgScorePct}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
