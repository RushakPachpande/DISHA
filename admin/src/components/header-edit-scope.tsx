import { useEffect, useMemo } from 'react';
import { GraduationCap, Lock } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/hooks/use-auth';
import { isCourseScopedAdmin, isSuperAdmin } from '@/lib/auth-utils';
import { useProgramFilter } from '@/hooks/use-program-filter';
import { resolveEditOffering, selectedOfferings } from '@/lib/program-filter-utils';
import { useProgramScope } from '@/hooks/use-program-scope';
import { cn } from '@/lib/utils';

function offeringValue(collegeId: string, courseId: string) {
  return `${collegeId}|${courseId}`;
}

function parseOfferingValue(value: string): { collegeId: string; courseId: string } | null {
  const sep = value.indexOf('|');
  if (sep <= 0 || sep === value.length - 1) return null;
  return { collegeId: value.slice(0, sep), courseId: value.slice(sep + 1) };
}

/**
 * Header chip / select for the singular edit program (college · course).
 * Options are limited to the committed sidebar multi-filter; changing this
 * calls applyScope only and does not shrink the filter.
 */
export function HeaderEditScope({ className }: { className?: string }) {
  const { user } = useAuth();
  const { filter, filterTransitioning } = useProgramFilter();
  const { colleges, scope, scopeLabel, scopeTransitioning, applyScope, scopeLocked } =
    useProgramScope();

  const offerings = useMemo(() => selectedOfferings(filter, colleges), [filter, colleges]);
  const active = useMemo(
    () => resolveEditOffering(filter, colleges, scope),
    [filter, colleges, scope],
  );

  const busy = filterTransitioning || scopeTransitioning;
  const locked = isCourseScopedAdmin(user) || scopeLocked;
  const canPick = isSuperAdmin(user?.role) && !locked && offerings.length > 1;

  // Clamp singular scope into the filter when the multi selection shrinks.
  useEffect(() => {
    if (locked || busy) return;
    if (!filter || offerings.length === 0 || !active) return;
    if (scope && scope.collegeId === active.collegeId && scope.courseId === active.courseId) {
      return;
    }
    void applyScope({ collegeId: active.collegeId, courseId: active.courseId });
  }, [active, applyScope, busy, filter, locked, offerings.length, scope]);

  if (user?.role === 'chairman') return null;
  if (!active && !scopeLabel) return null;

  const displayLabel = active ? `${active.collegeName} · ${active.courseName}` : scopeLabel;

  if (!canPick) {
    return (
      <div
        className={cn(
          'flex min-w-0 max-w-[min(100%,18rem)] items-center gap-1.5 rounded-lg border border-brand-green/30 bg-brand-green/10 px-2.5 py-1.5 sm:max-w-88',
          className,
        )}
        title={displayLabel}
      >
        {locked ? (
          <Lock className="size-3.5 shrink-0 text-brand-green" aria-hidden />
        ) : (
          <GraduationCap className="size-3.5 shrink-0 text-brand-green" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Editing
          </p>
          <p className="truncate text-xs font-medium text-foreground">{displayLabel}</p>
        </div>
      </div>
    );
  }

  const selectValue = active ? offeringValue(active.collegeId, active.courseId) : undefined;

  return (
    <div
      className={cn(
        'flex min-w-0 max-w-[min(100%,18rem)] items-center gap-2 sm:max-w-[24rem]',
        className,
      )}
    >
      <div className="hidden shrink-0 sm:block">
        <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          Editing
        </p>
      </div>
      <Select
        value={selectValue}
        disabled={busy}
        onValueChange={(value) => {
          const next = parseOfferingValue(value);
          if (!next) return;
          void applyScope(next);
        }}
      >
        <SelectTrigger
          aria-label="Editing program"
          className="h-9 min-w-0 border-brand-green/40 bg-brand-green/10 px-2.5 text-xs font-medium focus:border-brand-green"
        >
          <GraduationCap className="size-3.5 shrink-0 text-brand-green" aria-hidden />
          <SelectValue placeholder="Select program" />
        </SelectTrigger>
        <SelectContent align="end" className="max-w-[min(100vw-2rem,24rem)]">
          {offerings.map((o) => (
            <SelectItem key={o.courseId} value={offeringValue(o.collegeId, o.courseId)}>
              <span className="truncate">
                {o.collegeName} · {o.courseName}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
