import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FormatExportButtons } from '@/components/format-export-menu';
import { GroupMatrixCalcInfo, StatusBadge } from '@/components/group-matrix-calc-info';
import { formatMetric } from '@/lib/group-matrix-utils';
import type { MetricCell, ScoreStatus } from '@/components/group-matrix-calc-info';
import { PageHeader } from '@/components/page-header';
import { ReportsTabsNav } from '@/components/reports-tabs-nav';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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

type DetailPayload = {
  groupId: string;
  groupName: string;
  groupCode: string;
  mentorName: string | null;
  memberCount: number;
  ymd: string;
  displayDate: string;
  weekday: string;
  dateTabs: { ymd: string; displayDate: string; weekday: string }[];
  quizConducted: boolean;
  activityConducted: boolean;
  summary: {
    attendance: MetricCell;
    reflection: MetricCell;
    quiz: MetricCell;
    activity: MetricCell;
    total: MetricCell;
    status: ScoreStatus;
  };
  students: {
    rank: number | null;
    studentId: string;
    studentName: string;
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
  }[];
};

function marksLabel(marks: number | null, max: number | null, cell: MetricCell) {
  if (cell.kind !== 'value') return formatMetric(cell);
  if (marks != null && max != null) return `${marks} / ${max}`;
  return formatMetric(cell);
}

export function ReportsGroupDetailPage() {
  const { groupId } = useParams();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') ?? undefined;
  const [exporting, setExporting] = useState(false);
  const q = useQuery({
    queryKey: ['group-matrix-detail', groupId, date],
    enabled: Boolean(groupId),
    queryFn: () =>
      api<DetailPayload>(
        `/api/reports/group-matrix/${groupId}${date ? `?date=${encodeURIComponent(date)}` : ''}`,
      ),
  });
  const d = q.data;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={d ? `Group Detail — ${d.groupName}` : 'Group Detail'}
        description="Student-wise performance for the selected day. Totals match Group Matrix."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/reports/group-matrix">Back to Group Matrix</Link>
            </Button>
            <GroupMatrixCalcInfo />
            <FormatExportButtons
              disabled={exporting || !d}
              onExport={async (format) => {
                if (!d) return;
                setExporting(true);
                try {
                  await downloadReportExport(
                    'group-matrix-detail',
                    format,
                    `group-matrix-${d.groupCode}-${d.ymd}`,
                    {
                      groupId: d.groupId,
                      date: d.ymd,
                    },
                  );
                } finally {
                  setExporting(false);
                }
              }}
            />
          </div>
        }
      />
      <ReportsTabsNav value="group-matrix" />
      {d ? (
        <>
          <Card>
            <CardContent className="flex flex-col gap-3 pt-6">
              <p className="text-sm">
                <span className="font-medium">{d.groupName}</span>
                {d.groupCode ? ` · ${d.groupCode}` : ''}
                {d.mentorName ? ` · Mentor ${d.mentorName}` : ''}
                {` · ${d.memberCount} members`}
              </p>
              <p className="text-sm text-muted-foreground">
                {d.displayDate} ({d.weekday})
              </p>
              <div className="flex flex-wrap gap-2">
                {d.dateTabs.map((tab) => (
                  <Button
                    key={tab.ymd}
                    size="sm"
                    variant={tab.ymd === d.ymd ? 'default' : 'outline'}
                    onClick={() => setParams({ date: tab.ymd })}
                  >
                    {tab.displayDate}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {(
              [
                ['Attendance %', d.summary.attendance],
                ['Reflection %', d.summary.reflection],
                ['Avg Quiz Score %', d.summary.quiz],
                ['Activity Score %', d.summary.activity],
                ['Total Score %', d.summary.total],
              ] as const
            ).map(([label, cell]) => (
              <Card key={label}>
                <CardContent className="pt-6">
                  <p className="text-sm text-muted-foreground">{label}</p>
                  <p className="text-2xl font-semibold">{formatMetric(cell)}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="overflow-hidden">
            <Table stickyFirst minWidth="min-w-[40rem]">
              <TableHeader>
                <TableRow>
                  <TableHead>Rank</TableHead>
                  <TableHead align="start">Student</TableHead>
                  <TableHead align="end">Attendance %</TableHead>
                  <TableHead align="end">Reflection %</TableHead>
                  <TableHead align="end">Quiz</TableHead>
                  <TableHead align="end">Activity</TableHead>
                  <TableHead align="end">Total %</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.students.map((row) => (
                  <TableRow key={row.studentId}>
                    <TableCell>{row.rank ?? '—'}</TableCell>
                    <TableCell align="start" wrap className="font-medium">
                      {row.studentName}
                    </TableCell>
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
        </>
      ) : q.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading group detail…</p>
      ) : (
        <p className="text-sm text-muted-foreground">Group detail is not available.</p>
      )}
    </div>
  );
}
