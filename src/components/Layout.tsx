import { BarChart3, Bell, Globe, Boxes, CalendarCheck, Contact, Factory, HandCoins, LayoutDashboard, Languages, LogOut, Menu, Moon, Receipt, RotateCcw, Ruler, Scissors, Settings, Shirt, ShoppingBag, Sun, Truck, UserCog, UserRound, Users, Wallet } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ROLE_LABELS, type Role } from '../../shared/domain';
import { useAuth } from '../lib/auth';
import { useRows } from '../lib/data';
import { usePrefs } from '../lib/i18n';
import { useSite } from '../lib/site';
import { site } from '../lib/tenant';
import { OWNER_EMAIL } from '../../shared/templates';
import { ChangePassword } from './ChangePassword';
import { DemoData } from './DemoData';

const SELL: Role[] = ['admin', 'manager', 'cashier', 'salesperson'];
const STOCK: Role[] = ['admin', 'manager', 'inventory'];
const BOOKS: Role[] = ['admin', 'manager', 'accountant'];
export const NAV: { path: string; label: string; icon: ComponentType<{ size?: number }>; roles: Role[] }[] = [
  { path: '', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'manager', 'accountant', 'cashier', 'salesperson', 'inventory'] },
  { path: 'pos', label: 'POS / Billing', icon: ShoppingBag, roles: SELL },
  { path: 'inventory', label: 'Inventory', icon: Boxes, roles: [...STOCK, 'cashier', 'salesperson', 'accountant'] },
  { path: 'products', label: 'Products & Designs', icon: Shirt, roles: STOCK },
  { path: 'customers', label: 'Customers', icon: Contact, roles: [...SELL, 'accountant'] },
  { path: 'purchases', label: 'Purchases', icon: Truck, roles: [...STOCK, 'accountant'] },
  { path: 'suppliers', label: 'Suppliers', icon: Factory, roles: [...STOCK, 'accountant'] },
  { path: 'alterations', label: 'Alterations', icon: Scissors, roles: [...SELL, 'accountant', 'tailor'] },
  { path: 'returns', label: 'Returns & Exchanges', icon: RotateCcw, roles: ['admin', 'manager', 'cashier', 'accountant'] },
  { path: 'expenses', label: 'Expenses', icon: Receipt, roles: BOOKS },
  { path: 'employees', label: 'Employees', icon: Users, roles: BOOKS },
  { path: 'attendance', label: 'Attendance', icon: CalendarCheck, roles: BOOKS },
  { path: 'salaries', label: 'Salaries', icon: HandCoins, roles: ['admin', 'accountant'] },
  { path: 'accounts', label: 'Cash & Accounts', icon: Wallet, roles: ['admin', 'accountant'] },
  { path: 'reports', label: 'Reports', icon: BarChart3, roles: [...BOOKS, 'inventory'] },
  { path: 'me', label: 'My Work', icon: Ruler, roles: ['manager', 'cashier', 'salesperson', 'inventory', 'accountant', 'tailor', 'delivery'] },
  { path: 'notifications', label: 'Notifications', icon: Bell, roles: [...BOOKS, 'cashier', 'salesperson', 'inventory', 'tailor', 'delivery'] },
  { path: 'users', label: 'User Management', icon: UserCog, roles: ['admin'] },
  { path: 'settings', label: 'Settings', icon: Settings, roles: ['admin'] },
  { path: 'sites', label: 'Websites', icon: Globe, roles: ['admin'] },
];

export function PrefButtons() {
  const { theme, lang, toggleLang, toggleTheme } = usePrefs();
  return (
    <>
      <button type="button" className="icon" onClick={toggleLang} title="English / اردو" aria-label="Change language"><Languages size={18} /><span className="lang">{lang === 'en' ? 'اردو' : 'EN'}</span></button>
      <button type="button" className="icon" onClick={toggleTheme} aria-label="Toggle light or dark mode">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
    </>
  );
}

export function Layout() {
  const { profile, user, settings, logout } = useAuth();
  const { t } = usePrefs();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const notes = useRows('notifications', [['audience', 'array-contains', profile!.role]]);
  const { template } = useSite();
  const platform = !site && user!.emailVerified && user!.email === OWNER_EMAIL;
  const label = (path: string, fallback: string) => (path === 'products' ? template.productsMenu : path === 'alterations' ? template.jobs : fallback);
  const unread = notes.rows.filter((n) => !n.readBy?.includes(user!.uid)).length;
  return (
    <div className="shell">
      <aside className={open ? 'sidebar open' : 'sidebar'}>
        <div className="brand"><img src="/favicon.svg" alt="" width={30} height={30} /><span>{settings.shopName}</span></div>
        <nav>{NAV.filter((n) => n.roles.includes(profile!.role) && (n.path !== 'sites' || platform)).map(({ path, label: name, icon: Icon }) => (
          <NavLink key={path} to={`/app/${path}`} end={path === ''} onClick={() => setOpen(false)}>
            <Icon size={17} /><span>{t(label(path, name))}</span>{path === 'notifications' && unread > 0 && <i>{unread > 99 ? '99+' : unread}</i>}
          </NavLink>
        ))}</nav>
      </aside>
      {open && <button className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} />}
      <div className="main">
        <div className="topbar">
          <button type="button" className="icon menu" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <div className="who"><UserRound size={16} /><span><b>{profile!.name}</b><small>{ROLE_LABELS[profile!.role]}</small></span></div>
          <div className="actions">
            <PrefButtons />
            <ChangePassword />
            <button type="button" className="btn ghost sm" onClick={logout}><LogOut size={15} /> {t('Sign out')}</button>
          </div>
        </div>
        <DemoData />
        <main key={pathname} className="page"><Outlet /></main>
      </div>
    </div>
  );
}
