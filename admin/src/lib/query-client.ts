import { QueryClient } from '@tanstack/react-query';

function shouldRetry(count: number, error: unknown) {
  if (error instanceof Error && 'status' in error) {
    const status = (error as { status: number }).status;
    // 429/503 already retried inside api() for up to 30s — do not stack Query retries.
    if (status === 401 || status === 429 || status === 503) return false;
  }
  return count < 1;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: shouldRetry,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: shouldRetry,
    },
  },
});

export function clearQueryCache() {
  queryClient.clear();
}

export async function invalidateAfterProgramChange(client: QueryClient) {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await client.invalidateQueries({ refetchType: 'active' }, { cancelRefetch: false });
}
