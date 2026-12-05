import { MessageCircle, Plus, Printer } from 'lucide-react';
import { useState } from 'react';
import { addDays, ALTERATION_OPEN, ALTERATION_STATUSES, pkDate, sum } from '../../shared/domain';
import { Badge, col, FormModal, PageHead, Stat, Table, Tabs, useRun } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { slipPdf } from '../lib/export';
import { dmy, rs, waLink } from '../lib/format';
import { useSite } from '../lib/site';
import { methodField } from './Customers';

const slip = (a: Row, shop: Record<string, any>) => slipPdf({
  title: 'Alteration Slip', number: a.alterationNo, shop,
  meta: [['Customer', `${a.customerName} ${a.phone}`], ['Invoice', a.invoiceNo || '-'], ['Design', a.designNumber || '-'], ['Product', a.productDetails || '-'], ['Work', a.alterationType], ['Measurements', a.measurements || '-'], ['Instructions', a.instructions || '-'], ['Worker', a.workerName || '-'], ['Received', dmy(a.receivedDate)], ['Expected', dmy(a.expectedDate)]],
  totals: [['Charges', rs(a.charges)], ['Paid', rs(a.paid)], ['Due', rs(a.charges - a.paid)]],
});
type Tab = 'Open' | 'Overdue' | 'Ready' | 'Delivered' | 'All';

