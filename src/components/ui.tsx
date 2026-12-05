import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { errorText, newRequestId } from '../lib/api';
import { toCsv, toExcel, toPdf, type Cell, type Sheet } from '../lib/export';
import { useT } from '../lib/i18n';

// ---- toasts ----
const ToastContext = createContext<(message: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<{ id: number; message: string; bad: boolean }[]>([]);
  const push = useCallback((message: string, bad = false) => {
    const id = Date.now() + Math.random();
    setList((l) => [...l, { id, message, bad }]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), bad ? 6000 : 3500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{list.map((x) => <div key={x.id} className={x.bad ? 'toast bad' : 'toast'}>{x.message}</div>)}</div>
    </ToastContext.Provider>
  );
}
/** Runs an async action with a busy flag and shows success or the error. */
export function useRun() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    try { await fn(); if (success) toast(success); return true; }
    catch (e) { toast(errorText(e), true); return false; }
    finally { setBusy(false); }
  }, [toast]);
  return [run, busy] as const;
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  const t = useT();
  return <header className="page-head"><h1>{t(title)}</h1><div className="actions">{children}</div></header>;
}
export function Stat({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: 'good' | 'bad' | 'gold'; hint?: string }) {
  const t = useT();
  return <div className={`stat ${tone ?? ''}`}><span>{t(label)}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</div>;
}
export function Card({ title, children, actions, wide }: { title?: string; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  const t = useT();
  return <section className={wide ? 'card wide' : 'card'}>{(title || actions) && <div className="card-head">{title && <h2>{t(title)}</h2>}<div className="actions">{actions}</div></div>}{children}</section>;
}
export const Badge = ({ value }: { value: string }) => <span className={`badge b-${String(value).toLowerCase().replace(/[^a-z]+/g, '-')}`}>{String(value).replace(/_/g, ' ')}</span>;
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: T[]; value: T; onChange: (v: T) => void }) {
  const t = useT();
  return <div className="tabs" role="tablist">{tabs.map((x) => <button key={x} role="tab" aria-selected={x === value} className={x === value ? 'on' : ''} onClick={() => onChange(x)}>{t(x)}</button>)}</div>;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="modal-head"><h2>{t(title)}</h2><button type="button" className="icon" onClick={onClose} aria-label={t('Close')}><X size={18} /></button></div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

// ---- forms ----
export type Option = string | [value: string, label: string];
export interface Field {
  name: string; label: string; type?: 'text' | 'number' | 'date' | 'month' | 'time' | 'email' | 'password' | 'select' | 'textarea' | 'checkbox' | 'file';
  options?: Option[]; required?: boolean; full?: boolean; hint?: string; min?: number; step?: number; accept?: string;
}
export type Values = Record<string, any>;

export function Fields({ fields, values, set }: { fields: Field[]; values: Values; set: (name: string, value: unknown) => void }) {
  const t = useT();
  return (
    <>{fields.map((f) => {
      const common = { id: `f-${f.name}`, required: f.required, value: values[f.name] ?? '', onChange: (e: { target: { value: string } }) => set(f.name, e.target.value) };
      return (
        <label key={f.name} className={f.full || f.type === 'textarea' ? 'field full' : f.type === 'checkbox' ? 'field check' : 'field'}>
          {f.type === 'checkbox' && <input type="checkbox" checked={!!values[f.name]} onChange={(e) => set(f.name, e.target.checked)} />}
          <span>{t(f.label)}{f.required && <b aria-hidden> *</b>}</span>
          {f.type === 'select' ? (
            <select {...common}>{!f.required && <option value="">—</option>}{f.required && !values[f.name] && <option value="">Select…</option>}
              {f.options?.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</select>
          ) : f.type === 'textarea' ? <textarea rows={3} {...common} />
            : f.type === 'file' ? <input type="file" accept={f.accept} onChange={(e) => set(f.name, e.target.files?.[0])} />
              : f.type !== 'checkbox' ? <input type={f.type ?? 'text'} min={f.min ?? (f.type === 'number' ? 0 : undefined)} step={f.step ?? (f.type === 'number' ? 'any' : undefined)} {...common} /> : null}
          {f.hint && <small>{t(f.hint)}</small>}
        </label>
      );
    })}</>
  );
}

/** Modal form. The request id stays the same across retries so a double submit cannot duplicate records. */
export function FormModal({ title, fields, initial = {}, submit, onClose, submitLabel = 'Save', success = 'Saved', children, wide }: {
  title: string; fields: Field[]; initial?: Values; submit: (values: Values, requestId: string) => Promise<unknown>; onClose: () => void;
  submitLabel?: string; success?: string; children?: (values: Values, set: (n: string, v: unknown) => void) => ReactNode; wide?: boolean;
}) {
  const t = useT();
  const [values, setValues] = useState<Values>(initial);
  const [requestId, setRequestId] = useState<string>(newRequestId);
  const [run, busy] = useRun();
  const set = (name: string, value: unknown) => { setValues((v) => ({ ...v, [name]: value })); setRequestId(newRequestId()); };
  return (
    <Modal title={title} onClose={onClose} wide={wide}>
      <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => submit(values, requestId), success)) onClose(); }}>
        <Fields fields={fields} values={values} set={set} />
        {children && <div className="full">{children(values, set)}</div>}
        <div className="form-actions"><button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button><button className="btn" disabled={busy}>{busy ? '…' : t(submitLabel)}</button></div>
      </form>
    </Modal>
  );
}

