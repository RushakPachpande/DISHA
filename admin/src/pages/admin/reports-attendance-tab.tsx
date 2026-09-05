import { useEffect, useMemo, useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Clock,
  Download,
  FilterX,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { AdminPagination } from '@/components/admin-pagination';
import { AttendanceDayHistoryDialog } from '@/components/attendance-day-history-dialog';
import { KpiCard, type KpiTrend } from '@/components/kpi-card';
import { SortableHead } from '@/components/sortable-head';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useTableSort } from '@/hooks/use-table-sort';
import { api } from '@/lib/api';
import { shiftYmd, todayYmd } from '@/lib/format-datetime';
import { sortRecords } from '@/lib/sort-records';
import { cn } from '@/lib/utils';
import type { TimelineValue } from '@/components/filter-timeline';

type MetricTrend = {
  value: number | null;
  delta: number | null;
  direction: 'up' | 'down' | 'flat' | null;
};

type DayMark = 'P' | 'A' | 'NR' | null;

export type AttendanceReportStudent = {
  studentId: string;
  name: string;
  email: string;
  groupId: string | null;
  groupName: string | null;
  registeredAt: string;
  statusToday: 'present' | 'absent' | null;
  unmarkedOnTo: boolean;
  daysPresent: number;
  daysAbsent: number;
  attendancePct: number | null;
  last4: DayMark[];
};

type AttendanceReportPayload = {
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  dayNumber: number | null;
  hasSessionsOnTo: boolean;
  kpis: {
    totalStudents: number;
    newRegistrations: number;
    present: MetricTrend;
    absent: MetricTrend;
    attendancePct: MetricTrend;
    yetToMark: number | null;
  };
  groups: {
    rank: number;
    groupId: string;
    groupName: string;
    totalStudents: number;
    present: number | null;
    absent: number | null;
    attendancePct: number | null;
  }[];
  absentToday: { studentId: string; name: string; groupName: string | null }[];
  below75: {
    studentId: string;
    name: string;
    groupName: string | null;
    attendancePct?: number | null;
  }[];
  students: AttendanceReportStudent[];
  last4Days: { ymd: string; label: string }[];
};

type AttendanceSort =
  'name' | 'group' | 'registered' | 'status' | 'attendance' | 'present' | 'absent';

function attendancePath(from: string, to: string, groupId: string) {
  const params = new URLSearchParams({ from, to });
  if (groupId) params.set('groupId', groupId);
  return `/api/reports/attendance?${params}`;
}

function displayValue(value: number | null, suffix = '') {
  return value == null ? '—' : `${value}${suffix}`;
}

function toTrend(metric: MetricTrend, suffix?: string): KpiTrend | null {
  if (metric.delta == null || metric.direction == null || metric.direction === 'flat') return null;
  return { delta: metric.delta, direction: metric.direction, suffix };
}

function attendanceTone(pct: number | null) {
  if (pct == null) return 'text-muted-foreground';
  if (pct >= 90) return 'text-brand-green';
  if (pct >= 75) return 'text-warning-muted-foreground';
  return 'text-destructive';
}

function markClass(mark: DayMark) {
  if (mark === 'P') return 'bg-brand-green text-brand-green-foreground';
  if (mark === 'A') return 'bg-destructive text-destructive-foreground';
  if (mark === 'NR')
    return 'border border-dashed border-muted-foreground/50 bg-transparent text-muted-foreground';
  return 'bg-muted text-muted-foreground';
}

function markLabel(mark: DayMark) {
  if (mark === 'NR') return 'n/a';
  return mark ?? '—';
}

function markTitle(mark: DayMark, name: string, label: string) {
  const when = `${name} · ${label}`;
  if (mark === 'NR') return `Not registered yet · ${when}`;
  if (mark === 'A') return `Absent · ${when}`;
  if (mark === 'P') return `Present · ${when}`;
  return `No session · ${when}`;
}

function last4DayName(ymd: string, today = todayYmd()) {
  if (ymd === today) return 'Today';
  if (ymd === shiftYmd(today, -1)) return 'Yesterday';
  if (ymd === shiftYmd(today, -2)) return '2 days ago';
  return '3 days ago';
}

function filterRows(
  rows: AttendanceReportStudent[],
  search: string,
  attendanceStatus: string,
  hasSessionsOnTo: boolean,
) {
  const term = search.trim().toLowerCase();
  const attendance = hasSessionsOnTo ? attendanceStatus : 'all';
  return rows.filter((row) => {
    if (attendance === 'present' && row.statusToday !== 'present') return false;
    if (attendance === 'absent' && row.statusToday !== 'absent') return false;
    if (!term) return true;
    return `${row.name} ${row.email} ${row.groupName ?? ''}`.toLowerCase().includes(term);
  });
}

