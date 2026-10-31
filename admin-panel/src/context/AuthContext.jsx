import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { setUnauthorizedHandler, tokenStore } from '../api/client';

const AuthContext = createContext(null);
const STAFF_ROLES = ['admin', 'teacher'];

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(tokenStore.get()));

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!tokenStore.get()) return;
    api
      .get('/auth/me')
      .then((res) => {
        if (STAFF_ROLES.includes(res.data.data.role)) setUser(res.data.data);
        else tokenStore.clear();
      })
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false));
  }, [logout]);

  const finishLogin = useCallback((res) => {
    const { token, user: u } = res.data.data;
    if (!STAFF_ROLES.includes(u.role)) {
      const e = new Error('STAFF_ONLY');
      e.code = 'STAFF_ONLY';
      throw e;
    }
    tokenStore.set(token);
    setUser(u);
    return u;
  }, []);

  const login = useCallback(
    async (identifier, password) => finishLogin(await api.post('/auth/login', { identifier, password })),
    [finishLogin]
  );
  const loginWithGoogle = useCallback(
    async (credential) => finishLogin(await api.post('/auth/google', { credential })),
    [finishLogin]
  );

  const value = useMemo(
    () => ({ user, setUser, loading, login, loginWithGoogle, logout, isAdmin: user?.role === 'admin' }),
    [user, loading, login, loginWithGoogle, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
