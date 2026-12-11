import React, { createContext, useContext, useState, useEffect } from 'react';
import { authApi } from '../services/api';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.removeItem('blockcert_token');
    } catch {
      // Browser storage can be disabled; cookie authentication does not depend on it.
    }
  }, []);

  useEffect(() => {
    const handleSessionExpired = () => {
      setUser(null);
      setSessionExpired(true);
    };
    const handleSessionRefreshed = (event) => {
      if (event.detail) setUser(event.detail);
    };

    window.addEventListener('blockcert:session-expired', handleSessionExpired);
    window.addEventListener('blockcert:session-refreshed', handleSessionRefreshed);
    return () => {
      window.removeEventListener('blockcert:session-expired', handleSessionExpired);
      window.removeEventListener('blockcert:session-refreshed', handleSessionRefreshed);
    };
  }, []);

  useEffect(() => {
    checkLoggedInUser();
  }, []);

  const checkLoggedInUser = async () => {
    try {
      const res = await authApi.initializeSession();
      if (res.success && res.data?.authenticated && res.data.user) {
        setUser(res.data.user);
        setSessionExpired(false);
      } else {
        setUser(null);
        if (res.sessionExpired) setSessionExpired(true);
      }
    } catch (err) {
      console.warn("Session check failed:", err.message);
      if (err.status === 401) {
        setSessionExpired(true);
      } else {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  };

  const login = async (credentials) => {
    const payload = typeof credentials === 'object' ? credentials : { email: arguments[0], password: arguments[1] };
    const res = await authApi.login(payload);
    if (res.success) {
      setUser(res.data);
      setSessionExpired(false);
      return res.data;
    }
  };

  const logout = () => {
    if (user) {
      authApi.logout().catch(() => {});
    }
    setUser(null);
    setSessionExpired(false);
  };

  return (
    <AuthContext.Provider value={{ user, loading, sessionExpired, login, logout, checkLoggedInUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
