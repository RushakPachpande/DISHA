import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PasswordRequirements } from '@/components/password-requirements';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';

export const FILE_PREFIX = 'file:';
export const LINK_PREFIX = 'link:';
export const VIDEO_NONE = '__none__';
export const VIDEO_CLEAR = '__clear__';
const UNASSIGNED = '__unassigned__';

export type EditableStudent = {
  id: string;
  fullName: string | null;
  email: string;
  collegeEmail: string | null;
  phone: string;
  isActive: boolean;
  specializationId: string | null;
  collegeId: string | null;
  courseId: string | null;
  groupId: string | null;
  chairmanVideoFilename: string | null;
  chairmanVideoUrl: string | null;
  chairmanVideoViewed: boolean;
  medicalCondition: string | null;
};

export type ChairmanMapping = {
  id: string;
  firstNameKey: string;
  sourceType: 'FILE' | 'URL';
  filename: string | null;
  sourceUrl: string | null;
};

type Group = { id: string; name: string; active: boolean; courseId: string | null };
type NamedRecord = { id: string; name: string; active: boolean };
type CourseOption = { id: string; name: string; code: string; active: boolean };
type CollegeOption = { id: string; name: string; active: boolean; courses: CourseOption[] };

type EditForm = {
  fullName: string;
  email: string;
  collegeEmail: string;
  phone: string;
  specializationId: string;
  collegeId: string;
  courseId: string;
  groupId: string;
  chairmanVideo: string;
  chairmanVideoViewed: boolean;
  medicalCondition: string;
  isActive: boolean;
  password: string;
};

export function assignmentPayload(value: string, mappings: ChairmanMapping[]) {
  if (value === VIDEO_NONE || value === VIDEO_CLEAR) {
    return { chairmanVideoFilename: null, chairmanVideoUrl: null };
  }
  if (value.startsWith(FILE_PREFIX)) {
    return { chairmanVideoFilename: value.slice(FILE_PREFIX.length), chairmanVideoUrl: null };
  }
  if (value.startsWith(LINK_PREFIX)) {
    const mapped = mappings.find((v) => v.id === value.slice(LINK_PREFIX.length));
    return { chairmanVideoFilename: null, chairmanVideoUrl: mapped?.sourceUrl ?? null };
  }
  if (value.startsWith('url:')) {
    return { chairmanVideoFilename: null, chairmanVideoUrl: value.slice(4) };
  }
  return { chairmanVideoFilename: value, chairmanVideoUrl: null };
}

function studentVideoValue(s: EditableStudent, mappings: ChairmanMapping[]) {
  if (s.chairmanVideoFilename) return `${FILE_PREFIX}${s.chairmanVideoFilename}`;
  if (s.chairmanVideoUrl) {
    const mapped = mappings.find(
      (v) => v.sourceType === 'URL' && v.sourceUrl === s.chairmanVideoUrl,
    );
    return mapped ? `${LINK_PREFIX}${mapped.id}` : `url:${s.chairmanVideoUrl}`;
  }
  return VIDEO_NONE;
}

function toEditForm(s: EditableStudent, mappings: ChairmanMapping[]): EditForm {
  return {
    fullName: s.fullName ?? '',
    email: s.email,
    collegeEmail: s.collegeEmail ?? '',
    phone: s.phone,
    specializationId: s.specializationId ?? UNASSIGNED,
    collegeId: s.collegeId ?? UNASSIGNED,
    courseId: s.courseId ?? UNASSIGNED,
    groupId: s.groupId ?? UNASSIGNED,
    chairmanVideo: studentVideoValue(s, mappings),
    chairmanVideoViewed: s.chairmanVideoViewed,
    medicalCondition: s.medicalCondition ?? '',
    isActive: s.isActive,
    password: '',
  };
}

