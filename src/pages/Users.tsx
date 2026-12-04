import { sendPasswordResetEmail } from 'firebase/auth';
import { useState } from 'react';
import { ROLE_LABELS, STAFF_ROLES, type Role } from '../../shared/domain';
import { Badge, col, PageHead, Table, Tabs, useRun } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { auth } from '../lib/firebase';
import { stamp } from '../lib/format';

type Tab = 'Accounts' | 'Audit log';

export default function Users() {
  const { user } = useAuth();
  const users = useRows('users');
  const logs = useRows('audit_logs');
  const [tab, setTab] = useState<Tab>('Accounts');
  const [run, busy] = useRun();
  return (
    <>
      <PageHead title="User Management" />
      <p className="muted">Create employee logins from the Employees page and customer logins from the customer’s profile.</p>
      <Tabs<Tab> tabs={['Accounts', 'Audit log']} value={tab} onChange={setTab} />
      {tab === 'Accounts' ? <Table title="Users" rows={users.rows} loading={users.loading} error={users.error} columns={[
        col('Name', 'name'), col('Email', 'email'),
        { head: 'Role', value: (u: Row) => u.role, cell: (u) => u.role === 'customer' || u.id === user!.uid ? ROLE_LABELS[u.role as Role]
          : <select aria-label="Role" value={u.role} disabled={busy} onChange={(e) => { const role = e.target.value as Role; if (confirm(`Change ${u.name} to ${ROLE_LABELS[role]}?`)) void run(() => api('setUserRole', { uid: u.id, role }), 'Role updated'); }}>{STAFF_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select> },
        col('Status', 'active', (v) => <Badge value={v ? 'active' : 'inactive'} />),
        { head: 'Actions', cell: (u) => <span className="row-actions">
          <button className="link" onClick={() => run(() => sendPasswordResetEmail(auth, u.email), 'Password reset email sent')}>Reset password</button>
          {u.id !== user!.uid && <button className="link" disabled={busy} onClick={() => run(() => api('setUserActive', { uid: u.id, active: !u.active }), u.active ? 'Account deactivated' : 'Account activated')}>{u.active ? 'Deactivate' : 'Activate'}</button>}
        </span> },
      ]} /> : <Table title="Audit log" rows={logs.rows} error={logs.error} columns={[
        col('When', 'createdAt', stamp), col('Who', 'createdByName'), col('Role', 'role'), col('Action', 'action'), col('Record', 'target'),
        { head: 'Details', cell: (l) => <code>{JSON.stringify(l.details).slice(0, 140)}</code>, value: (l) => JSON.stringify(l.details) },
      ]} />}
    </>
  );
}
