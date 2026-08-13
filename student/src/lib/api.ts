const API_URL = import.meta.env.VITE_API_URL || '';

export const AUTH_AUDIENCE = 'student' as const;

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
let getAccessToken: AccessTokenGetter = () => null;
let setAccessToken: AccessTokenSetter = () => undefined;
let refreshPromise: Promise<string | null> | null = null;

export function bindAccessToken(getter: AccessTokenGetter, setter: AccessTokenSetter) {
  getAccessToken = getter;
  setAccessToken = setter;
}

async function postRefresh(): Promise<Response> {
  return fetch(`${API_URL}/api/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audience: AUTH_AUDIENCE }),
  });
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await postRefresh();
      if (res.status === 204 || !res.ok) return null;
      const data = (await res.json()) as { token?: string };
      if (data.token) {
        setAccessToken(data.token);
        return data.token;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function tryBootstrapSession(): Promise<{ token: string; user: unknown } | null> {
  try {
    const res = await postRefresh();
    if (res.status === 204 || !res.ok) return null;
    const data = (await res.json()) as { token?: string; user?: { role?: string } };
    if (data.token && data.user && data.user.role === AUTH_AUDIENCE) {
      return { token: data.token, user: data.user };
    }
    return null;
  } catch {
    return null;
  }
}

export async function api<T>(
  path: string,
  options: RequestInit & { token?: string | null; skipAuthRetry?: boolean } = {},
): Promise<T> {
  const { token, headers, skipAuthRetry, ...rest } = options;
  const bearer = token ?? getAccessToken();
  const doFetch = (access: string | null | undefined) =>
    fetch(`${API_URL}${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        ...(rest.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(access ? { Authorization: `Bearer ${access}` } : {}),
        ...headers,
      },
    });

  let res = await doFetch(bearer);
  if (res.status === 401 && !skipAuthRetry && path !== '/api/auth/refresh') {
    const next = await refreshAccessToken();
    if (next) res = await doFetch(next);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) {
      const err = new ApiError(res.status, data.error || 'Request failed', data.code, data);
      if (res.status === 401 && authFailureHandler && bearer) authFailureHandler(err);
      throw err;
    }
    return data as T;
  }
  if (!res.ok) {
    const err = new ApiError(res.status, 'Request failed');
    if (res.status === 401 && authFailureHandler && bearer) authFailureHandler(err);
    throw err;
  }
  return (await res.blob()) as T;
}

export function assetUrl(path?: string | null) {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  return `${API_URL}${path}`;
}

export { API_URL };
