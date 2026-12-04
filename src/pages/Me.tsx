import { Download, LogIn, LogOut } from 'lucide-react';
import { useState } from 'react';
import { pkDate, sum } from '../../shared/domain';
import { Badge, col, FormModal, PageHead, Stat, Table, useRun } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDoc, useRows, type Row } from '../lib/data';
import { salarySlip, slipPdf } from '../lib/export';
import { dmy, rs } from '../lib/format';
import { useT } from '../lib/i18n';

const locate = () => new Promise<{ lat: number; lng: number }>((resolve, reject) =>
  navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => reject(new Error('Location permission was not given')), { enableHighAccuracy: true, timeout: 15000 }));

export default function Me() {
  const { profile, user, settings } = useAuth();
  const t = useT();
  const mine: [string, '==', string][] = [['employeeUid', '==', user!.uid]];
  const { data: emp } = useDoc(profile!.empId ? `employees/${profile!.empId}` : null);
  const { data: comp } = useDoc(profile!.empId ? `compensation/${profile!.empId}` : null);
  const attendance = useRows('attendance', mine);
  const leaves = useRows('leave_requests', mine);
  const payroll = useRows('payroll', mine);
  const payments = useRows('salary_payments', mine);
  const jobs = useRows('alterations', [['assignedUid', '==', user!.uid]]);
  const [leave, setLeave] = useState(false);
  const [run, busy] = useRun();
  const today = attendance.rows.find((a) => a.date === pkDate());
  const month = attendance.rows.filter((a) => a.date.startsWith(pkDate().slice(0, 7)));
  const slips = payroll.rows.filter((p) => ['approved', 'partial', 'paid'].includes(p.status));

  const clock = (action: 'checkIn' | 'checkOut') => run(async () => {
    let location;
    if (settings.geofence.enabled) {
      if (!confirm('Your location will be checked once to confirm you are at the shop. Only the distance is saved, not your position. Continue?')) throw new Error('Attendance not marked.');
      location = await locate();
    }
    const r = await api(action, { location });
    if (r.lateMinutes > 0) throw new Error(`Checked in at ${r.time}: ${r.lateMinutes} minutes after the grace period.`);
  }, 'Attendance saved');

  if (!profile!.empId) return <p className="empty">This account is not linked to an employee profile.</p>;
  return (
    <>
      <PageHead title="My Work">
        {settings.attendanceMode !== 'shop' && <>
          <button className="btn" disabled={busy || !!today} onClick={() => clock('checkIn')}><LogIn size={15} /> {t('Check in')}</button>
          <button className="btn ghost" disabled={busy || !today?.checkIn || !!today?.checkOut} onClick={() => clock('checkOut')}><LogOut size={15} /> {t('Check out')}</button>
        </>}
        <button className="btn ghost" onClick={() => setLeave(true)}>Request leave</button>
      </PageHead>
      <p className="muted">{emp?.name} · {emp?.code} · {emp?.jobTitle} · {emp?.phone}</p>
      <div className="stats">
        <Stat label="Today" value={today ? `${today.checkIn || today.status} ${today.checkOut ? `– ${today.checkOut}` : ''}` : 'Not marked'} />
        <Stat label="Days present (month)" value={month.filter((a) => a.checkIn).length} /><Stat label="Late days (month)" value={month.filter((a) => a.status === 'late').length} />
        <Stat label="Approved deductions (month)" value={rs(sum(month, (a) => a.approvedDeduction))} />
        <Stat label="Salary" value={`${rs(comp?.salary)} / ${comp?.salaryType ?? ''}`} />
        <Stat label="Salary paid" value={rs(sum(payments.rows, (p) => p.amount))} tone="good" /><Stat label="Salary pending" value={rs(sum(slips, (p) => p.net - p.paid))} tone="gold" />
        <Stat label="Advance to recover" value={rs(comp?.advanceOutstanding)} />
      </div>
      {jobs.rows.length > 0 && <><h2>Assigned alterations</h2><Table rows={jobs.rows} columns={[
        col('Job', 'alterationNo'), col('Work', 'alterationType'), col('Measurements', 'measurements'), col('Instructions', 'instructions'), col('Due', 'expectedDate', dmy),
        { head: 'Status', cell: (a: Row) => ['Delivered', 'Cancelled', 'Ready for Pickup'].includes(a.status) ? <Badge value={a.status} />
          : <select aria-label="Status" value={a.status} onChange={(e) => run(() => api('setAlterationStatus', { id: a.id, status: e.target.value }), 'Status updated')}>{[...new Set([a.status, 'Pending', 'In Progress', 'Completed'])].map((s) => <option key={s}>{s}</option>)}</select> },
      ]} /></>}
      <h2>Salary slips</h2>
      <Table rows={slips} error={payroll.error} columns={[col('From', 'from', dmy), col('To', 'to', dmy), col('Net', 'net', rs, true), col('Paid', 'paid', rs, true), col('Status', 'status', (v) => <Badge value={v} />),
        { head: '', cell: (p) => <button className="icon" title="Download slip" onClick={() => run(() => slipPdf(salarySlip(p, settings)))}><Download size={15} /></button> }]} />
      <h2>My attendance</h2>
      <Table rows={attendance.rows} error={attendance.error} columns={[col('Date', 'date', dmy), col('In', 'checkIn'), col('Out', 'checkOut'), col('Late (min)', 'lateMinutes', String, true), col('Deducted', 'approvedDeduction', rs, true), col('Status', 'status', (v) => <Badge value={v} />)]} />
      <h2>My leave</h2>
      <Table rows={leaves.rows} columns={[col('From', 'from', dmy), col('To', 'to', dmy), col('Type', 'type'), col('Reason', 'reason'), col('Status', 'status', (v) => <Badge value={v} />)]} />
      {leave && <FormModal title="Request leave" submitLabel="Send request" onClose={() => setLeave(false)} initial={{ type: 'casual', from: pkDate(), to: pkDate() }}
        fields={[{ name: 'from', label: 'From', type: 'date', required: true }, { name: 'to', label: 'To', type: 'date', required: true }, { name: 'type', label: 'Type', type: 'select', required: true, options: ['casual', 'sick', 'annual', 'unpaid'] }, { name: 'reason', label: 'Reason', required: true }]}
        submit={(v, rid) => api('requestLeave', v, rid)} />}
    </>
  );
}
