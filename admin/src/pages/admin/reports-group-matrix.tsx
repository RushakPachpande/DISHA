import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AdminPagination } from '@/components/admin-pagination';
import { FormatExportButtons } from '@/components/format-export-menu';
import { GroupMatrixCalcInfo, StatusBadge } from '@/components/group-matrix-calc-info';
import { formatMetric } from '@/lib/group-matrix-utils';
import type { MetricCell, ScoreStatus } from '@/components/group-matrix-calc-info';
import { PageHeader } from '@/components/page-header';
import { ReportsTabsNav } from '@/components/reports-tabs-nav';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/lib/api';
import { downloadReportExport } from '@/lib/reports-export';

type GroupRow = {
  rank: number | null;
  groupId: string;
  groupName: string;
  groupCode: string;
  mentorName: string | null;
  attendance: MetricCell;
  reflection: MetricCell;
  quiz: MetricCell;
  activity: MetricCell;
  total: MetricCell;
  status: ScoreStatus;
};

type MatrixDay = {
  ymd: string;
  displayDate: string;
  weekday: string;
  quizConducted: boolean;
  activityConducted: boolean;
  groups: GroupRow[];
};

type MatrixPayload = {
  page: number;
  pageCount: number;
  totalDays: number;
  from: string | null;
  to: string | null;
  days: MatrixDay[];
};

export function ReportsGroupMatrixPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page') || 1));
  const [exporting, setExporting] = useState(false);
  const q = useQuery({
    queryKey: ['group-matrix', page],
    queryFn: () => api<MatrixPayload>(`/api/reports/group-matrix?page=${page}`),
  });
  const d = q.data;

  function goTo(next: number) {
    setParams({ page: String(next) });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Group Matrix — Day-wise Overview"
        description="Ranked group performance for each reportable day. Today is excluded until it becomes T-1."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <GroupMatrixCalcInfo />
            <FormatExportButtons
              disabled={exporting || !d?.days.length}
              onExport={async (format) => {
                setExporting(true);
                try {
                  await downloadReportExport('group-matrix', format, 'group-matrix');
                } finally {
                  setExporting(false);
                }
              }}
            />
          </div>
        }
      />
      <ReportsTabsNav value="group-matrix" />
      {d?.from && d.to ? (
        <p className="text-sm text-muted-foreground">
          {d.from === d.to ? d.to : `${d.from} – ${d.to}`} · {d.days.length} day
          {d.days.length === 1 ? '' : 's'} shown
        </p>
      ) : null}
      {q.isLoading ? <p className="text-sm text-muted-foreground">Loading group matrix…</p> : null}
      {d && d.days.length === 0 ? (
        <p className="text-sm text-muted-foreground">No reportable days yet.</p>
      ) : null}
      {d?.days.map((day) => (
        <Card key={day.ymd}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              {day.displayDate} ({day.weekday})
            </CardTitle>
            <div className="flex flex-wrap gap-2 text-xs">
              {day.quizConducted ? (
                <span className="rounded-full bg-primary/10 px-2 py-1 text-primary">
                  Quiz conducted
                </span>
              ) : null}
              {day.activityConducted ? (
                <span className="rounded-full bg-primary/10 px-2 py-1 text-primary">
                  Activity conducted
                </span>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="overflow-hidden p-0">
            <Table stickyFirst minWidth="min-w-[48rem]">
              <TableHeader>
                <TableRow>
                  <TableHead>Rank</TableHead>
                  <TableHead align="start">Group</TableHead>
                  <TableHead align="start">Mentor</TableHead>
                  <TableHead align="end">Attendance %</TableHead>
                  <TableHead align="end">Reflection %</TableHead>
                  <TableHead align="end">Quiz %</TableHead>
                  <TableHead align="end">Activity %</TableHead>
                  <TableHead align="end">Total %</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {day.groups.map((row) => (
                  <TableRow
                    key={row.groupId}
                    className="cursor-pointer"
                    onClick={() =>
                      navigate(`/admin/reports/group-matrix/${row.groupId}?date=${day.ymd}`)
                    }
                  >
                    <TableCell>{row.rank ?? '—'}</TableCell>
                    <TableCell align="start" wrap className="font-medium">
                      {row.groupName}
                    </TableCell>
                    <TableCell align="start" wrap>
                      {row.mentorName ?? '—'}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {formatMetric(row.attendance)}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {formatMetric(row.reflection)}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {formatMetric(row.quiz)}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {formatMetric(row.activity)}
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
          </CardContent>
        </Card>
      ))}
      {d && d.totalDays > 0 ? (
        <AdminPagination
          page={d.page}
          pageSize={3}
          total={d.totalDays}
          hidePageSize
          onPageChange={goTo}
        />
      ) : null}
    </div>
  );
}
