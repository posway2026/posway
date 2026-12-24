import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';
import { applyTheme } from './lib/theme.js';
import { followServer } from './lib/branch.js';
import { rememberLogin, loginOffline } from './lib/offlineLogin.js';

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
    if (followServer(u.filial)) return;
    setUser(u);
  }

  // Admin yangi qurilmadan kirsa { need_code, ticket } qaytadi — login sahifasi kodni so'raydi.
  async function login(username, password, second) {
    let data;
    try {
      data = second ? await api.loginCode(second.ticket, second.code) : await api.login(username, password);
      if (data.need_code) return data;
    } catch (err) {
      // (2026-12-15) Server javob bermadi — shu qurilmadagi saqlangan kirish.
      if (!err.network) throw err;
      data = await loginOffline(username, password);
      saveSession(data.token, data.user);
      return null;
    }
    // Avval eslab qolinadi: filial almashsa, saveSession sahifani qayta ochadi.
    await rememberLogin(username, password, { token: data.token, user: data.user });
    saveSession(data.token, data.user);
    return null;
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
      const { token, ...fresh } = await api.me();
      if (token) localStorage.setItem('posway_token', token); // eski kirish «Qurilmalar»ga yozildi
      localStorage.setItem('posway_user', JSON.stringify(fresh));
      if (followServer(fresh.filial)) return;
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

  // (2026-12-22) Mavzu — kirgan xodimniki; chiqilganda odatdagisi.
  useEffect(() => { applyTheme(user?.ui); }, [user]);
  const setUi = useCallback((ui) => setUser((u) => {
    const next = { ...u, ui };
    localStorage.setItem('posway_user', JSON.stringify(next));
    return next;
  }), []);

  // can('nasiya') — shu xodim bu amalni bajara oladimi. Admin hammasiga.
  const can = useCallback(
    (key) => !!user && (user.role === 'admin' || (Array.isArray(user.permissions) && user.permissions.includes(key))),
    [user]
  );

  return (
    <AuthContext.Provider value={{ setUi, user, login, logout, can, refreshUser, saveSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
