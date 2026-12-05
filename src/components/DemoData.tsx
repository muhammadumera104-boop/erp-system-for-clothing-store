import { useState } from 'react';
import { OWNER_EMAIL } from '../../shared/templates';
import { useAuth } from '../lib/auth';
import { useRows } from '../lib/data';
import { loadDemoData } from '../lib/demo';
import { useSite } from '../lib/site';
import { site } from '../lib/tenant';
import { useRun } from './ui';

/** Offered only to the platform owner, only on an empty website whose address starts with "demo". */
const demoSite = site === 'demo' || site.startsWith('demo-');

export function DemoData() {
  const { user, profile } = useAuth();
  const { template } = useSite();
  const allowed = demoSite && profile?.role === 'admin' && user?.email === OWNER_EMAIL;
  const products = useRows(allowed ? 'products' : null);
  const [progress, setProgress] = useState('');
  const [run, busy] = useRun();
  if (!allowed || (!progress && (products.loading || products.rows.length > 0))) return null;
  return (
    <p className="banner">
      {busy ? `Adding example data: ${progress}…` : progress ? 'Example data was added.' : 'This demo website is empty. '}
      {!progress && <button className="btn sm" disabled={busy} onClick={() => run(() => loadDemoData(template.jobs, setProgress), 'Example data added')}>Load example data</button>}
    </p>
  );
}
