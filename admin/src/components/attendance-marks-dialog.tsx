import { useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import type { AbsentStudent, AttendanceMark } from '@/lib/attendance-qr-session';
import { formatDisplayTime } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

type RosterTab = 'total' | 'present' | 'absent';

interface RosterRow {
  key: string;
  studentId: string;
  studentName: string;
  groupName: string;
  status: 'present' | 'absent';
  scannedAt?: string | null;
  source?: 'qr' | 'admin' | null;
  mark?: AttendanceMark;
}

type MarkTarget = {
  studentId: string;
  studentName: string;
  nextStatus: 'present' | 'absent';
};

function formatMarkTime(scannedAt: string) {
  return formatDisplayTime(scannedAt);
}

function compareName(a: string, b: string) {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

function groupLabel(name?: string | null) {
  const trimmed = name?.trim();
  return trimmed ? trimmed : 'No group';
}

function compareGroupThenName(
  a: { groupName?: string | null; studentName: string },
  b: { groupName?: string | null; studentName: string },
) {
  const byGroup = groupLabel(a.groupName).localeCompare(groupLabel(b.groupName), undefined, { sensitivity: 'base' });
  if (byGroup !== 0) return byGroup;
  return compareName(a.studentName, b.studentName);
}

function SourceTrail({
  source,
  scannedAt,
}: {
  source?: 'qr' | 'admin' | null;
  scannedAt?: string | null;
}) {
  if (source === 'admin') {
    return <Badge variant="outline">Admin</Badge>;
  }
  if (scannedAt) {
    return <span className="tabular-nums text-muted-foreground">{formatMarkTime(scannedAt)}</span>;
  }
  return null;
}

export function attendanceOverrideCopy(next: 'present' | 'absent', name: string, sessionName: string) {
  if (next === 'present') {
    return `${name} will be marked present for ${sessionName}. They can start today's quiz if attendance is required. They cannot scan this QR again — only an administrator can change this mark.`;
  }
  return `${name} will be marked absent for ${sessionName}. They cannot scan this QR again. Existing quiz attempts and scores stay. They cannot start a new quiz today unless they have another present session.`;
}

function buildRoster(marks: AttendanceMark[], absent: AbsentStudent[]): RosterRow[] {
  const present = marks.map((mark) => ({
    key: mark.studentId ?? mark.id,
    studentId: mark.studentId ?? '',
    studentName: mark.studentName,
    groupName: groupLabel(mark.groupName),
    status: 'present' as const,
    scannedAt: mark.scannedAt,
    source: mark.source ?? 'qr',
    mark,
  }));
  const absentRows = absent.map((student) => ({
    key: student.id,
    studentId: student.id,
    studentName: student.studentName,
    groupName: groupLabel(student.groupName),
    status: 'absent' as const,
    scannedAt: student.scannedAt,
    source: student.source,
  }));
  return [...present, ...absentRows].sort(compareGroupThenName);
}

function CountTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'neutral' | 'present' | 'absent';
}) {
  return (
    <div
      className={cn(
        'rounded-xl border px-3 py-3 text-center',
        tone === 'present' && 'border-brand-green/30 bg-brand-green/10',
        tone === 'absent' && 'border-warning/30 bg-warning-muted/40',
        tone === 'neutral' && 'bg-muted/40',
      )}
    >
      <p className="text-2xl font-bold tabular-nums tracking-tight">{value}</p>
      <p className="mt-0.5 text-xs font-medium text-muted-foreground">{label}</p>
    </div>
  );
}

function RosterEmpty({ title, description }: { title: string; description: string }) {
  return (
    <Empty className="border-0 p-6 md:p-6">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function StudentRow({
  name,
  groupName,
  trailing,
}: {
  name: string;
  groupName?: string;
  trailing: ReactNode;
}) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm hover:bg-muted/50">
      <span className="min-w-0">
        <span className="block truncate font-medium">{name}</span>
        <span className="block truncate text-xs text-muted-foreground">{groupName || 'No group'}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">{trailing}</span>
    </li>
  );
}

