import { useNavigate } from 'react-router';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export type ReportsNavTab = 'overview' | 'students' | 'groups' | 'attendance' | 'quizzes' | 'group-matrix';

export function navigateReportsTab(navigate: ReturnType<typeof useNavigate>, value: string) {
  if (value === 'group-matrix') navigate('/admin/reports/group-matrix');
  else if (value === 'overview') navigate('/admin/reports');
  else navigate(`/admin/reports?tab=${value}`);
}

export function ReportsTabsList() {
  return (
    <TabsList className="lg:grid lg:grid-cols-6">
      <TabsTrigger value="overview">Overview</TabsTrigger>
      <TabsTrigger value="students">Student Report</TabsTrigger>
      <TabsTrigger value="groups">Group Report</TabsTrigger>
      <TabsTrigger value="attendance">Attendance Report</TabsTrigger>
      <TabsTrigger value="quizzes">Quiz Report</TabsTrigger>
      <TabsTrigger value="group-matrix">Group Matrix</TabsTrigger>
    </TabsList>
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
