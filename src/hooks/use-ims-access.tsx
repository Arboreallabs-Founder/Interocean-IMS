'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { useAuth } from '@/hooks/use-auth';
import { imsFetch } from '@/lib/ims/client';
import { can, type ImsAccess, type Permission } from '@/lib/ims/permissions';

interface AccessState {
  access: ImsAccess | null;
  loading: boolean;
}

const AccessContext = createContext<AccessState>({ access: null, loading: true });

/**
 * What the signed-in person may do, loaded once per page load. It only
 * decides what to show: the API and the database check every request.
 */
export function ImsAccessProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [state, setState] = useState<AccessState>({ access: null, loading: true });

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    imsFetch<{ access: ImsAccess }>('/api/ims/me')
      .then(({ access }) => {
        if (!cancelled) setState({ access, loading: false });
      })
      .catch((err) => {
        console.error('[ImsAccessProvider] could not load access:', err);
        if (!cancelled) setState({ access: null, loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return <AccessContext.Provider value={state}>{children}</AccessContext.Provider>;
}

export function useImsAccess() {
  const { access, loading } = useContext(AccessContext);
  return {
    access,
    loading,
    isAdmin: access?.is_admin ?? false,
    can: (permission: Permission) => can(access, permission),
  };
}
