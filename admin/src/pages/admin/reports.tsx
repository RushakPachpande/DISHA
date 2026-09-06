import { useCallback, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { FilterTimeline } from '@/components/filter-timeline';
import type { TimelineValue } from '@/lib/filter-timeline-types';
import { todayRange } from '@/lib/filter-timeline-utils';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { ReportsTabsList } from '@/components/reports-tabs-nav';
import { navigateReportsTab } from '@/lib/reports-tabs-utils';
import { api, ApiError } from '@/lib/api';
import { useProgramFilter } from '@/hooks/use-program-filter';
import { programFilterQueryKey } from '@/lib/program-filter-utils';
import { downloadReportExport } from '@/lib/reports-export';
import { ReportsAttendanceTab } from '@/pages/admin/reports-attendance-tab';
import { ReportsStudentTab } from '@/pages/admin/reports-student-tab';

type ReportTab = 'students' | 'attendance';

function isReportTab(value: string | null): value is ReportTab {
  return value === 'students' || value === 'attendance';
}

const TAB_COPY: Record<
  ReportTab,
  { title: string; crumb: string; exportType: string; exportName: string }
> = {
  students: {
    title: 'Student Report',
    crumb: 'Reports > Student Report',
    exportType: 'student-report',
    exportName: 'student-report',
  },
  attendance: {
    title: 'Attendance Report',
    crumb: 'Reports > Attendance Report',
    exportType: 'attendance-report',
    exportName: 'attendance-report',
  },
};

type GroupOption = { id: string; name: string };

export function ReportsPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const rawTab = params.get('tab');
  const tab: ReportTab = isReportTab(rawTab) ? rawTab : 'students';
  const [timeline, setTimeline] = useState<TimelineValue>(todayRange);
  const [groupId, setGroupId] = useState('');
  const [exporting, setExporting] = useState(false);
  const [studentExportExtra, setStudentExportExtra] = useState<Record<string, string | undefined>>(
    {},
  );
  const [attendanceExportExtra, setAttendanceExportExtra] = useState<
    Record<string, string | undefined>
  >({});
  const { filter } = useProgramFilter();
  const filterKey = programFilterQueryKey(filter);

  const groupsQuery = useQuery({
    queryKey: ['reports-groups', filterKey],
    queryFn: () => api<{ groups: GroupOption[] }>('/api/groups/'),
  });

  const groups = groupsQuery.data?.groups ?? [];
  const copy = TAB_COPY[tab];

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

  async function download(
    type: string,
    format: 'xlsx' | 'csv',
    filenameBase = type,
    extra?: Record<string, string | undefined>,
  ) {
    setExporting(true);
    try {
      await downloadReportExport(type, format, filenameBase, rangeQuery(extra));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export report');
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageShell>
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
                  tab === 'students' ? studentExportExtra : attendanceExportExtra,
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

        <TabsContent value="students">
          <ReportsStudentTab
            timeline={timeline}
            onTimeline={setTimeline}
            groupId={groupId}
            onGroupId={setGroupId}
            groups={groups}
            exporting={exporting}
            onExportTable={(extra) =>
              void download('student-report', 'csv', 'student-report', extra)
            }
            onExportExtra={onStudentExportExtra}
          />
        </TabsContent>

        <TabsContent value="attendance">
          <ReportsAttendanceTab
            timeline={timeline}
            groupId={groupId}
            onGroupId={setGroupId}
            groups={groups}
            exporting={exporting}
            onExportTable={(extra) =>
              void download('attendance-report', 'csv', 'attendance-report', extra)
            }
            onExportExtra={onAttendanceExportExtra}
          />
        </TabsContent>
      </Tabs>
    </PageShell>
  );
}
