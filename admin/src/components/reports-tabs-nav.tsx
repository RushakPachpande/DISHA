import { useNavigate } from 'react-router';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { navigateReportsTab, REPORT_TABS } from '@/lib/reports-tabs-utils';

export type ReportsNavTab = 'students' | 'attendance' | 'group-matrix';

export function ReportsTabsList() {
  return (
    <div className="@container w-full min-w-0">
      <TabsList className="grid h-auto grid-cols-3">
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
