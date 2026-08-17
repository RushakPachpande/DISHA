import type { ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';

export function ResponsiveRecordList({
  table,
  cards,
}: {
  table: ReactNode;
  cards: ReactNode;
}) {
  return (
    <>
      <div className="hidden md:block">{table}</div>
      <div className="flex flex-col gap-3 md:hidden">{cards}</div>
    </>
  );
}

export function RecordCard({ children }: { children: ReactNode }) {
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardContent className="flex min-w-0 flex-col gap-2 pt-4">{children}</CardContent>
    </Card>
  );
}
