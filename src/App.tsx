import { useEffect, useState } from 'react';
import PublicSite from './components/PublicSite';
import FmsPortal from './components/FmsPortal';
import DashboardApp from './components/dashboard/DashboardApp';

type Route = '/' | '/login' | '/dashboard';

function getRoute(): Route {
  const path = window.location.pathname;
  if (path === '/login' || path === '/owner_login.php') return '/login';
  if (path.startsWith('/dashboard')) return '/dashboard';
  return '/';
}

export default function App() {
  const [route, setRoute] = useState<Route>(getRoute);

  useEffect(() => {
    const onPop = () => setRoute(getRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (next: Route) => {
    if (window.location.pathname !== next) {
      window.history.pushState({}, '', next);
    }
    setRoute(next);
    if (next !== '/dashboard') window.scrollTo({ top: 0 });
  };

  if (route === '/dashboard') {
    return (
      <DashboardApp
        onUnauthorized={() => navigate('/login')}
      />
    );
  }

  if (route === '/login') {
    return (
      <FmsPortal
        onBackHome={() => navigate('/')}
        onAuthSuccess={() => navigate('/dashboard')}
      />
    );
  }

  return <PublicSite onOpenLogin={() => navigate('/login')} />;
}
