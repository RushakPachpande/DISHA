import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet, FilterX, Loader2, Pencil, Plus, ScanSearch, Search, Trash2, Upload, UserCog, UserX, Video } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPagination } from '@/components/admin-pagination';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useDebounce } from '@/hooks/use-debounce';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useTableSort } from '@/hooks/use-table-sort';
import { api, ApiError } from '@/lib/api';
import { sortRecords } from '@/lib/sort-records';

type Mapping = {
  id: string;
  firstNameKey: string;
  sourceType: 'FILE' | 'URL';
  filename: string | null;
  sourceUrl: string | null;
  active: boolean;
  fileExists: boolean;
  sourceReady: boolean;
};

type AutoMapResult = {
  mappingsCreated: number;
  mappingsUpdated: number;
  studentsUpdated: number;
  unmatchedFiles: string[];
  unmatchedStudents: string[];
};

type MappingImportResult = {
  created: number;
  updated: number;
  studentsUpdated: number;
  issues: string[];
};

type ImportResultDialog = {
  kind: 'success' | 'warning' | 'error';
  title: string;
  summary: string;
  issues: string[];
  created?: number;
  updated?: number;
  studentsUpdated?: number;
};

type Student = {
  id: string;
  fullName: string | null;
  email: string;
  chairmanVideoFilename: string | null;
  chairmanVideoUrl: string | null;
  chairmanVideoViewed: boolean;
  group: { name: string } | null;
};

const VIDEO_NONE = '__none__';
const FILE_PREFIX = 'file:';
const LINK_PREFIX = 'link:';

type MappingSortKey = 'firstName' | 'source' | 'ready' | 'status';
type StudentSortKey = 'name' | 'email' | 'group' | 'video';

const MAPPING_SORT_OPTIONS: { value: MappingSortKey; label: string }[] = [
  { value: 'firstName', label: 'First name' },
  { value: 'source', label: 'Source' },
  { value: 'ready', label: 'Ready' },
  { value: 'status', label: 'Status' },
];

const CHAIRMAN_STUDENT_SORT_OPTIONS: { value: StudentSortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'email', label: 'Email' },
  { value: 'group', label: 'Group' },
  { value: 'video', label: 'Video' },
];

function studentVideoValue(s: Student, mappings: Mapping[]) {
  if (s.chairmanVideoFilename) return `${FILE_PREFIX}${s.chairmanVideoFilename}`;
  if (s.chairmanVideoUrl) {
    const mapped = mappings.find((v) => v.sourceType === 'URL' && v.sourceUrl === s.chairmanVideoUrl);
    return mapped ? `${LINK_PREFIX}${mapped.id}` : `url:${s.chairmanVideoUrl}`;
  }
  return VIDEO_NONE;
}

