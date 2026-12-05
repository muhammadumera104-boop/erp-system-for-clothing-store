import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { auth } from '../lib/firebase';
import { useT } from '../lib/i18n';
import { FormModal } from './ui';

/** Every signed-in person changes their own password; the current one is checked by Firebase. */
export function ChangePassword() {
  const [open, setOpen] = useState(false);
  const t = useT();
  return (
    <>
      <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}><KeyRound size={15} /> {t('Password')}</button>
      {open && <FormModal title="Change password" success="Password changed" onClose={() => setOpen(false)}
        fields={[
          { name: 'current', label: 'Current password', type: 'password', required: true, full: true },
          { name: 'next', label: 'New password', type: 'password', required: true, full: true, hint: 'At least 8 characters' },
          { name: 'again', label: 'New password again', type: 'password', required: true, full: true },
        ]}
        submit={async (v) => {
          if (v.next.length < 8) throw new Error('The new password needs at least 8 characters');
          if (v.next !== v.again) throw new Error('The two new passwords do not match');
          const user = auth.currentUser!;
          try {
            await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email!, v.current));
          } catch {
            throw new Error('Current password is not correct');
          }
          await updatePassword(user, v.next);
        }} />}
    </>
  );
}
