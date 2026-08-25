import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FilterX, Search } from 'lucide-react';
import { AdminPagination } from '@/components/admin-pagination';
import { type TimelineValue } from '@/components/filter-timeline';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { SortableHead } from '@/components/sortable-head';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useTableSort } from '@/hooks/use-table-sort';
import { api } from '@/lib/api';
import { sortRecords } from '@/lib/sort-records';
import { cn } from '@/lib/utils';

export type StudentReportRow = {
  studentId: string;
  name: string;
  email: string;
  groupId: string | null;
  groupName: string | null;
  mentorId: string | null;
  mentorName: string | null;
  registeredAt: string;
  attendancePresent: number;
  attendanceSessions: number;
  attendancePct: number | null;
  periodQuizScore: number | null;
  overallScore: number;
  overallTotal: number;
  percentage: number | null;
  rank: number | null;
  presentInRange: boolean;
  isNewInRange: boolean;
};

export type StudentReportPayload = {
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  hasSessions: boolean;
  kpis: {
    totalStudents: number;
    newRegistrations: number;
    present: number | null;
    absent: number | null;
    attendancePct: number | null;
    quizParticipation: { value: number | null; completed: number | null; total: number };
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
  | 'quiz'
  | 'score'
  | 'total'
  | 'percentage'
  | 'rank';

function studentPath(from: string, to: string, groupId: string, mentorId: string) {
  const params = new URLSearchParams({ from, to });
  if (groupId) params.set('groupId', groupId);
  if (mentorId) params.set('mentorId', mentorId);
  return `/api/reports/student?${params}`;
}

function attendanceTone(pct: number | null) {
  if (pct == null) return 'text-muted-foreground';
  if (pct >= 90) return 'text-brand-green';
  if (pct >= 70) return 'text-warning-muted-foreground';
  return 'text-destructive';
}

function filterRows(
  rows: StudentReportRow[],
  search: string,
  registrationStatus: string,
  attendanceStatus: string,
  hasSessions: boolean,
) {
  const term = search.trim().toLowerCase();
  const attendance = hasSessions ? attendanceStatus : 'all';
  return rows.filter((row) => {
    if (registrationStatus === 'new' && !row.isNewInRange) return false;
    if (registrationStatus === 'existing' && row.isNewInRange) return false;
    if (attendance === 'present' && !row.presentInRange) return false;
    if (attendance === 'absent' && row.presentInRange) return false;
    if (!term) return true;
    return `${row.name} ${row.email} ${row.groupName ?? ''} ${row.mentorName ?? ''}`.toLowerCase().includes(term);
  });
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
  const [registrationStatus, setRegistrationStatus] = useState('all');
  const [attendanceStatus, setAttendanceStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const sort = useTableSort<StudentSort>();

  const q = useQuery({
    queryKey: ['reports-student', timeline.from, timeline.to, groupId, mentorId],
    queryFn: () => api<StudentReportPayload>(studentPath(timeline.from, timeline.to, groupId, mentorId)),
  });
  const d = q.data;
  const filtered = useMemo(
    () =>
      filterRows(d?.students ?? [], search, registrationStatus, attendanceStatus, Boolean(d?.hasSessions)),
    [d?.students, d?.hasSessions, search, registrationStatus, attendanceStatus],
  );
  const sorted = useMemo(
    () =>
      sort.sortBy
        ? sortRecords(filtered, sort.sortBy, sort.sortDir, {
            name: (s) => s.name,
            group: (s) => s.groupName,
            mentor: (s) => s.mentorName,
            registered: (s) => s.registeredAt,
            attendance: (s) => s.attendancePct,
            quiz: (s) => s.periodQuizScore,
            score: (s) => s.overallScore,
            total: (s) => s.overallTotal,
            percentage: (s) => s.percentage,
            rank: (s) => s.rank,
          })
        : filtered,
    [filtered, sort.sortBy, sort.sortDir],
  );

  useEffect(() => {
    setPage(1);
  }, [timeline.from, timeline.to, groupId, mentorId, search, registrationStatus, attendanceStatus, pageSize]);

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pages);
  const pageRows = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);
  const extra = {
    groupId: groupId || undefined,
    mentorId: mentorId || undefined,
    registrationStatus: registrationStatus === 'all' ? undefined : registrationStatus,
    attendanceStatus: attendanceStatus === 'all' ? undefined : attendanceStatus,
    q: search.trim() || undefined,
  };

  useEffect(() => {
    onExportExtra?.({
      groupId: groupId || undefined,
      mentorId: mentorId || undefined,
      registrationStatus: registrationStatus === 'all' ? undefined : registrationStatus,
      attendanceStatus: attendanceStatus === 'all' ? undefined : attendanceStatus,
      q: search.trim() || undefined,
    });
  }, [groupId, mentorId, registrationStatus, attendanceStatus, search, onExportExtra]);

  function clearFilters() {
    onGroupId('');
    setMentorId('');
    setRegistrationStatus('all');
    setAttendanceStatus('all');
    setSearch('');
  }

  const filtersActive = Boolean(
    search.trim() || groupId || mentorId || registrationStatus !== 'all' || attendanceStatus !== 'all',
  );

  if (q.isPending && !d) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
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
        <Select value={groupId || 'all'} onValueChange={(value) => onGroupId(value === 'all' ? '' : value)}>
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
        <Select value={mentorId || 'all'} onValueChange={(value) => setMentorId(value === 'all' ? '' : value)}>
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
        <Select value={registrationStatus} onValueChange={setRegistrationStatus}>
          <SelectTrigger className="w-full shrink-0 sm:w-44">
            <SelectValue placeholder="Registration" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">All registrations</SelectItem>
              <SelectItem value="new">New in range</SelectItem>
              <SelectItem value="existing">Existing</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select
          value={attendanceStatus}
          onValueChange={setAttendanceStatus}
          disabled={!d?.hasSessions}
        >
          <SelectTrigger className="w-full shrink-0 sm:w-44">
            <SelectValue placeholder="Attendance" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">All attendance</SelectItem>
              <SelectItem value="present">Present in range</SelectItem>
              <SelectItem value="absent">Absent in range</SelectItem>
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
          <ResponsiveRecordList
            table={
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Sr. No.</TableHead>
                      <SortableHead label="Student Name" column="name" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                      <SortableHead label="Group Name" column="group" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                      <SortableHead label="Mentor" column="mentor" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                      <SortableHead label="Registration Date" column="registered" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                      <SortableHead label="Attendance %" column="attendance" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                      <SortableHead label="Quiz score" column="quiz" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                      <SortableHead label="Total" column="total" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                      <SortableHead label="Score" column="score" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                      <SortableHead label="Percentage" column="percentage" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                      <SortableHead label="Rank" column="rank" sortBy={sort.sortBy} sortDir={sort.sortDir} onSort={sort.onSort} />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map((s, index) => (
                      <TableRow key={s.studentId}>
                        <TableCell>{(safePage - 1) * pageSize + index + 1}</TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-medium">{s.name}</span>
                            <span className="text-xs text-muted-foreground">{s.email}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-primary">{s.groupName ?? 'Unassigned'}</TableCell>
                        <TableCell>{s.mentorName ?? '—'}</TableCell>
                        <TableCell>{s.registeredAt}</TableCell>
                        <TableCell className={cn('font-medium', attendanceTone(s.attendancePct))}>
                          {s.attendancePct == null ? '—' : `${s.attendancePct}%`}
                        </TableCell>
                        <TableCell>{s.periodQuizScore ?? '—'}</TableCell>
                        <TableCell>{s.overallTotal}</TableCell>
                        <TableCell className="font-medium">{s.overallScore}</TableCell>
                        <TableCell>{s.percentage == null ? '—' : `${s.percentage}%`}</TableCell>
                        <TableCell>{s.rank ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            }
            cards={pageRows.map((s) => (
              <RecordCard key={s.studentId}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{s.name}</p>
                    <p className="text-xs text-primary">{s.groupName ?? 'Unassigned'}</p>
                  </div>
                  <p className="font-semibold">{s.percentage == null ? s.overallScore : `${s.percentage}%`}</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  Rank {s.rank ?? '—'} · {s.overallScore} / {s.overallTotal} · Quiz {s.periodQuizScore ?? '—'}
                </p>
              </RecordCard>
            ))}
          />
          <AdminPagination
            page={safePage}
            pageSize={pageSize}
            total={sorted.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </CardContent>
      </Card>
    </div>
  );
}
