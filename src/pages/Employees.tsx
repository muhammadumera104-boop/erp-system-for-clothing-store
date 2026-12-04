import { sendPasswordResetEmail } from 'firebase/auth';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { pkDate, ROLE_LABELS, STAFF_ROLES, type Role } from '../../shared/domain';
import { Badge, col, FormModal, PageHead, Stat, Table, type Column, type Field } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { auth } from '../lib/firebase';
import { dmy, rs } from '../lib/format';

const FIELDS: Field[] = [
  { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone', required: true }, { name: 'email', label: 'Email', type: 'email' }, { name: 'address', label: 'Address' },
  { name: 'jobTitle', label: 'Job title', required: true }, { name: 'joiningDate', label: 'Joining date', type: 'date', required: true },
  { name: 'salary', label: 'Salary / wage', type: 'number', required: true }, { name: 'salaryType', label: 'Salary type', type: 'select', required: true, options: ['monthly', 'weekly', 'daily'] },
  { name: 'advanceInstallment', label: 'Advance recovery per payroll', type: 'number', hint: '0 = recover the whole advance' },
  { name: 'shiftStart', label: 'Shift start', type: 'time', hint: 'Empty = shop hours' }, { name: 'shiftEnd', label: 'Shift end', type: 'time' },
  { name: 'status', label: 'Employment status', type: 'select', required: true, options: ['active', 'inactive'] }, { name: 'emergencyContact', label: 'Emergency contact', full: true },
];

export default function Employees() {
  const { can, profile } = useAuth();
  const employees = useRows('employees');
  const seesPay = ['admin', 'accountant'].includes(profile!.role);
  const pay = useRows(seesPay ? 'compensation' : null);
  const sales = useRows('sales');
  const jobs = useRows('alterations');
  const attendance = useRows('attendance');
  const [editing, setEditing] = useState<Record<string, any> | null>(null);
  const [login, setLogin] = useState<Row | null>(null);
  const comp = (id: string) => pay.rows.find((c) => c.id === id);
  const month = pkDate().slice(0, 7);
  const metric = (head: string, f: (e: Row) => number, money = false): Column<Row> => ({ head, num: true, value: f, cell: (e) => (money ? rs(f(e)) : f(e)) });
  const mySales = (e: Row) => sales.rows.filter((s) => e.uid && s.createdBy === e.uid && s.date.startsWith(month));
  const days = (e: Row, test: (a: Row) => boolean) => attendance.rows.filter((a) => a.employeeId === e.id && a.date.startsWith(month) && test(a)).length;

  return (
    <>
      <PageHead title="Employees">{can('saveEmployee') && <button className="btn" onClick={() => setEditing({ salaryType: 'monthly', status: 'active', joiningDate: pkDate() })}><Plus size={15} /> Add employee</button>}</PageHead>
      <div className="stats"><Stat label="Employees" value={employees.rows.filter((e) => e.status === 'active').length} /><Stat label="With login" value={employees.rows.filter((e) => e.uid).length} /></div>
      <Table title="Employees" rows={employees.rows} loading={employees.loading} error={employees.error} columns={[
        col('ID', 'code'), col('Name', 'name'), col('Job', 'jobTitle'), col('Phone', 'phone'), col('Joined', 'joiningDate', dmy),
        ...(seesPay ? [{ head: 'Salary', num: true, cell: (e: Row) => `${rs(comp(e.id)?.salary)} / ${comp(e.id)?.salaryType ?? ''}`, value: (e: Row) => comp(e.id)?.salary ?? 0 }] : []),
        col('Login role', 'role', (v) => (v ? ROLE_LABELS[v as Role] : 'No login')), col('Status', 'status', (v) => <Badge value={v} />),
        { head: 'Actions', cell: (e) => <span className="row-actions">
          {can('saveEmployee') && <button className="link" onClick={() => setEditing({ ...e, ...comp(e.id), id: e.id })}>Edit</button>}
          {can('createStaffUser') && !e.uid && <button className="link" onClick={() => setLogin(e)}>Create login</button>}
        </span> },
      ]} />
      <h2>Performance this month</h2>
      <Table title="Employee performance" rows={employees.rows} columns={[
        col('Name', 'name'),
        metric('Invoices', (e) => mySales(e).length),
        metric('Sales value', (e) => mySales(e).reduce((t, s) => t + s.total, 0), true),
        metric('Alterations done', (e) => jobs.rows.filter((j) => j.workerId === e.id && j.completedDate?.startsWith(month)).length),
        metric('Days present', (e) => days(e, (a) => !!a.checkIn)),
        metric('Late days', (e) => days(e, (a) => a.status === 'late')),
      ]} />
      {editing && <FormModal wide title={editing.id ? 'Edit employee' : 'Add employee'} fields={FIELDS} onClose={() => setEditing(null)} initial={editing}
        submit={(v, rid) => api('saveEmployee', { ...v, id: v.id || undefined, advanceInstallment: v.advanceInstallment || 0 }, rid)} />}
      {login && <FormModal title={`Login for ${login.name}`} submitLabel="Create and send invitation" success="Invitation email sent" onClose={() => setLogin(null)} initial={{ email: login.email, role: 'cashier' }}
        fields={[{ name: 'email', label: 'Email', type: 'email', required: true }, { name: 'role', label: 'Role', type: 'select', required: true, options: STAFF_ROLES.filter((r) => r !== 'admin').map((r) => [r, ROLE_LABELS[r]]) }]}
        submit={async (v, rid) => { await api('createStaffUser', { ...v, employeeId: login.id }, rid); await sendPasswordResetEmail(auth, v.email); }} />}
    </>
  );
}
