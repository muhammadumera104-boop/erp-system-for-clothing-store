import { Download } from 'lucide-react';
import { useState } from 'react';
import { addDays, pkDate, sum } from '../../shared/domain';
import { Badge, col, FormModal, PageHead, Stat, Table, Tabs, useRun, type Field } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { salarySlip, slipPdf } from '../lib/export';
import { dmy, rs } from '../lib/format';
import { methodField } from './Customers';

type Tab = 'Payroll' | 'Payments' | 'Advances' | 'Bonuses & deductions';

export default function Salaries() {
  const { can, settings } = useAuth();
  const employees = useRows('employees');
  const payroll = useRows('payroll');
  const payments = useRows('salary_payments');
  const advances = useRows('salary_advances');
  const adjustments = useRows('salary_adjustments');
  const comp = useRows('compensation');
  const [tab, setTab] = useState<Tab>('Payroll');
  const [form, setForm] = useState<'generate' | 'advance' | 'adjust' | null>(null);
  const [paying, setPaying] = useState<Row | null>(null);
  const [run, busy] = useRun();
  const rows = payroll.rows.filter((p) => p.status !== 'discarded');
  const owed = rows.filter((p) => p.status === 'approved' || p.status === 'partial');
  const employee: Field = { name: 'employeeId', label: 'Employee', type: 'select', required: true, options: employees.rows.filter((e) => e.status === 'active').map((e) => [e.id, e.name]) };
  const month = pkDate().slice(0, 7);
  const monthEnd = addDays(`${addDays(`${month}-28`, 4).slice(0, 7)}-01`, -1);

  return (
    <>
      <PageHead title="Salaries">
        {can('addAdvance') && <button className="btn ghost" onClick={() => setForm('advance')}>Salary advance</button>}
        {can('addAdjustment') && <button className="btn ghost" onClick={() => setForm('adjust')}>Bonus / overtime / deduction</button>}
        {can('generatePayroll') && <button className="btn" onClick={() => setForm('generate')}>Generate payroll</button>}
      </PageHead>
      <div className="stats">
        <Stat label="Salary pending" value={rs(sum(owed, (p) => p.net - p.paid))} tone="bad" /><Stat label="Waiting for approval" value={rows.filter((p) => p.status === 'draft').length} tone="gold" />
        <Stat label="Salary paid (month)" value={rs(sum(payments.rows.filter((p) => p.date.startsWith(month)), (p) => p.amount))} /><Stat label="Advances outstanding" value={rs(sum(comp.rows, (c) => c.advanceOutstanding))} />
      </div>
      <Tabs<Tab> tabs={['Payroll', 'Payments', 'Advances', 'Bonuses & deductions']} value={tab} onChange={setTab} />
      {tab === 'Payroll' && <Table title="Payroll" rows={rows} loading={payroll.loading} error={payroll.error} columns={[
        col('Employee', 'employeeName'), col('From', 'from', dmy), col('To', 'to', dmy), col('Basic', 'basic', rs, true), col('Bonus', 'bonus', rs, true), col('Overtime', 'overtime', rs, true),
        { head: 'Deductions', num: true, cell: (p) => rs(p.lateDeduction + p.absenceDeduction + p.otherDeduction), value: (p) => p.lateDeduction + p.absenceDeduction + p.otherDeduction },
        col('Advance', 'advanceRecovery', rs, true), col('Net', 'net', rs, true), col('Paid', 'paid', rs, true),
        col('Status', 'status', (v, p) => <><Badge value={v} />{v === 'draft' && p.pendingDeductions > 0 && <small className="bad">{p.pendingDeductions} undecided deduction(s)</small>}</>),
        { head: 'Actions', cell: (p) => <span className="row-actions">
          {p.status === 'draft' && can('approvePayroll') && <button className="btn sm" disabled={busy} onClick={() => run(() => api('approvePayroll', { id: p.id }), 'Payroll approved')}>Approve</button>}
          {p.status === 'draft' && can('discardPayroll') && <button className="link" onClick={() => run(() => api('discardPayroll', { id: p.id }), 'Draft discarded')}>Discard</button>}
          {(p.status === 'approved' || p.status === 'partial') && can('paySalary') && <button className="btn sm" onClick={() => setPaying(p)}>Pay</button>}
          <button className="icon" title="Salary slip" onClick={() => run(() => slipPdf(salarySlip(p, settings)))}><Download size={15} /></button>
        </span> },
      ]} />}
      {tab === 'Payments' && <Table title="Salary payments" rows={payments.rows} columns={[col('Date', 'date', dmy), col('Employee', 'employeeName'), col('Amount', 'amount', rs, true), col('Method', 'method'), col('By', 'createdByName')]} />}
      {tab === 'Advances' && <Table title="Salary advances" rows={advances.rows} columns={[col('Date', 'date', dmy), col('Employee', 'employeeName'), col('Amount', 'amount', rs, true), col('Method', 'method'), col('Note', 'note')]} />}
      {tab === 'Bonuses & deductions' && <Table title="Salary adjustments" rows={adjustments.rows} columns={[col('Month', 'month'), col('Employee', 'employeeName'), col('Type', 'type', (v) => <Badge value={v} />), col('Amount', 'amount', rs, true), col('Reason', 'reason'), col('Included', 'payrollId', (v) => (v ? 'Yes' : 'Not yet'))]} />}

      {form === 'generate' && <FormModal title="Generate payroll" submitLabel="Generate draft" onClose={() => setForm(null)} initial={{ from: `${month}-01`, to: monthEnd }}
        fields={[{ ...employee, full: true }, { name: 'from', label: 'Period from', type: 'date', required: true }, { name: 'to', label: 'Period to', type: 'date', required: true }]}
        submit={(v, rid) => api('generatePayroll', v, rid)} />}
      {form === 'advance' && <FormModal title="Salary advance" onClose={() => setForm(null)} initial={{ method: 'cash' }}
        fields={[employee, { name: 'amount', label: 'Amount', type: 'number', required: true }, methodField, { name: 'note', label: 'Note' }]} submit={(v, rid) => api('addAdvance', v, rid)} />}
      {form === 'adjust' && <FormModal title="Bonus, overtime or deduction" onClose={() => setForm(null)} initial={{ month, type: 'bonus' }}
        fields={[employee, { name: 'month', label: 'Salary month', type: 'month', required: true }, { name: 'type', label: 'Type', type: 'select', required: true, options: ['bonus', 'overtime', 'deduction'] }, { name: 'amount', label: 'Amount', type: 'number', required: true }, { name: 'reason', label: 'Reason', required: true, full: true }]}
        submit={(v, rid) => api('addAdjustment', v, rid)} />}
      {paying && <FormModal title={`Pay ${paying.employeeName}`} onClose={() => setPaying(null)} initial={{ amount: paying.net - paying.paid, method: 'cash' }}
        fields={[{ name: 'amount', label: 'Amount', type: 'number', required: true }, methodField]} submit={(v, rid) => api('paySalary', { ...v, id: paying.id }, rid)} />}
    </>
  );
}
