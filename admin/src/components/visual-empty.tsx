import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';

export function VisualEmpty({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <Empty className="fade-slide-in border border-dashed bg-muted/20">
      <EmptyHeader>
        <EmptyMedia>
          <div className="relative flex size-16 items-center justify-center rounded-2xl bg-gradient-brand/15">
            <div className="absolute inset-0 rounded-2xl bg-primary/5 blur-xl" aria-hidden />
            <Icon className="relative size-8 text-primary" />
          </div>
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action}
    </Empty>
  );
}
