import { useNavigate } from 'react-router';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export type ReportsNavTab = 'overview' | 'students' | 'groups' | 'attendance' | 'quizzes' | 'group-matrix';

const REPORT_TABS: { value: ReportsNavTab; short: string; full: string }[] = [
  { value: 'overview', short: 'Overview', full: 'Overview' },
  { value: 'students', short: 'Students', full: 'Student Report' },
  { value: 'groups', short: 'Groups', full: 'Group Report' },
  { value: 'attendance', short: 'Attendance', full: 'Attendance Report' },
  { value: 'quizzes', short: 'Quizzes', full: 'Quiz Report' },
  { value: 'group-matrix', short: 'Matrix', full: 'Group Matrix' },
];

export function navigateReportsTab(navigate: ReturnType<typeof useNavigate>, value: string) {
  if (value === 'group-matrix') navigate('/admin/reports/group-matrix');
  else if (value === 'overview') navigate('/admin/reports');
  else navigate(`/admin/reports?tab=${value}`);
}

export function ReportsTabsList() {
  return (
    <div className="@container w-full min-w-0">
      <TabsList className="grid h-auto grid-cols-2 @min-[420px]:grid-cols-3 @min-[900px]:grid-cols-6">
        {REPORT_TABS.map((tab) => (
          <TabsTrigger
            key={tab.value}
            value={tab.value}
            className="h-auto min-h-9 min-w-0 flex-none overflow-hidden px-2 py-1.5 text-xs leading-tight whitespace-normal @min-[900px]:px-3 @min-[900px]:text-sm @min-[900px]:whitespace-nowrap"
          >
            <span className="@min-[900px]:hidden">{tab.short}</span>
            <span className="hidden @min-[900px]:inline">{tab.full}</span>
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  );
}

export function ReportsTabsNav({ value }: { value: ReportsNavTab }) {
  const navigate = useNavigate();
  return (
    <Tabs value={value} onValueChange={(next) => navigateReportsTab(navigate, next)}>
      <ReportsTabsList />
    </Tabs>
  );
}
