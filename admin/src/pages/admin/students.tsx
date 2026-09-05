import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Columns3, Download, Eye, FilterX, KeyRound, Loader2, Pencil, Search, Upload, UserCog, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPagination } from '@/components/admin-pagination';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { ConfigureColumnsDialog } from '@/components/configure-columns-dialog';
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
import {
  FILE_PREFIX,
  LINK_PREFIX,
  StudentEditDialog,
  VIDEO_CLEAR,
  assignmentPayload,
} from '@/components/student-edit-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useColumnConfig, type ColumnOption } from '@/hooks/use-column-config';
import { useDebounce } from '@/hooks/use-debounce';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useTableSort } from '@/hooks/use-table-sort';
import { FormatExportButtons } from '@/components/format-export-menu';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';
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
  courseId: string | null;
  groupId: string | null;
  chairmanVideoFilename: string | null;
  chairmanVideoUrl: string | null;
  chairmanVideoViewed: boolean;
  medicalCondition: string | null;
  group: { id: string; name: string } | null;
  specialization: { id: string; name: string } | null;
  college: { id: string; name: string } | null;
  course: { id: string; name: string; code: string } | null;
  createdAt: string;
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
type CollegeOption = {
  id: string;
  name: string;
  active: boolean;
  courses: { id: string; name: string; code: string; active: boolean }[];
};

const NO_CHANGE = '__no_change__';
const CLEAR = VIDEO_CLEAR;

function videoLabel(s: Pick<Student, 'chairmanVideoFilename' | 'chairmanVideoUrl'>) {
  if (s.chairmanVideoFilename) return s.chairmanVideoFilename;
  if (s.chairmanVideoUrl) return 'External link';
  return '—';
}

function hasDeclaredMedicalCondition(condition: string | null | undefined) {
  return Boolean(condition?.trim());
}

type SortKey = 'name' | 'email' | 'phone' | 'specialization' | 'college' | 'group' | 'video' | 'status' | 'registered';

const STUDENT_COLUMNS: ColumnOption[] = [
  { id: 'name', label: 'Name', locked: true },
  { id: 'email', label: 'Email' },
  { id: 'collegeEmail', label: 'College email' },
  { id: 'phone', label: 'Phone' },
  { id: 'specialization', label: 'Specialization' },
  { id: 'college', label: 'College' },
  { id: 'group', label: 'Group' },
  { id: 'video', label: 'Video' },
  { id: 'medical', label: 'Medical' },
  { id: 'status', label: 'Status' },
  { id: 'registered', label: 'Registered' },
  { id: 'actions', label: 'Actions', locked: true },
];

const STUDENT_COLUMN_DEFAULTS = STUDENT_COLUMNS.map((column) => column.id);

const STUDENT_SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'specialization', label: 'Specialization' },
  { value: 'college', label: 'College' },
  { value: 'group', label: 'Group' },
  { value: 'video', label: 'Video' },
  { value: 'status', label: 'Status' },
  { value: 'registered', label: 'Registered' },
];

