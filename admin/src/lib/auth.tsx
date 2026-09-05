import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';
import {
  api,
  ApiError,
  accessTokenIsFresh,
  bindAccessToken,
  setAuthFailureHandler,
  tryBootstrapSession,
} from './api';
import { clearQueryCache } from './query-client';
import { clearAttendanceQrSession } from './attendance-qr-session';

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'chairman' | 'super_admin';
  groupId?: string | null;
  groupName?: string | null;
  courseId?: string | null;
  collegeId?: string | null;
  courseName?: string | null;
  collegeName?: string | null;
  mustChangePassword?: boolean;
};

export function isAdminPortalRole(role: string | undefined) {
  return role === 'admin' || role === 'chairman' || role === 'super_admin';
}

export function isMutatingAdminRole(role: string | undefined) {
  return role === 'admin' || role === 'super_admin';
}

export function isSuperAdmin(role: string | undefined) {
  return role === 'super_admin';
}

export function isCourseScopedAdmin(user: AdminUser | null | undefined) {
  return user?.role === 'admin' && Boolean(user.courseId);
}

type AuthState = {
  token: string | null;
  user: AdminUser | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<AdminUser>;
  logout: () => Promise<void>;
  changePassword: (payload: {
    currentPassword?: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<AdminUser>;
  /** Replace access JWT after server-side sessionVersion bump (e.g. sign-out-all). */
  replaceAccessToken: (nextToken: string) => void;
};

const AuthContext = createContext<AuthState | null>(null);
const STORAGE_KEY = 'induction.auth.admin';

function load(): { token: string; user: AdminUser } | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token: string; user: AdminUser };
    if (!parsed?.token || !isAdminPortalRole(parsed.user?.role)) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const initial = load();
  const [token, setToken] = useState<string | null>(initial?.token ?? null);
  const [user, setUser] = useState<AdminUser | null>(initial?.user ?? null);
  const [ready, setReady] = useState(false);
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const persist = useCallback((nextToken: string, nextUser: AdminUser) => {
    setToken(nextToken);
    setUser(nextUser);
    tokenRef.current = nextToken;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ token: nextToken, user: nextUser }));
  }, []);

  const clear = useCallback(() => {
    setToken(null);
    setUser(null);
    tokenRef.current = null;
    sessionStorage.removeItem(STORAGE_KEY);
    clearAttendanceQrSession();
    clearQueryCache();
  }, []);

  useEffect(() => {
    bindAccessToken(
      () => tokenRef.current,
      (next) => {
        tokenRef.current = next;
        setToken(next);
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (next && raw) {
          try {
            const parsed = JSON.parse(raw) as { user: AdminUser };
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ token: next, user: parsed.user }));
          } catch {
            /* ignore */
          }
        }
      },
    );
  }, []);

  useEffect(() => {
    setAuthFailureHandler((err: ApiError) => {
      toast.error(err.message || 'Session expired');
      clear();
    });
    return () => setAuthFailureHandler(null);
  }, [clear]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!accessTokenIsFresh(tokenRef.current)) {
        const boot = await tryBootstrapSession();
        if (cancelled) return;
        if (boot) persist(boot.token, boot.user as AdminUser);
        else if (tokenRef.current) clear();
      }
      if (tokenRef.current && !cancelled) {
        try {
          const me = await api<{ user: AdminUser }>('/api/auth/me');
          if (!cancelled && tokenRef.current) {
            if (!isAdminPortalRole(me.user.role)) clear();
            else persist(tokenRef.current, me.user);
          }
        } catch {
          if (!cancelled) clear();
        }
      }
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [clear, persist]);

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await api<{ token: string; user: AdminUser }>('/api/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
        skipAuthRetry: true,
      });
      clearQueryCache();
      persist(data.token, data.user);
      return data.user;
    },
    [persist],
  );

  const changePassword = useCallback(
    async (payload: { currentPassword?: string; newPassword: string; confirmPassword: string }) => {
      const data = await api<{ token: string; user: AdminUser }>('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      persist(data.token, data.user);
      return data.user;
    },
    [persist],
  );

  const replaceAccessToken = useCallback((nextToken: string) => {
    setToken(nextToken);
    tokenRef.current = nextToken;
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { user: AdminUser };
        sessionStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ token: nextToken, user: parsed.user }),
        );
        return;
      } catch {
        /* fall through */
      }
    }
    setUser((prev) => {
      if (prev) {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ token: nextToken, user: prev }));
      }
      return prev;
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      /* ignore */
    }
    clear();
  }, [clear]);

  const value = useMemo(
    () => ({ token, user, ready, login, logout, changePassword, replaceAccessToken }),
    [token, user, ready, login, logout, changePassword, replaceAccessToken],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
