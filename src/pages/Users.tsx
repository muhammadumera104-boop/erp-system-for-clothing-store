import { sendPasswordResetEmail } from 'firebase/auth';
import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { pkDate, ROLE_LABELS, STAFF_ROLES, type Role } from '../../shared/domain';
import { Badge, col, FormModal, PageHead, Table, Tabs, useRun } from '../components/ui';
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
  const [adding, setAdding] = useState(false);

  /** Creates the record, then its login, then emails a link where the person sets their own password. */
  const addUser = async (v: Record<string, any>, rid: string) => {
    const email = v.email.trim().toLowerCase();
    if (users.rows.some((u) => u.email?.toLowerCase() === email)) throw new Error('This email already has an account');
    if (v.role === 'customer') {
      const { id } = await api<{ id: string }>('saveCustomer', { name: v.name, phone: v.phone, email }, `${rid}-record`);
      await api('inviteCustomer', { customerId: id, email }, `${rid}-login`);
    } else {
      if (v.role === 'admin' && !confirm(`Give ${v.name} full owner access?`)) throw new Error('User not added');
      const { id } = await api<{ id: string }>('saveEmployee', { name: v.name, phone: v.phone, email, jobTitle: ROLE_LABELS[v.role as Role], joiningDate: pkDate(), salary: v.salary || 0, salaryType: 'monthly' }, `${rid}-record`);
      await api('createStaffUser', { employeeId: id, email, role: v.role }, `${rid}-login`);
    }
    await sendPasswordResetEmail(auth, email);
  };
  return (
    <>
      <PageHead title="User Management"><button className="btn" onClick={() => setAdding(true)}><UserPlus size={15} /> Add user</button></PageHead>
      <p className="muted">The new person gets an email to set their own password. For someone already saved as an employee or customer, create the login from their own page.</p>
      {adding && <FormModal title="Add user" success="User added. A password email has been sent." onClose={() => setAdding(false)} initial={{ role: 'customer' }}
        fields={[
          { name: 'role', label: 'Role', type: 'select', required: true, options: [['customer', ROLE_LABELS.customer], ...STAFF_ROLES.map((r): [string, string] => [r, ROLE_LABELS[r]])] },
          { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone', required: true }, { name: 'email', label: 'Email', type: 'email', required: true },
          { name: 'salary', label: 'Monthly salary (staff only)', type: 'number' },
        ]}
        submit={addUser} />}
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