function PresentMarksList({
  marks,
  onMarkAbsent,
  onDeleteMark,
}: {
  marks: AttendanceMark[];
  onMarkAbsent: (mark: AttendanceMark) => void;
  onDeleteMark?: (mark: AttendanceMark) => void;
}) {
  if (marks.length === 0) {
    return <RosterEmpty title="No one present yet" description="Students who scan the QR will appear here." />;
  }
  return (
    <ul className="flex flex-col">
      {[...marks].sort(compareGroupThenName).map((mark) => (
        <StudentRow
          key={mark.id}
          name={mark.studentName}
          groupName={groupLabel(mark.groupName)}
          trailing={
            <>
              <SourceTrail source={mark.source} scannedAt={mark.scannedAt} />
              <Badge variant="success">Present</Badge>
              <Button type="button" size="sm" variant="outline" onClick={() => onMarkAbsent(mark)}>
                Mark absent
              </Button>
              {onDeleteMark ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  aria-label={`Clear attendance for ${mark.studentName}`}
                  onClick={() => onDeleteMark(mark)}
                >
                  <Trash2 />
                </Button>
              ) : null}
            </>
          }
        />
      ))}
    </ul>
  );
}

function AbsentList({
  students,
  onMarkPresent,
}: {
  students: AbsentStudent[];
  onMarkPresent: (student: AbsentStudent) => void;
}) {
  if (students.length === 0) {
    return <RosterEmpty title="Everyone is present" description="No remaining absences for this session." />;
  }
  return (
    <ul className="flex flex-col">
      {[...students].sort(compareGroupThenName).map((student) => (
        <StudentRow
          key={student.id}
          name={student.studentName}
          groupName={groupLabel(student.groupName)}
          trailing={
            <>
              <SourceTrail source={student.source} scannedAt={student.scannedAt} />
              <Badge variant="warning">Absent</Badge>
              <Button type="button" size="sm" variant="outline" onClick={() => onMarkPresent(student)}>
                Mark present
              </Button>
            </>
          }
        />
      ))}
    </ul>
  );
}

function TotalList({
  rows,
  onMark,
  onDeleteMark,
}: {
  rows: RosterRow[];
  onMark: (target: MarkTarget) => void;
  onDeleteMark?: (mark: AttendanceMark) => void;
}) {
  if (rows.length === 0) {
    return <RosterEmpty title="No students registered yet" description="Registered students will appear here." />;
  }
  return (
    <ul className="flex flex-col">
      {rows.map((row) => {
        const mark = row.mark;
        return (
          <StudentRow
            key={row.key}
            name={row.studentName}
            groupName={row.groupName}
            trailing={
              row.status === 'present' ? (
                <>
                  <SourceTrail source={row.source} scannedAt={row.scannedAt} />
                  <Badge variant="success">Present</Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!row.studentId}
                    onClick={() =>
                      onMark({ studentId: row.studentId, studentName: row.studentName, nextStatus: 'absent' })
                    }
                  >
                    Mark absent
                  </Button>
                  {onDeleteMark && mark ? (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`Clear attendance for ${row.studentName}`}
                      onClick={() => onDeleteMark(mark)}
                    >
                      <Trash2 />
                    </Button>
                  ) : null}
                </>
              ) : (
                <>
                  <SourceTrail source={row.source} scannedAt={row.scannedAt} />
                  <Badge variant="warning">Absent</Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      onMark({ studentId: row.studentId, studentName: row.studentName, nextStatus: 'present' })
                    }
                  >
                    Mark present
                  </Button>
                </>
              )
            }
          />
        );
      })}
    </ul>
  );
}

