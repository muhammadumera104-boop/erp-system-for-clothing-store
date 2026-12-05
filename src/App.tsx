import { Component, lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, NAV } from './components/Layout';
import { useAuth } from './lib/auth';
import { useSite } from './lib/site';
import Landing from './pages/Landing';
import Login, { homeFor } from './pages/Login';

const pages: Record<string, React.LazyExoticComponent<() => ReactNode>> = {
  '': lazy(() => import('./pages/Dashboard')),
  pos: lazy(() => import('./pages/Pos')),
  inventory: lazy(() => import('./pages/Inventory')),
  products: lazy(() => import('./pages/Products')),
  customers: lazy(() => import('./pages/Customers')),
  purchases: lazy(() => import('./pages/Purchases')),
  suppliers: lazy(() => import('./pages/Suppliers')),
  alterations: lazy(() => import('./pages/Alterations')),
  returns: lazy(() => import('./pages/Returns')),
  expenses: lazy(() => import('./pages/Expenses')),
  employees: lazy(() => import('./pages/Employees')),
  attendance: lazy(() => import('./pages/Attendance')),
  salaries: lazy(() => import('./pages/Salaries')),
  accounts: lazy(() => import('./pages/Accounts')),
  reports: lazy(() => import('./pages/Reports')),
  me: lazy(() => import('./pages/Me')),
  notifications: lazy(() => import('./pages/Notifications')),
  users: lazy(() => import('./pages/Users')),
  settings: lazy(() => import('./pages/SettingsPage')),
  sites: lazy(() => import('./pages/Sites')),
};
const Portal = lazy(() => import('./pages/CustomerPortal'));

class Boundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(e: Error) { return { error: e.message }; }
  render() {
    return this.state.error ? <div className="empty bad">This screen failed to load: {this.state.error} <button className="btn sm" onClick={() => location.reload()}>Reload</button></div> : this.props.children;
  }
}
const Loading = () => <div className="splash"><span className="spinner" aria-label="Loading" /></div>;

/** Client-side guard for navigation only; data access is enforced by Security Rules and Functions. */
function Guard({ children, customer }: { children: ReactNode; customer?: boolean }) {
  const { status, profile } = useAuth();
  if (status === 'loading') return <Loading />;
  if (status !== 'ready' || !profile) return <Navigate to={`/login/${customer ? 'customer' : 'staff'}`} replace />;
  if ((profile.role === 'customer') !== !!customer) return <Navigate to={homeFor(profile.role)} replace />;
  return children;
}
function Allowed({ path }: { path: string }) {
  const { profile } = useAuth();
  const item = NAV.find((n) => n.path === path)!;
  if (!item.roles.includes(profile!.role)) return <Navigate to={homeFor(profile!.role) === `/app/${path}` ? '/app/me' : homeFor(profile!.role)} replace />;
  const Page = pages[path];
  return <Boundary key={path}><Suspense fallback={<Loading />}><Page /></Suspense></Boundary>;
}

export default function App() {
  const { loading, missing } = useSite();
  if (loading) return <Loading />;
  if (missing) return <div className="empty">This website does not exist or has been switched off. <a href="/">Go to the main page</a></div>;
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login/:portal" element={<Login />} />
      <Route path="/my" element={<Guard customer><Suspense fallback={<Loading />}><Portal /></Suspense></Guard>} />
      <Route path="/app" element={<Guard><Layout /></Guard>}>
        {NAV.map((n) => <Route key={n.path} {...(n.path ? { path: n.path } : { index: true })} element={<Allowed path={n.path} />} />)}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
