import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FilterX, KeyRound, Loader2, Pencil, Search, Trash2, Upload, UserCog, UserX, Eye } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPagination } from '@/components/admin-pagination';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { PasswordRequirements } from '@/components/password-requirements';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { ResetPasswordDialog } from '@/components/reset-password-dialog';
import { SortableHead } from '@/components/sortable-head';
import { TableSelectBar, TableSelectCheckbox, TableSelectPageLabel } from '@/components/table-select-bar';
import { TableSortSelect } from '@/components/table-sort-select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useDebounce } from '@/hooks/use-debounce';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useTableSort } from '@/hooks/use-table-sort';
import { FormatExportButtons } from '@/components/format-export-menu';
import { api, ApiError } from '@/lib/api';
import { downloadReportExport } from '@/lib/reports-export';

type Student = {
  id: string;
  fullName: string | null;
  email: string;
  collegeEmail: string | null;
  phone: string;
  isActive: boolean;
  isGhost?: boolean;
  specializationId: string | null;
  collegeId: string | null;
  groupId: string | null;
  chairmanVideoFilename: string | null;
  chairmanVideoUrl: string | null;
  chairmanVideoViewed: boolean;
  medicalCondition: string | null;
  group: { id: string; name: string } | null;
  specialization: { id: string; name: string } | null;
  college: { id: string; name: string } | null;
};

type Mapping = {
  id: string;
  firstNameKey: string;
  sourceType: 'FILE' | 'URL';
  filename: string | null;
  sourceUrl: string | null;
};

type Group = { id: string; name: string; code: string; active: boolean };
type Spec = { id: string; name: string; active: boolean };

const UNASSIGNED = '__unassigned__';
const VIDEO_NONE = '__none__';
const NO_CHANGE = '__no_change__';
const CLEAR = '__clear__';
const FILE_PREFIX = 'file:';
const LINK_PREFIX = 'link:';

function studentVideoValue(s: Pick<Student, 'chairmanVideoFilename' | 'chairmanVideoUrl'>, mappings: Mapping[]) {
  if (s.chairmanVideoFilename) return `${FILE_PREFIX}${s.chairmanVideoFilename}`;
  if (s.chairmanVideoUrl) {
    const mapped = mappings.find((v) => v.sourceType === 'URL' && v.sourceUrl === s.chairmanVideoUrl);
    return mapped ? `${LINK_PREFIX}${mapped.id}` : `url:${s.chairmanVideoUrl}`;
  }
  return VIDEO_NONE;
}

function assignmentPayload(value: string, mappings: Mapping[]) {
  if (value === VIDEO_NONE || value === CLEAR) {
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

function videoLabel(s: Pick<Student, 'chairmanVideoFilename' | 'chairmanVideoUrl'>) {
  if (s.chairmanVideoFilename) return s.chairmanVideoFilename;
  if (s.chairmanVideoUrl) return 'External link';
  return '—';
}

function hasDeclaredMedicalCondition(condition: string | null | undefined) {
  return Boolean(condition?.trim());
}

type EditForm = {
  fullName: string;
  email: string;
  collegeEmail: string;
  phone: string;
  specializationId: string;
  collegeId: string;
  groupId: string;
  chairmanVideo: string;
  chairmanVideoViewed: boolean;
  medicalCondition: string;
  isActive: boolean;
  password: string;
};

function toEditForm(s: Student, mappings: Mapping[]): EditForm {
  return {
    fullName: s.fullName ?? '',
    email: s.email,
    collegeEmail: s.collegeEmail ?? '',
    phone: s.phone,
    specializationId: s.specializationId ?? UNASSIGNED,
    collegeId: s.collegeId ?? UNASSIGNED,
    groupId: s.groupId ?? UNASSIGNED,
    chairmanVideo: studentVideoValue(s, mappings),
    chairmanVideoViewed: s.chairmanVideoViewed,
    medicalCondition: s.medicalCondition ?? '',
    isActive: s.isActive,
    password: '',
  };
}

type SortKey = 'name' | 'email' | 'phone' | 'specialization' | 'college' | 'group' | 'video' | 'status';

const STUDENT_SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'specialization', label: 'Specialization' },
  { value: 'college', label: 'College' },
  { value: 'group', label: 'Group' },
  { value: 'video', label: 'Video' },
  { value: 'status', label: 'Status' },
];

