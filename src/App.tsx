import { useEffect, useState } from 'react';
import PublicSite from './components/PublicSite';
import FmsPortal from './components/FmsPortal';

type Route = '/' | '/login';

function getRoute(): Route {
  const path = window.location.pathname;
  if (path === '/login' || path === '/owner_login.php') return '/login';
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
    window.scrollTo({ top: 0 });
  };

  if (route === '/login') {
    return <FmsPortal onBackHome={() => navigate('/')} />;
  }

  return <PublicSite onOpenLogin={() => navigate('/login')} />;
}
