const PREFIX = 'induction.reflection.draft';

export function reflectionDraftKey(studentId: string, reflectionId: string) {
  return `${PREFIX}.${studentId}.${reflectionId}`;
}

export function loadReflectionDrafts(
  studentId: string,
  reflectionId: string,
): Record<string, string> {
  try {
    const raw = localStorage.getItem(reflectionDraftKey(studentId, reflectionId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const drafts: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') drafts[key] = value;
    }
    return drafts;
  } catch {
    return {};
  }
}

export function saveReflectionDrafts(
  studentId: string,
  reflectionId: string,
  drafts: Record<string, string>,
) {
  localStorage.setItem(reflectionDraftKey(studentId, reflectionId), JSON.stringify(drafts));
}

export function clearReflectionDrafts(studentId: string, reflectionId: string) {
  localStorage.removeItem(reflectionDraftKey(studentId, reflectionId));
}

export function hasReflectionDraft(studentId: string, reflectionId: string) {
  return Object.values(loadReflectionDrafts(studentId, reflectionId)).some(
    (value) => value.trim().length > 0,
  );
}