export function StudentsPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 1000).trim();
  const [groupFilter, setGroupFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>();
  const [editTarget, setEditTarget] = useState<Student | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Student | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkDeactivateOpen, setBulkDeactivateOpen] = useState(false);
  const [bulkGroupId, setBulkGroupId] = useState(NO_CHANGE);
  const [bulkSpecId, setBulkSpecId] = useState(NO_CHANGE);
  const [bulkCollegeId, setBulkCollegeId] = useState(NO_CHANGE);
  const [bulkStatus, setBulkStatus] = useState(NO_CHANGE);
  const [bulkVideo, setBulkVideo] = useState(NO_CHANGE);
  const [bulkViewed, setBulkViewed] = useState(NO_CHANGE);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [resetTarget, setResetTarget] = useState<Student | null>(null);
  const [resetting, setResetting] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    updated: number;
    skipped: number;
    errors: string[];
  } | null>(null);

  useEffect(() => {
    setPage(1);
  }, [searchQ, groupFilter, sortBy, sortDir]);

  const groups = useQuery({
    queryKey: ['groups-all'],
    queryFn: () => api<{ groups: Group[] }>('/api/groups/all'),
  });
  const specs = useQuery({
    queryKey: ['specs-all'],
    queryFn: () => api<{ specializations: Spec[] }>('/api/specializations/all'),
  });
  const colleges = useQuery({
    queryKey: ['colleges-all'],
    queryFn: () => api<{ colleges: Spec[] }>('/api/colleges/all'),
  });
  const files = useQuery({
    queryKey: ['chairman-files'],
    queryFn: () => api<{ files: string[] }>('/api/chairman/files'),
  });
  const mappings = useQuery({
    queryKey: ['chairman-videos'],
    queryFn: () => api<{ videos: Mapping[] }>('/api/chairman/videos'),
  });
  const list = useQuery({
    queryKey: ['students', searchQ, groupFilter, page, pageSize, sortBy, sortDir],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (searchQ) params.set('q', searchQ);
      if (groupFilter !== 'all') params.set('groupId', groupFilter);
      if (sortBy) {
        params.set('sortBy', sortBy);
        params.set('sortDir', sortDir);
      }
      return api<{ students: Student[]; total: number }>(`/api/students?${params}`);
    },
    placeholderData: keepPreviousData,
  });

  const students = list.data?.students ?? [];
  const total = list.data?.total ?? 0;
  const pageIds = useMemo(() => students.map((s) => s.id), [students]);
  const selection = useTableSelection({
    pageIds,
    fetchAllIds: async () => {
      const params = new URLSearchParams();
      if (searchQ) params.set('q', searchQ);
      if (groupFilter !== 'all') params.set('groupId', groupFilter);
      const result = await api<{ ids: string[]; total: number }>(`/api/students/ids?${params}`);
      return result.ids;
    },
    filterKey: `${searchQ}|${groupFilter}`,
    pageKey: `${page}|${pageSize}`,
    onFetchError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not select all students'),
  });
  const selectedIds = selection.selectedIds;
  const selectedCount = selection.selectedCount;
  const activeGroups = (groups.data?.groups ?? []).filter((g) => g.active);
  const activeSpecs = (specs.data?.specializations ?? []).filter((s) => s.active);
  const activeColleges = (colleges.data?.colleges ?? []).filter((s) => s.active);
  const videoFiles = files.data?.files ?? [];
  const videos = mappings.data?.videos ?? [];
  const urlMappings = videos.filter((v) => v.sourceType === 'URL' && v.sourceUrl);
  const editVideoFiles =
    form?.chairmanVideo.startsWith(FILE_PREFIX) &&
    !videoFiles.includes(form.chairmanVideo.slice(FILE_PREFIX.length))
      ? [form.chairmanVideo.slice(FILE_PREFIX.length), ...videoFiles]
      : videoFiles;

  async function patchStudent(id: string, body: Record<string, unknown>) {
    await api(`/api/students/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    await qc.invalidateQueries({ queryKey: ['students'] });
  }

  async function onSaveEdit() {
    if (!editTarget || !form) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        email: form.email.trim(),
        collegeEmail: form.collegeEmail.trim() || null,
        phone: form.phone.trim(),
        specializationId: form.specializationId === UNASSIGNED ? null : form.specializationId,
        collegeId: form.collegeId === UNASSIGNED ? null : form.collegeId,
        groupId: form.groupId === UNASSIGNED ? null : form.groupId,
        ...assignmentPayload(form.chairmanVideo, videos),
        chairmanVideoViewed: form.chairmanVideoViewed,
        medicalCondition: form.medicalCondition.trim() || null,
        isActive: form.isActive,
      };
      if (form.fullName.trim().length >= 2) body.fullName = form.fullName.trim();
      if (form.password.trim()) body.password = form.password.trim();
      await patchStudent(editTarget.id, body);
      toast.success('Student updated');
      setEditTarget(null);
      setForm(null);
      setResetConfirmOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  function requestSaveEdit() {
    if (!form) return;
    const nextErrors: Record<string, string> = {};
    if (form.fullName.trim().length < 2) nextErrors.fullName = 'Full name must be at least 2 characters.';
    if (!form.email.trim()) nextErrors.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (form.collegeEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.collegeEmail.trim())) {
      nextErrors.collegeEmail = 'Enter a valid college email address.';
    }
    if (form.phone.trim() && !/^\+?[0-9\s()-]{7,20}$/.test(form.phone.trim())) nextErrors.phone = 'Enter a valid phone number.';
    const nextPassword = form.password.trim();
    if (nextPassword && nextPassword.length < 8) nextErrors.password = 'New password must be at least 8 characters.';
    setEditErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    if (!nextPassword) {
      void onSaveEdit();
      return;
    }
    setResetConfirmOpen(true);
  }

  async function resolveFromName() {
    if (!editTarget || !form) return;
    setSaving(true);
    try {
      const updated = await api<{ student: Student }>(`/api/students/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ fullName: form.fullName.trim(), reResolveVideo: true }),
      });
      await qc.invalidateQueries({ queryKey: ['students'] });
      setForm({
        ...form,
        fullName: updated.student.fullName ?? form.fullName,
        chairmanVideo: studentVideoValue(updated.student, videos),
      });
      setEditTarget(updated.student);
      toast.success('Video resolved from first name');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Resolve failed');
    } finally {
      setSaving(false);
    }
  }

  async function onDeactivate() {
    if (!deactivateTarget) return;
    try {
      await patchStudent(deactivateTarget.id, { isActive: false });
      toast.success('Student deactivated');
      setDeactivateTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  async function deleteStudent(password: string) {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/students/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      toast.success('Student deleted');
      setDeleteTarget(null);
      await qc.invalidateQueries({ queryKey: ['students'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  const bulkHasChange =
    bulkGroupId !== NO_CHANGE ||
    bulkSpecId !== NO_CHANGE ||
    bulkCollegeId !== NO_CHANGE ||
    bulkStatus !== NO_CHANGE ||
    bulkVideo !== NO_CHANGE ||
    bulkViewed !== NO_CHANGE;

  async function onBulkEdit() {
    if (!bulkHasChange) return;
    setBulkSaving(true);
    try {
      const body: Record<string, unknown> = { ids: [...selectedIds] };
      if (bulkGroupId === CLEAR) body.groupId = null;
      else if (bulkGroupId !== NO_CHANGE) body.groupId = bulkGroupId;
      if (bulkSpecId === CLEAR) body.specializationId = null;
      else if (bulkSpecId !== NO_CHANGE) body.specializationId = bulkSpecId;
      if (bulkCollegeId === CLEAR) body.collegeId = null;
      else if (bulkCollegeId !== NO_CHANGE) body.collegeId = bulkCollegeId;
      if (bulkStatus !== NO_CHANGE) body.isActive = bulkStatus === 'active';
      if (bulkVideo === CLEAR) {
        body.chairmanVideoFilename = null;
        body.chairmanVideoUrl = null;
      } else if (bulkVideo !== NO_CHANGE) {
        Object.assign(body, assignmentPayload(bulkVideo, videos));
      }
      if (bulkViewed !== NO_CHANGE) body.chairmanVideoViewed = bulkViewed === 'viewed';
      const result = await api<{ updated: number }>('/api/students/bulk-update', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      await qc.invalidateQueries({ queryKey: ['students'] });
      toast.success(`Updated ${result.updated} student${result.updated === 1 ? '' : 's'}`);
      setBulkEditOpen(false);
      selection.clear();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Bulk update failed');
    } finally {
      setBulkSaving(false);
    }
  }

  async function onBulkDeactivate() {
    try {
      const result = await api<{ updated: number }>('/api/students/bulk-update', {
        method: 'POST',
        body: JSON.stringify({ ids: [...selectedIds], isActive: false }),
      });
      await qc.invalidateQueries({ queryKey: ['students'] });
      toast.success(`Deactivated ${result.updated} student${result.updated === 1 ? '' : 's'}`);
      setBulkDeactivateOpen(false);
      selection.clear();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Bulk update failed');
    }
  }

  const filtersActive = Boolean(q) || groupFilter !== 'all';

  async function importCollegeEmails(mode: 'overwrite' | 'unassigned') {
    if (!pendingImportFile) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', pendingImportFile);
      fd.append('mode', mode);
      const result = await api<{ updated: number; skipped: number; errors: string[] }>(
        '/api/students/college-email/import',
        { method: 'POST', body: fd },
      );
      await qc.invalidateQueries({ queryKey: ['students'] });
      setPendingImportFile(null);
      setImportResult(result);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Students"
        description="Search, edit, and bulk-update enrolled students."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() =>
                void (async () => {
                  try {
                    const blob = await api<Blob>('/api/students/college-email/sample.xlsx');
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'college-email-sample.xlsx';
                    a.click();
                    URL.revokeObjectURL(url);
                  } catch (err) {
                    toast.error(err instanceof ApiError ? err.message : 'Could not download sample');
                  }
                })()
              }
            >
              <Download className="size-4" />
              College email sample
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';
                input.onchange = () => {
                  const file = input.files?.[0];
                  if (file) setPendingImportFile(file);
                };
                input.click();
              }}
            >
              <Upload className="size-4" />
              Import college emails
            </Button>
            <FormatExportButtons
              onExport={(format) => downloadReportExport('students', format, 'student-roster')}
            />
          </div>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search name, email, phone"
            name="student-directory-filter"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select
          value={groupFilter}
          onValueChange={(value) => {
            setGroupFilter(value);
            setPage(1);
          }}
        >
          <SelectTrigger className="sm:w-52">
            <SelectValue placeholder="All groups" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">All groups</SelectItem>
              {(groups.data?.groups ?? []).map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <TableSortSelect
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={onSort}
          onSetSort={setSort}
          onClear={() => setSort('')}
          options={STUDENT_SORT_OPTIONS}
          defaultLabel="Newest first"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={!filtersActive}
          aria-label="Clear filters"
          title="Clear filters"
          onClick={() => {
            setQ('');
            setGroupFilter('all');
            setPage(1);
          }}
        >
          <FilterX className="size-4" />
        </Button>
      </div>

      <TableSelectBar selection={selection}>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setBulkGroupId(NO_CHANGE);
                setBulkSpecId(NO_CHANGE);
                setBulkCollegeId(NO_CHANGE);
                setBulkStatus(NO_CHANGE);
                setBulkVideo(NO_CHANGE);
                setBulkViewed(NO_CHANGE);
                setBulkEditOpen(true);
              }}
            >
              <Pencil className="size-4" />
              <span className="hidden sm:inline">Edit selected</span>
            </Button>
            <Button size="sm" variant="destructive" onClick={() => setBulkDeactivateOpen(true)}>
              <UserX className="size-4" />
              <span className="hidden sm:inline">Deactivate</span>
            </Button>
      </TableSelectBar>

      <ResponsiveRecordList
        table={
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <TableSelectCheckbox selection={selection} entityLabel="students" />
                  </TableHead>
                  <SortableHead label="Name" column="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <SortableHead label="Email" column="email" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <TableHead className="hidden lg:table-cell">College email</TableHead>
                  <SortableHead
                    label="Phone"
                    column="phone"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSort}
                    className="hidden md:table-cell"
                  />
                  <SortableHead
                    label="Specialization"
                    column="specialization"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSort}
                    className="hidden lg:table-cell"
                  />
                  <SortableHead
                    label="College"
                    column="college"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSort}
                    className="hidden xl:table-cell"
                  />
                  <SortableHead label="Group" column="group" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <SortableHead
                    label="Video"
                    column="video"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSort}
                    className="hidden xl:table-cell"
                  />
                  <TableHead className="hidden lg:table-cell">Medical</TableHead>
                  <SortableHead label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <TableHead className="w-28" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.isPending
                  ? Array.from({ length: 6 }).map((_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={12}>
                          <Skeleton className="h-8 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : students.map((s) => (
                      <TableRow key={s.id}>
                          <TableCell>
                            <Checkbox
                              checked={selectedIds.has(s.id)}
                              onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                              aria-label={`Select ${s.fullName ?? s.email}`}
                            />
                          </TableCell>
                        <TableCell className="font-medium">{s.fullName ?? '—'}</TableCell>
                        <TableCell>{s.email}</TableCell>
                        <TableCell className="hidden lg:table-cell">{s.collegeEmail ?? '—'}</TableCell>
                        <TableCell className="hidden md:table-cell">{s.phone}</TableCell>
                        <TableCell className="hidden lg:table-cell">{s.specialization?.name ?? '—'}</TableCell>
                        <TableCell className="hidden xl:table-cell">{s.college?.name ?? '—'}</TableCell>
                        <TableCell>{s.group?.name ?? '—'}</TableCell>
                        <TableCell className="hidden xl:table-cell">{videoLabel(s)}</TableCell>
                        <TableCell className="hidden lg:table-cell">
                          {hasDeclaredMedicalCondition(s.medicalCondition) ? 'Yes' : 'No'}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1">
                            {s.isGhost ? <Badge variant="warning">Test</Badge> : null}
                            <Badge variant={s.isActive ? 'success' : 'outline'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex justify-end gap-1">
                            <Button size="icon" variant="outline" aria-label="View student" asChild>
                              <Link to={`/admin/students/${s.id}`}>
                                <Eye />
                              </Link>
                            </Button>
                            <Button
                              size="icon"
                              variant="outline"
                              aria-label="Reset password"
                              onClick={() => setResetTarget(s)}
                            >
                              <KeyRound />
                            </Button>
                            <Button
                              size="icon"
                              variant="outline"
                              aria-label="Edit student"
                              onClick={() => {
                                setEditTarget(s);
                                setForm(toEditForm(s, videos));
                                setEditErrors({});
                              }}
                            >
                              <Pencil />
                            </Button>
                            {s.isActive ? (
                              <Button
                                size="icon"
                                variant="outline"
                                aria-label="Deactivate student"
                                onClick={() => setDeactivateTarget(s)}
                              >
                                <UserX />
                              </Button>
                            ) : (
                              <Button
                                size="icon"
                                variant="outline"
                                aria-label="Activate student"
                                onClick={() =>
                                  void patchStudent(s.id, { isActive: true })
                                    .then(() => toast.success('Student activated'))
                                    .catch((err) =>
                                      toast.error(err instanceof ApiError ? err.message : 'Update failed'),
                                    )
                                }
                              >
                                <UserCog />
                              </Button>
                            )}
                            <Button
                              size="icon"
                              variant="outline"
                              aria-label="Delete student"
                              onClick={() => setDeleteTarget(s)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
              </TableBody>
            </Table>
          </div>
        }
        cards={
          <>
            {pageIds.length > 0 ? (
              <TableSelectPageLabel selection={selection} entityLabel="students" />
            ) : null}
            {list.isPending
            ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)
            : students.map((s) => (
                <RecordCard key={s.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <Checkbox
                          checked={selectedIds.has(s.id)}
                          onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                          aria-label={`Select ${s.fullName ?? s.email}`}
                        />
                      <div>
                        <p className="font-medium">{s.fullName ?? '—'}</p>
                        <p className="text-xs text-muted-foreground">{s.email}</p>
                        {s.collegeEmail ? (
                          <p className="text-xs text-muted-foreground">College: {s.collegeEmail}</p>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {s.isGhost ? <Badge variant="warning">Test</Badge> : null}
                      <Badge variant={s.isActive ? 'success' : 'outline'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground">{s.group?.name ?? 'No group'}</p>
                  <p className="text-sm text-muted-foreground">{s.college?.name ?? 'No college'}</p>
                  <p className="text-sm text-muted-foreground">
                    Medical: {hasDeclaredMedicalCondition(s.medicalCondition) ? 'Yes' : 'No'}
                  </p>
                  <div className="flex justify-end gap-1">
                    <Button size="icon" variant="outline" aria-label="View student" asChild>
                      <Link to={`/admin/students/${s.id}`}>
                        <Eye />
                      </Link>
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="Reset password"
                      onClick={() => setResetTarget(s)}
                    >
                      <KeyRound />
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="Edit student"
                      onClick={() => {
                        setEditTarget(s);
                        setForm(toEditForm(s, videos));
                        setEditErrors({});
                      }}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="Delete student"
                      onClick={() => setDeleteTarget(s)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </RecordCard>
              ))
            }
          </>
        }
      />

      {!list.isPending && students.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          {filtersActive ? 'No students match these filters.' : 'No students yet.'}
        </p>
      ) : null}

      <AdminPagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        onPageSizeChange={(next) => {
          setPageSize(next);
          setPage(1);
        }}
      />

      <Dialog
        open={!!editTarget}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) {
            setEditTarget(null);
            setForm(null);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit student</DialogTitle>
          </DialogHeader>
          {form ? (
            <fieldset disabled={saving} className="contents">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-name">Full name</Label>
                <Input
                  id="edit-name"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  disabled={saving}
                  aria-invalid={!!editErrors.fullName}
                />
                {editErrors.fullName ? <p className="text-sm text-destructive">{editErrors.fullName}</p> : null}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-email">Email</Label>
                  <Input
                    id="edit-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    disabled={saving}
                    aria-invalid={!!editErrors.email}
                  />
                  {editErrors.email ? <p className="text-sm text-destructive">{editErrors.email}</p> : null}
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-college-email">College email</Label>
                  <Input
                    id="edit-college-email"
                    type="email"
                    value={form.collegeEmail}
                    onChange={(e) => setForm({ ...form, collegeEmail: e.target.value })}
                    disabled={saving}
                    aria-invalid={!!editErrors.collegeEmail}
                  />
                  {editErrors.collegeEmail ? (
                    <p className="text-sm text-destructive">{editErrors.collegeEmail}</p>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-phone">Phone</Label>
                  <Input
                    id="edit-phone"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    disabled={saving}
                    aria-invalid={!!editErrors.phone}
                  />
                  {editErrors.phone ? <p className="text-sm text-destructive">{editErrors.phone}</p> : null}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Specialization</Label>
                <Select
                  disabled={saving}
                  value={form.specializationId}
                  onValueChange={(value) => setForm({ ...form, specializationId: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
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
                <Label>College</Label>
                <Select
                  disabled={saving}
                  value={form.collegeId}
                  onValueChange={(value) => setForm({ ...form, collegeId: value })}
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
                <Label>Group</Label>
                <Select disabled={saving} value={form.groupId} onValueChange={(value) => setForm({ ...form, groupId: value })}>
                  <SelectTrigger>
                    <SelectValue />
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
                    disabled={saving}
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
                          <SelectItem key={`${FILE_PREFIX}${file}`} value={`${FILE_PREFIX}${file}`}>
                            {file}
                          </SelectItem>
                        ))}
                        {urlMappings.map((v) => (
                          <SelectItem key={`${LINK_PREFIX}${v.id}`} value={`${LINK_PREFIX}${v.id}`}>
                            {v.firstNameKey} (link)
                          </SelectItem>
                        ))}
                        {form.chairmanVideo.startsWith('url:') ? (
                          <SelectItem value={form.chairmanVideo}>{form.chairmanVideo.slice(4)}</SelectItem>
                        ) : null}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" disabled={saving || !form.fullName.trim()} onClick={() => void resolveFromName()}>
                    Resolve from name
                  </Button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  disabled={saving}
                  checked={form.chairmanVideoViewed}
                  onCheckedChange={(checked) => setForm({ ...form, chairmanVideoViewed: checked === true })}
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
                  disabled={saving}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Status</Label>
                <Select
                  disabled={saving}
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
                  disabled={saving}
                  aria-invalid={!!editErrors.password}
                />
                {editErrors.password ? <p className="text-sm text-destructive">{editErrors.password}</p> : null}
                {form.password ? <PasswordRequirements password={form.password} /> : null}
              </div>
            </div>
            </fieldset>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={saving}>
              Cancel
            </Button>
            <Button disabled={saving || !form} onClick={() => requestSaveEdit()}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
              {saving ? 'Saving changes…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkEditOpen} onOpenChange={(next) => { if (!bulkSaving) setBulkEditOpen(next); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit {selectedCount} selected</DialogTitle>
          </DialogHeader>
          <fieldset disabled={bulkSaving} className="contents">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label>Group</Label>
              <Select disabled={bulkSaving} value={bulkGroupId} onValueChange={setBulkGroupId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={NO_CHANGE}>No change</SelectItem>
                    <SelectItem value={CLEAR}>Unassigned</SelectItem>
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
              <Label>Specialization</Label>
              <Select disabled={bulkSaving} value={bulkSpecId} onValueChange={setBulkSpecId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={NO_CHANGE}>No change</SelectItem>
                    <SelectItem value={CLEAR}>Unassigned</SelectItem>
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
              <Label>College</Label>
              <Select disabled={bulkSaving} value={bulkCollegeId} onValueChange={setBulkCollegeId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={NO_CHANGE}>No change</SelectItem>
                    <SelectItem value={CLEAR}>Unassigned</SelectItem>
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
              <Label>Status</Label>
              <Select disabled={bulkSaving} value={bulkStatus} onValueChange={setBulkStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={NO_CHANGE}>No change</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Chairman video</Label>
              <Select disabled={bulkSaving} value={bulkVideo} onValueChange={setBulkVideo}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={NO_CHANGE}>No change</SelectItem>
                    <SelectItem value={CLEAR}>Clear video</SelectItem>
                    {videoFiles.map((file) => (
                      <SelectItem key={`${FILE_PREFIX}${file}`} value={`${FILE_PREFIX}${file}`}>
                        {file}
                      </SelectItem>
                    ))}
                    {urlMappings.map((v) => (
                      <SelectItem key={`${LINK_PREFIX}${v.id}`} value={`${LINK_PREFIX}${v.id}`}>
                        {v.firstNameKey} (link)
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Video viewed</Label>
              <Select disabled={bulkSaving} value={bulkViewed} onValueChange={setBulkViewed}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={NO_CHANGE}>No change</SelectItem>
                    <SelectItem value="viewed">Mark viewed</SelectItem>
                    <SelectItem value="unviewed">Require re-watch</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
          </fieldset>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkEditOpen(false)} disabled={bulkSaving}>
              Cancel
            </Button>
            <Button disabled={!bulkHasChange || bulkSaving} onClick={() => void onBulkEdit()}>
              {bulkSaving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
              {bulkSaving ? 'Applying changes…' : 'Apply'}
            </Button>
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
        onConfirm={() => void onSaveEdit()}
      />

      <ConfirmDialog
        open={!!deactivateTarget}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
        title="Deactivate student"
        description={`${deactivateTarget?.fullName ?? deactivateTarget?.email ?? 'This student'} will no longer be able to sign in.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => void onDeactivate()}
      />

      <DeleteUserDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        kind="student"
        name={deleteTarget?.fullName ?? deleteTarget?.email ?? ''}
        email={deleteTarget?.email ?? ''}
        loading={deleting}
        onConfirm={(password) => void deleteStudent(password)}
      />

      <ConfirmDialog
        open={bulkDeactivateOpen}
        onOpenChange={setBulkDeactivateOpen}
        title="Deactivate selected students"
        description={`${selectedCount} student${selectedCount === 1 ? '' : 's'} will no longer be able to sign in.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => void onBulkDeactivate()}
      />

      <ResetPasswordDialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
        title={resetTarget ? `Reset password for ${resetTarget.fullName ?? resetTarget.email}` : 'Reset password'}
        description="They will be signed out of existing sessions."
        saving={resetting}
        onSubmit={async (payload) => {
          if (!resetTarget) return;
          setResetting(true);
          try {
            await api(`/api/students/${resetTarget.id}/password`, {
              method: 'POST',
              body: JSON.stringify(payload),
            });
            toast.success('Password reset');
            setResetTarget(null);
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : 'Reset failed');
          } finally {
            setResetting(false);
          }
        }}
      />

      <AlertDialog
        open={!!pendingImportFile}
        onOpenChange={(open) => {
          if (importing) return;
          if (!open) setPendingImportFile(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import college emails</AlertDialogTitle>
            <AlertDialogDescription>
              Match rows on login email from {pendingImportFile?.name ?? 'the spreadsheet'}. Overwrite
              updates college email even when it is already filled. Pass only fills empty college emails.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-wrap">
            <AlertDialogCancel disabled={importing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="outline"
              disabled={importing}
              onClick={(e) => {
                e.preventDefault();
                void importCollegeEmails('unassigned');
              }}
            >
              {importing ? <Loader2 className="size-4 animate-spin" /> : null}
              Pass
            </AlertDialogAction>
            <AlertDialogAction
              disabled={importing}
              onClick={(e) => {
                e.preventDefault();
                void importCollegeEmails('overwrite');
              }}
            >
              {importing ? <Loader2 className="size-4 animate-spin" /> : null}
              Overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!importResult} onOpenChange={(open) => !open && setImportResult(null)}>
        <DialogContent>
          {importResult ? (
            <>
              <DialogHeader>
                <DialogTitle>College email import</DialogTitle>
                <DialogDescription>
                  Updated {importResult.updated}, skipped {importResult.skipped}
                  {importResult.errors.length ? `, ${importResult.errors.length} issue${importResult.errors.length === 1 ? '' : 's'}` : ''}.
                </DialogDescription>
              </DialogHeader>
              {importResult.errors.length > 0 ? (
                <ul className="max-h-60 list-disc overflow-auto pl-5 text-sm text-muted-foreground">
                  {importResult.errors.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
