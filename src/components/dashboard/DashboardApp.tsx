import { useCallback, useEffect, useState } from 'react';
import {
  getAlerts,
  getCurrentUser,
  getDashboardOverview,
  getEmployees,
  getGeofences,
  getVehicles,
  logoutSession,
  type AlertItem,
  type AuthSessionUser,
  type DashboardOverview,
  type Employee,
  type Geofence,
  type Vehicle,
} from '../../lib/dashboardApi';
import DashboardShell, { type DashboardTab } from './DashboardShell';
import OverviewPage from './OverviewPage';
import TrackingPage from './TrackingPage';
import VehiclesPage from './VehiclesPage';
import EmployeesPage from './EmployeesPage';
import GeofencesPage from './GeofencesPage';
import AlertsPage from './AlertsPage';
import SettingsPage from './SettingsPage';
import { ToastContainer, type ToastItem } from './DashboardPrimitives';

export default function DashboardApp({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [user, setUser] = useState<AuthSessionUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [globalSearch, setGlobalSearch] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [geofences, setGeofences] = useState<Geofence[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [overviewError, setOverviewError] = useState('');

  const notify = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadUser = useCallback(async () => {
    const res = await getCurrentUser();
    if (!res.ok) {
      setUser(null);
      setCheckingAuth(false);
      onUnauthorized();
      return;
    }
    setUser(res.data);
    setCheckingAuth(false);
  }, [onUnauthorized]);

  const loadFleetData = useCallback(async (orgId: string) => {
    setLoadingData(true);
    setOverviewError('');
    const [ov, veh, emp, geo, al] = await Promise.all([
      getDashboardOverview(orgId),
      getVehicles(orgId),
      getEmployees(orgId),
      getGeofences(orgId),
      getAlerts(orgId),
    ]);
    if (ov.ok) setOverview(ov.data);
    else setOverviewError(ov.error);
    if (veh.ok) setVehicles(veh.data);
    if (emp.ok) setEmployees(emp.data);
    if (geo.ok) setGeofences(geo.data);
    if (al.ok) setAlerts(al.data);
    setLoadingData(false);
  }, []);

  useEffect(() => {
    loadUser();
  }, [loadUser]);

  useEffect(() => {
    if (user?.organisationId) {
      loadFleetData(user.organisationId);
    }
  }, [user?.organisationId, loadFleetData]);

  const handleLogout = async () => {
    await logoutSession();
    setUser(null);
    onUnauthorized();
  };

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        Verifying session…
      </div>
    );
  }

  if (!user) return null;

  return (
    <>
      <DashboardShell
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        globalSearch={globalSearch}
        onGlobalSearchChange={setGlobalSearch}
        notifications={alerts}
        onLogout={handleLogout}
      >
        {activeTab === 'overview' && (
          <OverviewPage
            data={overview}
            loading={loadingData}
            error={overviewError}
            onNavigate={setActiveTab}
            onRetry={() => loadFleetData(user.organisationId)}
          />
        )}
        {activeTab === 'tracking' && (
          <TrackingPage vehicles={vehicles} globalSearch={globalSearch} />
        )}
        {activeTab === 'vehicles' && (
          <VehiclesPage
            orgId={user.organisationId}
            userRole={user.role}
            vehicles={vehicles}
            employees={employees}
            loading={loadingData}
            globalSearch={globalSearch}
            onReload={() => loadFleetData(user.organisationId)}
            onNotify={notify}
          />
        )}
        {activeTab === 'employees' && (
          <EmployeesPage
            orgId={user.organisationId}
            userRole={user.role}
            employees={employees}
            vehicles={vehicles}
            loading={loadingData}
            globalSearch={globalSearch}
            onReload={() => loadFleetData(user.organisationId)}
            onNotify={notify}
          />
        )}
        {activeTab === 'geofences' && (
          <GeofencesPage
            orgId={user.organisationId}
            userRole={user.role}
            geofences={geofences}
            loading={loadingData}
            globalSearch={globalSearch}
            onReload={() => loadFleetData(user.organisationId)}
            onNotify={notify}
          />
        )}
        {activeTab === 'alerts' && (
          <AlertsPage
            orgId={user.organisationId}
            alerts={alerts}
            vehicles={vehicles}
            loading={loadingData}
            onReload={() => loadFleetData(user.organisationId)}
            onNotify={notify}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsPage user={user} onUserUpdated={loadUser} onNotify={notify} />
        )}
      </DashboardShell>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
}
