import { sendPasswordResetEmail } from 'firebase/auth';
import { ExternalLink, Plus } from 'lucide-react';
import { useState } from 'react';
import { SLUG, TEMPLATE_KEYS, TEMPLATES, templateOf } from '../../shared/templates';
import { Badge, col, FormModal, PageHead, Table, useRun } from '../components/ui';
import { api } from '../lib/api';
import { useRows } from '../lib/data';
import { auth } from '../lib/firebase';

const address = (slug: string) => `${location.origin}/s/${slug}`;

/** Platform owner only: one website per business, each with its own data, staff and customers. */
export default function Sites() {
  const sites = useRows('sites');
  const [adding, setAdding] = useState(false);
  const [run] = useRun();
  return (
    <>
      <PageHead title="Websites"><button className="btn" onClick={() => setAdding(true)}><Plus size={15} /> Add new website</button></PageHead>
      <p className="muted">{sites.rows.length} website(s). Each business sees only its own data. The owner sets a password from the email we send, then signs in on their website's “Owner” page.</p>
      <Table title="Websites" rows={sites.rows} loading={sites.loading} error={sites.error} columns={[
        col('Business', 'shopName'),
        { head: 'Template', cell: (s) => templateOf(s.template).label, value: (s) => templateOf(s.template).label },
        { head: 'Address', cell: (s) => <a href={address(s.id)} target="_blank" rel="noreferrer">/s/{s.id} <ExternalLink size={13} /></a>, value: (s) => address(s.id) },
        col('Phone', 'phone'),
        { head: 'Status', cell: (s) => <Badge value={s.active ? 'active' : 'inactive'} />, value: (s) => (s.active ? 'active' : 'inactive') },
        { head: 'Actions', cell: (s) => <button className="link" onClick={() => run(() => api('setSiteActive', { slug: s.id, active: !s.active }), 'Updated')}>{s.active ? 'Switch off' : 'Switch on'}</button> },
      ]} />
      {adding && <FormModal wide title="Add new website" submitLabel="Create website" onClose={() => setAdding(false)} initial={{ template: 'clothing' }}
        fields={[
          { name: 'template', label: 'Template', type: 'select', required: true, options: TEMPLATE_KEYS.map((k) => [k, TEMPLATES[k].label]) },
          { name: 'shopName', label: 'Business name', required: true },
          { name: 'slug', label: 'Web address name', required: true, hint: 'Small letters, numbers and dashes, e.g. ali-mobiles' },
          { name: 'ownerName', label: 'Owner name', required: true }, { name: 'ownerEmail', label: 'Owner email', required: true },
          { name: 'phone', label: 'Phone' }, { name: 'address', label: 'Address' }, { name: 'tagline', label: 'Front page line', hint: 'Optional' },
        ]}
        submit={async (v, rid) => {
          const slug = String(v.slug).trim().toLowerCase();
          if (!SLUG.test(slug)) throw new Error('Web address name: 3 to 40 small letters, numbers or dashes.');
          await api('createSite', { ...v, slug }, rid);
          await sendPasswordResetEmail(auth, v.ownerEmail).catch(() => { throw new Error('Website created, but the password email could not be sent. The owner can use “Forgot password?” on the website.'); });
        }} />}
    </>
  );
}
