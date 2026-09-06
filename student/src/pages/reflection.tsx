import { Link } from 'react-router';
import { PageShell } from '@/components/page-shell';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, CheckCircle2, Clock, PenLine, Sparkles } from 'lucide-react';
import { ActionCard } from '@/components/action-cards';
import { BrandBanner, BrandEmptyState } from '@/components/brand-arena';
import { PageError } from '@/components/page-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { formatDisplayDateTime, formatDisplayQuizWindow } from '@/lib/format-datetime';
import { hasReflectionDraft } from '@/lib/reflection-drafts';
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

const REFLECTION_ICONS = [BookOpen, PenLine, Sparkles] as const;

export function ReflectionListPage() {
  const { user } = useAuth();
  const studentId = user?.role === 'student' ? user.id : null;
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
    return (
      <PageError
        message={q.error instanceof Error ? q.error.message : 'Could not load reflections.'}
      />
    );
  }

  const rows = q.data?.reflections ?? [];
  if (rows.length === 0) {
    return (
      <BrandEmptyState
        kicker="Reflect"
        title="Your next reflection is coming"
        description="Today’s reflection hasn’t been published. Check back later to capture what you learned."
        icons={REFLECTION_ICONS}
      />
    );
  }

  return (
    <PageShell>
      <div>
        <h1 className="font-display text-2xl font-bold">Reflection</h1>
        <p className="text-sm text-muted-foreground">
          Share what you learned, one question at a time.
        </p>
      </div>
      <BrandBanner kicker="Reflect" title="Pause. Write. Grow." icons={REFLECTION_ICONS} />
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
                  variant={
                    row.completed
                      ? 'success'
                      : live
                        ? 'success'
                        : row.window === 'upcoming'
                          ? 'default'
                          : 'secondary'
                  }
                  className={cn('shrink-0', live && !row.completed && 'live-pulse')}
                >
                  {row.completed
                    ? 'Submitted'
                    : live
                      ? 'Open now'
                      : row.window === 'upcoming'
                        ? 'Upcoming'
                        : 'Ended'}
                </Badge>
              }
              footer={
                row.completed ? (
                  <Button className="w-full sm:w-auto" variant="outline" size="lg" asChild>
                    <Link to={`/reflection/${row.id}`}>View answers</Link>
                  </Button>
                ) : live ? (
                  <Button className="w-full sm:w-auto" variant="success" size="lg" asChild>
                    <Link to={`/reflection/${row.id}`}>
                      {row.submittedAt || (studentId && hasReflectionDraft(studentId, row.id))
                        ? 'Continue'
                        : 'Open reflection'}
                    </Link>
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
              <p className="text-sm text-muted-foreground">
                {formatDisplayQuizWindow(row.startsAt, row.endsAt)}
              </p>
            </ActionCard>
          );
        })}
      </div>
    </PageShell>
  );
}
