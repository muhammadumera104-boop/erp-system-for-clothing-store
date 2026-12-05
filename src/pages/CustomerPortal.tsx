import { sendEmailVerification } from 'firebase/auth';
import { Download, LogOut } from 'lucide-react';
import { useState } from 'react';
import { ChangePassword } from '../components/ChangePassword';
import { PrefButtons } from '../components/Layout';
import { Badge, col, FormModal, Stat, Table, Tabs, useRun } from '../components/ui';
import { call } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDoc, useRows, type Row } from '../lib/data';
import { invoiceSlip, slipPdf } from '../lib/export';
import { auth } from '../lib/firebase';
import { dmy, rs } from '../lib/format';
import { useT } from '../lib/i18n';

type Tab = 'My khata' | 'My invoices' | 'My payments' | 'My profile';

export default function CustomerPortal() {
  const { profile, user, settings, logout } = useAuth();
  const t = useT();
  const mine: [string, '==', string][] = [['customerUid', '==', user!.uid]];
  const { data: me } = useDoc(`customers/${profile!.customerId}`);
  const sales = useRows('sales', mine);
  const payments = useRows('payments', mine);
  const ledger = useRows('ledger_entries', [['partyUid', '==', user!.uid]]);
  const [tab, setTab] = useState<Tab>('My khata');
  const [editing, setEditing] = useState(false);
  const [run] = useRun();
  return (
    <div className="portal-page">
      <header className="topbar">
        <div className="brand"><img src="/favicon.svg" alt="" width={28} height={28} /> {settings.shopName}</div>
        <div className="actions"><PrefButtons /><ChangePassword /><button className="btn ghost sm" onClick={logout}><LogOut size={15} /> {t('Sign out')}</button></div>
      </header>
      <main className="page">
        <h1>{me?.name ?? profile!.name}</h1>
        {!user!.emailVerified && <p className="banner">Please verify your email. <button className="link" onClick={() => run(() => sendEmailVerification(auth.currentUser!), 'Verification email sent')}>Send link again</button></p>}
        <div className="stats">
          <Stat label="Payment due" value={rs(me?.balance)} tone={me?.balance > 0 ? 'bad' : 'good'} />
          <Stat label="Total purchases" value={rs(me?.totalPurchases)} /><Stat label="Total paid" value={rs(me?.totalPaid)} tone="good" />
        </div>
        <Tabs<Tab> tabs={['My khata', 'My invoices', 'My payments', 'My profile']} value={tab} onChange={setTab} />
        {tab === 'My khata' && <Table rows={[...ledger.rows].sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))} loading={ledger.loading} error={ledger.error} columns={[col('Date', 'date', dmy), col('Description', 'description'), col('Purchase', 'debit', rs, true), col('Paid / returned', 'credit', rs, true), col('Balance', 'balanceAfter', rs, true)]} />}
        {tab === 'My invoices' && <Table rows={sales.rows} loading={sales.loading} error={sales.error} columns={[
          col('Invoice', 'invoiceNo'), col('Date', 'date', dmy), col('Items', 'items', (v) => (v as Row[]).map((i) => `${i.qty}× ${i.name}`).join(', ')), col('Total', 'total', rs, true), col('Balance', 'balance', rs, true), col('Order status', 'status', (v) => <Badge value={v} />),
          { head: '', cell: (s) => <button className="icon" title="Download invoice" onClick={() => run(() => slipPdf(invoiceSlip(s, settings)))}><Download size={15} /></button> },
        ]} />}
        {tab === 'My payments' && <Table rows={payments.rows} error={payments.error} columns={[col('Date', 'date', dmy), col('For', 'sourceNo'), col('Method', 'method'), col('Direction', 'direction', (v) => (v === 'in' ? 'Paid' : 'Refund')), col('Amount', 'amount', rs, true)]} />}
        {tab === 'My profile' && me && <section className="card">
          <dl className="totals"><dt>Customer ID</dt><dd>{me.code}</dd><dt>{t('Name')}</dt><dd>{me.name}</dd><dt>{t('Email')}</dt><dd>{me.email}</dd><dt>{t('Phone')}</dt><dd>{me.phone || '—'}</dd><dt>WhatsApp</dt><dd>{me.whatsapp || '—'}</dd><dt>{t('Address')}</dt><dd>{me.address || '—'}</dd></dl>
          <button className="btn" onClick={() => setEditing(true)}>{t('Edit')}</button>
        </section>}
        {editing && me && <FormModal title="My profile" onClose={() => setEditing(false)} initial={me}
          fields={[{ name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone' }, { name: 'whatsapp', label: 'WhatsApp' }, { name: 'address', label: 'Address', full: true }]}
          submit={(v) => call('updateMyProfile', { name: v.name, phone: v.phone ?? '', whatsapp: v.whatsapp ?? '', address: v.address ?? '' })} />}
      </main>
    </div>
  );
}