export function ReportsAttendanceTab({
  timeline,
  groupId,
  onGroupId,
  groups,
  onExportTable,
  onExportExtra,
  exporting,
}: {
  timeline: TimelineValue;
  groupId: string;
  onGroupId: (value: string) => void;
  groups: { id: string; name: string }[];
  onExportTable: (extra: Record<string, string | undefined>) => void;
  onExportExtra?: (extra: Record<string, string | undefined>) => void;
  exporting: boolean;
}) {
  const [attendanceStatus, setAttendanceStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [historyStudent, setHistoryStudent] = useState<{ id: string; name: string } | null>(null);
  const sort = useTableSort<AttendanceSort>();

  const q = useQuery({
    queryKey: ['reports-attendance', timeline.from, timeline.to, groupId],
    queryFn: () =>
      api<AttendanceReportPayload>(attendancePath(timeline.from, timeline.to, groupId)),
  });
  const d = q.data;
  const filtered = useMemo(
    () => filterRows(d?.students ?? [], search, attendanceStatus, Boolean(d?.hasSessionsOnTo)),
    [d?.students, d?.hasSessionsOnTo, search, attendanceStatus],
  );
  const sorted = useMemo(
    () =>
      sort.sortBy
        ? sortRecords(filtered, sort.sortBy, sort.sortDir, {
            name: (s) => s.name,
            group: (s) => s.groupName,
            registered: (s) => s.registeredAt,
            status: (s) => s.statusToday,
            attendance: (s) => s.attendancePct,
            present: (s) => s.daysPresent,
            absent: (s) => s.daysAbsent,
          })
        : filtered,
    [filtered, sort.sortBy, sort.sortDir],
  );

  useEffect(() => {
    setPage(1);
  }, [timeline.from, timeline.to, groupId, search, attendanceStatus, pageSize]);

  const extra = {
    groupId: groupId || undefined,
    attendanceStatus: attendanceStatus === 'all' ? undefined : attendanceStatus,
    q: search.trim() || undefined,
  };

  useEffect(() => {
    onExportExtra?.({
      groupId: groupId || undefined,
      attendanceStatus: attendanceStatus === 'all' ? undefined : attendanceStatus,
      q: search.trim() || undefined,
    });
  }, [groupId, attendanceStatus, search, onExportExtra]);

  const filtersActive = Boolean(search.trim() || groupId || attendanceStatus !== 'all');

  function clearFilters() {
    setSearch('');
    onGroupId('');
    setAttendanceStatus('all');
  }

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pages);
  const pageRows = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);
  const kpis = d?.kpis;
  const asOf = d?.displayTo ?? 'To';
  const dayHint = d?.dayNumber ? `Day ${d.dayNumber}` : asOf;

  if (q.isPending && !d) {
    return (
      <PageShell>
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <KpiCard
          label="Total Students"
          value={kpis?.totalStudents ?? '—'}
          hint={`Registered as of ${asOf}`}
          icon={Users}
          tone="bg-info/15 text-info"
        />
        <KpiCard
          label="New Registration"
          value={kpis?.newRegistrations ?? '—'}
          hint={asOf}
          icon={UserPlus}
          tone="bg-primary/10 text-primary"
        />
        <KpiCard
          label="Present Today"
          value={displayValue(kpis?.present.value ?? null)}
          hint={dayHint}
          icon={UserCheck}
          tone="bg-brand-green/15 text-brand-green"
          trend={kpis ? toTrend(kpis.present) : null}
        />
        <KpiCard
          label="Absent Today"
          value={displayValue(kpis?.absent.value ?? null)}
          hint={dayHint}
          icon={UserMinus}
          tone="bg-destructive/10 text-destructive"
          trend={kpis ? toTrend(kpis.absent) : null}
          invertTrend
        />
        <KpiCard
          label="Attendance %"
          value={displayValue(kpis?.attendancePct.value ?? null, '%')}
          hint={dayHint}
          icon={BarChart3}
          tone="bg-warning-muted text-warning-muted-foreground"
          trend={kpis ? toTrend(kpis.attendancePct, '%') : null}
        />
        <KpiCard
          label="Yet to Mark Attendance"
          value={displayValue(kpis?.yetToMark ?? null)}
          hint="No record on To"
          icon={Clock}
          tone="bg-primary/10 text-primary"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch">
        <Card className="flex min-h-0 flex-col">
          <CardHeader className="shrink-0">
            <CardTitle>Group Attendance Summary</CardTitle>
          </CardHeader>
          <CardContent className="h-80 min-h-0">
            <GroupAttendanceSummary groups={d?.groups ?? []} />
          </CardContent>
        </Card>

        <Card className="flex min-h-0 flex-col">
          <CardHeader className="shrink-0">
            <CardTitle>Attendance Exceptions</CardTitle>
          </CardHeader>
          <CardContent className="grid h-80 min-h-0 gap-4 sm:grid-cols-2">
            <ExceptionList
              title="Absent Today"
              count={d?.absentToday.length ?? 0}
              tone="absent"
              rows={(d?.absentToday ?? []).map((row) => ({
                id: row.studentId,
                label: row.name,
                detail: row.groupName ?? 'Unassigned',
              }))}
            />
            <ExceptionList
              title="Attendance Below 75%"
              count={d?.below75.length ?? 0}
              tone="low"
              rows={(d?.below75 ?? []).map((row) => ({
                id: row.studentId,
                label: row.name,
                detail: row.groupName ?? 'Unassigned',
                value: row.attendancePct == null ? undefined : `${row.attendancePct}%`,
              }))}
            />
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="w-full pl-9"
            placeholder="Search student..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select
          value={groupId || 'all'}
          onValueChange={(value) => onGroupId(value === 'all' ? '' : value)}
        >
          <SelectTrigger className="w-full shrink-0 sm:w-44">
            <SelectValue placeholder="All Groups" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">All Groups</SelectItem>
              {groups.map((group) => (
                <SelectItem key={group.id} value={group.id}>
                  {group.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select
          value={attendanceStatus}
          onValueChange={setAttendanceStatus}
          disabled={!d?.hasSessionsOnTo}
        >
          <SelectTrigger className="w-full shrink-0 sm:w-44">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="present">Present</SelectItem>
              <SelectItem value="absent">Absent</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0"
          disabled={!filtersActive}
          aria-label="Clear filters"
          title="Clear filters"
          onClick={clearFilters}
        >
          <FilterX className="size-4" />
        </Button>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Student Attendance ({sorted.length})</CardTitle>
            <p className="text-xs text-muted-foreground">
              Status for {asOf}
              {d?.dayNumber ? ` (Day ${d.dayNumber})` : ''}. Overall % is days present out of all
              induction session days through today.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={exporting}
            onClick={() => onExportTable(extra)}
          >
            <Download />
            Export Table
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="overflow-hidden rounded-lg border">
            <Table stickyFirst minWidth="min-w-[48rem]">
              <TableHeader>
                <TableRow>
                  <TableHead align="end">Sr. No.</TableHead>
                  <SortableHead
                    label="Student Name"
                    column="name"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="start"
                  />
                  <SortableHead
                    label="Group"
                    column="group"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="start"
                  />
                  <SortableHead
                    label="Registration Date"
                    column="registered"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="start"
                  />
                  <SortableHead
                    label="Attendance Status (Today)"
                    column="status"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                  />
                  <SortableHead
                    label="Attendance % (Overall)"
                    column="attendance"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="end"
                  />
                  <SortableHead
                    label="Days Present"
                    column="present"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="end"
                  />
                  <SortableHead
                    label="Days Absent"
                    column="absent"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="end"
                  />
                  <TableHead>Last 4 Days</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((s, index) => (
                  <TableRow
                    key={s.studentId}
                    className="cursor-pointer"
                    onClick={() => setHistoryStudent({ id: s.studentId, name: s.name })}
                  >
                    <TableCell align="end" className="tabular-nums">
                      {(safePage - 1) * pageSize + index + 1}
                    </TableCell>
                    <TableCell align="start" wrap>
                      <div className="flex flex-col">
                        <span className="font-medium">{s.name}</span>
                        <span className="text-xs text-muted-foreground break-all">{s.email}</span>
                      </div>
                    </TableCell>
                    <TableCell align="start" wrap className="text-primary">
                      {s.groupName ?? 'Unassigned'}
                    </TableCell>
                    <TableCell align="start">{s.registeredAt}</TableCell>
                    <TableCell>
                      {s.statusToday == null ? (
                        '—'
                      ) : (
                        <Badge
                          variant={s.statusToday === 'present' ? 'success' : 'outline'}
                          className={
                            s.statusToday === 'absent'
                              ? 'border-destructive/40 bg-destructive text-destructive-foreground capitalize'
                              : undefined
                          }
                        >
                          {s.statusToday === 'present' ? 'Present' : 'Absent'}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell
                      align="end"
                      className={cn('font-medium tabular-nums', attendanceTone(s.attendancePct))}
                    >
                      {s.attendancePct == null ? '—' : `${s.attendancePct}%`}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {s.attendancePct == null ? '—' : s.daysPresent}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {s.attendancePct == null ? '—' : s.daysAbsent}
                    </TableCell>
                    <TableCell>
                      <Last4Marks marks={s.last4} days={d?.last4Days ?? []} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <AdminPagination
            page={safePage}
            pageSize={pageSize}
            total={sorted.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </CardContent>
      </Card>
      <AttendanceDayHistoryDialog
        studentId={historyStudent?.id ?? null}
        fallbackName={historyStudent?.name}
        onClose={() => setHistoryStudent(null)}
      />
    </PageShell>
  );
}

function GroupAttendanceSummary({ groups }: { groups: AttendanceReportPayload['groups'] }) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-info/20 bg-info/5">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-inherit px-3 py-2">
        <p className="truncate text-sm font-medium">Groups</p>
        <Badge
          variant="outline"
          className="shrink-0 border-info/30 bg-info/10 text-info tabular-nums normal-case"
        >
          {groups.length}
        </Badge>
      </div>
      {groups.length === 0 ? (
        <p className="flex flex-1 items-center justify-center px-3 text-sm text-muted-foreground">
          None
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto scrollbar-none">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="sticky top-0 z-10 h-9 bg-info/10 px-2">#</TableHead>
                <TableHead align="start" className="sticky top-0 z-10 h-9 bg-info/10 px-2">
                  Group
                </TableHead>
                <TableHead align="end" className="sticky top-0 z-10 h-9 bg-info/10 px-2">
                  Present
                </TableHead>
                <TableHead align="end" className="sticky top-0 z-10 h-9 bg-info/10 px-2">
                  Absent
                </TableHead>
                <TableHead align="end" className="sticky top-0 z-10 h-9 bg-info/10 px-2">
                  %
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((g) => (
                <TableRow key={g.groupId} className="hover:bg-background/50">
                  <TableCell className="px-2 py-2">
                    <span className="inline-flex size-5 items-center justify-center rounded-md bg-background/80 text-[10px] font-medium text-muted-foreground tabular-nums">
                      {g.rank}
                    </span>
                  </TableCell>
                  <TableCell align="start" wrap className="px-2 py-2">
                    <span className="block text-sm font-medium leading-tight">{g.groupName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {g.totalStudents} {g.totalStudents === 1 ? 'student' : 'students'}
                    </span>
                  </TableCell>
                  <TableCell
                    align="end"
                    className="px-2 py-2 text-sm font-medium tabular-nums text-brand-green"
                  >
                    {g.present ?? '—'}
                  </TableCell>
                  <TableCell
                    align="end"
                    className="px-2 py-2 text-sm font-medium tabular-nums text-destructive"
                  >
                    {g.absent ?? '—'}
                  </TableCell>
                  <TableCell
                    align="end"
                    className={cn(
                      'px-2 py-2 text-xs font-semibold tabular-nums',
                      attendanceTone(g.attendancePct),
                    )}
                  >
                    {g.attendancePct == null ? '—' : `${g.attendancePct}%`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function ExceptionList({
  title,
  count,
  tone,
  rows,
}: {
  title: string;
  count: number;
  tone: 'absent' | 'low';
  rows: { id: string; label: string; detail: string; value?: string }[];
}) {
  return (
    <div
      className={cn(
        'flex min-h-0 flex-col overflow-hidden rounded-lg border',
        tone === 'absent'
          ? 'border-destructive/20 bg-destructive/5'
          : 'border-warning/25 bg-warning-muted/40',
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-inherit px-3 py-2">
        <p className="truncate text-sm font-medium">{title}</p>
        <Badge
          variant={tone === 'absent' ? 'outline' : 'warning'}
          className={cn(
            'shrink-0 tabular-nums normal-case',
            tone === 'absent' && 'border-destructive/30 bg-destructive/10 text-destructive',
          )}
        >
          {count}
        </Badge>
      </div>
      {rows.length === 0 ? (
        <p className="flex flex-1 items-center justify-center px-3 text-sm text-muted-foreground">
          None
        </p>
      ) : (
        <ol className="min-h-0 flex-1 overflow-y-auto scrollbar-none">
          {rows.map((row, index) => (
            <li
              key={row.id}
              className="flex items-start gap-2 border-b border-border/50 px-3 py-2 last:border-b-0"
            >
              <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-background/80 text-[10px] font-medium text-muted-foreground tabular-nums">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium leading-tight">
                  {row.label}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{row.detail}</span>
              </span>
              {row.value ? (
                <span className="shrink-0 text-xs font-semibold tabular-nums text-warning-muted-foreground">
                  {row.value}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Last4Marks({ marks, days }: { marks: DayMark[]; days: { ymd: string; label: string }[] }) {
  return (
    <div className="flex gap-1">
      {marks.map((mark, index) => {
        const day = days[index];
        const name = day ? last4DayName(day.ymd) : '';
        return (
          <span
            key={day?.ymd ?? index}
            title={day ? markTitle(mark, name, day.label) : ''}
            className={cn(
              'inline-flex size-6 items-center justify-center rounded-full font-semibold',
              mark === 'NR' ? 'text-[8px]' : 'text-[10px]',
              markClass(mark),
            )}
          >
            {markLabel(mark)}
          </span>
        );
      })}
    </div>
  );
}