export function AttendanceMarksDialog({
  open,
  onOpenChange,
  sessionId,
  sessionName,
  marks,
  absentStudents,
  registeredCount,
  presentCount,
  absentCount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string | undefined;
  sessionName: string;
  marks: AttendanceMark[];
  absentStudents: AbsentStudent[];
  registeredCount: number;
  presentCount: number;
  absentCount: number;
}) {
  const qc = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<AttendanceMark | null>(null);
  const [markTarget, setMarkTarget] = useState<MarkTarget | null>(null);
  const [clearing, setClearing] = useState(false);
  const [marking, setMarking] = useState(false);
  const [tab, setTab] = useState<RosterTab>('present');
  const canClearMarks = import.meta.env.DEV;
  const roster = useMemo(() => buildRoster(marks, absentStudents), [marks, absentStudents]);

  async function invalidateAttendance() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['att-status', sessionId] }),
      qc.invalidateQueries({ queryKey: ['att-status-roster', sessionId] }),
      qc.invalidateQueries({ queryKey: ['att-admin'] }),
      qc.invalidateQueries({ queryKey: ['reports-overview'] }),
      qc.invalidateQueries({ queryKey: ['admin-dash'] }),
    ]);
  }

  async function onClearMark() {
    if (!deleteTarget || !sessionId) return;
    setClearing(true);
    try {
      await api(`/api/attendance/admin/${sessionId}/records/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`${deleteTarget.studentName}'s attendance was cleared`);
      setDeleteTarget(null);
      await invalidateAttendance();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not clear attendance');
    } finally {
      setClearing(false);
    }
  }

  async function onOverride() {
    if (!markTarget || !sessionId) return;
    setMarking(true);
    try {
      await api(`/api/attendance/admin/${sessionId}/records/${markTarget.studentId}`, {
        method: 'PUT',
        body: JSON.stringify({ status: markTarget.nextStatus }),
      });
      toast.success(
        markTarget.nextStatus === 'present'
          ? `${markTarget.studentName} marked present`
          : `${markTarget.studentName} marked absent`,
      );
      setMarkTarget(null);
      await invalidateAttendance();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not update attendance');
    } finally {
      setMarking(false);
    }
  }

  const clearHandler = canClearMarks ? setDeleteTarget : undefined;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          onOpenChange(next);
          if (!next) {
            setDeleteTarget(null);
            setMarkTarget(null);
          }
        }}
      >
        <DialogContent className="flex max-h-[min(90vh,42rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b px-6 pt-6 pr-12 pb-4">
            <DialogTitle className="flex items-center gap-2">
              <Users className="size-5 text-muted-foreground" />
              Attendance roster
            </DialogTitle>
            <DialogDescription>{sessionName}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-2 px-6 pt-4">
            <CountTile label="Total" value={registeredCount} tone="neutral" />
            <CountTile label="Present" value={presentCount} tone="present" />
            <CountTile label="Absent" value={absentCount} tone="absent" />
          </div>
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as RosterTab)}
            className="flex min-h-0 flex-1 flex-col px-6 pt-4 pb-5"
          >
            <TabsList className="shrink-0">
              <TabsTrigger value="total" className="gap-1.5">
                Total
                <span className="tabular-nums opacity-70">{registeredCount}</span>
              </TabsTrigger>
              <TabsTrigger value="present" className="gap-1.5">
                Present
                <span className="tabular-nums opacity-70">{presentCount}</span>
              </TabsTrigger>
              <TabsTrigger value="absent" className="gap-1.5">
                Absent
                <span className="tabular-nums opacity-70">{absentCount}</span>
              </TabsTrigger>
            </TabsList>
            <div className="mt-3 min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border bg-muted/20">
              <TabsContent value="total" className="mt-0 p-1">
                <TotalList rows={roster} onMark={setMarkTarget} onDeleteMark={clearHandler} />
              </TabsContent>
              <TabsContent value="present" className="mt-0 p-1">
                <PresentMarksList
                  marks={marks}
                  onMarkAbsent={(mark) =>
                    setMarkTarget({
                      studentId: mark.studentId ?? '',
                      studentName: mark.studentName,
                      nextStatus: 'absent',
                    })
                  }
                  onDeleteMark={clearHandler}
                />
              </TabsContent>
              <TabsContent value="absent" className="mt-0 p-1">
                <AbsentList
                  students={absentStudents}
                  onMarkPresent={(student) =>
                    setMarkTarget({
                      studentId: student.id,
                      studentName: student.studentName,
                      nextStatus: 'present',
                    })
                  }
                />
              </TabsContent>
            </div>
          </Tabs>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        title="Clear this attendance mark?"
        description={
          deleteTarget ? (
            <>
              Remove <span className="font-medium">{deleteTarget.studentName}</span> from this session? They can scan
              again as if they never marked. Reports will no longer include this record. Dev only.
            </>
          ) : null
        }
        confirmLabel="Clear mark"
        variant="destructive"
        loading={clearing}
        onConfirm={() => void onClearMark()}
      />
      <ConfirmDialog
        open={Boolean(markTarget)}
        onOpenChange={(next) => {
          if (!next) setMarkTarget(null);
        }}
        title={markTarget?.nextStatus === 'present' ? 'Mark present?' : 'Mark absent?'}
        description={
          markTarget ? attendanceOverrideCopy(markTarget.nextStatus, markTarget.studentName, sessionName) : null
        }
        confirmLabel={markTarget?.nextStatus === 'present' ? 'Mark present' : 'Mark absent'}
        variant="warning"
        loading={marking}
        onConfirm={() => void onOverride()}
      />
    </>
  );
}