export function StudentsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 1000).trim();
  const [groupFilter, setGroupFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>();
  const [editTarget, setEditTarget] = useState<Student | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<Student | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkDeactivateOpen, setBulkDeactivateOpen] = useState(false);
  const [bulkGroupId, setBulkGroupId] = useState(NO_CHANGE);
  const [bulkSpecId, setBulkSpecId] = useState(NO_CHANGE);
  const [bulkCollegeId, setBulkCollegeId] = useState(NO_CHANGE);
  const [bulkCourseId, setBulkCourseId] = useState(NO_CHANGE);
  const [bulkStatus, setBulkStatus] = useState(NO_CHANGE);
  const [bulkVideo, setBulkVideo] = useState(NO_CHANGE);
  const [bulkViewed, setBulkViewed] = useState(NO_CHANGE);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [resetTarget, setResetTarget] = useState<Student | null>(null);
  const [resetting, setResetting] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    updated: number;
    skipped: number;
    errors: string[];
  } | null>(null);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const columnConfig = useColumnConfig('disha.admin.columns.students', STUDENT_COLUMNS, STUDENT_COLUMN_DEFAULTS);
  const col = columnConfig.isVisible;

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
    queryFn: () => api<{ colleges: CollegeOption[] }>('/api/colleges/all'),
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
  const bulkCollege =
    bulkCollegeId !== NO_CHANGE && bulkCollegeId !== CLEAR
      ? activeColleges.find((c) => c.id === bulkCollegeId)
      : undefined;
  const bulkCourses = (bulkCollege?.courses ?? []).filter((c) => c.active);
  const videoFiles = files.data?.files ?? [];
  const videos = mappings.data?.videos ?? [];
  const urlMappings = videos.filter((v) => v.sourceType === 'URL' && v.sourceUrl);

  async function patchStudent(id: string, body: Record<string, unknown>) {
    await api(`/api/students/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    await qc.invalidateQueries({ queryKey: ['students'] });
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
      setEditTarget(null);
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
    bulkCourseId !== NO_CHANGE ||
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
      if (bulkCourseId === CLEAR) body.courseId = null;
      else if (bulkCourseId !== NO_CHANGE) body.courseId = bulkCourseId;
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
    <PageShell>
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

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="w-full pl-9"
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
        <Button type="button" variant="outline" onClick={() => setColumnsOpen(true)}>
          <Columns3 className="size-4" />
          Columns
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0"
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
              Edit selected
            </Button>
            <Button size="sm" variant="destructive" onClick={() => setBulkDeactivateOpen(true)}>
              <UserX className="size-4" />
              Deactivate
            </Button>
      </TableSelectBar>

      <div className="min-w-0 w-full">
      <ResponsiveRecordList
        table={
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <TableSelectCheckbox selection={selection} entityLabel="students" />
                  </TableHead>
                  {col('name') ? (
                    <SortableHead
                      label="Name"
                      column="name"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="start"
                    />
                  ) : null}
                  {col('email') ? (
                    <SortableHead
                      label="Email"
                      column="email"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="start"
                    />
                  ) : null}
                  {col('collegeEmail') ? <TableHead align="start">College email</TableHead> : null}
                  {col('phone') ? (
                    <SortableHead
                      label="Phone"
                      column="phone"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="start"
                    />
                  ) : null}
                  {col('specialization') ? (
                    <SortableHead
                      label="Specialization"
                      column="specialization"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="start"
                    />
                  ) : null}
                  {col('college') ? (
                    <SortableHead
                      label="College"
                      column="college"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="start"
                    />
                  ) : null}
                  {col('group') ? (
                    <SortableHead
                      label="Group"
                      column="group"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="start"
                    />
                  ) : null}
                  {col('video') ? (
                    <SortableHead
                      label="Video"
                      column="video"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="start"
                    />
                  ) : null}
                  {col('medical') ? <TableHead>Medical</TableHead> : null}
                  {col('status') ? (
                    <SortableHead label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  ) : null}
                  {col('registered') ? (
                    <SortableHead
                      label="Registered"
                      column="registered"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="start"
                    />
                  ) : null}
                  {col('actions') ? <TableHead className="w-28">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.isPending
                  ? Array.from({ length: 6 }).map((_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={1 + columnConfig.visible.size}>
                          <Skeleton className="h-8 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : students.map((s) => (
                      <TableRow
                        key={s.id}
                        className="cursor-pointer"
                        onClick={() => navigate(`/admin/students/${s.id}`)}
                      >
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={selectedIds.has(s.id)}
                              onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                              aria-label={`Select ${s.fullName ?? s.email}`}
                            />
                          </TableCell>
                        {col('name') ? (
                          <TableCell align="start" wrap className="font-medium">
                            {s.fullName ?? '—'}
                          </TableCell>
                        ) : null}
                        {col('email') ? (
                          <TableCell align="start" wrap>
                            {s.email}
                          </TableCell>
                        ) : null}
                        {col('collegeEmail') ? (
                          <TableCell align="start" wrap>
                            {s.collegeEmail ?? '—'}
                          </TableCell>
                        ) : null}
                        {col('phone') ? (
                          <TableCell align="start" wrap>
                            {s.phone}
                          </TableCell>
                        ) : null}
                        {col('specialization') ? (
                          <TableCell align="start" wrap>
                            {s.specialization?.name ?? '—'}
                          </TableCell>
                        ) : null}
                        {col('college') ? (
                          <TableCell align="start" wrap>
                            {s.college?.name ?? '—'}
                          </TableCell>
                        ) : null}
                        {col('group') ? (
                          <TableCell align="start" wrap>
                            {s.group?.name ?? '—'}
                          </TableCell>
                        ) : null}
                        {col('video') ? (
                          <TableCell align="start" wrap>
                            {videoLabel(s)}
                          </TableCell>
                        ) : null}
                        {col('medical') ? (
                          <TableCell>{hasDeclaredMedicalCondition(s.medicalCondition) ? 'Yes' : 'No'}</TableCell>
                        ) : null}
                        {col('status') ? (
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1">
                              {s.isGhost ? <Badge variant="warning">Test</Badge> : null}
                              <Badge variant={s.isActive ? 'success' : 'outline'}>
                                {s.isActive ? 'Active' : 'Inactive'}
                              </Badge>
                            </div>
                          </TableCell>
                        ) : null}
                        {col('registered') ? (
                          <TableCell align="start">
                            {s.createdAt ? formatDisplayDate(s.createdAt) : '—'}
                          </TableCell>
                        ) : null}
                        {col('actions') ? (
                        <TableCell onClick={(e) => e.stopPropagation()}>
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
                              onClick={() => setEditTarget(s)}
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
                          </div>
                        </TableCell>
                        ) : null}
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
                <RecordCard key={s.id} onClick={() => navigate(`/admin/students/${s.id}`)}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={selectedIds.has(s.id)}
                            onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                            aria-label={`Select ${s.fullName ?? s.email}`}
                          />
                        </span>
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
                  <p className="text-sm text-muted-foreground">
                    Registered: {s.createdAt ? formatDisplayDate(s.createdAt) : '—'}
                  </p>
                  <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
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
                      onClick={() => setEditTarget(s)}
                    >
                      <Pencil />
                    </Button>
                  </div>
                </RecordCard>
              ))
            }
          </>
        }
      />

      </div>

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

      <StudentEditDialog
        student={editTarget}
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
        onDelete={() => {
          if (editTarget) setDeleteTarget(editTarget);
        }}
      />

      <ConfigureColumnsDialog
        open={columnsOpen}
        onOpenChange={setColumnsOpen}
        columns={STUDENT_COLUMNS}
        visible={columnConfig.visible}
        defaultVisible={STUDENT_COLUMN_DEFAULTS}
        onApply={columnConfig.setVisible}
      />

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
              <Select
                disabled={bulkSaving}
                value={bulkCollegeId}
                onValueChange={(value) => {
                  setBulkCollegeId(value);
                  setBulkCourseId(NO_CHANGE);
                }}
              >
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
              <Label>Course</Label>
              <Select
                disabled={bulkSaving || bulkCollegeId === NO_CHANGE || bulkCollegeId === CLEAR || bulkCourses.length === 0}
                value={bulkCourseId}
                onValueChange={setBulkCourseId}
              >
                <SelectTrigger>
                  <SelectValue placeholder={bulkCollegeId === NO_CHANGE ? 'Set college first' : 'Select course'} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={NO_CHANGE}>No change</SelectItem>
                    <SelectItem value={CLEAR}>Unassigned</SelectItem>
                    {bulkCourses.map((course) => (
                      <SelectItem key={course.id} value={course.id}>
                        {course.name} ({course.code})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Changing college or course clears group and specialization for selected students.
              </p>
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
    </PageShell>
  );
}
