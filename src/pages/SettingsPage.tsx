import { useEffect, useState } from 'react';
import { Card, Fields, FormModal, PageHead, useRun, type Field, type Values } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDoc, useRows } from '../lib/data';
import { toJson } from '../lib/export';
import { rs, stamp } from '../lib/format';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const GROUPS: [string, Field[]][] = [
  ['Shop', [{ name: 'shopName', label: 'Shop name', required: true }, { name: 'phone', label: 'Phone' }, { name: 'address', label: 'Address', full: true }, { name: 'invoiceFooter', label: 'Invoice footer', full: true }]],
  ['Sales', [{ name: 'taxPercent', label: 'Tax %', type: 'number' }, { name: 'maxStaffDiscountPercent', label: 'Max discount without manager %', type: 'number' }, { name: 'loyaltyPer100', label: 'Loyalty points per Rs 100', type: 'number' }, { name: 'loyaltyValue', label: 'Rupee value of one point', type: 'number' }, { name: 'allowNegativeStock', label: 'Allow selling below zero stock (not recommended)', type: 'checkbox' }]],
  ['Attendance and salary', [
    { name: 'officeStart', label: 'Opening time', type: 'time', required: true }, { name: 'officeEnd', label: 'Closing time', type: 'time', required: true }, { name: 'graceMinutes', label: 'Grace period (minutes)', type: 'number', step: 1 },
    { name: 'latePolicy', label: 'Late deduction method', type: 'select', required: true, options: [['manual', 'Admin decides each time'], ['fixed', 'Fixed amount per late'], ['perMinute', 'Per minute']] },
    { name: 'lateFixedAmount', label: 'Fixed amount', type: 'number' }, { name: 'latePerMinute', label: 'Per-minute amount', type: 'number' }, { name: 'absenceDeductionPerDay', label: 'Proposed absence deduction per day', type: 'number' },
    { name: 'attendanceMode', label: 'Attendance device', type: 'select', required: true, options: [['both', 'Shop device or own phone'], ['shop', 'Shop device only'], ['self', 'Own phone only']] },
    { name: 'salaryDay', label: 'Salary day of month', type: 'number', step: 1 },
  ]],
  ['Location check (optional)', [{ name: 'geoEnabled', label: 'Require staff to be near the shop', type: 'checkbox' }, { name: 'geoLat', label: 'Shop latitude', type: 'number', min: -90 }, { name: 'geoLng', label: 'Shop longitude', type: 'number', min: -180 }, { name: 'geoRadius', label: 'Allowed radius (m)', type: 'number' }]],
  ['Categories', [{ name: 'categoriesText', label: 'Product categories (one per line)', type: 'textarea' }, { name: 'expenseText', label: 'Expense categories (one per line)', type: 'textarea' }]],
];
const lines = (s: string) => [...new Set(s.split('\n').map((x) => x.trim()).filter(Boolean))];

export default function SettingsPage() {
  const { settings } = useAuth();
  const accounts = useRows('accounts');
  const { data: backup } = useDoc('settings/backup');
  const { data: saved } = useDoc('settings/business');
  const [values, setValues] = useState<Values | null>(null);
  const [adding, setAdding] = useState(false);
  const [run, busy] = useRun();
  useEffect(() => {
    if (saved && !values) setValues({ ...settings, geoEnabled: settings.geofence.enabled, geoLat: settings.geofence.lat, geoLng: settings.geofence.lng, geoRadius: settings.geofence.radiusM, categoriesText: settings.categories.join('\n'), expenseText: settings.expenseCategories.join('\n') });
  }, [saved, values, settings]);
  if (!values) return <div className="skeleton" />;
  const set = (name: string, v: unknown) => setValues({ ...values, [name]: v });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(() => api('saveSettings', { ...values, categories: lines(values.categoriesText), expenseCategories: lines(values.expenseText), geofence: { enabled: !!values.geoEnabled, lat: Number(values.geoLat), lng: Number(values.geoLng), radiusM: Number(values.geoRadius) } }), 'Settings saved');
  };
  return (
    <>
      <PageHead title="Settings" />
      <form onSubmit={save}>
        {GROUPS.map(([title, fields]) => (
          <Card key={title} title={title}>
            <div className="form"><Fields fields={fields} values={values} set={set} /></div>
            {title === 'Attendance and salary' && <>
              <fieldset className="days"><legend>Working days (others are weekly holidays)</legend>{DAYS.map((d, i) => (
                <label key={d}><input type="checkbox" checked={values.workingDays.includes(i)} onChange={(e) => set('workingDays', e.target.checked ? [...values.workingDays, i].sort() : values.workingDays.filter((x: number) => x !== i))} /> {d}</label>
              ))}</fieldset>
              <p className="muted">Deductions must follow the employment law that applies to your shop. Nothing is deducted until an admin approves it.</p>
            </>}
          </Card>
        ))}
        <button className="btn gold" disabled={busy}>Save settings</button>
      </form>
      <Card title="Money accounts" actions={<button className="btn ghost sm" onClick={() => setAdding(true)}>Add account</button>}>
        <ul className="plain">{accounts.rows.map((a) => <li key={a.id}><span>{a.name} · {a.type}</span><b>{rs(a.balance)}</b></li>)}</ul>
      </Card>
      <Card title="Backup">
        <p>Last full export: <b>{backup ? `${stamp(backup.lastExportAt)} · ${backup.documents} records · ${backup.by}` : 'never'}</b></p>
        <p className="muted">Downloads every database record as a JSON file. Keep it somewhere private: it contains customer and salary data. Product images and receipts live in Firebase Storage; see BACKUP.md for full backup and restore.</p>
        <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await api('exportBackup'); toJson(`erp-backup-${r.exportedAt.slice(0, 10)}.json`, r); }, 'Backup downloaded')}>Download backup</button>
      </Card>
      {adding && <FormModal title="Add account" onClose={() => setAdding(false)} initial={{ type: 'bank' }}
        fields={[{ name: 'name', label: 'Name', required: true }, { name: 'type', label: 'Type', type: 'select', required: true, options: ['cash', 'bank', 'wallet'] }]}
        submit={(v, rid) => api('saveAccount', v, rid)} />}
    </>
  );
}
