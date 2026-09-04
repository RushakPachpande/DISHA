import { useSyncExternalStore } from 'react';

let activeRequestsCount = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function incrementRequests() {
  activeRequestsCount += 1;
  emit();
}

export function decrementRequests() {
  activeRequestsCount = Math.max(0, activeRequestsCount - 1);
  emit();
}

export function getActiveRequestsCount() {
  return activeRequestsCount;
}

export function subscribeGlobalLoading(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useGlobalLoading() {
  return useSyncExternalStore(
    subscribeGlobalLoading,
    () => activeRequestsCount > 0,
    () => false,
  );
}
