import { useEffect, useMemo, useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { useQuery } from '@tanstack/react-query';
import { Download, FilterX, Search } from 'lucide-react';
import { AdminPagination } from '@/components/admin-pagination';
import { type TimelineValue } from '@/lib/filter-timeline-types';
import { GroupMatrixCalcInfo, StatusBadge } from '@/components/group-matrix-calc-info';
import { formatMetric } from '@/lib/group-matrix-utils';
import type { MetricCell, ScoreStatus } from '@/components/group-matrix-calc-info';
import { SortableHead } from '@/components/sortable-head';
import { StudentPerformanceHistoryDialog } from '@/components/student-performance-history-dialog';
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
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table';
import { useTableSort } from '@/hooks/use-table-sort';
import { api } from '@/lib/api';
import { sortRecords } from '@/lib/sort-records';

export type StudentReportRow = {
  studentId: string;
  studentName: string;
  email: string;
  groupId: string | null;
  groupName: string | null;
  mentorId: string | null;
  mentorName: string | null;
  registeredAt: string;
  attendance: MetricCell;
  reflection: MetricCell;
  quiz: MetricCell;
  quizMarks: number | null;
  quizMax: number | null;
  activity: MetricCell;
  activityMarks: number | null;
  activityMax: number | null;
  total: MetricCell;
  status: ScoreStatus;
};

export type StudentReportPayload = {
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  kpis: {
    totalStudents: number;
    daysInRange: number;
    goodCount: number;
    cautionCount: number;
    laggingCount: number;
    pendingCount: number;
  };
  students: StudentReportRow[];
  mentors: { id: string; name: string }[];
};

type StudentSort =
  | 'name'
  | 'group'
  | 'mentor'
  | 'registered'
  | 'attendance'
  | 'reflection'
  | 'quiz'
  | 'activity'
  | 'total'
  | 'status';

function studentPath(from: string, to: string, groupId: string, mentorId: string) {
  const params = new URLSearchParams({ from, to });
  if (groupId) params.set('groupId', groupId);
  if (mentorId) params.set('mentorId', mentorId);
  return `/api/reports/student?${params}`;
}

function marksLabel(marks: number | null, max: number | null, cell: MetricCell) {
  if (cell.kind !== 'value') return formatMetric(cell);
  if (marks != null && max != null) return `${marks} / ${max}`;
  return formatMetric(cell);
}

function metricSortValue(cell: MetricCell) {
  if (cell.kind === 'value') return cell.value ?? -1;
  if (cell.kind === 'pending') return -2;
  return -3;
}

function filterRows(rows: StudentReportRow[], search: string) {
  const term = search.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter((row) =>
    `${row.studentName} ${row.email} ${row.groupName ?? ''} ${row.mentorName ?? ''}`
      .toLowerCase()
      .includes(term),
  );
}

export function ReportsStudentTab({
  timeline,
  groupId,
  onGroupId,
  groups,
  onExportTable,
  onExportExtra,
  exporting,
}: {
  timeline: TimelineValue;
  onTimeline: (value: TimelineValue) => void;
  groupId: string;
  onGroupId: (value: string) => void;
  groups: { id: string; name: string }[];
  onExportTable: (extra: Record<string, string | undefined>) => void;
  onExportExtra?: (extra: Record<string, string | undefined>) => void;
  exporting: boolean;
}) {
  const [mentorId, setMentorId] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [historyStudent, setHistoryStudent] = useState<{ id: string; name: string } | null>(null);
  const sort = useTableSort<StudentSort>();

  const q = useQuery({
    queryKey: ['reports-student', timeline.from, timeline.to, groupId, mentorId],
    queryFn: () =>
      api<StudentReportPayload>(studentPath(timeline.from, timeline.to, groupId, mentorId)),
  });
  const d = q.data;
  const filtered = useMemo(() => filterRows(d?.students ?? [], search), [d?.students, search]);
  const sorted = useMemo(
    () =>
      sort.sortBy
        ? sortRecords(filtered, sort.sortBy, sort.sortDir, {
            name: (s) => s.studentName,
            group: (s) => s.groupName,
            mentor: (s) => s.mentorName,
            registered: (s) => s.registeredAt,
            attendance: (s) => metricSortValue(s.attendance),
            reflection: (s) => metricSortValue(s.reflection),
            quiz: (s) => metricSortValue(s.quiz),
            activity: (s) => metricSortValue(s.activity),
            total: (s) => metricSortValue(s.total),
            status: (s) => s.status,
          })
        : filtered,
    [filtered, sort.sortBy, sort.sortDir],
  );

  useEffect(() => {
    setPage(1);
  }, [timeline.from, timeline.to, groupId, mentorId, search, pageSize]);

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pages);
  const pageRows = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);
  const extra = {
    groupId: groupId || undefined,
    mentorId: mentorId || undefined,
    q: search.trim() || undefined,
  };

  useEffect(() => {
    onExportExtra?.({
      groupId: groupId || undefined,
      mentorId: mentorId || undefined,
      q: search.trim() || undefined,
    });
  }, [groupId, mentorId, search, onExportExtra]);

  function clearFilters() {
    onGroupId('');
    setMentorId('');
    setSearch('');
  }

  const filtersActive = Boolean(search.trim() || groupId || mentorId);

  if (q.isPending && !d) {
    return (
      <PageShell>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </PageShell>
    );
  }

  return (
    <PageShell>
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
          value={mentorId || 'all'}
          onValueChange={(value) => setMentorId(value === 'all' ? '' : value)}
        >
          <SelectTrigger className="w-full shrink-0 sm:w-44">
            <SelectValue placeholder="All Mentors" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">All Mentors</SelectItem>
              {(d?.mentors ?? []).map((mentor) => (
                <SelectItem key={mentor.id} value={mentor.id}>
                  {mentor.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <GroupMatrixCalcInfo />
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
          <CardTitle>Student Summary ({sorted.length} Students)</CardTitle>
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
            <Table stickyFirst minWidth="min-w-[52rem]">
              <TableHeader>
                <TableRow>
                  <SortableHead
                    label="Student"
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
                    label="Mentor"
                    column="mentor"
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
                    label="Attendance %"
                    column="attendance"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="end"
                  />
                  <SortableHead
                    label="Reflection %"
                    column="reflection"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="end"
                  />
                  <SortableHead
                    label="Quiz"
                    column="quiz"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="end"
                  />
                  <SortableHead
                    label="Activity"
                    column="activity"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="end"
                  />
                  <SortableHead
                    label="Total %"
                    column="total"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                    align="end"
                  />
                  <SortableHead
                    label="Status"
                    column="status"
                    sortBy={sort.sortBy}
                    sortDir={sort.sortDir}
                    onSort={sort.onSort}
                  />
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((row) => (
                  <TableRow
                    key={row.studentId}
                    className="cursor-pointer"
                    onClick={() => setHistoryStudent({ id: row.studentId, name: row.studentName })}
                  >
                    <TableCell align="start" wrap className="font-medium">
                      {row.studentName}
                    </TableCell>
                    <TableCell align="start" wrap className="text-primary">
                      {row.groupName ?? '—'}
                    </TableCell>
                    <TableCell align="start" wrap>
                      {row.mentorName ?? '—'}
                    </TableCell>
                    <TableCell align="start">{row.registeredAt}</TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {formatMetric(row.attendance)}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {formatMetric(row.reflection)}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {marksLabel(row.quizMarks, row.quizMax, row.quiz)}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {marksLabel(row.activityMarks, row.activityMax, row.activity)}
                    </TableCell>
                    <TableCell align="end" className="font-medium tabular-nums">
                      {formatMetric(row.total)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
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

      <StudentPerformanceHistoryDialog
        studentId={historyStudent?.id ?? null}
        fallbackName={historyStudent?.name}
        onClose={() => setHistoryStudent(null)}
      />
    </PageShell>
  );
}