export default function Alterations() {
  const { can, profile, user, settings } = useAuth();
  const { template } = useSite();
  const clothing = template.jobs === 'Alterations';
  const tailor = profile!.role === 'tailor';
  const jobs = useRows('alterations', tailor ? [['assignedUid', '==', user!.uid]] : []);
  const customers = useRows(can('saveAlteration') ? 'customers' : null);
  const seesStaff = ['admin', 'manager', 'accountant'].includes(profile!.role);
  const staff = useRows(seesStaff ? 'employees' : null);
  const [tab, setTab] = useState<Tab>('Open');
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [paying, setPaying] = useState<Row | null>(null);
  const [run] = useRun();
  const today = pkDate();
  const open = (a: Row) => ALTERATION_OPEN.includes(a.status);
  const shown = jobs.rows.filter((a) => tab === 'All' || (tab === 'Open' && open(a)) || (tab === 'Overdue' && open(a) && a.expectedDate < today) || (tab === 'Ready' && ['Completed', 'Ready for Pickup'].includes(a.status)) || (tab === 'Delivered' && a.status === 'Delivered'));
  const options: readonly string[] = tailor ? ['Pending', 'In Progress', 'Completed'] : ALTERATION_STATUSES;

  return (
    <>
      <PageHead title={template.jobs}>{can('saveAlteration') && <button className="btn" onClick={() => setEditing('new')}><Plus size={15} /> {clothing ? 'New alteration' : 'New job'}</button>}</PageHead>
      <div className="stats">
        <Stat label={clothing ? 'Pending alterations' : 'Pending jobs'} value={jobs.rows.filter(open).length} tone="gold" />
        <Stat label="Overdue" value={jobs.rows.filter((a) => open(a) && a.expectedDate < today).length} tone="bad" />
        <Stat label="Completed" value={jobs.rows.filter((a) => ['Completed', 'Ready for Pickup', 'Delivered'].includes(a.status)).length} tone="good" />
        {!tailor && <Stat label={clothing ? 'Alteration income' : 'Service income'} value={rs(sum(jobs.rows.filter((a) => a.status === 'Delivered'), (a) => a.charges))} />}
      </div>
      <Tabs<Tab> tabs={['Open', 'Overdue', 'Ready', 'Delivered', 'All']} value={tab} onChange={setTab} />
      <Table title={template.jobs} rows={shown} loading={jobs.loading} error={jobs.error} columns={[
        col('Job', 'alterationNo'), col('Customer', 'customerName'), col('Phone', 'phone'), col('Work', 'alterationType'), col(clothing ? 'Design' : 'Model / serial', 'designNumber'), col(clothing ? 'Measurements' : 'Details', 'measurements'), col('Worker', 'workerName'),
        col('Expected', 'expectedDate', (v, a) => <span className={open(a as Row) && v < today ? 'bad' : ''}>{dmy(v)}</span>),
        col('Charges', 'charges', rs, true), col('Paid', 'paid', rs, true),
        { head: 'Status', value: (a) => a.status, cell: (a) => (can('setAlterationStatus') && !['Delivered', 'Cancelled'].includes(a.status)
          ? <select aria-label="Status" value={a.status} onChange={(e) => run(() => api('setAlterationStatus', { id: a.id, status: e.target.value }), 'Status updated')}>{[...new Set([a.status, ...options])].map((s) => <option key={s}>{s}</option>)}</select>
          : <Badge value={a.status} />) },
        { head: 'Actions', cell: (a) => <span className="row-actions">
          <button className="icon" title="Print slip" onClick={() => run(() => slip(a, settings))}><Printer size={15} /></button>
          {!tailor && <a className="icon" title="Notify on WhatsApp" target="_blank" rel="noreferrer" href={waLink(a.phone, `${settings.shopName}: your alteration ${a.alterationNo} is ${a.status}. ${a.charges - a.paid > 0 ? `Amount due ${rs(a.charges - a.paid)}.` : ''}`)}><MessageCircle size={15} /></a>}
          {can('alterationPayment') && a.charges > a.paid && a.status !== 'Cancelled' && <button className="link" onClick={() => setPaying(a)}>Payment</button>}
          {can('saveAlteration') && !['Delivered', 'Cancelled'].includes(a.status) && <button className="link" onClick={() => setEditing(a)}>Edit</button>}
        </span> },
      ]} />
      {editing && <FormModal wide title={editing === 'new' ? 'New alteration' : `Edit ${editing.alterationNo}`} onClose={() => setEditing(null)}
        initial={editing === 'new' ? { receivedDate: today, expectedDate: addDays(today, 3), charges: 0 } : editing}
        fields={[
          { name: 'customerId', label: 'Registered customer', type: 'select', options: customers.rows.map((c) => [c.id, `${c.name} · ${c.phone}`]) },
          { name: 'customerName', label: 'Customer name', hint: 'Filled from the customer if left empty' }, { name: 'phone', label: 'Phone' },
          { name: 'invoiceNo', label: 'Original invoice' }, { name: 'designNumber', label: clothing ? 'Suit design' : 'Model / serial / IMEI' }, { name: 'productDetails', label: 'Product details' },
          { name: 'alterationType', label: clothing ? 'Alteration type' : 'Work to be done', required: true },
          ...(seesStaff ? [{ name: 'workerId', label: 'Assigned worker', type: 'select' as const, options: staff.rows.filter((e) => e.status === 'active').map((e) => [e.id, `${e.name} (${e.jobTitle})`] as [string, string]) }] : []),
          { name: 'charges', label: 'Charges', type: 'number', required: true }, { name: 'receivedDate', label: 'Received date', type: 'date', required: true }, { name: 'expectedDate', label: 'Expected delivery', type: 'date', required: true },
          { name: 'measurements', label: clothing ? 'Measurements' : 'Fault / site details', type: 'textarea' }, { name: 'instructions', label: 'Instructions', type: 'textarea' },
        ]}
        submit={(v, rid) => {
          const c = customers.rows.find((x) => x.id === v.customerId);
          return api('saveAlteration', { ...v, id: editing === 'new' ? undefined : editing.id, customerName: v.customerName || c?.name || '', phone: v.phone || c?.phone || '', workerId: v.workerId ?? '' }, rid);
        }} />}
      {paying && <FormModal title={`Payment for ${paying.alterationNo}`} onClose={() => setPaying(null)} initial={{ amount: paying.charges - paying.paid, method: 'cash' }}
        fields={[{ name: 'amount', label: 'Amount', type: 'number', required: true }, methodField]}
        submit={(v, rid) => api('alterationPayment', { ...v, id: paying.id }, rid)} />}
      <p className="muted">Alteration costs (thread, outside work) are recorded under Expenses → “Alteration Work”.</p>
    </>
  );
}
