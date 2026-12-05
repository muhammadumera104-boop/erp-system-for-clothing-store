import { collection, doc, onSnapshot, query, where, type WhereFilterOp } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { db } from './firebase';
import { at } from './tenant';

export type Row = Record<string, any> & { id: string };
export type Filter = [string, WhereFilterOp, unknown];

/** Live collection query, newest first. Pass name = null to skip (e.g. role has no access). */
export function useRows(name: string | null, filters: Filter[] = []) {
  const key = name && JSON.stringify([name, filters]);
  const [state, setState] = useState<{ key: string | null; rows: Row[]; error: string }>({ key: null, rows: [], error: '' });
  useEffect(() => {
    if (!key) return;
    const [col, f] = JSON.parse(key) as [string, Filter[]];
    return onSnapshot(query(collection(db, at(col)), ...f.map(([a, op, v]) => where(a, op, v))),
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Row);
        rows.sort((a, b) => String(b.createdAt ?? b.date ?? '').localeCompare(String(a.createdAt ?? a.date ?? '')));
        setState({ key, rows, error: '' });
      },
      (e) => setState({ key, rows: [], error: e.code === 'permission-denied' ? 'You do not have access to this data.' : e.message }));
  }, [key]);
  const ready = state.key === key;
  return { rows: ready && key ? state.rows : [], loading: !!key && !ready, error: ready ? state.error : '' };
}

export function useDoc(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data: Row | null }>({ path: null, data: null });
  useEffect(() => {
    if (!path) return;
    return onSnapshot(doc(db, at(path)), (s) => setState({ path, data: s.exists() ? ({ ...s.data(), id: s.id } as Row) : null }), () => setState({ path, data: null }));
  }, [path]);
  return { data: state.path === path ? state.data : null, loading: !!path && state.path !== path };
}
