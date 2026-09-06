import { useMemo } from 'react';
import { Label } from '@/components/ui/label';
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
import { selectedOfferings } from '@/lib/program-filter-utils';
import { useProgramScope } from '@/hooks/use-program-scope';

/**
 * Required College → Course target for Super Admin (and legacy unscoped admin) mutations.
 * Options are limited to the committed program filter when set.
 * Course-scoped admins are locked — this renders nothing.
 */
export function ProgramTargetFields({ className }: { className?: string }) {
  const { user } = useAuth();
  const { filter } = useProgramFilter();
  const { colleges, collegeId, courseId, setCollegeId, setCourseId, applyScope, scope } =
    useProgramScope();

  const filterOfferings = useMemo(() => selectedOfferings(filter, colleges), [filter, colleges]);

  if (isCourseScopedAdmin(user)) return null;
  if (user?.role === 'chairman') return null;

  const showHint = isSuperAdmin(user?.role) || (user?.role === 'admin' && !user.courseId);
  if (!showHint) return null;

  const restrictToFilter = filterOfferings.length > 0;
  const collegeOptions = restrictToFilter
    ? filterOfferings.map((o) => ({ id: o.collegeId, name: o.collegeName }))
    : colleges.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name }));

  // Deduplicate colleges when multiple course rows exist (should not under one filter type).
  const uniqueColleges = [...new Map(collegeOptions.map((c) => [c.id, c])).values()];

  const coursesForCollege = restrictToFilter
    ? filterOfferings
        .filter((o) => o.collegeId === collegeId)
        .map((o) => ({ id: o.courseId, name: o.courseName }))
    : (colleges.find((c) => c.id === collegeId)?.courses ?? [])
        .filter((c) => c.active)
        .map((c) => ({ id: c.id, name: c.name }));

  const pending = !scope || scope.collegeId !== collegeId || scope.courseId !== courseId;

  return (
    <div
      className={
        className ?? 'grid gap-3 rounded-lg border border-dashed bg-muted/30 p-3 sm:grid-cols-2'
      }
    >
      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <p className="text-sm font-medium">Target program</p>
        <p className="text-xs text-muted-foreground">
          Choose the college and course this record belongs to before saving.
          {restrictToFilter ? ' Options match the programs selected in the sidebar filter.' : null}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>College</Label>
        <Select
          value={collegeId || undefined}
          onValueChange={(value) => {
            if (restrictToFilter) {
              const match = filterOfferings.find((o) => o.collegeId === value);
              if (!match) return;
              setCollegeId(value);
              void applyScope({ collegeId: value, courseId: match.courseId });
              return;
            }
            const college = colleges.find((c) => c.id === value);
            const firstCourse = college?.courses.find((c) => c.active) ?? college?.courses[0];
            setCollegeId(value);
            if (firstCourse) {
              void applyScope({ collegeId: value, courseId: firstCourse.id });
            }
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="Select college" />
          </SelectTrigger>
          <SelectContent>
            {uniqueColleges.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Course</Label>
        <Select
          value={courseId || undefined}
          onValueChange={(value) => {
            setCourseId(value);
            if (collegeId) void applyScope({ collegeId, courseId: value });
          }}
          disabled={!collegeId}
        >
          <SelectTrigger>
            <SelectValue placeholder="Select course" />
          </SelectTrigger>
          <SelectContent>
            {coursesForCollege.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {pending ? (
        <p className="text-xs text-amber-700 sm:col-span-2 dark:text-amber-400">
          Select both college and course to continue.
        </p>
      ) : null}
    </div>
  );
}
