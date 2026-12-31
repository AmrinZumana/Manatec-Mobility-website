import {
  AlertTriangle,
  ArrowRight,
  Gauge,
  MapPin,
  Plus,
  ShieldCheck,
  Truck,
  Users,
  Waypoints,
} from 'lucide-react';
import type { DashboardOverview } from '../../lib/dashboardApi';
import type { DashboardTab } from './DashboardShell';
import { AlertSeverityBadge, EmptyState, KpiCard, LoadingRows } from './DashboardPrimitives';

export default function OverviewPage({
  data,
  loading,
  error,
  onNavigate,
  onRetry,
}: {
  data: DashboardOverview | null;
  loading: boolean;
  error: string;
  onNavigate: (tab: DashboardTab) => void;
  onRetry: () => void;
}) {
  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
          ))}
        </div>
        <LoadingRows rows={5} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={<AlertTriangle className="h-6 w-6 text-rose-500" />}
        title="Unable to load dashboard overview"
        description={error || 'The server did not return fleet metrics.'}
        action={
          <button
            type="button"
            onClick={onRetry}
            className="cursor-pointer rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-cyan-500 dark:text-slate-950"
          >
            Retry
          </button>
        }
      />
    );
  }

  const { kpis, recentAlerts, vehicleDistribution, latestReadings } = data;
  const maxDist = Math.max(1, ...vehicleDistribution.map((d) => d.count));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Fleet Overview
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Live organisation metrics directly from DB_FMS.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('vehicles')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Vehicle</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('employees')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Users className="h-3.5 w-3.5" />
            <span>Add Employee</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('tracking')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>Live Tracking</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Total Vehicles" value={kpis.totalVehicles} icon={<Truck className="h-5 w-5" />} />
        <KpiCard label="Active" value={kpis.activeVehicles} icon={<ShieldCheck className="h-5 w-5" />} tone="success" />
        <KpiCard
          label="Inactive"
          value={kpis.inactiveVehicles + kpis.maintenanceVehicles}
          hint={kpis.maintenanceVehicles ? `${kpis.maintenanceVehicles} in maintenance` : undefined}
          icon={<Gauge className="h-5 w-5" />}
          tone="warning"
        />
        <KpiCard
          label="Vehicles w/ Alerts"
          value={kpis.vehiclesWithAlerts}
          hint={`${kpis.unacknowledgedAlerts} open alert(s)`}
          icon={<AlertTriangle className="h-5 w-5" />}
          tone={kpis.vehiclesWithAlerts > 0 ? 'danger' : 'default'}
        />
        <KpiCard label="Employees" value={kpis.totalEmployees} icon={<Users className="h-5 w-5" />} />
        <KpiCard label="Geofences" value={kpis.activeGeofences} icon={<Waypoints className="h-5 w-5" />} />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recent Alerts */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent Alerts</h2>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-sky-600 hover:underline dark:text-cyan-400"
            >
              <span>Alert Centre</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {recentAlerts.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck className="h-5 w-5 text-emerald-500" />}
              title="No alerts recorded"
              description="Vehicle alerts reported by TPMS sensors or monitoring rules will appear here."
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentAlerts.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        {a.registration_number}
                      </span>
                      <AlertSeverityBadge severity={a.severity} />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{a.message}</p>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {new Date(a.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Vehicle Distribution */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <h2 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">
            Vehicle Distribution
          </h2>
          {vehicleDistribution.length === 0 ? (
            <EmptyState
              icon={<Truck className="h-5 w-5" />}
              title="No vehicles registered"
              description="Add your first vehicle to view category breakdown."
            />
          ) : (
            <div className="space-y-3.5">
              {vehicleDistribution.map((item) => (
                <div key={item.label}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {item.label}
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums dark:text-white">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-sky-600 transition-all dark:bg-cyan-400"
                      style={{ width: `${Math.max(8, (item.count / maxDist) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Latest TPMS Telemetry */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Latest Tyre Telemetry
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Ingested from connected TPMS devices
          </span>
        </div>
        {latestReadings.length === 0 ? (
          <EmptyState
            icon={<Gauge className="h-5 w-5" />}
            title="No recent telemetry available"
            description="Connect TyreMate TPMS sensors via Device API Keys in Settings to stream live pressure and temperature readings."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="pb-2.5 pr-4 font-semibold">Vehicle</th>
                  <th className="pb-2.5 pr-4 font-semibold">Position</th>
                  <th className="pb-2.5 pr-4 font-semibold">Pressure (PSI)</th>
                  <th className="pb-2.5 pr-4 font-semibold">Temp (°C)</th>
                  <th className="pb-2.5 font-semibold">Recorded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {latestReadings.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">
                      {r.registration_number}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300">{r.position}</td>
                    <td className="py-2.5 pr-4 tabular-nums text-slate-900 dark:text-white">
                      {r.pressure_psi}
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums text-slate-900 dark:text-white">
                      {r.temperature_c}
                    </td>
                    <td className="py-2.5 text-slate-500 dark:text-slate-400">
                      {new Date(r.recorded_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
