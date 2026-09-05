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
  accessTokenIsFresh,
  bindAccessToken,
  setAuthFailureHandler,
  tryBootstrapSession,
} from './api';
import { clearQueryCache } from './query-client';
import {
  DEFAULT_STUDENT_FEATURES,
  type Onboarding,
  type PortalUser,
  type StudentFeatures,
  type StudentUser,
} from './types';

type AuthState = {
  token: string | null;
  user: PortalUser | null;
  onboarding: Onboarding | null;
  features: StudentFeatures;
  ready: boolean;
  login: (
    email: string,
    password: string,
  ) => Promise<{ user: PortalUser; onboarding: Onboarding | null }>;
  register: (payload: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    confirmPassword: string;
    phone: string;
    specializationId: string;
    collegeId: string;
    courseId: string;
    agreedToPolicy?: boolean;
    hasMedicalCondition: boolean;
    medicalCondition?: string;
    emergencyContact: { name: string; phone: string; relationship: string };
  }) => Promise<Onboarding>;
  changePassword: (payload: {
    currentPassword?: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<PortalUser>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  applyMe: (payload: {
    user: PortalUser;
    onboarding?: Onboarding | null;
    features?: StudentFeatures;
  }) => void;
};

const AuthContext = createContext<AuthState | null>(null);
const STORAGE_KEY = 'induction.auth.student';

function isPortalUser(user: unknown): user is PortalUser {
  if (!user || typeof user !== 'object') return false;
  const role = (user as { role?: string }).role;
  return role === 'student' || role === 'mentor';
}

function load(): { token: string; user: PortalUser } | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token: string; user: PortalUser };
    if (!parsed?.token || !isPortalUser(parsed.user)) {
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
  const [user, setUser] = useState<PortalUser | null>(initial?.user ?? null);
  const [onboarding, setOnboarding] = useState<Onboarding | null>(null);
  const [features, setFeatures] = useState<StudentFeatures>(DEFAULT_STUDENT_FEATURES);
  const [ready, setReady] = useState(false);
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const persist = useCallback((nextToken: string, nextUser: PortalUser) => {
    setToken(nextToken);
    setUser(nextUser);
    tokenRef.current = nextToken;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ token: nextToken, user: nextUser }));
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
            const parsed = JSON.parse(raw) as { user: PortalUser };
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ token: next, user: parsed.user }));
          } catch {
            /* ignore */
          }
        }
      },
    );
  }, []);

  const clear = useCallback(() => {
    setToken(null);
    setUser(null);
    setOnboarding(null);
    setFeatures(DEFAULT_STUDENT_FEATURES);
    tokenRef.current = null;
    sessionStorage.removeItem(STORAGE_KEY);
    clearQueryCache();
  }, []);

  useEffect(() => {
    setAuthFailureHandler((err) => {
      toast.error(err.message || 'Session expired. Please sign in again.');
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
        if (boot && isPortalUser(boot.user)) persist(boot.token, boot.user);
        else if (tokenRef.current) clear();
      }
      if (tokenRef.current && !cancelled) {
        try {
          const me = await api<{
            user: PortalUser;
            onboarding?: Onboarding;
            features?: StudentFeatures;
          }>('/api/auth/me');
          if (!cancelled && tokenRef.current) {
            persist(tokenRef.current, me.user);
            setOnboarding(me.onboarding ?? null);
            setFeatures(me.features ?? DEFAULT_STUDENT_FEATURES);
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
      const data = await api<{
        token: string;
        user: PortalUser;
        onboarding?: Onboarding;
        features?: StudentFeatures;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
        skipAuthRetry: true,
      });
      clearQueryCache();
      persist(data.token, data.user);
      setOnboarding(data.onboarding ?? null);
      setFeatures(data.features ?? DEFAULT_STUDENT_FEATURES);
      return { user: data.user, onboarding: data.onboarding ?? null };
    },
    [persist],
  );

  const register = useCallback(
    async (payload: {
      firstName: string;
      lastName: string;
      email: string;
      password: string;
      confirmPassword: string;
      phone: string;
      specializationId: string;
      collegeId: string;
      agreedToPolicy?: boolean;
      hasMedicalCondition: boolean;
      medicalCondition?: string;
      emergencyContact: { name: string; phone: string; relationship: string };
    }) => {
      const data = await api<{
        token: string;
        user: StudentUser;
        onboarding: Onboarding;
        features?: StudentFeatures;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
        skipAuthRetry: true,
      });
      clearQueryCache();
      persist(data.token, data.user);
      setOnboarding(data.onboarding);
      setFeatures(data.features ?? DEFAULT_STUDENT_FEATURES);
      return data.onboarding;
    },
    [persist],
  );

  const changePassword = useCallback(
    async (payload: { currentPassword?: string; newPassword: string; confirmPassword: string }) => {
      const data = await api<{
        token: string;
        user: PortalUser;
        onboarding?: Onboarding;
        features?: StudentFeatures;
      }>('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      persist(data.token, data.user);
      setOnboarding(data.onboarding ?? null);
      if (data.features) setFeatures(data.features);
      return data.user;
    },
    [persist],
  );

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      /* ignore */
    }
    clear();
  }, [clear]);

  const refreshMe = useCallback(async () => {
    const me = await api<{ user: PortalUser; onboarding?: Onboarding; features?: StudentFeatures }>(
      '/api/auth/me',
    );
    if (tokenRef.current) persist(tokenRef.current, me.user);
    setOnboarding(me.onboarding ?? null);
    setFeatures(me.features ?? DEFAULT_STUDENT_FEATURES);
  }, [persist]);

  const applyMe = useCallback(
    (payload: { user: PortalUser; onboarding?: Onboarding | null; features?: StudentFeatures }) => {
      if (tokenRef.current) persist(tokenRef.current, payload.user);
      if (payload.onboarding !== undefined) setOnboarding(payload.onboarding);
      if (payload.features) setFeatures(payload.features);
    },
    [persist],
  );

  useEffect(() => {
    const onFocus = () => {
      if (!tokenRef.current) return;
      void refreshMe().catch(() => {
        /* ignore */
      });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshMe]);

  const value = useMemo(
    () => ({
      token,
      user,
      onboarding,
      features,
      ready,
      login,
      register,
      changePassword,
      logout,
      refreshMe,
      applyMe,
    }),
    [
      token,
      user,
      onboarding,
      features,
      ready,
      login,
      register,
      changePassword,
      logout,
      refreshMe,
      applyMe,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
