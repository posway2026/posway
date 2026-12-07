import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('posway_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  function saveSession(token, u) {
    if (token) localStorage.setItem('posway_token', token);
    localStorage.setItem('posway_user', JSON.stringify(u));
    setUser(u);
  }

  async function login(username, password) {
    const data = await api.login(username, password);
    saveSession(data.token, data.user);
  }

  function logout() {
    localStorage.removeItem('posway_token');
    localStorage.removeItem('posway_user');
    setUser(null);
  }

  // (35) Rol va ruxsatlar har safar ilova ochilganda va oynaga qaytilganda
  // serverdan yangilanadi — admin o'zgartirgan ruxsat darhol ko'rinadi.
  const refreshUser = useCallback(async () => {
    if (!localStorage.getItem('posway_token')) return;
    try {
      const fresh = await api.me();
      localStorage.setItem('posway_user', JSON.stringify(fresh));
      setUser(fresh);
    } catch {
      // 401 bo'lsa api.js o'zi login sahifasiga qaytaradi.
    }
  }, []);

  useEffect(() => {
    refreshUser();
    const onFocus = () => refreshUser();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshUser]);

  // can('nasiya') — shu xodim bu amalni bajara oladimi. Admin hammasiga.
  const can = useCallback(
    (key) => !!user && (user.role === 'admin' || (Array.isArray(user.permissions) && user.permissions.includes(key))),
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, login, logout, can, refreshUser, saveSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
