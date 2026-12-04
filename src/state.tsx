import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type { AppData, Workspace } from '../shared/types';
import { request, workspace as currentWorkspace, ApiError, post } from './api';
type State = {
  data: AppData | null;
  loading: boolean;
  error: string;
  busy: boolean;
  workspace: Workspace;
  reload: () => Promise<void>;
  switchWorkspace: (w: Workspace) => void;
  run: <T>(fn: () => Promise<T>, message?: string) => Promise<T | undefined>;
  notify: (message: string) => void;
  toast: string;
  clearToast: () => void;
};
const Context = createContext<State>(null!);
export function Provider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<AppData | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [pending, setPending] = useState(0),
    [toast, setToast] = useState(''),
    [workspace, setWorkspace] = useState<Workspace>(currentWorkspace);
  const generation = useRef(0),
    toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const notify = useCallback((message: string) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 7000);
  }, []);
  const reload = useCallback(async () => {
    const requestId = ++generation.current;
    try {
      const next = await request<AppData>('/state');
      if (requestId === generation.current) {
        setData(next);
        setError('');
      }
    } catch (e) {
      if (requestId === generation.current) setError((e as Error).message);
    } finally {
      if (requestId === generation.current) setLoading(false);
    }
  }, []);
  const switchWorkspace = useCallback(
    (w: Workspace) => {
      localStorage.setItem('fragment-workspace', w);
      setWorkspace(w);
      setData(null);
      setLoading(true);
      void reload();
    },
    [reload],
  );
  useEffect(() => {
    void reload();
    const focus = () => void reload();
    const storage = (e: StorageEvent) => {
      if (e.key === 'fragment-workspace') {
        setWorkspace(currentWorkspace());
        setData(null);
        setLoading(true);
        void reload();
      }
    };
    window.addEventListener('focus', focus);
    window.addEventListener('storage', storage);
    const timer = setInterval(focus, 30000);
    return () => {
      clearInterval(timer);
      clearTimeout(toastTimer.current);
      window.removeEventListener('focus', focus);
      window.removeEventListener('storage', storage);
    };
  }, [reload]);
  async function run<T>(fn: () => Promise<T>, message = '已保存'): Promise<T | undefined> {
    setPending((n) => n + 1);
    try {
      const value = await fn();
      await reload();
      if (message) notify(message);
      return value;
    } catch (e) {
      notify((e as Error).message);
      if (e instanceof ApiError && e.status === 409) await reload();
      return undefined;
    } finally {
      setPending((n) => n - 1);
    }
  }
  return (
    <Context.Provider
      value={{
        data,
        loading,
        error,
        busy: pending > 0,
        workspace,
        reload,
        switchWorkspace,
        run,
        notify,
        toast,
        clearToast: () => setToast(''),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export const useApp = () => useContext(Context);
