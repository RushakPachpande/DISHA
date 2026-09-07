import { decrementRequests, incrementRequests } from '@/lib/global-loading';

const API_URL = import.meta.env.VITE_API_URL || '';

export const AUTH_AUDIENCE = 'admin' as const;

const PLEASE_WAIT = 'Please wait while we process your request...';
const RETRY_BUDGET_MS = 30_000;
/** Cap hung fetches (e.g. Vite proxy when API is down) so the global overlay cannot stick forever. */
const REQUEST_TIMEOUT_MS = 20_000;
const API_UNREACHABLE = 'Cannot reach the API. Check that it is running on port 3001.';
const API_TIMED_OUT = 'Request timed out. Check that the API is running on port 3001.';

function mergeAbortSignals(
  userSignal: AbortSignal | null | undefined,
  timeoutMs: number,
): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!userSignal) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([userSignal, timeout]);
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (userSignal.aborted || timeout.aborted) {
    ctrl.abort();
    return ctrl.signal;
  }
  userSignal.addEventListener('abort', onAbort, { once: true });
  timeout.addEventListener('abort', onAbort, { once: true });
  return ctrl.signal;
}

function mapFetchFailure(err: unknown): never {
  if (err instanceof ApiError) throw err;
  const name = err instanceof Error ? err.name : '';
  if (name === 'AbortError' || name === 'TimeoutError') {
    throw new ApiError(504, API_TIMED_OUT);
  }
  if (err instanceof TypeError) {
    throw new ApiError(503, API_UNREACHABLE);
  }
  throw err;
}

export type ApiProgramScope = { collegeId: string; courseId: string };
export type ApiProgramFilter = { collegeIds: string[]; courseIds: string[] };

type ProgramScopeGetter = () => ApiProgramScope | null;
type ProgramFilterGetter = () => ApiProgramFilter | null;

let getProgramScope: ProgramScopeGetter = () => null;
let getProgramFilter: ProgramFilterGetter = () => null;

export function bindProgramScope(getter: ProgramScopeGetter) {
  getProgramScope = getter;
}

export function bindProgramFilter(getter: ProgramFilterGetter) {
  getProgramFilter = getter;
}

function shouldAttachProgramScope(path: string): boolean {
  if (path.startsWith('/api/auth/')) return false;
  if (path === '/api/colleges' || path.startsWith('/api/colleges/')) return false;
  if (path === '/api/admin/admins' || path.startsWith('/api/admin/admins/')) return false;
  return true;
}

/** Dashboard / reports / stats / leaderboard / groups reads use collegeIds+courseIds when the nested program filter is set. */
function isMultiFilterPath(path: string): boolean {
  const pathname = path.split('?')[0] ?? path;
  if (pathname === '/api/admin/stats') return true;
  if (pathname.startsWith('/api/reports/')) return true;
  if (pathname.startsWith('/api/leaderboards/')) return true;
  if (pathname === '/api/groups' || pathname === '/api/groups/') return true;
  return false;
}

