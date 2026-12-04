import { createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { PrefButtons } from '../components/Layout';
import { useRun, useToast } from '../components/ui';
import { setSignupDetails, useAuth } from '../lib/auth';
import { auth } from '../lib/firebase';
import { useT } from '../lib/i18n';

const PORTALS = {
  admin: { title: 'Owner sign in', note: 'For the shop administrator only.', allows: (r: string) => r === 'admin' },
  staff: { title: 'Employee sign in', note: 'Use the email the owner registered for you. First time? Use “Forgot password?” to set one.', allows: (r: string) => r !== 'admin' && r !== 'customer' },
  customer: { title: 'Customer sign in', note: 'See your invoices, balance and alteration status.', allows: (r: string) => r === 'customer' },
};
type Portal = keyof typeof PORTALS;
export const homeFor = (role: string) => (role === 'customer' ? '/my' : role === 'tailor' || role === 'delivery' ? '/app/me' : '/app');

export default function Login() {
  const { portal } = useParams<{ portal: Portal }>();
  const { status, profile, user, error, refresh, logout } = useAuth();
  const [mode, setMode] = useState<'in' | 'register'>('in');
  const [form, setForm] = useState({ email: '', password: '', name: '', phone: '' });
  const [run, busy] = useRun();
  const toast = useToast();
  const navigate = useNavigate();
  const t = useT();
  if (!portal || !(portal in PORTALS)) return <Navigate to="/" replace />;
  const cfg = PORTALS[portal];
  const signedIn = status === 'ready' && profile;
  if (signedIn && cfg.allows(profile.role)) return <Navigate to={homeFor(profile.role)} replace />;

  const input = (name: keyof typeof form, label: string, type = 'text', complete = 'off') => (
    <label className="field full"><span>{t(label)}</span>
      <input type={type} required autoComplete={complete} minLength={name === 'password' ? 6 : undefined} value={form[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} />
    </label>
  );
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (mode === 'register') {
        setSignupDetails({ name: form.name, phone: form.phone });
        const { user } = await createUserWithEmailAndPassword(auth, form.email, form.password);
        await updateProfile(user, { displayName: form.name });
        await sendEmailVerification(user);
        toast('Account created. We sent you a verification email.');
      } else await signInWithEmailAndPassword(auth, form.email, form.password);
    });
  };
  const reset = () => run(async () => {
    if (!form.email) throw new Error('Type your email address first.');
    await sendPasswordResetEmail(auth, form.email);
  }, 'If that email has an account, a reset link is on its way.');

  return (
    <div className={`auth ${portal}`}>
      <div className="auth-top"><Link to="/">← Home</Link><div className="actions"><PrefButtons /></div></div>
      <div className="auth-card">
        <nav className="tabs">{(Object.keys(PORTALS) as Portal[]).map((p) => <Link key={p} to={`/login/${p}`} className={p === portal ? 'on' : ''} onClick={() => setMode('in')}>{p === 'admin' ? 'Owner' : p === 'staff' ? 'Employee' : 'Customer'}</Link>)}</nav>
        <h1>{t(cfg.title)}</h1>
        <p className="muted">{cfg.note}</p>
        {status === 'verify' ? (
          <div className="form">
            <p className="full">Verify <b>{user?.email}</b> to unlock the owner account. Open the link in the email, then continue.</p>
            <button className="btn full" disabled={busy} onClick={() => run(() => refresh())}>I have verified my email</button>
            <button className="btn ghost full" onClick={() => run(() => sendEmailVerification(auth.currentUser!), 'Verification email sent.')}>Send the email again</button>
            <button className="link full" onClick={logout}>{t('Sign out')}</button>
          </div>
        ) : status === 'error' ? (
          <div className="form"><p className="full bad">{error}</p><button className="btn full" onClick={() => run(() => refresh())}>Try again</button><button className="link full" onClick={logout}>{t('Sign out')}</button></div>
        ) : signedIn ? (
          <div className="form">
            <p className="full bad">This account does not belong to this portal.</p>
            <button className="btn full" onClick={() => navigate(homeFor(profile.role))}>Go to my portal</button>
            <button className="link full" onClick={logout}>{t('Sign out')}</button>
          </div>
        ) : (
          <form className="form" onSubmit={submit}>
            {mode === 'register' && <>{input('name', 'Name', 'text', 'name')}{input('phone', 'Phone', 'tel', 'tel')}</>}
            {input('email', 'Email', 'email', 'email')}
            {input('password', 'Password', 'password', mode === 'register' ? 'new-password' : 'current-password')}
            <button className="btn full" disabled={busy || status === 'loading'}>{busy || status === 'loading' ? '…' : t(mode === 'register' ? 'Create account' : 'Sign in')}</button>
            <button type="button" className="link" onClick={reset}>{t('Forgot password?')}</button>
            {portal === 'customer' && <button type="button" className="link end" onClick={() => setMode(mode === 'in' ? 'register' : 'in')}>{mode === 'in' ? t('Create account') : 'I already have an account'}</button>}
          </form>
        )}
      </div>
    </div>
  );
}
