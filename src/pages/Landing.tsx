import { ArrowRight, Boxes, Receipt, Scissors, ShoppingBag, UsersRound, Wallet } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { PrefButtons } from '../components/Layout';
import { Showcase } from '../components/Showcase';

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
    <div className="landing" ref={root} dir="ltr">
      <Suspense fallback={null}><Scene /></Suspense>
      <header className="l-nav">
        <span className="brand"><img src="/favicon.svg" alt="" width={30} height={30} /> Clothing Shop ERP</span>
        <div className="actions"><PrefButtons /><a href="#portals" className="btn gold sm">Sign in</a></div>
      </header>
      <section className="hero">
        <p className="eyebrow">For clothing shops in Pakistan</p>
        <h1>Every suit, every rupee, <em>accounted for.</em></h1>
        <p className="lead">One place to run the counter, the stock room, the tailoring table and the books — in PKR, on Pakistan time.</p>
        <div className="actions">
          <Link to="/login/staff" className="btn gold">Open the shop <ArrowRight size={16} /></Link>
          <Link to="/login/customer" className="btn line">I am a customer</Link>
        </div>
      </section>
      <Showcase />
      <section className="band">
        <h2 className="reveal">Cut from one cloth</h2>
        <p className="reveal">A sale updates the stock, the customer’s khata, the cash drawer and the profit report together, or not at all.</p>
        <div className="features">{FEATURES.map(({ icon: Icon, title, text }, i) => (
          <article key={title} className="feature reveal" style={{ transitionDelay: `${(i % 3) * 90}ms` }} onPointerMove={tilt} onPointerLeave={flat}>
            <div className="face"><Icon size={26} /><h3>{title}</h3><p>{text}</p></div>
          </article>
        ))}</div>
      </section>
      <section className="band" id="portals">
        <h2 className="reveal">Three doors</h2>
        <div className="portals">
          {[['admin', 'Owner', 'Full control: sales, accounts, payroll, users and settings.'], ['staff', 'Employee', 'Billing, stock or tailoring according to your role, plus your own attendance and salary.'], ['customer', 'Customer', 'Your payment due and your purchase history.']].map(([key, title, text]) => (
            <Link key={key} to={`/login/${key}`} className="portal reveal" onPointerMove={tilt} onPointerLeave={flat}>
              <div className="face"><h3>{title}</h3><p>{text}</p><span>Sign in <ArrowRight size={15} /></span></div>
            </Link>
          ))}
        </div>
      </section>
      <footer>Clothing Shop ERP · Secured by Firebase</footer>
    </div>
  );
}