// ---- tables ----
export interface Column<T> { head: string; cell: (row: T) => ReactNode; value?: (row: T) => Cell; num?: boolean }
const PAGE = 15;

export function ExportButtons({ sheet, subtitle }: { sheet: () => Sheet; subtitle?: string }) {
  const [run] = useRun();
  return (
    <span className="export"><Download size={14} aria-hidden />
      <button type="button" onClick={() => run(async () => toCsv(sheet()))}>CSV</button>
      <button type="button" onClick={() => run(() => toExcel(sheet()))}>Excel</button>
      <button type="button" onClick={() => run(() => toPdf(sheet(), subtitle))}>PDF</button>
    </span>
  );
}

export function Table<T extends { id: string }>({ rows, columns, title, loading, error, search = true, onRow, toolbar, empty = 'No records yet' }: {
  rows: T[]; columns: Column<T>[]; title?: string; loading?: boolean; error?: string; search?: boolean; onRow?: (row: T) => void; toolbar?: ReactNode; empty?: string;
}) {
  const t = useT();
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ i: number; dir: 1 | -1 } | null>(null);
  const filtered = useMemo(() => {
    const q = term.trim().toLowerCase();
    let out = q ? rows.filter((r) => JSON.stringify(Object.values(r)).toLowerCase().includes(q)) : rows;
    const col = sort && columns[sort.i];
    if (col?.value) out = [...out].sort((a, b) => { const x = col.value!(a), y = col.value!(b); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort!.dir; });
    return out;
  }, [rows, term, sort, columns]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const sheet = (): Sheet => {
    const cols = columns.filter((c) => c.value);
    return { title: title ?? 'Export', head: cols.map((c) => c.head), rows: filtered.map((r) => cols.map((c) => c.value!(r))) };
  };
  return (
    <div className="table-block">
      <div className="toolbar">
        {search && <input type="search" placeholder={`${t('Search')}…`} aria-label={t('Search')} value={term} onChange={(e) => { setTerm(e.target.value); setPage(0); }} />}
        {toolbar}
        {title && <ExportButtons sheet={sheet} />}
      </div>
      {error ? <p className="empty bad">{error}</p> : loading ? <div className="skeleton" aria-label="Loading" /> : filtered.length === 0 ? <p className="empty">{t(empty)}</p> : (
        <div className="scroll">
          <table>
            <thead><tr>{columns.map((c, i) => (
              <th key={c.head + i} className={c.num ? 'num' : ''}>{c.value ? <button type="button" onClick={() => setSort({ i, dir: sort?.i === i && sort.dir === 1 ? -1 : 1 })}>{t(c.head)}{sort?.i === i ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</button> : t(c.head)}</th>
            ))}</tr></thead>
            <tbody>{filtered.slice(current * PAGE, (current + 1) * PAGE).map((r) => (
              <tr key={r.id} className={onRow ? 'click' : ''} onClick={onRow ? (e) => { if (!(e.target as HTMLElement).closest('button,a,input,select')) onRow(r); } : undefined}>
                {columns.map((c, i) => <td key={i} className={c.num ? 'num' : ''}>{c.cell(r)}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {pages > 1 && <div className="pager">
        <button type="button" className="icon" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
        <span>{current + 1} / {pages} · {filtered.length}</span>
        <button type="button" className="icon" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
      </div>}
    </div>
  );
}

/** Column shorthand: plain field with optional formatter. */
export const col = <T extends Record<string, any>>(head: string, key: string, format?: (v: any, row: T) => ReactNode, num?: boolean): Column<T> => ({
  head, num, cell: (r) => (format ? format(r[key], r) : r[key] || '—'), value: (r) => r[key] ?? '',
});
