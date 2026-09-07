import { useEffect, useRef } from 'react';
import { useProgramFilter } from '@/hooks/use-program-filter';
import { subscribeProgramFilter, unsubscribeProgramFilter } from '@/lib/socket';

/** Keeps Socket.IO course rooms in sync with the admin program filter. */
export function SocketProgramFilterSync() {
  const { filter } = useProgramFilter();
  const prevCourseIds = useRef<string[]>([]);
  const courseIdsKey = (filter?.courseIds ?? []).slice().sort().join(',');

  useEffect(() => {
    const courseIds = courseIdsKey ? courseIdsKey.split(',') : [];
    const prev = prevCourseIds.current;
    if (prev.length) unsubscribeProgramFilter(prev);
    if (courseIds.length) subscribeProgramFilter(courseIds);
    prevCourseIds.current = courseIds;
    return () => {
      if (courseIds.length) unsubscribeProgramFilter(courseIds);
    };
  }, [courseIdsKey]);

  return null;
}
