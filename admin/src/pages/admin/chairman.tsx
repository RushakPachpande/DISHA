import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { FilterX, Loader2, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPagination } from '@/components/admin-pagination';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useDebounce } from '@/hooks/use-debounce';
import { api, ApiError } from '@/lib/api';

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
  const [applyTarget, setApplyTarget] = useState<Mapping | null>(null);
  const [applyResetViewed, setApplyResetViewed] = useState(true);

  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 1000).trim();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkVideo, setBulkVideo] = useState('');
  const [bulkResetViewed, setBulkResetViewed] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [rowSavingId, setRowSavingId] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [searchQ]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [searchQ, page, pageSize]);

  const files = useQuery({
    queryKey: ['chairman-files'],
    queryFn: () => api<{ files: string[] }>('/api/chairman/files'),
  });
  const mappings = useQuery({
    queryKey: ['chairman-videos'],
    queryFn: () => api<{ videos: Mapping[] }>('/api/chairman/videos'),
  });
  const students = useQuery({
    queryKey: ['students', searchQ, page, pageSize, 'chairman'],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (searchQ) params.set('q', searchQ);
      return api<{ students: Student[]; total: number }>(`/api/students?${params}`);
    },
    placeholderData: keepPreviousData,
  });

  const videoFiles = files.data?.files ?? [];
  const videos = mappings.data?.videos ?? [];
  const rows = students.data?.students ?? [];
  const total = students.data?.total ?? 0;
  const pageIds = useMemo(() => rows.map((s) => s.id), [rows]);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const somePageSelected = pageIds.some((id) => selectedIds.has(id));
  const selectedCount = selectedIds.size;

  async function invalidateAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['chairman-videos'] }),
      qc.invalidateQueries({ queryKey: ['chairman-files'] }),
      qc.invalidateQueries({ queryKey: ['students'] }),
    ]);
  }

  async function onUpload(file: File) {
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
      setSelectedIds(new Set());
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Bulk update failed');
    } finally {
      setBulkSaving(false);
    }
  }

  function togglePage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Chairman videos"
        description="Map first names to an uploaded file or a public video link. Students are assigned automatically from their first name after profile setup."
      />

      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void onUpload(file);
        }}
      />

      <Tabs defaultValue="mappings">
        <TabsList>
          <TabsTrigger value="mappings">Name mappings</TabsTrigger>
          <TabsTrigger value="students">Students</TabsTrigger>
        </TabsList>

        <TabsContent value="mappings" className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                placeholder="First name (e.g. Venkatesh)"
                value={firstNameKey}
                onChange={(e) => setFirstNameKey(e.target.value)}
              />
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
            <RadioGroup
              className="flex flex-row gap-4"
              value={sourceType}
              onValueChange={(value) => setSourceType(value as 'FILE' | 'URL')}
            >
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="FILE" id="src-file" />
                Uploaded file
              </label>
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="URL" id="src-url" />
                External link
              </label>
            </RadioGroup>
            {sourceType === 'FILE' ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select value={filename || undefined} onValueChange={setFilename}>
                  <SelectTrigger className="sm:w-56">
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
                  <span className="hidden sm:inline">Upload</span>
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Input
                  placeholder="https://drive.google.com/... or YouTube / OneDrive / direct mp4"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Drive and OneDrive links must be set to anyone with the link can view.
                </p>
              </div>
            )}
          </div>

          <ResponsiveRecordList
            table={
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>First name</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Ready</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="w-40" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mappings.isPending
                      ? Array.from({ length: 4 }).map((_, i) => (
                          <TableRow key={i}>
                            <TableCell colSpan={5}>
                              <Skeleton className="h-8 w-full" />
                            </TableCell>
                          </TableRow>
                        ))
                      : videos.map((v) => (
                          <TableRow key={v.id}>
                            <TableCell className="font-medium">{v.firstNameKey}</TableCell>
                            <TableCell className="max-w-64 truncate" title={mappingSourceLabel(v)}>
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
                : videos.map((v) => (
                    <RecordCard key={v.id}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">{v.firstNameKey}</p>
                          <p className="text-xs text-muted-foreground">{mappingSourceLabel(v)}</p>
                        </div>
                        <Badge variant={v.active ? 'success' : 'outline'}>{v.active ? 'Active' : 'Inactive'}</Badge>
                      </div>
                      <div className="flex justify-end gap-1">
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
                      </div>
                    </RecordCard>
                  ))
            }
          />

          {!mappings.isPending && videos.length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              No first-name mappings yet.
            </p>
          ) : null}
        </TabsContent>

        <TabsContent value="students" className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search students"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={!q}
              aria-label="Clear search"
              onClick={() => setQ('')}
            >
              <FilterX className="size-4" />
            </Button>
          </div>

          {selectedCount > 0 ? (
            <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-medium">{selectedCount.toLocaleString()} selected</p>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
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
                <Button size="sm" variant="outline" onClick={() => setSelectedIds(new Set())}>
                  <X className="size-4" />
                  Clear
                </Button>
                <Button size="sm" disabled={!bulkVideo || bulkSaving} onClick={() => void onBulkAssign()}>
                  {bulkSaving ? <Loader2 className="size-4 animate-spin" /> : null}
                  Set video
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
                    checked={allPageSelected ? true : somePageSelected ? 'indeterminate' : false}
                    onCheckedChange={() => togglePage()}
                    aria-label="Select page"
                  />
                </TableHead>
                <TableHead>Name</TableHead>
                <TableHead className="hidden sm:table-cell">Email</TableHead>
                <TableHead className="hidden md:table-cell">Group</TableHead>
                <TableHead>Video</TableHead>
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
                          checked={selectedIds.has(s.id)}
                          onCheckedChange={(checked) => {
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (checked === true) next.add(s.id);
                              else next.delete(s.id);
                              return next;
                            });
                          }}
                          aria-label={`Select ${s.fullName ?? s.email}`}
                        />
                      </TableCell>
                      <TableCell className="font-medium">{s.fullName ?? '—'}</TableCell>
                      <TableCell className="hidden sm:table-cell">{s.email}</TableCell>
                      <TableCell className="hidden md:table-cell">{s.group?.name ?? '—'}</TableCell>
                      <TableCell>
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
                : rows.map((s) => (
                    <RecordCard key={s.id}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            checked={selectedIds.has(s.id)}
                            onCheckedChange={(checked) => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (checked === true) next.add(s.id);
                                else next.delete(s.id);
                                return next;
                              });
                            }}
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
                  ))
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
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-url">Video URL</Label>
                <Input
                  id="edit-url"
                  placeholder="https://..."
                  value={editUrl}
                  onChange={(e) => setEditUrl(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Drive and OneDrive links must be set to anyone with the link can view.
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
    </div>
  );
}
