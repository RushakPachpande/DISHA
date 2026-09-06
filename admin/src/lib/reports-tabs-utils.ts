import type { useNavigate } from 'react-router';

import type { ReportsNavTab } from '@/components/reports-tabs-nav';

export const REPORT_TABS: { value: ReportsNavTab; short: string; full: string }[] = [
  { value: 'students', short: 'Students', full: 'Student Report' },
  { value: 'attendance', short: 'Attendance', full: 'Attendance Report' },
  { value: 'group-matrix', short: 'Matrix', full: 'Group Matrix' },
];

export function navigateReportsTab(navigate: ReturnType<typeof useNavigate>, value: string) {
  if (value === 'group-matrix') navigate('/admin/reports/group-matrix');
  else if (value === 'students') navigate('/admin/reports');
  else navigate(`/admin/reports?tab=${value}`);
}