function assignmentPayload(value: string, mappings: Mapping[]) {
  if (value === VIDEO_NONE) return { chairmanVideoFilename: null, chairmanVideoUrl: null };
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

function videoLabel(s: Student) {
  if (s.chairmanVideoFilename) return s.chairmanVideoFilename;
  if (s.chairmanVideoUrl) return 'External link';
  return 'No video';
}

function mappingSourceLabel(v: Mapping) {
  if (v.sourceType === 'URL') return v.sourceUrl ?? 'Link';
  return v.filename ?? 'No file';
}

function autoMapToast(result: AutoMapResult) {
  const studentWord = result.studentsUpdated === 1 ? '' : 's';
  const createdWord = result.mappingsCreated === 1 ? '' : 's';
  const parts = [
    `Updated ${result.studentsUpdated} student${studentWord}`,
    `${result.mappingsCreated} mapping${createdWord} created`,
  ];
  if (result.mappingsUpdated) {
    const updatedWord = result.mappingsUpdated === 1 ? '' : 's';
    parts.push(`${result.mappingsUpdated} mapping${updatedWord} updated`);
  }
  let message = parts.join(', ');
  if (result.unmatchedFiles.length) {
    message += `. Unmatched files: ${result.unmatchedFiles.join(', ')}`;
  }
  if (result.unmatchedStudents.length) {
    const shown = result.unmatchedStudents.slice(0, 8).join(', ');
    const extra =
      result.unmatchedStudents.length > 8 ? ` +${result.unmatchedStudents.length - 8} more` : '';
    message += `. No video for: ${shown}${extra}`;
  }
  return message;
}

function studentVideoItems(s: Student | null, videoFiles: string[], mappings: Mapping[]) {
  const currentFile = s?.chairmanVideoFilename;
  const files =
    currentFile && !videoFiles.includes(currentFile) ? [currentFile, ...videoFiles] : videoFiles;
  const links = mappings.filter((v) => v.sourceType === 'URL' && v.sourceUrl);
  const orphanUrl =
    s?.chairmanVideoUrl && !links.some((v) => v.sourceUrl === s.chairmanVideoUrl) ? s.chairmanVideoUrl : null;
  return { files, links, orphanUrl };
}

export function ChairmanPage() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [firstNameKey, setFirstNameKey] = useState('');
  const [sourceType, setSourceType] = useState<'FILE' | 'URL'>('FILE');
  const [filename, setFilename] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editTarget, setEditTarget] = useState<Mapping | null>(null);
  const [editKey, setEditKey] = useState('');
  const [editSourceType, setEditSourceType] = useState<'FILE' | 'URL'>('FILE');
  const [editFile, setEditFile] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Mapping | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkSourceOpen, setBulkSourceOpen] = useState(false);
  const [bulkSourceType, setBulkSourceType] = useState<'FILE' | 'URL'>('FILE');
  const [bulkSourceFile, setBulkSourceFile] = useState('');
  const [bulkSourceUrl, setBulkSourceUrl] = useState('');
  const [bulkSourceApply, setBulkSourceApply] = useState(true);
  const [bulkSourceResetViewed, setBulkSourceResetViewed] = useState(true);
  const [bulkSourceSaving, setBulkSourceSaving] = useState(false);
  const [applyTarget, setApplyTarget] = useState<Mapping | null>(null);
  const [applyResetViewed, setApplyResetViewed] = useState(true);
  const [autoMapOpen, setAutoMapOpen] = useState(false);
  const [autoMapping, setAutoMapping] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResultDialog | null>(null);

  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 1000).trim();
  const [mappingQ, setMappingQ] = useState('');
  const mappingSearch = useDebounce(mappingQ, 1000).trim();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const mappingSort = useTableSort<MappingSortKey>('firstName');
  const studentSort = useTableSort<StudentSortKey>();
  const [bulkVideo, setBulkVideo] = useState('');
  const [bulkResetViewed, setBulkResetViewed] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [rowSavingId, setRowSavingId] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [searchQ, studentSort.sortBy, studentSort.sortDir]);

  const files = useQuery({
    queryKey: ['chairman-files'],
    queryFn: () => api<{ files: string[] }>('/api/chairman/files'),
  });
  const mappings = useQuery({
    queryKey: ['chairman-videos'],
    queryFn: () => api<{ videos: Mapping[] }>('/api/chairman/videos'),
  });
  const students = useQuery({
    queryKey: ['students', searchQ, page, pageSize, studentSort.sortBy, studentSort.sortDir, 'chairman'],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (searchQ) params.set('q', searchQ);
      if (studentSort.sortBy) {
        params.set('sortBy', studentSort.sortBy);
        params.set('sortDir', studentSort.sortDir);
      }
      return api<{ students: Student[]; total: number }>(`/api/students?${params}`);
    },
    placeholderData: keepPreviousData,
  });

  const videoFiles = files.data?.files ?? [];
  const videos = mappings.data?.videos ?? [];
  const mappingRows = useMemo(() => {
    const needle = mappingSearch.toLowerCase();
    const filtered = needle
      ? videos.filter((v) => {
          const source = mappingSourceLabel(v).toLowerCase();
          return (
            v.firstNameKey.toLowerCase().includes(needle) ||
            source.includes(needle) ||
            (v.filename ?? '').toLowerCase().includes(needle) ||
            (v.sourceUrl ?? '').toLowerCase().includes(needle)
          );
        })
      : videos;
    return sortRecords(filtered, mappingSort.sortBy || 'firstName', mappingSort.sortDir, {
      firstName: (v) => v.firstNameKey,
      source: (v) => mappingSourceLabel(v),
      ready: (v) => v.sourceReady,
      status: (v) => v.active,
    });
  }, [videos, mappingSearch, mappingSort.sortBy, mappingSort.sortDir]);
  const mappingIds = useMemo(() => mappingRows.map((v) => v.id), [mappingRows]);
  const mappingSelection = useTableSelection({
    pageIds: mappingIds,
    filterKey: mappingSearch,
  });
  const rows = students.data?.students ?? [];
  const total = students.data?.total ?? 0;
  const pageIds = useMemo(() => rows.map((s) => s.id), [rows]);
  const studentSelection = useTableSelection({
    pageIds,
    fetchAllIds: async () => {
      const params = new URLSearchParams();
      if (searchQ) params.set('q', searchQ);
      const result = await api<{ ids: string[]; total: number }>(`/api/students/ids?${params}`);
      return result.ids;
    },
    filterKey: searchQ,
    pageKey: `${page}|${pageSize}`,
    onFetchError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not select all students'),
  });
  const selectedIds = studentSelection.selectedIds;
  const selectedCount = studentSelection.selectedCount;

  async function invalidateAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['chairman-videos'] }),
      qc.invalidateQueries({ queryKey: ['chairman-files'] }),
      qc.invalidateQueries({ queryKey: ['students'] }),
    ]);
  }

  async function onUpload(file: File) {
    if (file.size > 250 * 1024 * 1024) {
      toast.error('Video must be 250 MB or smaller');
      return;
    }
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await api<{ filename: string }>('/api/chairman/upload', { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['chairman-files'] });
      setFilename(result.filename);
      setSourceType('FILE');
      if (editTarget) {
        setEditFile(result.filename);
        setEditSourceType('FILE');
      }
      if (bulkSourceOpen) {
        setBulkSourceFile(result.filename);
        setBulkSourceType('FILE');
      }
      toast.success(`Uploaded ${result.filename}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function onCreate() {
    setCreating(true);
    try {
      await api('/api/chairman/videos', {
        method: 'POST',
        body: JSON.stringify({
          firstNameKey,
          sourceType,
          filename: sourceType === 'FILE' ? filename : undefined,
          sourceUrl: sourceType === 'URL' ? sourceUrl : undefined,
          active: true,
        }),
      });
      setFirstNameKey('');
      setSourceUrl('');
      await qc.invalidateQueries({ queryKey: ['chairman-videos'] });
      toast.success('Mapping saved');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setCreating(false);
    }
  }

  async function onSaveEdit() {
    if (!editTarget) return;
    setSaving(true);
    try {
      await api(`/api/chairman/videos/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstNameKey: editKey,
          sourceType: editSourceType,
          filename: editSourceType === 'FILE' ? editFile : null,
          sourceUrl: editSourceType === 'URL' ? editUrl : null,
          active: editActive,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['chairman-videos'] });
      toast.success('Mapping updated');
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(video: Mapping) {
    try {
      await api(`/api/chairman/videos/${video.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !video.active }),
      });
      await qc.invalidateQueries({ queryKey: ['chairman-videos'] });
      toast.success(video.active ? 'Mapping deactivated' : 'Mapping activated');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  async function onDelete() {
    if (!deleteTarget) return;
    try {
      await api(`/api/chairman/videos/${deleteTarget.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['chairman-videos'] });
      toast.success('Mapping deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    }
  }

  async function onBulkDelete() {
    const ids = [...mappingSelection.selectedIds];
    if (ids.length === 0) return;
    setBulkDeleting(true);
    try {
      await Promise.all(ids.map((id) => api(`/api/chairman/videos/${id}`, { method: 'DELETE' })));
      await qc.invalidateQueries({ queryKey: ['chairman-videos'] });
      toast.success(`Deleted ${ids.length} mapping${ids.length === 1 ? '' : 's'}`);
      mappingSelection.clear();
      setBulkDeleteOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setBulkDeleting(false);
    }
  }

  async function onApply() {
    if (!applyTarget) return;
    try {
      const result = await api<{ updated: number }>(`/api/chairman/videos/${applyTarget.id}/apply`, {
        method: 'POST',
        body: JSON.stringify({ resetViewed: applyResetViewed }),
      });
      await invalidateAll();
      toast.success(`Applied to ${result.updated} student${result.updated === 1 ? '' : 's'}`);
      setApplyTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Apply failed');
    }
  }

  async function onAutoMap(mode: 'overwrite' | 'unassigned') {
    setAutoMapping(true);
    try {
      const result = await api<AutoMapResult>('/api/chairman/auto-map', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      await invalidateAll();
      toast.success(autoMapToast(result));
      setAutoMapOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Auto-map failed');
    } finally {
      setAutoMapping(false);
    }
  }

  async function onSampleDownload() {
    try {
      const blob = await api<Blob>('/api/chairman/mappings/sample.xlsx');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'chairman-mappings-sample.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not download sample');
    }
  }

  async function onImportMappings(mode: 'overwrite' | 'unassigned') {
    if (!pendingImportFile) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', pendingImportFile);
      fd.append('mode', mode);
      const result = await api<MappingImportResult>('/api/chairman/mappings/import', {
        method: 'POST',
        body: fd,
      });
      await invalidateAll();
      const kind =
        result.created === 0 && result.updated === 0
          ? 'error'
          : result.issues.length
            ? 'warning'
            : 'success';
      setImportResult({
        kind,
        title:
          kind === 'success' ? 'Import complete' : kind === 'warning' ? 'Imported with issues' : 'Import failed',
        summary: `Created ${result.created} mapping${result.created === 1 ? '' : 's'}, updated ${result.updated}, assigned ${result.studentsUpdated} student${result.studentsUpdated === 1 ? '' : 's'}.`,
        issues: result.issues,
        created: result.created,
        updated: result.updated,
        studentsUpdated: result.studentsUpdated,
      });
      if (kind === 'success') {
        toast.success(
          `Imported ${result.created + result.updated} mapping${result.created + result.updated === 1 ? '' : 's'}`,
        );
      }
    } catch (err) {
      setImportResult({
        kind: 'error',
        title: 'Import failed',
        summary: err instanceof ApiError ? err.message : 'Could not import mappings',
        issues: [],
      });
    } finally {
      setImporting(false);
      setPendingImportFile(null);
    }
  }

  async function assignStudent(id: string, value: string) {
    setRowSavingId(id);
    try {
      await api(`/api/students/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(assignmentPayload(value, videos)),
      });
      await qc.invalidateQueries({ queryKey: ['students'] });
      toast.success('Video assigned');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setRowSavingId(null);
    }
  }

  async function onBulkAssign() {
    if (!bulkVideo || selectedCount === 0) return;
    setBulkSaving(true);
    try {
      const result = await api<{ updated: number }>('/api/students/bulk-update', {
        method: 'POST',
        body: JSON.stringify({
          ids: [...selectedIds],
          ...assignmentPayload(bulkVideo, videos),
          ...(bulkResetViewed ? { chairmanVideoViewed: false } : {}),
        }),
      });
      await qc.invalidateQueries({ queryKey: ['students'] });
      toast.success(`Updated ${result.updated} student${result.updated === 1 ? '' : 's'}`);
      studentSelection.clear();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Bulk update failed');
    } finally {
      setBulkSaving(false);
    }
  }

  function openBulkSource() {
    setBulkSourceType('FILE');
    setBulkSourceFile('');
    setBulkSourceUrl('');
    setBulkSourceApply(true);
    setBulkSourceResetViewed(true);
    setBulkSourceOpen(true);
  }

  async function onBulkSetSource() {
    const ids = [...mappingSelection.selectedIds];
    if (ids.length === 0) return;
    if (bulkSourceType === 'FILE' && !bulkSourceFile) return;
    if (bulkSourceType === 'URL' && !bulkSourceUrl.trim()) return;
    setBulkSourceSaving(true);
    try {
      const payload =
        bulkSourceType === 'FILE'
          ? { sourceType: 'FILE' as const, filename: bulkSourceFile, sourceUrl: null }
          : { sourceType: 'URL' as const, filename: null, sourceUrl: bulkSourceUrl.trim() };
      await Promise.all(
        ids.map((id) =>
          api(`/api/chairman/videos/${id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }),
        ),
      );
      let applied = 0;
      if (bulkSourceApply) {
        const results = await Promise.all(
          ids.map((id) =>
            api<{ updated: number }>(`/api/chairman/videos/${id}/apply`, {
              method: 'POST',
              body: JSON.stringify({ resetViewed: bulkSourceResetViewed }),
            }),
          ),
        );
        applied = results.reduce((sum, row) => sum + row.updated, 0);
      }
      await invalidateAll();
      const mappingWord = ids.length === 1 ? '' : 's';
      toast.success(
        bulkSourceApply
          ? `Updated ${ids.length} mapping${mappingWord}, assigned ${applied} student${applied === 1 ? '' : 's'}`
          : `Updated ${ids.length} mapping${mappingWord}`,
      );
      mappingSelection.clear();
      setBulkSourceOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setBulkSourceSaving(false);
    }
  }

  async function bulkSetMappingActive(active: boolean) {
    const ids = [...mappingSelection.selectedIds];
    try {
      await Promise.all(
        ids.map((id) =>
          api(`/api/chairman/videos/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ active }),
          }),
        ),
      );
      await qc.invalidateQueries({ queryKey: ['chairman-videos'] });
      toast.success(active ? `Activated ${ids.length} mapping${ids.length === 1 ? '' : 's'}` : `Deactivated ${ids.length} mapping${ids.length === 1 ? '' : 's'}`);
      mappingSelection.clear();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Chairman videos"
        description="Prefer uploading videos to media/chairman. External links (Drive, YouTube, OneDrive, or a direct mp4) remain supported. Students are assigned from first name after profile setup."
      />

      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void onUpload(file);
          e.target.value = '';
        }}
      />
      <input
        ref={importRef}
        type="file"
        accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/vnd.ms-excel"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) setPendingImportFile(file);
          e.target.value = '';
        }}
      />

      <Tabs defaultValue="mappings">
        <TabsList>
          <TabsTrigger value="mappings">Name mappings</TabsTrigger>
          <TabsTrigger value="students">Students</TabsTrigger>
        </TabsList>

        <TabsContent value="mappings" className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-3">
            <div
              className={
                sourceType === 'FILE'
                  ? 'grid w-full grid-cols-1 items-center gap-2 md:grid-cols-[minmax(11rem,13rem)_auto_minmax(0,1fr)_auto_auto]'
                  : 'grid w-full grid-cols-1 items-center gap-2 md:grid-cols-[minmax(11rem,13rem)_auto_minmax(0,1fr)_auto]'
              }
            >
              <Input
                className="h-10 min-w-0"
                placeholder="First name (e.g. Venkatesh)"
                value={firstNameKey}
                onChange={(e) => setFirstNameKey(e.target.value)}
              />
              <RadioGroup
                className="flex h-10 flex-row items-center gap-3 rounded-lg border border-input bg-card px-3"
                value={sourceType}
                onValueChange={(value) => setSourceType(value as 'FILE' | 'URL')}
              >
                <label className="flex items-center gap-2 text-sm whitespace-nowrap">
                  <RadioGroupItem value="FILE" id="src-file" />
                  Uploaded file
                </label>
                <label className="flex items-center gap-2 text-sm whitespace-nowrap">
                  <RadioGroupItem value="URL" id="src-url" />
                  External link
                </label>
              </RadioGroup>
              {sourceType === 'FILE' ? (
                <>
                  <div className="min-w-0">
                    <Select value={filename || undefined} onValueChange={setFilename}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select video file" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {videoFiles.map((file) => (
                            <SelectItem key={file} value={file}>
                              {file}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button type="button" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
                    {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                    <span className="hidden sm:inline">Upload</span>
                  </Button>
                </>
              ) : (
                <Input
                  className="h-10 min-w-0"
                  placeholder="Drive, YouTube, OneDrive, or https://…/video.mp4"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                />
              )}
              <Button
                disabled={
                  creating ||
                  !firstNameKey.trim() ||
                  (sourceType === 'FILE' ? !filename : !sourceUrl.trim())
                }
                onClick={() => void onCreate()}
              >
                {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Save mapping
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {sourceType === 'FILE'
                ? 'Preferred. MP4 up to 250 MB, stored in media/chairman.'
                : 'Secondary option. Drive and OneDrive links must be set to anyone with the link can view.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={autoMapping} onClick={() => setAutoMapOpen(true)}>
                {autoMapping ? <Loader2 className="size-4 animate-spin" /> : <ScanSearch className="size-4" />}
                Auto-map from files
              </Button>
              <Button variant="outline" onClick={() => void onSampleDownload()}>
                <Download className="size-4" />
                Download sample
              </Button>
              <Button variant="outline" disabled={importing} onClick={() => importRef.current?.click()}>
                {importing ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />}
                Import mappings
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="w-full pl-9"
                value={mappingQ}
                onChange={(e) => setMappingQ(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={!mappingQ}
              aria-label="Clear filters"
              title="Clear filters"
              onClick={() => setMappingQ('')}
            >
              <FilterX className="size-4" />
            </Button>
            <TableSortSelect
              sortBy={mappingSort.sortBy}
              sortDir={mappingSort.sortDir}
              onSort={mappingSort.onSort}
              onSetSort={mappingSort.setSort}
              onClear={() => mappingSort.setSort('firstName')}
              options={MAPPING_SORT_OPTIONS}
              defaultLabel="First name"
            />
          </div>

          <TableSelectBar selection={mappingSelection}>
            <Button size="sm" onClick={openBulkSource}>
              <Video className="size-4" />
              Set video
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void bulkSetMappingActive(true)}>
              <UserCog className="size-4" />
              Activate
            </Button>
            <Button size="sm" variant="outline" onClick={() => void bulkSetMappingActive(false)}>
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
                      <TableHead className="w-10">
                        <TableSelectCheckbox selection={mappingSelection} entityLabel="mappings" />
                      </TableHead>
                      <SortableHead
                        label="First name"
                        column="firstName"
                        sortBy={mappingSort.sortBy}
                        sortDir={mappingSort.sortDir}
                        onSort={mappingSort.onSort}
                        align="start"
                      />
                      <SortableHead
                        label="Source"
                        column="source"
                        sortBy={mappingSort.sortBy}
                        sortDir={mappingSort.sortDir}
                        onSort={mappingSort.onSort}
                        align="start"
                      />
                      <SortableHead
                        label="Ready"
                        column="ready"
                        sortBy={mappingSort.sortBy}
                        sortDir={mappingSort.sortDir}
                        onSort={mappingSort.onSort}
                      />
                      <SortableHead
                        label="Status"
                        column="status"
                        sortBy={mappingSort.sortBy}
                        sortDir={mappingSort.sortDir}
                        onSort={mappingSort.onSort}
                      />
                      <TableHead className="w-40">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mappings.isPending
                      ? Array.from({ length: 4 }).map((_, i) => (
                          <TableRow key={i}>
                            <TableCell colSpan={6}>
                              <Skeleton className="h-8 w-full" />
                            </TableCell>
                          </TableRow>
                        ))
                      : mappingRows.map((v) => (
                          <TableRow key={v.id}>
                            <TableCell>
                              <Checkbox
                                checked={mappingSelection.selectedIds.has(v.id)}
                                onCheckedChange={(checked) => mappingSelection.toggleOne(v.id, checked === true)}
                                aria-label={`Select ${v.firstNameKey}`}
                              />
                            </TableCell>
                            <TableCell align="start" wrap className="font-medium">
                              {v.firstNameKey}
                            </TableCell>
                            <TableCell align="start" wrap title={mappingSourceLabel(v)}>
                              <span className="mr-2 text-xs text-muted-foreground">
                                {v.sourceType === 'URL' ? 'Link' : 'File'}
                              </span>
                              {mappingSourceLabel(v)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={v.sourceReady ? 'success' : 'warning'}>
                                {v.sourceType === 'URL' ? (v.sourceReady ? 'Link' : 'Missing') : v.fileExists ? 'On disk' : 'Missing'}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge variant={v.active ? 'success' : 'outline'}>{v.active ? 'Active' : 'Inactive'}</Badge>
                            </TableCell>
                            <TableCell>
                              <div className="flex justify-end gap-1">
                                <Button
                                  size="icon"
                                  variant="outline"
                                  aria-label="Edit mapping"
                                  onClick={() => {
                                    setEditTarget(v);
                                    setEditKey(v.firstNameKey);
                                    setEditSourceType(v.sourceType);
                                    setEditFile(v.filename ?? '');
                                    setEditUrl(v.sourceUrl ?? '');
                                    setEditActive(v.active);
                                  }}
                                >
                                  <Pencil />
                                </Button>
                                <Button size="sm" variant="outline" onClick={() => void toggleActive(v)}>
                                  {v.active ? 'Off' : 'On'}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={!v.sourceReady}
                                  onClick={() => {
                                    setApplyResetViewed(true);
                                    setApplyTarget(v);
                                  }}
                                >
                                  Apply
                                </Button>
                                <Button
                                  size="icon"
                                  variant="outline"
                                  aria-label="Delete mapping"
                                  onClick={() => setDeleteTarget(v)}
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
              mappings.isPending
                ? Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24" />)
                : (
                  <>
                    <TableSelectPageLabel selection={mappingSelection} entityLabel="mappings" />
                    {mappingRows.map((v) => (
                    <RecordCard key={v.id}>
                      <div className="flex items-start gap-2">
                        <Checkbox
                          className="mt-1 shrink-0"
                          checked={mappingSelection.selectedIds.has(v.id)}
                          onCheckedChange={(checked) => mappingSelection.toggleOne(v.id, checked === true)}
                          aria-label={`Select ${v.firstNameKey}`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 truncate font-medium">{v.firstNameKey}</p>
                            <Badge className="shrink-0" variant={v.active ? 'success' : 'outline'}>
                              {v.active ? 'Active' : 'Inactive'}
                            </Badge>
                          </div>
                          <p
                            className="mt-0.5 break-all text-xs leading-snug text-muted-foreground"
                            title={mappingSourceLabel(v)}
                          >
                            <span className="mr-1 text-muted-foreground/80">
                              {v.sourceType === 'URL' ? 'Link' : 'File'}
                            </span>
                            {mappingSourceLabel(v)}
                          </p>
                          <div className="mt-1.5">
                            <Badge variant={v.sourceReady ? 'success' : 'warning'}>
                              {v.sourceType === 'URL'
                                ? v.sourceReady
                                  ? 'Link ready'
                                  : 'Missing'
                                : v.fileExists
                                  ? 'On disk'
                                  : 'Missing'}
                            </Badge>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          aria-label="Edit mapping"
                          onClick={() => {
                            setEditTarget(v);
                            setEditKey(v.firstNameKey);
                            setEditSourceType(v.sourceType);
                            setEditFile(v.filename ?? '');
                            setEditUrl(v.sourceUrl ?? '');
                            setEditActive(v.active);
                          }}
                        >
                          <Pencil />
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void toggleActive(v)}>
                          {v.active ? 'Off' : 'On'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!v.sourceReady}
                          onClick={() => {
                            setApplyResetViewed(true);
                            setApplyTarget(v);
                          }}
                        >
                          Apply
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          aria-label="Delete mapping"
                          onClick={() => setDeleteTarget(v)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </RecordCard>
                  ))}
                  </>
                )
            }
          />

          {!mappings.isPending && videos.length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              No first-name mappings yet.
            </p>
          ) : null}
          {!mappings.isPending && videos.length > 0 && mappingRows.length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              No mappings match this search.
            </p>
          ) : null}
        </TabsContent>

        <TabsContent value="students" className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="w-full pl-9"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={!q}
              aria-label="Clear filters"
              title="Clear filters"
              onClick={() => setQ('')}
            >
              <FilterX className="size-4" />
            </Button>
            <TableSortSelect
              sortBy={studentSort.sortBy}
              sortDir={studentSort.sortDir}
              onSort={studentSort.onSort}
              onSetSort={studentSort.setSort}
              onClear={() => studentSort.setSort('')}
              options={CHAIRMAN_STUDENT_SORT_OPTIONS}
              defaultLabel="Newest first"
            />
            <Button variant="outline" disabled={autoMapping} onClick={() => setAutoMapOpen(true)}>
              {autoMapping ? <Loader2 className="size-4 animate-spin" /> : <ScanSearch className="size-4" />}
              Auto-map from files
            </Button>
          </div>

          <TableSelectBar selection={studentSelection}>
                <Select value={bulkVideo || undefined} onValueChange={setBulkVideo}>
                  <SelectTrigger className="sm:w-52">
                    <SelectValue placeholder="Set video" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value={VIDEO_NONE}>No video</SelectItem>
                      {videoFiles.map((file) => (
                        <SelectItem key={`${FILE_PREFIX}${file}`} value={`${FILE_PREFIX}${file}`}>
                          {file}
                        </SelectItem>
                      ))}
                      {videos
                        .filter((v) => v.sourceType === 'URL' && v.sourceUrl)
                        .map((v) => (
                          <SelectItem key={`${LINK_PREFIX}${v.id}`} value={`${LINK_PREFIX}${v.id}`}>
                            {v.firstNameKey} (link)
                          </SelectItem>
                        ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={bulkResetViewed} onCheckedChange={(c) => setBulkResetViewed(c === true)} />
                  Require re-watch
                </label>
                <Button size="sm" disabled={!bulkVideo || bulkSaving} onClick={() => void onBulkAssign()}>
                  {bulkSaving ? <Loader2 className="size-4 animate-spin" /> : null}
                  Set video
                </Button>
          </TableSelectBar>

          <ResponsiveRecordList
            table={
              <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <TableSelectCheckbox selection={studentSelection} entityLabel="students" />
                </TableHead>
                <SortableHead
                  label="Name"
                  column="name"
                  sortBy={studentSort.sortBy}
                  sortDir={studentSort.sortDir}
                  onSort={studentSort.onSort}
                  align="start"
                />
                <SortableHead
                  label="Email"
                  column="email"
                  sortBy={studentSort.sortBy}
                  sortDir={studentSort.sortDir}
                  onSort={studentSort.onSort}
                  align="start"
                  className="hidden sm:table-cell"
                />
                <SortableHead
                  label="Group"
                  column="group"
                  sortBy={studentSort.sortBy}
                  sortDir={studentSort.sortDir}
                  onSort={studentSort.onSort}
                  align="start"
                  className="hidden md:table-cell"
                />
                <SortableHead
                  label="Video"
                  column="video"
                  sortBy={studentSort.sortBy}
                  sortDir={studentSort.sortDir}
                  onSort={studentSort.onSort}
                  align="start"
                />
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.isPending
                ? Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={5}>
                        <Skeleton className="h-8 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                : rows.map((s) => {
                    const items = studentVideoItems(s, videoFiles, videos);
                    return (
                    <TableRow key={s.id}>
                      <TableCell>
                        <Checkbox
                          checked={studentSelection.selectedIds.has(s.id)}
                          onCheckedChange={(checked) => studentSelection.toggleOne(s.id, checked === true)}
                          aria-label={`Select ${s.fullName ?? s.email}`}
                        />
                      </TableCell>
                      <TableCell align="start" wrap className="font-medium">
                        {s.fullName ?? '—'}
                      </TableCell>
                      <TableCell align="start" wrap className="hidden sm:table-cell">
                        {s.email}
                      </TableCell>
                      <TableCell align="start" wrap className="hidden md:table-cell">
                        {s.group?.name ?? '—'}
                      </TableCell>
                      <TableCell align="start" wrap>
                        <Select
                          value={studentVideoValue(s, videos)}
                          onValueChange={(value) => void assignStudent(s.id, value)}
                          disabled={rowSavingId === s.id}
                        >
                          <SelectTrigger className="max-w-56">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value={VIDEO_NONE}>No video</SelectItem>
                              {items.files.map((file) => (
                                <SelectItem key={`${FILE_PREFIX}${file}`} value={`${FILE_PREFIX}${file}`}>
                                  {file}
                                </SelectItem>
                              ))}
                              {items.links.map((v) => (
                                <SelectItem key={`${LINK_PREFIX}${v.id}`} value={`${LINK_PREFIX}${v.id}`}>
                                  {v.firstNameKey} (link)
                                </SelectItem>
                              ))}
                              {items.orphanUrl ? (
                                <SelectItem value={`url:${items.orphanUrl}`}>{items.orphanUrl}</SelectItem>
                              ) : null}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </TableCell>
                    </TableRow>
                    );
                  })}
            </TableBody>
          </Table>
              </div>
            }
            cards={
              students.isPending
                ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)
                : (
                  <>
                    <TableSelectPageLabel selection={studentSelection} entityLabel="students" />
                    {rows.map((s) => (
                    <RecordCard key={s.id}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            checked={studentSelection.selectedIds.has(s.id)}
                            onCheckedChange={(checked) => studentSelection.toggleOne(s.id, checked === true)}
                            aria-label={`Select ${s.fullName ?? s.email}`}
                          />
                          <div>
                            <p className="font-medium">{s.fullName ?? '—'}</p>
                            <p className="text-xs text-muted-foreground">{s.email}</p>
                          </div>
                        </div>
                      </div>
                      <p className="text-sm text-muted-foreground">{s.group?.name ?? 'No group'}</p>
                      <p className="text-xs text-muted-foreground">{videoLabel(s)}</p>
                    </RecordCard>
                  ))}
                  </>
                )
            }
          />

          {!students.isPending && rows.length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              {searchQ ? 'No students match this search.' : 'No students yet.'}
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
        </TabsContent>
      </Tabs>

      <Dialog
        open={!!editTarget}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit mapping</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="map-key">First name</Label>
              <Input id="map-key" value={editKey} onChange={(e) => setEditKey(e.target.value)} />
            </div>
            <RadioGroup
              className="flex flex-row gap-4"
              value={editSourceType}
              onValueChange={(value) => setEditSourceType(value as 'FILE' | 'URL')}
            >
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="FILE" id="edit-src-file" />
                Uploaded file
              </label>
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="URL" id="edit-src-url" />
                External link
              </label>
            </RadioGroup>
            {editSourceType === 'FILE' ? (
              <div className="flex flex-col gap-1.5">
                <Label>Filename</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Select value={editFile || undefined} onValueChange={setEditFile}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select video file" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {(editFile && !videoFiles.includes(editFile) ? [editFile, ...videoFiles] : videoFiles).map(
                          (file) => (
                            <SelectItem key={file} value={file}>
                              {file}
                            </SelectItem>
                          ),
                        )}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
                    <Upload className="size-4" />
                    Upload
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">Preferred. MP4 up to 250 MB.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-url">Video URL</Label>
                <Input
                  id="edit-url"
                  placeholder="Drive, YouTube, OneDrive, or https://…/video.mp4"
                  value={editUrl}
                  onChange={(e) => setEditUrl(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Secondary option. Drive and OneDrive links must be set to anyone with the link can view.
                </p>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={editActive} onCheckedChange={(c) => setEditActive(c === true)} />
              Active
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={
                saving || !editKey.trim() || (editSourceType === 'FILE' ? !editFile : !editUrl.trim())
              }
              onClick={() => void onSaveEdit()}
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete mapping"
        description={`Remove the ${deleteTarget?.firstNameKey} mapping? Student assignments are not changed.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => void onDelete()}
      />

      <Dialog
        open={bulkSourceOpen}
        onOpenChange={(open) => {
          if (bulkSourceSaving) return;
          setBulkSourceOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set video for selected mappings</DialogTitle>
            <DialogDescription>
              Replace the video on {mappingSelection.selectedCount} mapping
              {mappingSelection.selectedCount === 1 ? '' : 's'}. First names stay the same.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <RadioGroup
              className="flex flex-row gap-4"
              value={bulkSourceType}
              onValueChange={(value) => setBulkSourceType(value as 'FILE' | 'URL')}
            >
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="FILE" id="bulk-src-file" />
                Uploaded file
              </label>
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="URL" id="bulk-src-url" />
                External link
              </label>
            </RadioGroup>
            {bulkSourceType === 'FILE' ? (
              <div className="flex flex-col gap-1.5">
                <Label>Filename</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Select value={bulkSourceFile || undefined} onValueChange={setBulkSourceFile}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select video file" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {videoFiles.map((file) => (
                          <SelectItem key={file} value={file}>
                            {file}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
                    {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                    Upload
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">Preferred. MP4 up to 250 MB.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bulk-url">Video URL</Label>
                <Input
                  id="bulk-url"
                  placeholder="Drive, YouTube, OneDrive, or https://…/video.mp4"
                  value={bulkSourceUrl}
                  onChange={(e) => setBulkSourceUrl(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Secondary option. Drive and OneDrive links must be set to anyone with the link can view.
                </p>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={bulkSourceApply}
                onCheckedChange={(c) => setBulkSourceApply(c === true)}
              />
              Apply to matching students
            </label>
            {bulkSourceApply ? (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={bulkSourceResetViewed}
                  onCheckedChange={(c) => setBulkSourceResetViewed(c === true)}
                />
                Require those students to watch again
              </label>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={bulkSourceSaving}
              onClick={() => setBulkSourceOpen(false)}
            >
              Cancel
            </Button>
            <Button
              disabled={
                bulkSourceSaving ||
                (bulkSourceType === 'FILE' ? !bulkSourceFile : !bulkSourceUrl.trim())
              }
              onClick={() => void onBulkSetSource()}
            >
              {bulkSourceSaving ? <Loader2 className="size-4 animate-spin" /> : <Video className="size-4" />}
              Set video
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => {
          if (bulkDeleting) return;
          setBulkDeleteOpen(open);
        }}
        title="Delete selected mappings?"
        description={`Remove ${mappingSelection.selectedCount} mapping${mappingSelection.selectedCount === 1 ? '' : 's'}? Student assignments are not changed.`}
        confirmLabel="Delete"
        variant="destructive"
        loading={bulkDeleting}
        onConfirm={() => void onBulkDelete()}
      />

      <ConfirmDialog
        open={!!applyTarget}
        onOpenChange={(open) => {
          if (!open) setApplyTarget(null);
        }}
        title="Apply mapping to students"
        description={
          <span className="flex flex-col gap-3">
            <span>
              Set this video on students whose first name matches “{applyTarget?.firstNameKey}”.
            </span>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <Checkbox checked={applyResetViewed} onCheckedChange={(c) => setApplyResetViewed(c === true)} />
              Require those students to watch again
            </label>
          </span>
        }
        confirmLabel="Apply"
        onConfirm={() => void onApply()}
      />

      <AlertDialog
        open={autoMapOpen}
        onOpenChange={(open) => {
          if (autoMapping) return;
          setAutoMapOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Auto-map from files</AlertDialogTitle>
            <AlertDialogDescription>
              Scan uploaded videos and assign each file to students who share that first name (for
              example Rahul.mp4 → Rahul Patil, Rahul Jain). Overwrite remaps everyone who matches.
              Pass only fills students who currently have no video.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-wrap">
            <AlertDialogCancel disabled={autoMapping}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="outline"
              disabled={autoMapping}
              onClick={(e) => {
                e.preventDefault();
                void onAutoMap('unassigned');
              }}
            >
              {autoMapping ? <Loader2 className="size-4 animate-spin" /> : null}
              Pass
            </AlertDialogAction>
            <AlertDialogAction
              disabled={autoMapping}
              onClick={(e) => {
                e.preventDefault();
                void onAutoMap('overwrite');
              }}
            >
              {autoMapping ? <Loader2 className="size-4 animate-spin" /> : null}
              Overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!pendingImportFile}
        onOpenChange={(open) => {
          if (importing) return;
          if (!open) setPendingImportFile(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import mappings</AlertDialogTitle>
            <AlertDialogDescription>
              Import first-name mappings from {pendingImportFile?.name ?? 'the spreadsheet'}. Overwrite
              remaps matching students. Pass only creates missing mappings and fills students who currently
              have no video.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-wrap">
            <AlertDialogCancel disabled={importing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="outline"
              disabled={importing}
              onClick={(e) => {
                e.preventDefault();
                void onImportMappings('unassigned');
              }}
            >
              {importing ? <Loader2 className="size-4 animate-spin" /> : null}
              Pass
            </AlertDialogAction>
            <AlertDialogAction
              disabled={importing}
              onClick={(e) => {
                e.preventDefault();
                void onImportMappings('overwrite');
              }}
            >
              {importing ? <Loader2 className="size-4 animate-spin" /> : null}
              Overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!importResult} onOpenChange={(open) => !open && setImportResult(null)}>
        <DialogContent className="flex max-h-[85vh] flex-col p-0">
          {importResult ? (
            <>
              <DialogHeader className="px-6 pt-6">
                <DialogTitle>{importResult.title}</DialogTitle>
                <DialogDescription>{importResult.summary}</DialogDescription>
                {importResult.created != null ? (
                  <div className="flex flex-wrap gap-2">
                    <Badge variant={importResult.kind === 'error' ? 'outline' : 'success'}>
                      {importResult.created} created
                    </Badge>
                    {importResult.updated ? (
                      <Badge variant="outline">{importResult.updated} updated</Badge>
                    ) : null}
                    {importResult.studentsUpdated != null ? (
                      <Badge variant="outline">{importResult.studentsUpdated} students</Badge>
                    ) : null}
                    {importResult.issues.length > 0 ? (
                      <Badge variant="warning">
                        {importResult.issues.length} issue{importResult.issues.length === 1 ? '' : 's'}
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
              </DialogHeader>
              {importResult.issues.length > 0 ? (
                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
                  <ul className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
                    {importResult.issues.map((issue, index) => (
                      <li key={`${index}-${issue.slice(0, 24)}`} className="flex gap-2">
                        <span className="text-muted-foreground">{index + 1}.</span>
                        <span>{issue}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <DialogFooter className="px-6 pb-6">
                <Button onClick={() => setImportResult(null)}>Close</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
