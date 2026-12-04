import { Link } from 'react-router-dom';
import { ALTERATION_OPEN, pkDate, sum } from '../../shared/domain';
import { Card, PageHead, useRun } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows } from '../lib/data';
import { rs, stamp } from '../lib/format';

export default function Notifications() {
  const { profile, user, settings } = useAuth();
  const role = profile!.role;
  const notes = useRows('notifications', [['audience', 'array-contains', role]]);
  const manage = ['admin', 'manager'].includes(role);
  const alterations = useRows(manage ? 'alterations' : null);
  const customers = useRows(manage ? 'customers' : null);
  const payroll = useRows(role === 'admin' ? 'payroll' : null);
  const [run] = useRun();
  const unread = notes.rows.filter((n) => !n.readBy?.includes(user!.uid));
  const today = pkDate();

  const reminders: [string, string][] = [];
  const overdue = alterations.rows.filter((a) => ALTERATION_OPEN.includes(a.status) && a.expectedDate < today);
  if (overdue.length) reminders.push([`${overdue.length} alteration(s) overdue`, '/app/alterations']);
  const owing = customers.rows.filter((c) => c.balance > 0);
  if (owing.length) reminders.push([`${owing.length} customer(s) owe ${rs(sum(owing, (c) => c.balance))}`, '/app/customers']);
  const drafts = payroll.rows.filter((p) => p.status === 'draft').length;
  if (drafts) reminders.push([`${drafts} payroll draft(s) waiting for approval`, '/app/salaries']);
  const untilSalary = (settings.salaryDay - Number(today.slice(8)) + 31) % 31;
  if (role === 'admin' && untilSalary <= 5) reminders.push([untilSalary ? `Salary day in about ${untilSalary} day(s)` : 'Today is salary day', '/app/salaries']);

  return (
    <>
      <PageHead title="Notifications">{unread.length > 0 && <button className="btn ghost" onClick={() => run(() => api('markRead', { ids: unread.slice(0, 200).map((n) => n.id) }))}>Mark all read</button>}</PageHead>
      {reminders.length > 0 && <Card title="Needs attention"><ul className="notes">{reminders.map(([text, link]) => <li key={text} className="unread"><Link to={link}><b>{text}</b></Link></li>)}</ul></Card>}
      <Card>
        {notes.rows.length === 0 ? <p className="empty">{notes.loading ? '…' : notes.error || 'Nothing yet'}</p> : <ul className="notes">{notes.rows.slice(0, 100).map((n) => (
          <li key={n.id} className={n.readBy?.includes(user!.uid) ? '' : 'unread'}>
            <Link to={n.link || '#'} onClick={() => void run(() => api('markRead', { ids: [n.id] }))}><b>{n.title}</b><span>{n.body}</span><small>{stamp(n.createdAt)}</small></Link>
          </li>
        ))}</ul>}
      </Card>
      <p className="muted">Notifications are in-app. Email and WhatsApp are never sent automatically; WhatsApp buttons open a prepared message for you to send.</p>
    </>
  );
}
