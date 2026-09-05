import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  titleAddon,
  actions,
}: {
  title: string;
  description?: string;
  titleAddon?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h1 className="w-fit max-w-full font-display text-2xl font-bold">{title}</h1>
          {titleAddon ? (
            <span className="inline-flex shrink-0 flex-wrap items-center gap-2">{titleAddon}</span>
          ) : null}
        </div>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions}
    </div>
  );
}
