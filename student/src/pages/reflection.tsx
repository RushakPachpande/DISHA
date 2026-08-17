import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, PenLine } from 'lucide-react';
import { ActionCard } from '@/components/action-cards';
import { PageEmpty, PageError } from '@/components/page-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDisplayDateTime, formatDisplayQuizWindow } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

type ReflectionRow = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  window: 'upcoming' | 'live' | 'ended';
  questionCount: number;
  submitted: boolean;
  completed: boolean;
  submittedAt: string | null;
};

export function ReflectionListPage() {
  const q = useQuery({
    queryKey: ['reflections-active'],
    queryFn: () => api<{ reflections: ReflectionRow[] }>('/api/reflections/active'),
  });

  if (q.isPending) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-44" />
        <Skeleton className="h-44" />
      </div>
    );
  }
  if (q.isError) {
    return <PageError message={q.error instanceof Error ? q.error.message : 'Could not load reflections.'} />;
  }

  const rows = q.data?.reflections ?? [];
  if (rows.length === 0) {
    return (
      <PageEmpty
        icon={PenLine}
        title="No reflection yet"
        description="Today’s reflection hasn’t been published. Check back later."
      />
    );
  }

  return (
    <div className="enter-up flex flex-col gap-4">
      <div>
        <h1 className="font-display text-2xl font-bold">Reflection</h1>
        <p className="text-sm text-muted-foreground">Share what you learned, one question at a time.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((row) => {
          const live = row.window === 'live';
          return (
            <ActionCard
              key={row.id}
              icon={row.completed ? <CheckCircle2 /> : live ? <PenLine /> : <Clock />}
              title={row.title}
              description={`${row.questionCount} questions`}
              badge={
                <Badge
                  variant={row.completed ? 'success' : live ? 'success' : row.window === 'upcoming' ? 'default' : 'secondary'}
                  className={cn('shrink-0', live && !row.completed && 'live-pulse')}
                >
                  {row.completed ? 'Submitted' : live ? 'Open now' : row.window === 'upcoming' ? 'Upcoming' : 'Ended'}
                </Badge>
              }
              footer={
                row.completed ? (
                  <Button variant="outline" size="lg" asChild>
                    <Link to={`/reflection/${row.id}`}>View answers</Link>
                  </Button>
                ) : live ? (
                  <Button variant="success" size="lg" asChild>
                    <Link to={`/reflection/${row.id}`}>{row.submittedAt ? 'Continue' : 'Open reflection'}</Link>
                  </Button>
                ) : row.window === 'upcoming' ? (
                  <p className="w-full text-sm text-muted-foreground">
                    Opens at {formatDisplayDateTime(row.startsAt).replace(' - ', ' | ')}
                  </p>
                ) : (
                  <p className="w-full text-sm text-muted-foreground">This reflection has ended.</p>
                )
              }
            >
              <p className="text-sm text-muted-foreground">{formatDisplayQuizWindow(row.startsAt, row.endsAt)}</p>
            </ActionCard>
          );
        })}
      </div>
    </div>
  );
}
