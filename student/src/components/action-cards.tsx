import type { ReactNode } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

const accentBorder = {
  success: 'border-l-4 border-l-brand-green',
  warning: 'border-l-4 border-l-warning',
  muted: 'border-l-4 border-l-border',
} as const;

export function ActionCard({
  icon,
  title,
  description,
  badge,
  children,
  footer,
  className,
  accent = 'muted',
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  badge?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  accent?: keyof typeof accentBorder;
}) {
  return (
    <Card
      className={cn('lift-card hover-glow flex h-full flex-col', accentBorder[accent], className)}
    >
      <CardHeader className="flex flex-row items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary/15 to-brand-green/10 text-primary">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="min-w-0 flex-1">{title}</CardTitle>
            {badge}
          </div>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
      </CardHeader>
      {children ? (
        <CardContent className="flex flex-1 flex-col gap-3">{children}</CardContent>
      ) : null}
      {footer ? (
        <>
          <Separator />
          <CardFooter className="flex w-full items-center justify-stretch pt-4 [&_button]:w-full">
            {footer}
          </CardFooter>
        </>
      ) : null}
    </Card>
  );
}
