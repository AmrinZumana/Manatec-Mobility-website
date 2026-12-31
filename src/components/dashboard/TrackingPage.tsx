import { useMemo, useRef, useState } from 'react';
import {
  Clock,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Search,
  Thermometer,
  Gauge,
  Truck,
  User,
} from 'lucide-react';
import type { Vehicle } from '../../lib/dashboardApi';
import { EmptyState, StatusBadge } from './DashboardPrimitives';

const DEFAULT_MAP_CENTER = { lat: 11.9416, lng: 79.8083 }; // Puducherry HQ (Manatec Electronics)

export default function TrackingPage({
  vehicles,
  globalSearch,
}: {
  vehicles: Vehicle[];
  globalSearch: string;
}) {
  const mapWrapRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'maintenance'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(vehicles[0]?.id ?? null);
  const [zoom, setZoom] = useState(12);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const query = (search || globalSearch).trim().toLowerCase();
  const filtered = useMemo(
    () =>
      vehicles.filter((v) => {
        if (statusFilter !== 'all' && v.status !== statusFilter) return false;
        if (!query) return true;
        return (
          v.registration_number.toLowerCase().includes(query) ||
          (v.vehicle_type ?? '').toLowerCase().includes(query) ||
          (v.assigned_employee_name ?? '').toLowerCase().includes(query)
        );
      }),
    [vehicles, statusFilter, query]
  );

  const selected = filtered.find((v) => v.id === selectedId) ?? filtered[0] ?? null;

  const toggleFullscreen = async () => {
    if (!mapWrapRef.current) return;
    if (!document.fullscreenElement) {
      await mapWrapRef.current.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  // Standard OpenStreetMap embed centered at default HQ (no API key exposed, no fabricated GPS coords)
  const delta = Math.max(0.01, 0.25 / Math.pow(1.4, zoom - 10));
  const bbox = `${DEFAULT_MAP_CENTER.lng - delta},${DEFAULT_MAP_CENTER.lat - delta},${DEFAULT_MAP_CENTER.lng + delta},${DEFAULT_MAP_CENTER.lat + delta}`;
  const osmUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Live Fleet Tracking
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Monitor vehicle status and latest device telemetry. No simulated GPS coordinates are displayed.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Vehicle List */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search registration or driver..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs outline-none focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400"
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {(['all', 'active', 'inactive', 'maintenance'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize transition ${
                  statusFilter === st
                    ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="mt-4 max-h-[460px] flex-1 space-y-2 overflow-y-auto pr-1">
            {filtered.length === 0 ? (
              <EmptyState
                icon={<Truck className="h-5 w-5" />}
                title="No vehicles found"
                description="Add vehicles or adjust your search filter."
              />
            ) : (
              filtered.map((v) => {
                const isSelected = selected?.id === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedId(v.id)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border p-3 text-left transition ${
                      isSelected
                        ? 'border-sky-500 bg-sky-50/70 dark:border-cyan-400 dark:bg-cyan-500/10'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {v.registration_number}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {v.assigned_employee_name || 'Unassigned driver'}
                      </p>
                    </div>
                    <StatusBadge status={v.status} />
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Map + Selected Vehicle Details */}
        <div className="space-y-4 lg:col-span-8">
          <div
            ref={mapWrapRef}
            className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <iframe
              title="Fleet Tracking Map"
              src={osmUrl}
              className="h-[360px] w-full border-0 sm:h-[420px]"
              loading="lazy"
            />
            <div className="absolute top-3 right-3 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(16, z + 1))}
                aria-label="Zoom in"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white/95 text-sm font-bold text-slate-800 shadow-sm hover:bg-white dark:border-slate-700 dark:bg-slate-900/95 dark:text-white"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(6, z - 1))}
                aria-label="Zoom out"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white/95 text-sm font-bold text-slate-800 shadow-sm hover:bg-white dark:border-slate-700 dark:bg-slate-900/95 dark:text-white"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => setZoom(12)}
                aria-label="Recenter map"
                title="Recenter map"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white/95 text-slate-700 shadow-sm hover:bg-white dark:border-slate-700 dark:bg-slate-900/95 dark:text-white"
              >
                <LocateFixed className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen map'}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white/95 text-slate-700 shadow-sm hover:bg-white dark:border-slate-700 dark:bg-slate-900/95 dark:text-white"
              >
                {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
            </div>
            <div className="border-t border-slate-200 bg-white px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              Base map centered on Puducherry (OpenStreetMap). Live GPS markers require a connected GPS telemetry ingestion stream.
            </div>
          </div>

          {selected && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {selected.registration_number}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {[selected.vehicle_type, selected.make, selected.model].filter(Boolean).join(' · ') || 'No vehicle specs recorded'}
                  </p>
                </div>
                <StatusBadge status={selected.status} />
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <User className="h-3.5 w-3.5" /> Driver
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                    {selected.assigned_employee_name || 'Unassigned'}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <MapPin className="h-3.5 w-3.5" /> Location
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                    No recent telemetry available
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Gauge className="h-3.5 w-3.5" /> Tyre Pressure
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                    {selected.last_pressure_psi != null ? `${selected.last_pressure_psi} PSI` : 'No recent telemetry'}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Thermometer className="h-3.5 w-3.5" /> Temperature
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                    {selected.last_temperature_c != null ? `${selected.last_temperature_c} °C` : 'No recent telemetry'}
                  </p>
                </div>
              </div>

              <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Clock className="h-3.5 w-3.5" />
                Last reported:{' '}
                {selected.last_telemetry_at
                  ? new Date(selected.last_telemetry_at).toLocaleString()
                  : 'No recent telemetry available'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
