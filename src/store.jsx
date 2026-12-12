import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from './api';

const AppContext = createContext(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('AppProvider отсутствует');
  return ctx;
}

function Toasts({ items }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={`toast toast-${item.kind}`}>{item.text}</div>
      ))}
    </div>
  );
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const toast = useCallback((text, kind = 'info') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((list) => [...list.slice(-3), { id, text, kind }]);
    const timer = setTimeout(() => {
      setToasts((list) => list.filter((item) => item.id !== id));
      timers.current.delete(id);
    }, 4200);
    timers.current.set(id, timer);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api('/auth/me');
      setUser(data.user || null);
    } catch (error) {
      if (error.status !== 401) toast(error.message, 'error');
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    refresh();
    return () => {
      for (const timer of timers.current.values()) clearTimeout(timer);
    };
  }, [refresh]);

  const [network, setNetwork] = useState({ flags: {}, access: false });

  const refreshNetwork = useCallback(async () => {
    try {
      const data = await api('/network/state');
      setNetwork({ flags: data.flags || {}, access: Boolean(data.access) });
    } catch (error) {
      /* платформа может быть закрыта на техработы — это не ошибка входа */
    }
  }, []);

  const logout = useCallback(async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    setUser(null);
    toast('Вы вышли из аккаунта.', 'info');
  }, [toast]);

  const value = {
    user,
    setUser,
    refresh,
    logout,
    toast,
    loading,
    isOwner: Boolean(user && user.is_owner),
    canPanel: Boolean(user && (user.is_owner || (user.permissions || []).includes('panel.access'))),
    canSettings: Boolean(user && (user.is_owner || (user.permissions || []).includes('settings.access'))),
    canNetwork: Boolean(user && network.access),
    networkFlags: network.flags || {},
    refreshNetwork,
  };

  return (
    <AppContext.Provider value={value}>
      {children}
      <Toasts items={toasts} />
    </AppContext.Provider>
  );
}
