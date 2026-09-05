import { useEffect, useRef, useState } from 'react';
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

export function useAttendanceMarkToasts(
  sessionId: string | undefined,
  sessionName: string | undefined,
  marks: AttendanceMark[] | undefined,
) {
  const seenIds = useRef(new Set<string>());
  const baselined = useRef(false);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [announcementKey, setAnnouncementKey] = useState(0);

  useEffect(() => {
    seenIds.current = new Set();
    baselined.current = false;
    setAnnouncement(null);
  }, [sessionId]);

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

  return announcement;
}