function validateEditForm(form: EditForm) {
  const nextErrors: Record<string, string> = {};
  if (form.fullName.trim().length < 2)
    nextErrors.fullName = 'Full name must be at least 2 characters.';
  if (!form.email.trim()) nextErrors.email = 'Email is required.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
    nextErrors.email = 'Enter a valid email address.';
  if (form.collegeEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.collegeEmail.trim())) {
    nextErrors.collegeEmail = 'Enter a valid college email address.';
  }
  if (form.phone.trim() && !/^\+?[0-9\s()-]{7,20}$/.test(form.phone.trim()))
    nextErrors.phone = 'Enter a valid phone number.';
  if (form.password.trim() && form.password.trim().length < 8)
    nextErrors.password = 'New password must be at least 8 characters.';
  if (form.collegeId !== UNASSIGNED && form.courseId === UNASSIGNED) {
    nextErrors.courseId = 'Select a course for the chosen college.';
  }
  return nextErrors;
}

export function StudentEditDialog({
  student,
  open,
  onOpenChange,
  onDelete,
}: {
  student: EditableStudent | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete?: () => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const groups = useQuery({
    queryKey: ['groups-list'],
    queryFn: () => api<{ groups: Group[] }>('/api/groups'),
    enabled: open,
  });
  const colleges = useQuery({
    queryKey: ['colleges-all'],
    queryFn: () => api<{ colleges: CollegeOption[] }>('/api/colleges/all'),
    enabled: open,
  });
  const files = useQuery({
    queryKey: ['chairman-files'],
    queryFn: () => api<{ files: string[] }>('/api/chairman/files'),
    enabled: open,
  });
  const mappings = useQuery({
    queryKey: ['chairman-videos'],
    queryFn: () => api<{ videos: ChairmanMapping[] }>('/api/chairman/videos'),
    enabled: open,
  });

  const selectedCourseId = form?.courseId && form.courseId !== UNASSIGNED ? form.courseId : '';
  const specs = useQuery({
    queryKey: ['specs-by-course', selectedCourseId],
    queryFn: () =>
      api<{ specializations: NamedRecord[] }>(
        `/api/specializations?courseId=${encodeURIComponent(selectedCourseId)}`,
      ),
    enabled: open && Boolean(selectedCourseId),
  });

  const videos = mappings.data?.videos ?? [];
  const videoFiles = files.data?.files ?? [];
  const lookupsReady =
    groups.isSuccess && colleges.isSuccess && files.isSuccess && mappings.isSuccess;

  useEffect(() => {
    if (!open || !student || !lookupsReady) {
      if (!open) {
        setForm(null);
        setErrors({});
        setResetConfirmOpen(false);
      }
      return;
    }
    setForm(toEditForm(student, mappings.data?.videos ?? []));
    setErrors({});
  }, [open, student, lookupsReady, mappings.data]);

  const activeColleges = (colleges.data?.colleges ?? []).filter((c) => c.active);
  const selectedCollege =
    form?.collegeId && form.collegeId !== UNASSIGNED
      ? activeColleges.find((c) => c.id === form.collegeId)
      : undefined;
  const activeCourses = (selectedCollege?.courses ?? []).filter((c) => c.active);
  const activeGroups = (groups.data?.groups ?? []).filter(
    (g) => g.active && (!selectedCourseId || g.courseId === selectedCourseId),
  );
  const activeSpecs = (specs.data?.specializations ?? []).filter((s) => s.active);
  const urlMappings = videos.filter((v) => v.sourceType === 'URL' && v.sourceUrl);
  const editVideoFiles =
    form?.chairmanVideo.startsWith(FILE_PREFIX) &&
    !videoFiles.includes(form.chairmanVideo.slice(FILE_PREFIX.length))
      ? [form.chairmanVideo.slice(FILE_PREFIX.length), ...videoFiles]
      : videoFiles;

  function close() {
    if (saving) return;
    onOpenChange(false);
  }

  async function save() {
    if (!student || !form) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        email: form.email.trim(),
        collegeEmail: form.collegeEmail.trim() || null,
        phone: form.phone.trim(),
        specializationId: form.specializationId === UNASSIGNED ? null : form.specializationId,
        collegeId: form.collegeId === UNASSIGNED ? null : form.collegeId,
        courseId: form.courseId === UNASSIGNED ? null : form.courseId,
        groupId: form.groupId === UNASSIGNED ? null : form.groupId,
        ...assignmentPayload(form.chairmanVideo, videos),
        chairmanVideoViewed: form.chairmanVideoViewed,
        medicalCondition: form.medicalCondition.trim() || null,
        isActive: form.isActive,
      };
      if (form.fullName.trim().length >= 2) body.fullName = form.fullName.trim();
      if (form.password.trim()) body.password = form.password.trim();
      await api(`/api/students/${student.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['students'] }),
        qc.invalidateQueries({ queryKey: ['student', student.id] }),
      ]);
      toast.success('Student updated');
      setResetConfirmOpen(false);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  function requestSave() {
    if (!form) return;
    const nextErrors = validateEditForm(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    if (!form.password.trim()) {
      void save();
      return;
    }
    setResetConfirmOpen(true);
  }

  async function resolveFromName() {
    if (!student || !form) return;
    setSaving(true);
    try {
      const updated = await api<{ student: EditableStudent }>(`/api/students/${student.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ fullName: form.fullName.trim(), reResolveVideo: true }),
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['students'] }),
        qc.invalidateQueries({ queryKey: ['student', student.id] }),
      ]);
      setForm({
        ...form,
        fullName: updated.student.fullName ?? form.fullName,
        chairmanVideo: studentVideoValue(updated.student, videos),
      });
      toast.success('Video resolved from first name');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Resolve failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (saving) return;
          if (!next) onOpenChange(false);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit student</DialogTitle>
          </DialogHeader>
          {!form ? (
            <Skeleton className="h-64" />
          ) : (
            <fieldset disabled={saving} className="contents">
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-name">Full name</Label>
                  <Input
                    id="edit-name"
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    aria-invalid={!!errors.fullName}
                  />
                  {errors.fullName ? (
                    <p className="text-sm text-destructive">{errors.fullName}</p>
                  ) : null}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="edit-email">Email</Label>
                    <Input
                      id="edit-email"
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      aria-invalid={!!errors.email}
                    />
                    {errors.email ? (
                      <p className="text-sm text-destructive">{errors.email}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="edit-college-email">College email</Label>
                    <Input
                      id="edit-college-email"
                      type="email"
                      value={form.collegeEmail}
                      onChange={(e) => setForm({ ...form, collegeEmail: e.target.value })}
                      aria-invalid={!!errors.collegeEmail}
                    />
                    {errors.collegeEmail ? (
                      <p className="text-sm text-destructive">{errors.collegeEmail}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="edit-phone">Phone</Label>
                    <Input
                      id="edit-phone"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      aria-invalid={!!errors.phone}
                    />
                    {errors.phone ? (
                      <p className="text-sm text-destructive">{errors.phone}</p>
                    ) : null}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label>College</Label>
                    <Select
                      value={form.collegeId}
                      onValueChange={(value) => {
                        const college = activeColleges.find((c) => c.id === value);
                        const nextCourse =
                          value === UNASSIGNED
                            ? UNASSIGNED
                            : (college?.courses.find((c) => c.id === form.courseId && c.active)
                                ?.id ??
                              college?.courses.find((c) => c.active)?.id ??
                              UNASSIGNED);
                        setForm({
                          ...form,
                          collegeId: value,
                          courseId: nextCourse,
                          specializationId: UNASSIGNED,
                          groupId: UNASSIGNED,
                        });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                          {activeColleges.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.name}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Course</Label>
                    <Select
                      value={form.courseId}
                      onValueChange={(value) =>
                        setForm({
                          ...form,
                          courseId: value,
                          specializationId: UNASSIGNED,
                          groupId: UNASSIGNED,
                        })
                      }
                      disabled={form.collegeId === UNASSIGNED || activeCourses.length === 0}
                    >
                      <SelectTrigger aria-invalid={!!errors.courseId}>
                        <SelectValue
                          placeholder={
                            form.collegeId === UNASSIGNED ? 'Select college first' : 'Select course'
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                          {activeCourses.map((course) => (
                            <SelectItem key={course.id} value={course.id}>
                              {course.name} ({course.code})
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    {errors.courseId ? (
                      <p className="text-sm text-destructive">{errors.courseId}</p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      Use this to correct a wrong registration college or course. Group and
                      specialization are cleared when the program changes.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Specialization</Label>
                  <Select
                    value={form.specializationId}
                    onValueChange={(value) => setForm({ ...form, specializationId: value })}
                    disabled={!selectedCourseId}
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={
                          selectedCourseId ? 'Select specialization' : 'Select course first'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                        {activeSpecs.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Group</Label>
                  <Select
                    value={form.groupId}
                    onValueChange={(value) => setForm({ ...form, groupId: value })}
                    disabled={!selectedCourseId}
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={selectedCourseId ? 'Select group' : 'Select course first'}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                        {activeGroups.map((g) => (
                          <SelectItem key={g.id} value={g.id}>
                            {g.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Chairman video</Label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Select
                      value={form.chairmanVideo}
                      onValueChange={(value) => setForm({ ...form, chairmanVideo: value })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="No video" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value={VIDEO_NONE}>No video</SelectItem>
                          {editVideoFiles.map((file) => (
                            <SelectItem
                              key={`${FILE_PREFIX}${file}`}
                              value={`${FILE_PREFIX}${file}`}
                            >
                              {file}
                            </SelectItem>
                          ))}
                          {urlMappings.map((v) => (
                            <SelectItem
                              key={`${LINK_PREFIX}${v.id}`}
                              value={`${LINK_PREFIX}${v.id}`}
                            >
                              {v.firstNameKey} (link)
                            </SelectItem>
                          ))}
                          {form.chairmanVideo.startsWith('url:') ? (
                            <SelectItem value={form.chairmanVideo}>
                              {form.chairmanVideo.slice(4)}
                            </SelectItem>
                          ) : null}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!form.fullName.trim()}
                      onClick={() => void resolveFromName()}
                    >
                      Resolve from name
                    </Button>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.chairmanVideoViewed}
                    onCheckedChange={(checked) =>
                      setForm({ ...form, chairmanVideoViewed: checked === true })
                    }
                  />
                  Video marked as viewed
                </label>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-medical">Medical condition</Label>
                  <Textarea
                    id="edit-medical"
                    value={form.medicalCondition}
                    onChange={(e) => setForm({ ...form, medicalCondition: e.target.value })}
                    maxLength={2000}
                    placeholder="Leave blank if none declared"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Status</Label>
                  <Select
                    value={form.isActive ? 'active' : 'inactive'}
                    onValueChange={(value) => setForm({ ...form, isActive: value === 'active' })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="inactive">Inactive</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-password">Reset password</Label>
                  <Input
                    id="edit-password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Leave blank to keep current"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    aria-invalid={!!errors.password}
                  />
                  {errors.password ? (
                    <p className="text-sm text-destructive">{errors.password}</p>
                  ) : null}
                  {form.password ? <PasswordRequirements password={form.password} /> : null}
                </div>
              </div>
            </fieldset>
          )}
          <DialogFooter className={onDelete ? 'sm:justify-between' : undefined}>
            {onDelete ? (
              <Button
                variant="outline"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={saving || !student}
                onClick={onDelete}
              >
                <Trash2 className="size-4" />
                Delete permanently
              </Button>
            ) : null}
            <div className="flex gap-2">
              <Button variant="outline" onClick={close} disabled={saving}>
                Cancel
              </Button>
              <Button disabled={saving || !form} onClick={() => requestSave()}>
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Pencil className="size-4" />
                )}
                {saving ? 'Saving changes…' : 'Save changes'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title="Reset this student's password?"
        description="The new password must be at least 8 characters. The student will be signed out of existing sessions and must use the new password to sign in."
        confirmLabel="Reset password and save"
        variant="warning"
        loading={saving}
        onConfirm={() => void save()}
      />
    </>
  );
}
