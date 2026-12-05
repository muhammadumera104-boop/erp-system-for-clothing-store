import { ArrowRight, Boxes, Receipt, Scissors, ShoppingBag, UsersRound, Wallet } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { PrefButtons } from '../components/Layout';
import { Showcase } from '../components/Showcase';
import { useSite } from '../lib/site';
import { site } from '../lib/tenant';

const Scene = lazy(() => import('../three/Scene'));

const FEATURES = [
  { icon: ShoppingBag, title: 'Billing counter', text: 'Scan, discount, take part payments by cash, bank, JazzCash or Easypaisa, and print the invoice.' },
  { icon: Boxes, title: 'Stock by design', text: 'Every colour and size has its own barcode, count, history and low-stock alert.' },
  { icon: Scissors, title: 'Alterations', text: 'Measurements, tailor assignment, due dates and pickup messages in one slip.' },
  { icon: Wallet, title: 'Money in and out', text: 'Cash, bank and wallets reconciled with an unchangeable transaction history.' },
  { icon: UsersRound, title: 'Staff and salary', text: 'Check-in times, approved deductions, advances, payroll and salary slips.' },
  { icon: Receipt, title: 'Real profit', text: 'Net sales minus the true cost of goods and expenses, for any date range.' },
];

export default function Landing() {
  const root = useRef<HTMLDivElement>(null);
  const { info, template } = useSite();
  const name = info?.shopName ?? 'Clothing Shop ERP';
  const features = template.jobs === 'Alterations' ? FEATURES : FEATURES.map((f) => (f.title === 'Alterations'
    ? { ...f, title: template.jobs, text: 'Job slips with the item details, assigned worker, due date, charges and a ready message.' }
    : f.title === 'Stock by design' ? { ...f, title: 'Stock by model', text: `Every ${template.variant.join(' and ').toLowerCase()} has its own barcode, count, history and low-stock alert.` } : f));
  useEffect(() => {
    const items = root.current!.querySelectorAll('.reveal');
    const io = new IntersectionObserver((entries) => entries.forEach((e) => e.target.classList.toggle('in', e.isIntersecting || e.boundingClientRect.top < 0)), { threshold: 0.18 });
    items.forEach((i) => io.observe(i));
    return () => io.disconnect();
  }, []);
  const tilt = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 14}deg`);
    e.currentTarget.style.setProperty('--rx', `${(0.5 - (e.clientY - r.top) / r.height) * 14}deg`);
  };
  const flat = (e: React.PointerEvent<HTMLElement>) => { e.currentTarget.style.setProperty('--rx', '0deg'); e.currentTarget.style.setProperty('--ry', '0deg'); };

  return (
    <div className={site ? 'landing themed' : 'landing'} ref={root} dir="ltr" style={site ? ({ '--gold': template.accent } as React.CSSProperties) : undefined}>
      {template.jobs === 'Alterations' && <Suspense fallback={null}><Scene /></Suspense>}
      <header className="l-nav">
        <span className="brand"><img src="/favicon.svg" alt="" width={30} height={30} /> {name}</span>
        <div className="actions"><PrefButtons /><a href="#portals" className="btn gold sm">Sign in</a></div>
      </header>
      <section className="hero">
        <p className="eyebrow">{info?.tagline || template.tagline}</p>
        <h1>{template.headline.replace(' accounted for.', '')} <em>accounted for.</em></h1>
        <p className="lead">{site ? [info?.address, info?.phone].filter(Boolean).join(' · ') || 'Billing, stock, customers and accounts in one place.' : 'One place to run the counter, the stock room, the tailoring table and the books — in PKR, on Pakistan time.'}</p>
        <div className="actions">
          <Link to="/login/staff" className="btn gold">Open the shop <ArrowRight size={16} /></Link>
          <Link to="/login/customer" className="btn line">I am a customer</Link>
        </div>
      </section>
      {!site && <Showcase />}
      <section className="band">
        <h2 className="reveal">{site ? 'Everything connected' : 'Cut from one cloth'}</h2>
        <p className="reveal">A sale updates the stock, the customer’s khata, the cash drawer and the profit report together, or not at all.</p>
        <div className="features">{features.map(({ icon: Icon, title, text }, i) => (
          <article key={title} className="feature reveal" style={{ transitionDelay: `${(i % 3) * 90}ms` }} onPointerMove={tilt} onPointerLeave={flat}>
            <div className="face"><Icon size={26} /><h3>{title}</h3><p>{text}</p></div>
          </article>
        ))}</div>
      </section>
      <section className="band" id="portals">
        <h2 className="reveal">Three doors</h2>
        <div className="portals">
          {[['admin', 'Owner', 'Full control: sales, accounts, payroll, users and settings.'], ['staff', 'Employee', 'Billing, stock or service work according to your role, plus your own attendance and salary.'], ['customer', 'Customer', 'Your payment due and your purchase history.']].map(([key, title, text]) => (
            <Link key={key} to={`/login/${key}`} className="portal reveal" onPointerMove={tilt} onPointerLeave={flat}>
              <div className="face"><h3>{title}</h3><p>{text}</p><span>Sign in <ArrowRight size={15} /></span></div>
            </Link>
          ))}
        </div>
      </section>
      <footer>{name} · Secured by Firebase</footer>
    </div>
  );
}
