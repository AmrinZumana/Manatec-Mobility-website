import { useEffect, useState, type FormEvent } from 'react';
import { Check, Save, ShieldAlert, Sliders } from 'lucide-react';
import {
  acknowledgeAlert,
  getVehicleAlertSettings,
  saveVehicleAlertSettings,
  type AlertItem,
  type Vehicle,
} from '../../lib/dashboardApi';
import { AlertSeverityBadge, EmptyState, LoadingRows } from './DashboardPrimitives';

export default function AlertsPage({
  orgId,
  alerts,
  vehicles,
  loading,
  onReload,
  onNotify,
}: {
  orgId: string;
  alerts: AlertItem[];
  vehicles: Vehicle[];
  loading: boolean;
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<'centre' | 'settings'>('centre');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [ackingId, setAckingId] = useState<string | null>(null);

  // Per-vehicle alert settings state
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(vehicles[0]?.id ?? '');
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    minPressurePsi: '',
    maxPressurePsi: '',
    maxTemperatureC: '',
    minBatteryPct: '',
    maxSpeedKmh: '',
    enabled: true,
  });

  useEffect(() => {
    if (!selectedVehicleId && vehicles[0]?.id) {
      setSelectedVehicleId(vehicles[0].id);
    }
  }, [vehicles, selectedVehicleId]);

  useEffect(() => {
    if (subTab !== 'settings' || !selectedVehicleId) return;
    let active = true;
    setSettingsLoading(true);
    getVehicleAlertSettings(orgId, selectedVehicleId).then((res) => {
      if (!active) return;
      setSettingsLoading(false);
      if (res.ok) {
        const s = res.data;
        setForm({
          minPressurePsi: s.min_pressure_psi != null ? String(s.min_pressure_psi) : '',
          maxPressurePsi: s.max_pressure_psi != null ? String(s.max_pressure_psi) : '',
          maxTemperatureC: s.max_temperature_c != null ? String(s.max_temperature_c) : '',
          minBatteryPct: s.min_battery_pct != null ? String(s.min_battery_pct) : '',
          maxSpeedKmh: s.max_speed_kmh != null ? String(s.max_speed_kmh) : '',
          enabled: s.enabled,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [orgId, selectedVehicleId, subTab]);

  const filtered = alerts.filter((a) => {
    if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
    if (statusFilter === 'open' && a.acknowledged) return false;
    if (statusFilter === 'acknowledged' && !a.acknowledged) return false;
    return true;
  });

  const handleAck = async (alertId: string) => {
    setAckingId(alertId);
    try {
      const res = await acknowledgeAlert(orgId, alertId);
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      onNotify('success', 'Alert acknowledged.');
      await onReload();
    } finally {
      setAckingId(null);
    }
  };

  const toNumOrNull = (val: string): number | null => {
    if (!val.trim()) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedVehicleId) return;
    setSaving(true);
    try {
      const res = await saveVehicleAlertSettings(orgId, selectedVehicleId, {
        minPressurePsi: toNumOrNull(form.minPressurePsi),
        maxPressurePsi: toNumOrNull(form.maxPressurePsi),
        maxTemperatureC: toNumOrNull(form.maxTemperatureC),
        minBatteryPct: toNumOrNull(form.minBatteryPct),
        maxSpeedKmh: toNumOrNull(form.maxSpeedKmh),
        enabled: form.enabled,
      });
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      onNotify('success', 'Vehicle alert thresholds saved to DB_FMS.');
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Alerts &amp; Thresholds
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Review operational alerts and configure per-vehicle monitoring limits.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setSubTab('centre')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
              subTab === 'centre'
                ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" /> Alert Centre
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
              subTab === 'settings'
                ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" /> Alert Settings
          </button>
        </div>
      </div>

      {subTab === 'centre' ? (
        <>
          <div className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              aria-label="Filter by severity"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="all">All Severities</option>
              <option value="BAD">Critical</option>
              <option value="WARN">Warning</option>
              <option value="OK">Normal</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            {loading ? (
              <LoadingRows rows={5} />
            ) : filtered.length === 0 ? (
              <EmptyState
                icon={<ShieldAlert className="h-6 w-6" />}
                title="No alerts found"
                description="Your fleet currently has no alerts matching the selected filters."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="pb-3 pr-4 font-semibold">Vehicle</th>
                      <th className="pb-3 pr-4 font-semibold">Severity</th>
                      <th className="pb-3 pr-4 font-semibold">Category</th>
                      <th className="pb-3 pr-4 font-semibold">Message</th>
                      <th className="pb-3 pr-4 font-semibold">Timestamp</th>
                      <th className="pb-3 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filtered.map((a) => (
                      <tr key={a.id}>
                        <td className="py-3 pr-4 font-bold text-slate-900 dark:text-white">
                          {a.registration_number}
                        </td>
                        <td className="py-3 pr-4">
                          <AlertSeverityBadge severity={a.severity} />
                        </td>
                        <td className="py-3 pr-4 capitalize text-slate-600 dark:text-slate-300">
                          {a.category}
                        </td>
                        <td className="py-3 pr-4 text-slate-700 dark:text-slate-200">
                          {a.message}
                        </td>
                        <td className="py-3 pr-4 text-slate-500 dark:text-slate-400">
                          {new Date(a.created_at).toLocaleString()}
                        </td>
                        <td className="py-3 text-right">
                          {a.acknowledged ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                              <Check className="h-3 w-3" /> Acknowledged
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={ackingId === a.id}
                              onClick={() => handleAck(a.id)}
                              className="cursor-pointer rounded-lg border border-slate-300 px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              {ackingId === a.id ? 'Saving…' : 'Acknowledge'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          {vehicles.length === 0 ? (
            <EmptyState
              icon={<Sliders className="h-6 w-6" />}
              title="No vehicles available"
              description="Add a vehicle first to configure its alert thresholds."
            />
          ) : (
            <form onSubmit={handleSaveSettings} className="max-w-2xl space-y-5">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Select Vehicle
                </label>
                <select
                  value={selectedVehicleId}
                  onChange={(e) => setSelectedVehicleId(e.target.value)}
                  className={inputCls}
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.registration_number} {v.vehicle_type ? `(${v.vehicle_type})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {settingsLoading ? (
                <LoadingRows rows={3} />
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Min Tyre Pressure (PSI)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="300"
                        value={form.minPressurePsi}
                        onChange={(e) => setForm((f) => ({ ...f, minPressurePsi: e.target.value }))}
                        placeholder="e.g. 90"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Max Tyre Pressure (PSI)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="300"
                        value={form.maxPressurePsi}
                        onChange={(e) => setForm((f) => ({ ...f, maxPressurePsi: e.target.value }))}
                        placeholder="e.g. 135"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Max Temperature (°C)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="-40"
                        max="200"
                        value={form.maxTemperatureC}
                        onChange={(e) => setForm((f) => ({ ...f, maxTemperatureC: e.target.value }))}
                        placeholder="e.g. 85"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Min Battery (%)
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="100"
                        value={form.minBatteryPct}
                        onChange={(e) => setForm((f) => ({ ...f, minBatteryPct: e.target.value }))}
                        placeholder="e.g. 20"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Max Vehicle Speed (km/h)
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="300"
                        value={form.maxSpeedKmh}
                        onChange={(e) => setForm((f) => ({ ...f, maxSpeedKmh: e.target.value }))}
                        placeholder="e.g. 80"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.enabled}
                      onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
                      className="accent-sky-600"
                    />
                    <span>Enable automated alerts for this vehicle</span>
                  </label>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-sky-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 dark:bg-cyan-500 dark:text-slate-950"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{saving ? 'Saving…' : 'Save Alert Settings'}</span>
                  </button>
                </>
              )}
            </form>
          )}
        </div>
      )}
    </div>
  );
}
