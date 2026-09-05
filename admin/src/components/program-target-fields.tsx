import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { isCourseScopedAdmin, isSuperAdmin, useAuth } from '@/lib/auth';
import { useProgramScope } from '@/lib/program-scope';

/**
 * Required College → Course target for Super Admin (and legacy unscoped admin) mutations.
 * Course-scoped admins are locked — this renders nothing.
 */
export function ProgramTargetFields({ className }: { className?: string }) {
  const { user } = useAuth();
  const { colleges, collegeId, courseId, setCollegeId, setCourseId, applyScope, scope } =
    useProgramScope();

  if (isCourseScopedAdmin(user)) return null;
  if (user?.role === 'chairman') return null;

  const showHint = isSuperAdmin(user?.role) || (user?.role === 'admin' && !user.courseId);
  if (!showHint) return null;

  const selectedCollege = colleges.find((c) => c.id === collegeId);
  const courses = (selectedCollege?.courses ?? []).filter((c) => c.active);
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
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>College</Label>
        <Select
          value={collegeId || undefined}
          onValueChange={(value) => {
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
            {colleges
              .filter((c) => c.active)
              .map((c) => (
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
            {courses.map((c) => (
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

export function needsProgramTarget(
  user: {
    role?: string | null;
    courseId?: string | null;
  } | null,
): boolean {
  if (!user) return false;
  if (isSuperAdmin(user.role ?? undefined)) return true;
  return user.role === 'admin' && !user.courseId;
}

export function programTargetReady(
  scope: { collegeId: string; courseId: string } | null | undefined,
) {
  return Boolean(scope?.collegeId && scope?.courseId);
}
