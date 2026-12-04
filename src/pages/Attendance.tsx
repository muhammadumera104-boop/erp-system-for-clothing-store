import { useState } from 'react';
import { pkDate, sum } from '../../shared/domain';
import { Badge, col, FormModal, PageHead, Stat, Table, Tabs, useRun } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { dmy, rs } from '../lib/format';

type Tab = 'Today' | 'Records' | 'Deductions' | 'Leave' | 'Monthly';

export default function Attendance() {
  const { can, settings } = useAuth();
  const employees = useRows('employees');
  const records = useRows('attendance');
  const leaves = useRows('leave_requests');
  const [tab, setTab] = useState<Tab>('Today');
  const [month, setMonth] = useState(pkDate().slice(0, 7));
  const [marking, setMarking] = useState<Record<string, any> | null>(null);
  const [deciding, setDeciding] = useState<Row | null>(null);
  const [run, busy] = useRun();
  const today = pkDate();
  const active = employees.rows.filter((e) => e.status === 'active');
  const todays: Row[] = active.map((e) => ({ ...records.rows.find((r) => r.employeeId === e.id && r.date === today), id: e.id, employeeName: e.name, jobTitle: e.jobTitle }));
  const inMonth = records.rows.filter((r) => r.date.startsWith(month));
  const summary: [string, (r: Row) => boolean][] = [['Present', (r) => !!r.checkIn], ['Late', (r) => r.status === 'late'], ['Absent', (r) => r.status === 'absent'], ['Leave', (r) => r.status === 'leave'], ['Early departures', (r) => r.earlyMinutes > 0]];
  const count = (id: string, f: (r: Row) => boolean) => inMonth.filter((r) => r.employeeId === id && f(r)).length;

  return (
    <>
      <PageHead title="Attendance">{can('markAttendance') && <button className="btn" onClick={() => setMarking({ date: today })}>Mark / correct attendance</button>}</PageHead>
      <p className="muted">Shop hours {settings.officeStart}–{settings.officeEnd}, grace {settings.graceMinutes} minutes (Pakistan time). Late policy: {settings.latePolicy}. Deductions apply only after approval.</p>
      <div className="stats">
        <Stat label="Present today" value={todays.filter((r) => r.checkIn).length} tone="good" /><Stat label="Late today" value={todays.filter((r) => r.status === 'late').length} tone="bad" />
        <Stat label="Not yet marked" value={todays.filter((r) => !r.status).length} /><Stat label="Pending leave requests" value={leaves.rows.filter((l) => l.status === 'pending').length} tone="gold" />
        <Stat label="Approved deductions (month)" value={rs(sum(inMonth, (r) => r.approvedDeduction))} />
      </div>
      <Tabs<Tab> tabs={['Today', 'Records', 'Deductions', 'Leave', 'Monthly']} value={tab} onChange={setTab} />
      {(tab === 'Records' || tab === 'Monthly') && <label className="field inline"><span>Month</span><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>}
      {tab === 'Today' && <Table rows={todays} loading={employees.loading} error={employees.error} columns={[
        col('Employee', 'employeeName'), col('Job', 'jobTitle'), col('In', 'checkIn'), col('Out', 'checkOut'), col('Late (min)', 'lateMinutes', (v) => v ?? '—', true), col('Status', 'status', (v) => <Badge value={v || 'not marked'} />),
        { head: 'Shop device', cell: (r) => settings.attendanceMode === 'self' || !can('markAttendance') ? '—'
          : !r.checkIn && !r.status ? <button className="btn sm" disabled={busy} onClick={() => run(() => api('checkIn', { employeeId: r.id }), 'Checked in')}>Check in</button>
            : r.checkIn && !r.checkOut ? <button className="btn ghost sm" disabled={busy} onClick={() => run(() => api('checkOut', { employeeId: r.id }), 'Checked out')}>Check out</button> : '✓' },
      ]} />}
      {tab === 'Records' && <Table title={`Attendance ${month}`} rows={inMonth} error={records.error} columns={[
        col('Date', 'date', dmy), col('Employee', 'employeeName'), col('In', 'checkIn'), col('Out', 'checkOut'), col('Hours', 'hours', (v) => v ?? '—', true), col('Late (min)', 'lateMinutes', String, true), col('Early (min)', 'earlyMinutes', String, true),
        col('Status', 'status', (v) => <Badge value={v} />),
        col('Corrections', 'corrections', (v) => (v?.length ? <span title={(v as Row[]).map((c) => `${c.by}: ${c.reason}`).join('\n')}>{v.length} (hover)</span> : '—')),
        { head: '', cell: (r) => can('markAttendance') ? <button className="link" onClick={() => setMarking(r)}>Correct</button> : null },
      ]} />}
      {tab === 'Deductions' && <Table rows={records.rows.filter((r) => r.deductionStatus !== 'none')} columns={[
        col('Date', 'date', dmy), col('Employee', 'employeeName'), col('Type', 'status', (v) => <Badge value={v} />), col('Late (min)', 'lateMinutes', String, true), col('Policy proposes', 'proposedDeduction', rs, true), col('Approved', 'approvedDeduction', rs, true), col('Decision', 'deductionStatus', (v) => <Badge value={v} />),
        { head: '', cell: (r) => can('decideDeduction') && !r.payrollId ? <button className="link" onClick={() => setDeciding(r)}>Decide</button> : null },
      ]} />}
      {tab === 'Leave' && <Table rows={leaves.rows} error={leaves.error} columns={[
        col('Employee', 'employeeName'), col('From', 'from', dmy), col('To', 'to', dmy), col('Type', 'type'), col('Reason', 'reason'), col('Status', 'status', (v) => <Badge value={v} />),
        { head: '', cell: (l) => l.status === 'pending' && can('decideLeave') ? <span className="row-actions">
          <button className="btn sm" disabled={busy} onClick={() => run(() => api('decideLeave', { id: l.id, approve: true }), 'Leave approved')}>Approve</button>
          <button className="btn ghost sm" disabled={busy} onClick={() => run(() => api('decideLeave', { id: l.id, approve: false }), 'Leave rejected')}>Reject</button>
        </span> : null },
      ]} />}
      {tab === 'Monthly' && <Table title={`Monthly attendance ${month}`} rows={active} columns={[
        col('Employee', 'name'),
        ...summary.map(([head, f]) => ({ head, num: true, cell: (e: Row) => count(e.id, f), value: (e: Row) => count(e.id, f) })),
      ]} />}
      {marking && <FormModal title="Mark or correct attendance" onClose={() => setMarking(null)}
        initial={{ employeeId: marking.employeeId ?? '', date: marking.date, status: marking.status === 'late' ? 'present' : marking.status ?? 'present', checkIn: marking.checkIn ?? '', checkOut: marking.checkOut ?? '' }}
        fields={[{ name: 'employeeId', label: 'Employee', type: 'select', required: true, options: active.map((e) => [e.id, e.name]) }, { name: 'date', label: 'Date', type: 'date', required: true },
          { name: 'status', label: 'Status', type: 'select', required: true, options: ['present', 'absent', 'leave', 'holiday'] }, { name: 'checkIn', label: 'Check in', type: 'time' }, { name: 'checkOut', label: 'Check out', type: 'time' }, { name: 'reason', label: 'Reason (kept in audit trail)', required: true, full: true }]}
        submit={(v, rid) => api('markAttendance', v, rid)} />}
      {deciding && <FormModal title={`Deduction: ${deciding.employeeName} ${dmy(deciding.date)}`} onClose={() => setDeciding(null)} initial={{ decision: 'approve', amount: deciding.approvedDeduction || deciding.proposedDeduction }}
        fields={[{ name: 'decision', label: 'Decision', type: 'select', required: true, options: [['approve', 'Approve deduction'], ['waive', 'Waive']] }, { name: 'amount', label: 'Amount', type: 'number' }, { name: 'reason', label: 'Reason', required: true, full: true }]}
        submit={(v, rid) => api('decideDeduction', { id: deciding.id, approve: v.decision === 'approve', amount: v.amount || 0, reason: v.reason }, rid)} />}
    </>
  );
}
