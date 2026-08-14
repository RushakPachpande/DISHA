import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, FilterX, Loader2, Pencil, Search, UserCog, UserX, X, Eye } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPagination } from '@/components/admin-pagination';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { PasswordRequirements } from '@/components/password-requirements';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/use-debounce';
import { api, ApiError } from '@/lib/api';

type Student = {
  id: string;
  fullName: string | null;
  email: string;
  phone: string;
  isActive: boolean;
  specializationId: string | null;
  groupId: string | null;
  chairmanVideoFilename: string | null;
  chairmanVideoUrl: string | null;
  chairmanVideoViewed: boolean;
  group: { id: string; name: string } | null;
  specialization: { id: string; name: string } | null;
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

type EditForm = {
  fullName: string;
  email: string;
  phone: string;
  specializationId: string;
  groupId: string;
  chairmanVideo: string;
  chairmanVideoViewed: boolean;
  isActive: boolean;
  password: string;
};

function toEditForm(s: Student, mappings: Mapping[]): EditForm {
  return {
    fullName: s.fullName ?? '',
    email: s.email,
    phone: s.phone,
    specializationId: s.specializationId ?? UNASSIGNED,
    groupId: s.groupId ?? UNASSIGNED,
    chairmanVideo: studentVideoValue(s, mappings),
    chairmanVideoViewed: s.chairmanVideoViewed,
    isActive: s.isActive,
    password: '',
  };
}

type SortKey = 'name' | 'email' | 'phone' | 'specialization' | 'group' | 'video' | 'status';
type SelectScope = 'none' | 'page' | 'all';

function SortableHead({
  label,
  column,
  sortBy,
  sortDir,
  onSort,
  className,
}: {
  label: string;
  column: SortKey;
  sortBy: SortKey | '';
  sortDir: 'asc' | 'desc';
  onSort: (column: SortKey) => void;
  className?: string;
}) {
  const active = sortBy === column;
  return (
    <TableHead className={className}>
      <button
        type="button"
        className="inline-flex items-center gap-1 font-medium hover:text-foreground"
        onClick={() => onSort(column)}
      >
        {label}
        {active ? (
          sortDir === 'asc' ? (
            <ArrowUp className="size-3.5" />
          ) : (
            <ArrowDown className="size-3.5" />
          )
        ) : (
          <ArrowUpDown className="size-3.5 opacity-40" />
        )}
      </button>
    </TableHead>
  );
}

export function StudentsPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 1000).trim();
  const [groupFilter, setGroupFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sortBy, setSortBy] = useState<SortKey | ''>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectScope, setSelectScope] = useState<SelectScope>('none');
  const [selectingAll, setSelectingAll] = useState(false);
  const [editTarget, setEditTarget] = useState<Student | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Student | null>(null);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkDeactivateOpen, setBulkDeactivateOpen] = useState(false);
  const [bulkGroupId, setBulkGroupId] = useState(NO_CHANGE);
  const [bulkSpecId, setBulkSpecId] = useState(NO_CHANGE);
  const [bulkStatus, setBulkStatus] = useState(NO_CHANGE);
  const [bulkVideo, setBulkVideo] = useState(NO_CHANGE);
  const [bulkViewed, setBulkViewed] = useState(NO_CHANGE);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  useEffect(() => {
    setPage(1);
  }, [searchQ, groupFilter, sortBy, sortDir]);

  useEffect(() => {
    setSelectedIds(new Set());
    setSelectScope('none');
  }, [searchQ, groupFilter]);

  useEffect(() => {
    setSelectScope((scope) => (scope === 'page' ? 'none' : scope));
  }, [page, pageSize]);

  const groups = useQuery({
    queryKey: ['groups-all'],
    queryFn: () => api<{ groups: Group[] }>('/api/groups/all'),
  });
  const specs = useQuery({
    queryKey: ['specs-all'],
    queryFn: () => api<{ specializations: Spec[] }>('/api/specializations/all'),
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
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const somePageSelected = pageIds.some((id) => selectedIds.has(id));
  const selectedCount = selectedIds.size;
  const activeGroups = (groups.data?.groups ?? []).filter((g) => g.active);
  const activeSpecs = (specs.data?.specializations ?? []).filter((s) => s.active);
  const videoFiles = files.data?.files ?? [];
  const videos = mappings.data?.videos ?? [];
  const urlMappings = videos.filter((v) => v.sourceType === 'URL' && v.sourceUrl);
  const editVideoFiles =
    form?.chairmanVideo.startsWith(FILE_PREFIX) &&
    !videoFiles.includes(form.chairmanVideo.slice(FILE_PREFIX.length))
      ? [form.chairmanVideo.slice(FILE_PREFIX.length), ...videoFiles]
      : videoFiles;

  const allMatchingSelected = selectScope === 'all' && selectedCount > 0;
  const headerChecked: boolean | 'indeterminate' =
    selectScope === 'all' ? true : selectedCount > 0 ? 'indeterminate' : false;

  function onSort(column: SortKey) {
    if (sortBy === column) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir('asc');
    }
    setPage(1);
  }

  function filterParams() {
    const params = new URLSearchParams();
    if (searchQ) params.set('q', searchQ);
    if (groupFilter !== 'all') params.set('groupId', groupFilter);
    return params;
  }

  async function cycleHeaderSelect() {
    if (selectScope === 'all') {
      setSelectedIds(new Set());
      setSelectScope('none');
      return;
    }
    if (selectScope === 'page') {
      setSelectingAll(true);
      try {
        const result = await api<{ ids: string[]; total: number }>(`/api/students/ids?${filterParams()}`);
        setSelectedIds(new Set(result.ids));
        setSelectScope('all');
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Could not select all students');
      } finally {
        setSelectingAll(false);
      }
      return;
    }
    setSelectedIds(new Set(pageIds));
    setSelectScope('page');
  }

  function togglePage() {
    void cycleHeaderSelect();
  }

  function toggleOne(id: string, checked: boolean) {
    setSelectScope('none');
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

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
        phone: form.phone.trim(),
        specializationId: form.specializationId === UNASSIGNED ? null : form.specializationId,
        groupId: form.groupId === UNASSIGNED ? null : form.groupId,
        ...assignmentPayload(form.chairmanVideo, videos),
        chairmanVideoViewed: form.chairmanVideoViewed,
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
    const nextPassword = form.password.trim();
    if (!nextPassword) {
      void onSaveEdit();
      return;
    }
    if (nextPassword.length < 8) {
      toast.error('New password must be at least 8 characters.');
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

  const bulkHasChange =
    bulkGroupId !== NO_CHANGE ||
    bulkSpecId !== NO_CHANGE ||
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
      setSelectedIds(new Set());
      setSelectScope('none');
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
      setSelectedIds(new Set());
      setSelectScope('none');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Bulk update failed');
    }
  }

  const filtersActive = Boolean(q) || groupFilter !== 'all';

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Students" description="Search, edit, and bulk-update enrolled students." />

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search name, email, phone"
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
        <Select
          value={sortBy || 'default'}
          onValueChange={(value) => {
            if (value === 'default') {
              setSortBy('');
              setSortDir('asc');
            } else {
              const key = value as SortKey;
              if (sortBy === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
              else {
                setSortBy(key);
                setSortDir('asc');
              }
            }
            setPage(1);
          }}
        >
          <SelectTrigger className="sm:w-44 md:hidden">
            <SelectValue placeholder="Sort" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="default">Newest first</SelectItem>
              <SelectItem value="name">Name</SelectItem>
              <SelectItem value="email">Email</SelectItem>
              <SelectItem value="group">Group</SelectItem>
              <SelectItem value="status">Status</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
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

      {selectedCount > 0 ? (
        <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium">
            {selectedCount.toLocaleString()} selected
            {allMatchingSelected ? (
              <span className="font-normal text-muted-foreground"> · all matching</span>
            ) : selectScope === 'page' ? (
              <span className="font-normal text-muted-foreground"> · this page</span>
            ) : somePageSelected && !allPageSelected ? (
              <span className="font-normal text-muted-foreground"> · partial page</span>
            ) : null}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => {
              setSelectedIds(new Set());
              setSelectScope('none');
            }}>
              <X className="size-4" />
              <span className="hidden sm:inline">Clear</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setBulkGroupId(NO_CHANGE);
                setBulkSpecId(NO_CHANGE);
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
          </div>
        </div>
      ) : null}

      <ResponsiveRecordList
        table={
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      checked={headerChecked}
                      disabled={selectingAll || pageIds.length === 0}
                      onCheckedChange={() => togglePage()}
                      aria-label={
                        selectScope === 'all'
                          ? 'Clear selection'
                          : selectScope === 'page'
                            ? 'Select all matching students'
                            : 'Select this page'
                      }
                    />
                  </TableHead>
                  <SortableHead label="Name" column="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <SortableHead label="Email" column="email" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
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
                  <SortableHead label="Group" column="group" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <SortableHead
                    label="Video"
                    column="video"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSort}
                    className="hidden xl:table-cell"
                  />
                  <SortableHead label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <TableHead className="w-28" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.isPending
                  ? Array.from({ length: 6 }).map((_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={9}>
                          <Skeleton className="h-8 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : students.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>
                          <Checkbox
                            checked={selectedIds.has(s.id)}
                            onCheckedChange={(checked) => toggleOne(s.id, checked === true)}
                            aria-label={`Select ${s.fullName ?? s.email}`}
                          />
                        </TableCell>
                        <TableCell className="font-medium">{s.fullName ?? '—'}</TableCell>
                        <TableCell>{s.email}</TableCell>
                        <TableCell className="hidden md:table-cell">{s.phone}</TableCell>
                        <TableCell className="hidden lg:table-cell">{s.specialization?.name ?? '—'}</TableCell>
                        <TableCell>{s.group?.name ?? '—'}</TableCell>
                        <TableCell className="hidden xl:table-cell">{videoLabel(s)}</TableCell>
                        <TableCell>
                          <Badge variant={s.isActive ? 'success' : 'outline'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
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
                              aria-label="Edit student"
                              onClick={() => {
                                setEditTarget(s);
                                setForm(toEditForm(s, videos));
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
              <label className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
                <Checkbox
                  checked={headerChecked}
                  disabled={selectingAll}
                  onCheckedChange={() => togglePage()}
                  aria-label={
                    selectScope === 'all'
                      ? 'Clear selection'
                      : selectScope === 'page'
                        ? 'Select all matching students'
                        : 'Select this page'
                  }
                />
                {selectScope === 'all'
                  ? 'All matching selected'
                  : selectScope === 'page'
                    ? 'This page selected'
                    : 'Select page'}
              </label>
            ) : null}
            {list.isPending
            ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)
            : students.map((s) => (
                <RecordCard key={s.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={selectedIds.has(s.id)}
                        onCheckedChange={(checked) => toggleOne(s.id, checked === true)}
                        aria-label={`Select ${s.fullName ?? s.email}`}
                      />
                      <div>
                        <p className="font-medium">{s.fullName ?? '—'}</p>
                        <p className="text-xs text-muted-foreground">{s.email}</p>
                      </div>
                    </div>
                    <Badge variant={s.isActive ? 'success' : 'outline'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">{s.group?.name ?? 'No group'}</p>
                  <div className="flex justify-end gap-1">
                    <Button size="icon" variant="outline" aria-label="View student" asChild>
                      <Link to={`/admin/students/${s.id}`}>
                        <Eye />
                      </Link>
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="Edit student"
                      onClick={() => {
                        setEditTarget(s);
                        setForm(toEditForm(s, videos));
                      }}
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
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-name">Full name</Label>
                <Input
                  id="edit-name"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-email">Email</Label>
                  <Input
                    id="edit-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="edit-phone">Phone</Label>
                  <Input
                    id="edit-phone"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Specialization</Label>
                <Select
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
                <Label>Group</Label>
                <Select value={form.groupId} onValueChange={(value) => setForm({ ...form, groupId: value })}>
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
                  checked={form.chairmanVideoViewed}
                  onCheckedChange={(checked) => setForm({ ...form, chairmanVideoViewed: checked === true })}
                />
                Video marked as viewed
              </label>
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
                  aria-invalid={form.password.length > 0 && form.password.trim().length < 8}
                />
                {form.password ? <PasswordRequirements password={form.password} /> : null}
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button disabled={saving || !form} onClick={() => requestSaveEdit()}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkEditOpen} onOpenChange={setBulkEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit {selectedCount} selected</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label>Group</Label>
              <Select value={bulkGroupId} onValueChange={setBulkGroupId}>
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
              <Select value={bulkSpecId} onValueChange={setBulkSpecId}>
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
              <Label>Status</Label>
              <Select value={bulkStatus} onValueChange={setBulkStatus}>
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
              <Select value={bulkVideo} onValueChange={setBulkVideo}>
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
              <Select value={bulkViewed} onValueChange={setBulkViewed}>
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
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkEditOpen(false)}>
              Cancel
            </Button>
            <Button disabled={!bulkHasChange || bulkSaving} onClick={() => void onBulkEdit()}>
              {bulkSaving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
              Apply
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

      <ConfirmDialog
        open={bulkDeactivateOpen}
        onOpenChange={setBulkDeactivateOpen}
        title="Deactivate selected students"
        description={`${selectedCount} student${selectedCount === 1 ? '' : 's'} will no longer be able to sign in.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => void onBulkDeactivate()}
      />
    </div>
  );
}
