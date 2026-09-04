import { useEffect, useRef, useState } from 'react';
import type { AttendanceMark } from '@/lib/attendance-qr-session';

function rememberNewMarks(
  seenIds: Set<string>,
  baselined: { current: boolean },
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
    rememberNewMarks(seenIds.current, baselined, marks, (mark) => {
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
