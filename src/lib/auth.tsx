import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { can, DEFAULT_SETTINGS, type Role, type Settings } from '../../shared/domain';
import { errorText } from './api';
import { useDoc } from './data';
import { auth, functions } from './firebase';

export interface Profile { role: Role; name: string; email: string; active: boolean; empId?: string; customerId?: string }
type Status = 'loading' | 'out' | 'verify' | 'ready' | 'error';
interface Ctx {
  status: Status; user: User | null; profile: Profile | null; error: string; settings: Settings;
  can: (action: string) => boolean; refresh: (data?: { name?: string; phone?: string }) => Promise<void>; logout: () => Promise<void>;
}
const AuthContext = createContext<Ctx>(null!);
export const useAuth = () => useContext(AuthContext);

let pendingSignup: { name?: string; phone?: string } = {};
/** Set before creating an account so the first server session has the person's details. */
export const setSignupDetails = (d: typeof pendingSignup) => { pendingSignup = d; };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: Status; user: User | null; error: string }>({ status: 'loading', user: null, error: '' });

  const refresh = useCallback(async (data: { name?: string; phone?: string } = {}) => {
    const user = auth.currentUser;
    if (!user) return setState({ status: 'out', user: null, error: '' });
    try {
      await user.reload();
      await user.getIdToken(true);
      const r = (await httpsCallable(functions, 'session')({ ...pendingSignup, ...data })).data as { status: string; refresh?: boolean };
      pendingSignup = {};
      if (r.refresh) await user.getIdToken(true);
      setState({ status: r.status === 'verify_email' ? 'verify' : 'ready', user, error: '' });
    } catch (e) {
      setState({ status: 'error', user, error: errorText(e) });
    }
  }, []);

  useEffect(() => onAuthStateChanged(auth, (user) => {
    if (!user) return setState((s) => ({ status: 'out', user: null, error: s.error }));
    setState({ status: 'loading', user, error: '' });
    void refresh();
  }), [refresh]);

  const ready = state.status === 'ready';
  const { data: profileDoc, loading } = useDoc(ready ? `users/${state.user!.uid}` : null);
  const profile = profileDoc as unknown as Profile | null;
  const { data: settingsDoc } = useDoc(ready && profile?.active ? 'settings/business' : null);

  const logout = useCallback(async () => { await signOut(auth); setState({ status: 'out', user: null, error: '' }); }, []);
  useEffect(() => { if (profile && !profile.active) void logout(); }, [profile, logout]);

  const value: Ctx = {
    status: ready && loading ? 'loading' : state.status, user: state.user, profile, error: state.error,
    settings: { ...DEFAULT_SETTINGS, ...(settingsDoc as unknown as Settings) },
    can: (action) => can(profile?.role, action), refresh, logout,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
