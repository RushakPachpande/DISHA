import { Fragment, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Loader2, Pencil, Plus, Trash2, UserCog, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog, type CollegeDeleteImpact } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { SortableHead } from '@/components/sortable-head';
import { TableSelectBar, TableSelectCheckbox, TableSelectPageLabel } from '@/components/table-select-bar';
import { TableSortSelect } from '@/components/table-sort-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useTableSort } from '@/hooks/use-table-sort';
import { api, ApiError } from '@/lib/api';
import { useProgramScope } from '@/lib/program-scope';
import { sortRecords } from '@/lib/sort-records';

import { formatDisplayDate } from '@/lib/format-datetime';

type Course = {
  id: string;
  name: string;
  code: string;
  active: boolean;
  inductionStartDate?: string | null;
  inductionEndDate?: string | null;
};
type College = { id: string; name: string; active: boolean; courses: Course[] };
type SortKey = 'name' | 'status';

const COLLEGE_SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'status', label: 'Status' },
];

export function CollegesPage() {
  const qc = useQueryClient();
  const { refreshColleges } = useProgramScope();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<College | null>(null);
  const [editName, setEditName] = useState('');
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<College | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<College | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [bulkDeactivateOpen, setBulkDeactivateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [editError, setEditError] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [courseCollege, setCourseCollege] = useState<College | null>(null);
  const [courseName, setCourseName] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [courseStartDate, setCourseStartDate] = useState('');
  const [courseEndDate, setCourseEndDate] = useState('');
  const [courseCreateError, setCourseCreateError] = useState('');
  const [courseCreating, setCourseCreating] = useState(false);
  const [editCourse, setEditCourse] = useState<{ college: College; course: Course } | null>(null);
  const [editCourseName, setEditCourseName] = useState('');
  const [editCourseCode, setEditCourseCode] = useState('');
  const [editCourseStartDate, setEditCourseStartDate] = useState('');
  const [editCourseEndDate, setEditCourseEndDate] = useState('');
  const [editCourseError, setEditCourseError] = useState('');
  const [courseSaving, setCourseSaving] = useState(false);
  const [deactivateCourse, setDeactivateCourse] = useState<{ college: College; course: Course } | null>(null);
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>('name');

  const list = useQuery({
    queryKey: ['colleges-all'],
    queryFn: () => api<{ colleges: College[] }>('/api/colleges/all'),
  });

  const deleteImpact = useQuery({
    queryKey: ['college-delete-impact', deleteTarget?.id],
    queryFn: () => api<{ impact: CollegeDeleteImpact }>(`/api/colleges/${deleteTarget!.id}/impact`),
    enabled: Boolean(deleteTarget),
  });

  async function invalidateColleges() {
    await qc.invalidateQueries({ queryKey: ['colleges-all'] });
    await qc.invalidateQueries({ queryKey: ['colleges-scope'] });
    refreshColleges();
  }

  const colleges = list.data?.colleges ?? [];
  const rows = useMemo(
    () =>
      sortRecords(colleges, sortBy || 'name', sortDir, {
        name: (s) => s.name,
        status: (s) => s.active,
      }),
    [colleges, sortBy, sortDir],
  );
  const pageIds = useMemo(() => rows.map((s) => s.id), [rows]);
  const selection = useTableSelection({
    pageIds,
    filterKey: 'colleges',
  });

  function toggleExpanded(collegeId: string) {
    setExpanded((prev) => ({ ...prev, [collegeId]: !prev[collegeId] }));
  }

  async function create() {
    if (!name.trim()) {
      setCreateError('College name is required.');
      return;
    }
    setCreateError('');
    setCreating(true);
    try {
      await api('/api/colleges', { method: 'POST', body: JSON.stringify({ name }) });
      setName('');
      await invalidateColleges();
      toast.success('College created');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit() {
    if (!editTarget) return;
    if (!editName.trim()) {
      setEditError('College name is required.');
      return;
    }
    setEditError('');
    setSaving(true);
    try {
      await api(`/api/colleges/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editName.trim() }),
      });
      await invalidateColleges();
      toast.success('College updated');
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  async function setActive(college: College, active: boolean) {
    try {
      if (active) {
        await api(`/api/colleges/${college.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: true }),
        });
      } else {
        await api(`/api/colleges/${college.id}`, { method: 'DELETE' });
      }
      await invalidateColleges();
      toast.success(active ? 'College activated' : 'College deactivated');
      setDeactivateTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  async function bulkSetActive(active: boolean) {
    const ids = [...selection.selectedIds];
    try {
      await Promise.all(
        ids.map((id) =>
          active
            ? api(`/api/colleges/${id}`, { method: 'PATCH', body: JSON.stringify({ active: true }) })
            : api(`/api/colleges/${id}`, { method: 'DELETE' }),
        ),
      );
      await invalidateColleges();
      toast.success(
        active
          ? `Activated ${ids.length} college${ids.length === 1 ? '' : 's'}`
          : `Deactivated ${ids.length} college${ids.length === 1 ? '' : 's'}`,
      );
      selection.clear();
      setBulkDeactivateOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  async function deleteCollege(password: string) {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/colleges/${deleteTarget.id}/purge`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      await invalidateColleges();
      toast.success('College deleted permanently');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  async function bulkDelete(password: string) {
    const ids = [...selection.selectedIds];
    setDeleting(true);
    try {
      await Promise.all(
        ids.map((id) =>
          api(`/api/colleges/${id}/purge`, {
            method: 'POST',
            body: JSON.stringify({ password }),
          }),
        ),
      );
      await invalidateColleges();
      toast.success(`Deleted ${ids.length} college${ids.length === 1 ? '' : 's'} permanently`);
      selection.clear();
      setBulkDeleteOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  async function createCourse() {
    if (!courseCollege) return;
    if (!courseName.trim()) {
      setCourseCreateError('Course name is required.');
      return;
    }
    if (!courseCode.trim()) {
      setCourseCreateError('Course code is required.');
      return;
    }
    setCourseCreateError('');
    setCourseCreating(true);
    try {
      await api(`/api/colleges/${courseCollege.id}/courses`, {
        method: 'POST',
        body: JSON.stringify({
          name: courseName.trim(),
          code: courseCode.trim(),
          inductionStartDate: courseStartDate || null,
          inductionEndDate: courseEndDate || null,
        }),
      });
      setCourseCollege(null);
      setCourseName('');
      setCourseCode('');
      setCourseStartDate('');
      setCourseEndDate('');
      await invalidateColleges();
      toast.success('Course created');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setCourseCreating(false);
    }
  }

  async function saveCourseEdit() {
    if (!editCourse) return;
    if (!editCourseName.trim()) {
      setEditCourseError('Course name is required.');
      return;
    }
    if (!editCourseCode.trim()) {
      setEditCourseError('Course code is required.');
      return;
    }
    setEditCourseError('');
    setCourseSaving(true);
    try {
      await api(`/api/colleges/courses/${editCourse.course.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editCourseName.trim(),
          code: editCourseCode.trim(),
          inductionStartDate: editCourseStartDate || null,
          inductionEndDate: editCourseEndDate || null,
        }),
      });
      await invalidateColleges();
      toast.success('Course updated');
      setEditCourse(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setCourseSaving(false);
    }
  }

  async function setCourseActive(course: Course, active: boolean) {
    try {
      if (active) {
        await api(`/api/colleges/courses/${course.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: true }),
        });
      } else {
        await api(`/api/colleges/courses/${course.id}`, { method: 'DELETE' });
      }
      await invalidateColleges();
      toast.success(active ? 'Course activated' : 'Course deactivated');
      setDeactivateCourse(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  function renderCourses(college: College) {
    const courses = college.courses ?? [];
    return (
      <div className="space-y-2 border-t bg-muted/20 px-3 py-3 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Courses</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setCourseCollege(college);
              setCourseName('');
              setCourseCode('');
              setCourseStartDate('');
              setCourseEndDate('');
              setCourseCreateError('');
            }}
          >
            <Plus className="size-4" />
            Add course
          </Button>
        </div>
        {courses.length === 0 ? (
          <p className="text-sm text-muted-foreground">No courses yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead align="start">Name</TableHead>
                  <TableHead align="start">Code</TableHead>
                  <TableHead align="start">Induction</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-32">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {courses.map((course) => (
                  <TableRow key={course.id}>
                    <TableCell align="start" wrap className="font-medium">
                      {course.name}
                    </TableCell>
                    <TableCell align="start">{course.code}</TableCell>
                    <TableCell align="start">
                      {course.inductionStartDate && course.inductionEndDate ? (
                        <Badge variant="secondary" className="font-normal">
                          {formatDisplayDate(course.inductionStartDate)} – {formatDisplayDate(course.inductionEndDate)}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not set</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={course.active ? 'success' : 'outline'}>
                        {course.active ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          aria-label="Edit course"
                          onClick={() => {
                            setEditCourse({ college, course });
                            setEditCourseName(course.name);
                            setEditCourseCode(course.code);
                            setEditCourseStartDate(course.inductionStartDate ?? '');
                            setEditCourseEndDate(course.inductionEndDate ?? '');
                            setEditCourseError('');
                          }}
                        >
                          <Pencil />
                        </Button>
                        {course.active ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setDeactivateCourse({ college, course })}
                          >
                            Deactivate
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => void setCourseActive(course, true)}>
                            Activate
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title="Colleges"
        description="Manage colleges and their courses. Students register under a college and course; admin data is scoped to the selected course."
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="flex flex-1 flex-col gap-1.5">
          <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} disabled={creating} aria-invalid={!!createError} />
          {createError ? <p className="text-sm text-destructive">{createError}</p> : null}
        </div>
        <Button disabled={creating} onClick={() => void create()}>
          {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          {creating ? 'Adding…' : 'Add'}
        </Button>
        <TableSortSelect
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={onSort}
          onSetSort={setSort}
          onClear={() => setSort('name')}
          options={COLLEGE_SORT_OPTIONS}
          defaultLabel="Name"
        />
      </div>
      <TableSelectBar selection={selection}>
        <Button size="sm" variant="secondary" onClick={() => void bulkSetActive(true)}>
          <UserCog className="size-4" />
          Activate
        </Button>
        <Button size="sm" variant="destructive" onClick={() => setBulkDeactivateOpen(true)}>
          <UserX className="size-4" />
          Deactivate
        </Button>
        <Button size="sm" variant="destructive" onClick={() => setBulkDeleteOpen(true)}>
          <Trash2 className="size-4" />
          Delete
        </Button>
      </TableSelectBar>
      <ResponsiveRecordList
        table={
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead className="w-10">
                    <TableSelectCheckbox selection={selection} entityLabel="colleges" />
                  </TableHead>
                  <SortableHead label="Name" column="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                  <SortableHead label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <TableHead align="end">Courses</TableHead>
                  <TableHead className="w-52">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => (
                  <Fragment key={s.id}>
                    <TableRow>
                      <TableCell>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={expanded[s.id] ? 'Collapse courses' : 'Expand courses'}
                          onClick={() => toggleExpanded(s.id)}
                        >
                          {expanded[s.id] ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <Checkbox
                          checked={selection.selectedIds.has(s.id)}
                          onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                          aria-label={`Select ${s.name}`}
                        />
                      </TableCell>
                      <TableCell align="start" wrap className="font-medium">
                        {s.name}
                      </TableCell>
                      <TableCell>
                        <Badge variant={s.active ? 'success' : 'outline'}>{s.active ? 'Active' : 'Inactive'}</Badge>
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {s.courses?.length ?? 0}
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button
                            size="icon"
                            variant="outline"
                            aria-label="Edit college"
                            onClick={() => {
                              setEditTarget(s);
                              setEditName(s.name);
                              setEditError('');
                            }}
                          >
                            <Pencil />
                          </Button>
                          {s.active ? (
                            <Button size="sm" variant="outline" onClick={() => setDeactivateTarget(s)}>
                              Deactivate
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" onClick={() => void setActive(s, true)}>
                              Activate
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete ${s.name}`}
                            onClick={() => setDeleteTarget(s)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    {expanded[s.id] ? (
                      <TableRow key={`${s.id}-courses`}>
                        <TableCell colSpan={6} className="p-0">
                          {renderCourses(s)}
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
        }
        cards={
          <>
            <TableSelectPageLabel selection={selection} entityLabel="colleges" />
            {rows.map((s) => (
              <RecordCard key={s.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      checked={selection.selectedIds.has(s.id)}
                      onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                      aria-label={`Select ${s.name}`}
                    />
                    <p className="font-medium">{s.name}</p>
                  </div>
                  <Badge variant={s.active ? 'success' : 'outline'}>{s.active ? 'Active' : 'Inactive'}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">{s.courses?.length ?? 0} course(s)</p>
                <div className="flex justify-end gap-1">
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label="Edit college"
                    onClick={() => {
                      setEditTarget(s);
                      setEditName(s.name);
                      setEditError('');
                    }}
                  >
                    <Pencil />
                  </Button>
                  {s.active ? (
                    <Button size="sm" variant="outline" onClick={() => setDeactivateTarget(s)}>
                      Deactivate
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => void setActive(s, true)}>
                      Activate
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete ${s.name}`}
                    onClick={() => setDeleteTarget(s)}
                  >
                    <Trash2 />
                  </Button>
                </div>
                {renderCourses(s)}
              </RecordCard>
            ))}
          </>
        }
      />

      <Dialog
        open={!!editTarget}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) setEditTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit college</DialogTitle>
          </DialogHeader>
          <fieldset disabled={saving} className="contents">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="college-name">Name</Label>
              <Input id="college-name" value={editName} onChange={(e) => setEditName(e.target.value)} disabled={saving} aria-invalid={!!editError} />
              {editError ? <p className="text-sm text-destructive">{editError}</p> : null}
            </div>
          </fieldset>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={saving}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void saveEdit()}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
              {saving ? 'Saving changes…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!courseCollege}
        onOpenChange={(open) => {
          if (courseCreating) return;
          if (!open) setCourseCollege(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add course{courseCollege ? ` · ${courseCollege.name}` : ''}</DialogTitle>
          </DialogHeader>
          <fieldset disabled={courseCreating} className="contents">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="course-name">Name</Label>
                <Input id="course-name" value={courseName} onChange={(e) => setCourseName(e.target.value)} aria-invalid={!!courseCreateError} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="course-code">Code</Label>
                <Input id="course-code" value={courseCode} onChange={(e) => setCourseCode(e.target.value)} aria-invalid={!!courseCreateError} />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="course-start">Induction start</Label>
                  <Input id="course-start" type="date" value={courseStartDate} onChange={(e) => setCourseStartDate(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="course-end">Induction end</Label>
                  <Input id="course-end" type="date" value={courseEndDate} onChange={(e) => setCourseEndDate(e.target.value)} />
                </div>
              </div>
              {courseCreateError ? <p className="text-sm text-destructive">{courseCreateError}</p> : null}
            </div>
          </fieldset>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCourseCollege(null)} disabled={courseCreating}>
              Cancel
            </Button>
            <Button disabled={courseCreating} onClick={() => void createCourse()}>
              {courseCreating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              {courseCreating ? 'Adding…' : 'Add course'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!editCourse}
        onOpenChange={(open) => {
          if (courseSaving) return;
          if (!open) setEditCourse(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit course</DialogTitle>
          </DialogHeader>
          <fieldset disabled={courseSaving} className="contents">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-course-name">Name</Label>
                <Input id="edit-course-name" value={editCourseName} onChange={(e) => setEditCourseName(e.target.value)} aria-invalid={!!editCourseError} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-course-code">Code</Label>
                <Input id="edit-course-code" value={editCourseCode} onChange={(e) => setEditCourseCode(e.target.value)} aria-invalid={!!editCourseError} />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-course-start">Induction start</Label>
                  <Input id="edit-course-start" type="date" value={editCourseStartDate} onChange={(e) => setEditCourseStartDate(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-course-end">Induction end</Label>
                  <Input id="edit-course-end" type="date" value={editCourseEndDate} onChange={(e) => setEditCourseEndDate(e.target.value)} />
                </div>
              </div>
              {editCourseError ? <p className="text-sm text-destructive">{editCourseError}</p> : null}
            </div>
          </fieldset>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditCourse(null)} disabled={courseSaving}>
              Cancel
            </Button>
            <Button disabled={courseSaving} onClick={() => void saveCourseEdit()}>
              {courseSaving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
              {courseSaving ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deactivateTarget}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
        title="Deactivate college"
        description={`${deactivateTarget?.name ?? 'This college'} will no longer be available for new students.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => {
          if (deactivateTarget) void setActive(deactivateTarget, false);
        }}
      />

      <ConfirmDialog
        open={bulkDeactivateOpen}
        onOpenChange={setBulkDeactivateOpen}
        title="Deactivate selected colleges"
        description={`${selection.selectedCount} college${selection.selectedCount === 1 ? '' : 's'} will no longer be available for new students.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => void bulkSetActive(false)}
      />

      <ConfirmDialog
        open={!!deactivateCourse}
        onOpenChange={(open) => {
          if (!open) setDeactivateCourse(null);
        }}
        title="Deactivate course"
        description={`${deactivateCourse?.course.name ?? 'This course'} will no longer be available for registration or admin scope.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => {
          if (deactivateCourse) void setCourseActive(deactivateCourse.course, false);
        }}
      />

      <DeleteUserDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        kind="college"
        name={deleteTarget?.name ?? ''}
        collegeImpact={deleteImpact.data?.impact}
        loading={deleting || deleteImpact.isLoading}
        onConfirm={(password) => void deleteCollege(password)}
      />

      <DeleteUserDialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleting) setBulkDeleteOpen(false);
        }}
        kind="college"
        name={`${selection.selectedCount} selected college${selection.selectedCount === 1 ? '' : 's'}`}
        loading={deleting}
        onConfirm={(password) => void bulkDelete(password)}
      />
    </PageShell>
  );
}
