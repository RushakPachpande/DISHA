import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, GraduationCap, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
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
  const [pickerOpen, setPickerOpen] = useState(false);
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
        aria-label={locked ? `Program ${displayLabel}` : `Editing ${displayLabel}`}
      >
        {locked ? (
          <Lock className="size-3.5 shrink-0 text-brand-green" aria-hidden />
        ) : (
          <GraduationCap className="size-3.5 shrink-0 text-brand-green" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          {locked ? null : (
            <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Editing
            </p>
          )}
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
      <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            role="combobox"
            aria-label="Editing program"
            aria-expanded={pickerOpen}
            variant="outline"
            size="sm"
            disabled={busy}
            className="h-9 min-w-0 flex-1 justify-between border-brand-green/40 bg-brand-green/10 px-2.5 text-xs font-medium hover:translate-y-0 hover:bg-brand-green/15 hover:text-foreground focus-visible:border-brand-green"
          >
            <GraduationCap className="shrink-0 text-brand-green" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-left">{displayLabel}</span>
            <ChevronDown className="shrink-0 text-muted-foreground" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={4}
          className="w-(--radix-popover-trigger-width) max-w-[min(100vw-2rem,24rem)] p-1"
        >
          <RadioGroup
            value={selectValue}
            className="gap-1"
            aria-label="Editing program"
            onValueChange={(value) => {
              const next = parseOfferingValue(value);
              if (!next) return;
              setPickerOpen(false);
              void applyScope(next);
            }}
          >
            {offerings.map((o) => {
              const value = offeringValue(o.collegeId, o.courseId);
              const selected = value === selectValue;
              return (
                <label
                  key={o.courseId}
                  className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-accent"
                >
                  <RadioGroupItem value={value} className="sr-only" />
                  <span className="min-w-0 flex-1 truncate">
                    {o.collegeName} · {o.courseName}
                  </span>
                  {selected ? <Check className="shrink-0" aria-hidden /> : null}
                </label>
              );
            })}
          </RadioGroup>
        </PopoverContent>
      </Popover>
    </div>
  );
}
