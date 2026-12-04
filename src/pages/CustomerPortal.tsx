import { sendEmailVerification } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { Download, LogOut } from 'lucide-react';
import { useState } from 'react';
import { sum } from '../../shared/domain';
import { PrefButtons } from '../components/Layout';
import { Badge, col, FormModal, Stat, Table, Tabs, useRun } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useDoc, useRows, type Row } from '../lib/data';
import { invoiceSlip, slipPdf } from '../lib/export';
import { auth, functions } from '../lib/firebase';
import { dmy, rs } from '../lib/format';
import { useT } from '../lib/i18n';

type Tab = 'My invoices' | 'My payments' | 'My alterations' | 'My returns' | 'My profile';

export default function CustomerPortal() {
  const { profile, user, settings, logout } = useAuth();
  const t = useT();
  const mine: [string, '==', string][] = [['customerUid', '==', user!.uid]];
  const { data: me } = useDoc(`customers/${profile!.customerId}`);
  const sales = useRows('sales', mine);
  const payments = useRows('payments', mine);
  const alterations = useRows('alterations', mine);
  const returns = useRows('returns', mine);
  const [tab, setTab] = useState<Tab>('My invoices');
  const [editing, setEditing] = useState(false);
  const [run] = useRun();
  return (
    <div className="portal-page">
      <header className="topbar">
        <div className="brand"><img src="/favicon.svg" alt="" width={28} height={28} /> {settings.shopName}</div>
        <div className="actions"><PrefButtons /><button className="btn ghost sm" onClick={logout}><LogOut size={15} /> {t('Sign out')}</button></div>
      </header>
      <main className="page">
        <h1>{me?.name ?? profile!.name}</h1>
        {!user!.emailVerified && <p className="banner">Please verify your email. <button className="link" onClick={() => run(() => sendEmailVerification(auth.currentUser!), 'Verification email sent')}>Send link again</button></p>}
        <div className="stats">
          <Stat label="Outstanding" value={rs(me?.balance)} tone={me?.balance > 0 ? 'bad' : 'good'} /><Stat label="Total purchases" value={rs(sum(sales.rows, (s) => s.total))} />
          <Stat label="Store credit" value={rs(me?.storeCredit)} /><Stat label="Loyalty points" value={me?.loyaltyPoints ?? 0} tone="gold" />
        </div>
        <Tabs<Tab> tabs={['My invoices', 'My payments', 'My alterations', 'My returns', 'My profile']} value={tab} onChange={setTab} />
        {tab === 'My invoices' && <Table rows={sales.rows} loading={sales.loading} error={sales.error} columns={[
          col('Invoice', 'invoiceNo'), col('Date', 'date', dmy), col('Items', 'items', (v) => (v as Row[]).map((i) => `${i.qty}× ${i.name}`).join(', ')), col('Total', 'total', rs, true), col('Balance', 'balance', rs, true), col('Order status', 'status', (v) => <Badge value={v} />),
          { head: '', cell: (s) => <button className="icon" title="Download invoice" onClick={() => run(() => slipPdf(invoiceSlip(s, settings)))}><Download size={15} /></button> },
        ]} />}
        {tab === 'My payments' && <Table rows={payments.rows} error={payments.error} columns={[col('Date', 'date', dmy), col('For', 'sourceNo'), col('Method', 'method'), col('Direction', 'direction', (v) => (v === 'in' ? 'Paid' : 'Refund')), col('Amount', 'amount', rs, true)]} />}
        {tab === 'My alterations' && <Table rows={alterations.rows} error={alterations.error} columns={[col('Job', 'alterationNo'), col('Work', 'alterationType'), col('Expected', 'expectedDate', dmy), col('Charges', 'charges', rs, true), col('Paid', 'paid', rs, true), col('Status', 'status', (v) => <Badge value={v} />)]} />}
        {tab === 'My returns' && <Table rows={returns.rows} error={returns.error} columns={[col('Return', 'returnNo'), col('Date', 'date', dmy), col('Invoice', 'invoiceNo'), col('Type', 'type'), col('Value', 'value', rs, true), col('Refunded', 'refunded', rs, true), col('Credit', 'credited', rs, true)]} />}
        {tab === 'My profile' && me && <section className="card">
          <dl className="totals"><dt>Customer ID</dt><dd>{me.code}</dd><dt>{t('Name')}</dt><dd>{me.name}</dd><dt>{t('Email')}</dt><dd>{me.email}</dd><dt>{t('Phone')}</dt><dd>{me.phone || '—'}</dd><dt>WhatsApp</dt><dd>{me.whatsapp || '—'}</dd><dt>{t('Address')}</dt><dd>{me.address || '—'}</dd></dl>
          <button className="btn" onClick={() => setEditing(true)}>{t('Edit')}</button>
        </section>}
        {editing && me && <FormModal title="My profile" onClose={() => setEditing(false)} initial={me}
          fields={[{ name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone' }, { name: 'whatsapp', label: 'WhatsApp' }, { name: 'address', label: 'Address', full: true }]}
          submit={(v) => httpsCallable(functions, 'updateMyProfile')({ name: v.name, phone: v.phone ?? '', whatsapp: v.whatsapp ?? '', address: v.address ?? '' })} />}
      </main>
    </div>
  );
}
