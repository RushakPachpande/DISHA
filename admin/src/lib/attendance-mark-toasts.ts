import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { AttendanceMark } from '@/lib/attendance-qr-session';

function rememberAndToastMarks(
  seenIds: Set<string>,
  baselined: { current: boolean },
  sessionName: string,
  marks: AttendanceMark[],
  onNewMark: (mark: AttendanceMark) => void,
) {
  if (!baselined.current) {
    for (const mark of marks) seenIds.add(mark.id);
    baselined.current = true;
    return;
  }
  for (const mark of marks) {
    if (seenIds.has(mark.id)) continue;
    seenIds.add(mark.id);
    toast.success(`${mark.studentName} just marked attendance in ${sessionName}`);
    onNewMark(mark);
  }
}

export type AttendanceMarkAnnouncer = {
  announcement: string | null;
  /** Socket-first announce; returns false if this recordId was already shown. */
  announceMark: (input: {
    recordId: string;
    studentName: string;
    sessionName?: string;
    toast?: boolean;
  }) => boolean;
  /** Mark a recordId as seen without announcing (e.g. baseline after cache patch). */
  rememberMarkId: (recordId: string) => void;
};

/**
 * Present-mode name flash + Sonner toasts for new attendance marks.
 * Supports both HTTP mark-diff (poll/refetch safety net) and direct socket announce.
 */
export function useAttendanceMarkToasts(
  sessionId: string | undefined,
  sessionName: string | undefined,
  marks: AttendanceMark[] | undefined,
): AttendanceMarkAnnouncer {
  const seenIds = useRef(new Set<string>());
  const baselined = useRef(false);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [announcementKey, setAnnouncementKey] = useState(0);

  useEffect(() => {
    seenIds.current = new Set();
    baselined.current = false;
    setAnnouncement(null);
  }, [sessionId]);

  const rememberMarkId = useCallback((recordId: string) => {
    seenIds.current.add(recordId);
    baselined.current = true;
  }, []);

  const announceMark = useCallback(
    (input: {
      recordId: string;
      studentName: string;
      sessionName?: string;
      toast?: boolean;
    }) => {
      if (seenIds.current.has(input.recordId)) return false;
      seenIds.current.add(input.recordId);
      baselined.current = true;
      const nameForToast = input.sessionName ?? sessionName;
      if (input.toast !== false && nameForToast) {
        toast.success(`${input.studentName} just marked attendance in ${nameForToast}`);
      }
      setAnnouncement(input.studentName);
      setAnnouncementKey((key) => key + 1);
      return true;
    },
    [sessionName],
  );

  useEffect(() => {
    if (!marks || !sessionName) return;
    rememberAndToastMarks(seenIds.current, baselined, sessionName, marks, (mark) => {
      setAnnouncement(mark.studentName);
      setAnnouncementKey((key) => key + 1);
    });
  }, [marks, sessionName]);

  useEffect(() => {
    if (!announcement) return;
    const timer = window.setTimeout(() => setAnnouncement(null), 3000);
    return () => window.clearTimeout(timer);
  }, [announcement, announcementKey]);

  return useMemo(
    () => ({ announcement, announceMark, rememberMarkId }),
    [announcement, announceMark, rememberMarkId],
  );
}