function withProgramScopeParams(path: string): string {
  if (!shouldAttachProgramScope(path)) return path;
  const [pathname, search = ''] = path.split('?');
  const params = new URLSearchParams(search);

  if (isMultiFilterPath(path)) {
    const filter = getProgramFilter();
    if (filter?.collegeIds.length && filter?.courseIds.length) {
      if (!params.has('collegeIds')) params.set('collegeIds', filter.collegeIds.join(','));
      if (!params.has('courseIds')) params.set('courseIds', filter.courseIds.join(','));
      // Singular params only when exactly one college is selected.
      if (filter.collegeIds.length === 1 && filter.courseIds.length === 1) {
        if (!params.has('collegeId')) params.set('collegeId', filter.collegeIds[0]!);
        if (!params.has('courseId')) params.set('courseId', filter.courseIds[0]!);
      }
      const qs = params.toString();
      return qs ? `${pathname}?${qs}` : (pathname ?? path);
    }
  }

  const scope = getProgramScope();
  if (!scope) return path;
  if (!params.has('collegeId')) params.set('collegeId', scope.collegeId);
  if (!params.has('courseId')) params.set('courseId', scope.courseId);
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : (pathname ?? path);
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: unknown;
  constructor(status: number, message: string, code?: string, data?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

type AuthFailureHandler = (err: ApiError) => void;
let authFailureHandler: AuthFailureHandler | null = null;
export function setAuthFailureHandler(handler: AuthFailureHandler | null) {
  authFailureHandler = handler;
}

type AccessTokenGetter = () => string | null;
type AccessTokenSetter = (token: string | null) => void;
type RotatedSession = { token: string; user: unknown };

const ACCESS_EXPIRY_SKEW_MS = 10_000;

let getAccessToken: AccessTokenGetter = () => null;
let setAccessToken: AccessTokenSetter = () => undefined;
let rotatePromise: Promise<RotatedSession | null> | null = null;

export function bindAccessToken(getter: AccessTokenGetter, setter: AccessTokenSetter) {
  getAccessToken = getter;
  setAccessToken = setter;
}

export function readAccessToken() {
  return getAccessToken();
}

function decodeJwtPayload(token: string): { exp?: number; typ?: string } | null {
  try {
    const segment = token.split('.')[1];
    if (!segment) return null;
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(padded)) as { exp?: number; typ?: string };
  } catch {
    return null;
  }
}

export function accessTokenIsFresh(token: string | null | undefined): boolean {
  if (!token) return false;
  const payload = decodeJwtPayload(token);
  if (typeof payload?.exp !== 'number') return false;
  if (payload.typ && payload.typ !== AUTH_AUDIENCE) return false;
  return payload.exp * 1000 > Date.now() + ACCESS_EXPIRY_SKEW_MS;
}

async function postRefresh(): Promise<Response> {
  return fetch(`${API_URL}/api/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audience: AUTH_AUDIENCE }),
  });
}

async function rotateSession(): Promise<RotatedSession | null> {
  if (rotatePromise) return rotatePromise;
  rotatePromise = (async () => {
    try {
      const res = await postRefresh();
      if (res.status === 204 || !res.ok) return null;
      const data = (await res.json()) as { token?: string; user?: { role?: string } };
      if (
        !data.token ||
        (data.user?.role !== 'admin' &&
          data.user?.role !== 'chairman' &&
          data.user?.role !== 'super_admin' &&
          data.user?.role !== 'hod')
      ) {
        return null;
      }
      setAccessToken(data.token);
      return { token: data.token, user: data.user };
    } catch {
      return null;
    } finally {
      rotatePromise = null;
    }
  })();
  return rotatePromise;
}

async function refreshAccessToken(): Promise<string | null> {
  const rotated = await rotateSession();
  return rotated?.token ?? null;
}

export async function tryBootstrapSession(): Promise<RotatedSession | null> {
  return rotateSession();
}

function rejectExpiredSession(hadToken: boolean): never {
  const err = new ApiError(401, 'Unauthorized');
  if (hadToken && authFailureHandler) authFailureHandler(err);
  throw err;
}

async function resolveAccessToken(
  token: string | null | undefined,
  skipAuthRetry: boolean | undefined,
  path: string,
): Promise<string | null> {
  const bearer = token ?? getAccessToken();
  if (skipAuthRetry || path === '/api/auth/refresh') return bearer;
  if (accessTokenIsFresh(bearer)) return bearer;
  if (!bearer) return null;
  const next = await refreshAccessToken();
  if (next) return next;
  rejectExpiredSession(true);
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

function retryDelayMs(res: Response, attempt: number): number {
  const raw = res.headers.get('Retry-After');
  if (raw) {
    const seconds = Number.parseInt(raw, 10);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(Math.max(seconds, 1) * 1000, 5_000);
    }
  }
  return Math.min(500 * 2 ** attempt, 4_000);
}

function isMutationMethod(method: string) {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
}

export type ApiRequestOptions = RequestInit & {
  token?: string | null;
  skipAuthRetry?: boolean;
  /** Skip the blocking overlay for background polls / soft refreshes. */
  skipGlobalLoading?: boolean;
};

export async function api<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const scopedPath = withProgramScopeParams(path);
  const { token, headers, skipAuthRetry, skipGlobalLoading, signal, ...rest } = options;
  const method = (rest.method ?? 'GET').toUpperCase();
  const shouldShowLoading = isMutationMethod(method) && !skipGlobalLoading;

  let loadingHeld = false;
  const holdLoading = () => {
    if (loadingHeld) return;
    incrementRequests();
    loadingHeld = true;
  };
  const releaseLoading = () => {
    if (!loadingHeld) return;
    decrementRequests();
    loadingHeld = false;
  };

  if (shouldShowLoading) holdLoading();

  try {
    const access = await resolveAccessToken(token, skipAuthRetry, scopedPath);
    const doFetch = (bearer: string | null) =>
      fetch(`${API_URL}${scopedPath}`, {
        ...rest,
        signal: mergeAbortSignals(signal, REQUEST_TIMEOUT_MS),
        credentials: 'include',
        headers: {
          ...(rest.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          ...headers,
        },
      });

    let res = await doFetch(access);
    if (res.status === 401 && !skipAuthRetry && path !== '/api/auth/refresh') {
      const next = await refreshAccessToken();
      if (next) res = await doFetch(next);
    }

    const startedAt = Date.now();
    let attempt = 0;
    while ((res.status === 429 || res.status === 503) && Date.now() - startedAt < RETRY_BUDGET_MS) {
      holdLoading();
      const delay = retryDelayMs(res, attempt);
      await res.arrayBuffer().catch(() => undefined);
      await sleep(delay);
      attempt += 1;
      if (Date.now() - startedAt >= RETRY_BUDGET_MS) break;
      res = await doFetch(accessTokenIsFresh(getAccessToken()) ? getAccessToken() : access);
    }

    if (res.status === 429 || res.status === 503) {
      throw new ApiError(res.status, PLEASE_WAIT);
    }

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (!res.ok) {
        const err = new ApiError(
          res.status,
          data.error ||
            'The server could not complete this request. Check your input and try again.',
          data.code,
          data,
        );
        if (res.status === 401 && authFailureHandler && access) authFailureHandler(err);
        throw err;
      }
      return data as T;
    }
    if (!res.ok) {
      const err = new ApiError(
        res.status,
        'The server could not complete this request. Check your connection and try again.',
      );
      if (res.status === 401 && authFailureHandler && access) authFailureHandler(err);
      throw err;
    }
    return (await res.blob()) as T;
  } catch (err) {
    mapFetchFailure(err);
  } finally {
    releaseLoading();
  }
}

export function assetUrl(path?: string | null) {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  return `${API_URL}${path}`;
}

export { API_URL };
