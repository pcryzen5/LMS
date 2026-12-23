import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, clearApiCache } from '../services/api';
import { Membership, Tenant, User } from '../types';

interface AuthContextType {
  user: User | null;
  activeTenant: Tenant | null;
  memberships: Membership[];
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
  }) => Promise<string>;
  logout: () => Promise<void>;
  switchTenant: (tenantId: string) => Promise<void>;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [activeTenant, setActiveTenant] = useState<Tenant | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const inFlightRefreshRef = useRef<Promise<void> | null>(null);
  const inFlightSwitchRef = useRef<Promise<void> | null>(null);
  const refreshSeqRef = useRef(0);

  const runRefreshAuth = useCallback(async (force = false): Promise<void> => {
    if (!force && inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }

    const seq = ++refreshSeqRef.current;
    const promise = (async () => {
      try {
        const data = await api.get<{
          user: User;
          activeTenant: Tenant | null;
          memberships: Membership[];
        }>('/auth/me');

        if (seq === refreshSeqRef.current) {
          setUser(data.user);
          setActiveTenant(data.activeTenant);
          setMemberships(data.memberships);
        }
      } catch {
        if (seq === refreshSeqRef.current) {
          setUser(null);
          setActiveTenant(null);
          setMemberships([]);
        }
      } finally {
        if (seq === refreshSeqRef.current) {
          setIsLoading(false);
          inFlightRefreshRef.current = null;
        }
      }
    })();

    inFlightRefreshRef.current = promise;
    return promise;
  }, []);

  const refreshAuth = useCallback(async () => {
    return runRefreshAuth(false);
  }, [runRefreshAuth]);

  useEffect(() => {
    runRefreshAuth(false);
  }, [runRefreshAuth]);

  const login = async (email: string, password: string): Promise<void> => {
    const res = await api.post<{
      user: User;
      activeTenant?: Tenant | null;
      memberships?: Membership[];
    }>('/auth/login', { email, password });

    // Hydrate directly from the login payload to avoid a redundant /auth/me round trip
    if (res.user && res.activeTenant !== undefined && Array.isArray(res.memberships)) {
      refreshSeqRef.current += 1;
      inFlightRefreshRef.current = null;
      setUser(res.user);
      setActiveTenant(res.activeTenant);
      setMemberships(res.memberships);
      setIsLoading(false);
      return;
    }
    await runRefreshAuth(true);
  };

  const register = async (data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
  }): Promise<string> => {
    const res = await api.post<{ message: string }>('/auth/register', data);
    await runRefreshAuth(true);
    return res.message;
  };

  const logout = async (): Promise<void> => {
    clearApiCache();
    refreshSeqRef.current += 1;
    inFlightRefreshRef.current = null;
    try {
      await api.post('/auth/logout');
    } finally {
      clearApiCache();
      setUser(null);
      setActiveTenant(null);
      setMemberships([]);
    }
  };

  const switchTenant = async (tenantId: string): Promise<void> => {
    if (activeTenant?.id === tenantId) {
      return;
    }
    if (inFlightSwitchRef.current) {
      return inFlightSwitchRef.current;
    }

    const switchPromise = (async () => {
      const res = await api.post<{ activeTenant?: Tenant | null }>('/auth/switch-tenant', {
        tenantId,
      });
      if (res.activeTenant) {
        refreshSeqRef.current += 1;
        inFlightRefreshRef.current = null;
        setActiveTenant(res.activeTenant);
        return;
      }
      await runRefreshAuth(true);
    })();

    inFlightSwitchRef.current = switchPromise;
    try {
      await switchPromise;
    } finally {
      if (inFlightSwitchRef.current === switchPromise) {
        inFlightSwitchRef.current = null;
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        activeTenant,
        memberships,
        isLoading,
        login,
        register,
        logout,
        switchTenant,
        refreshAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
