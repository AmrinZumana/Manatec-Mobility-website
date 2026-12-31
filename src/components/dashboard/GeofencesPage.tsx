import { useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2, Waypoints } from 'lucide-react';
import {
  createGeofence,
  deleteGeofence,
  updateGeofence,
  type Geofence,
} from '../../lib/dashboardApi';
import { ConfirmDialog, EmptyState, LoadingRows, Modal } from './DashboardPrimitives';

const DEFAULT_GEOJSON = `{
  "type": "Feature",
  "properties": { "shape": "circle", "radiusMeters": 500 },
  "geometry": { "type": "Point", "coordinates": [79.8083, 11.9416] }
}`;

export default function GeofencesPage({
  orgId,
  userRole,
  geofences,
  loading,
  globalSearch,
  onReload,
  onNotify,
}: {
  orgId: string;
  userRole: 'owner' | 'manager';
  geofences: Geofence[];
  loading: boolean;
  globalSearch: string;
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Geofence | null>(null);
  const [deleting, setDeleting] = useState<Geofence | null>(null);
  const [name, setName] = useState('');
  const [shape, setShape] = useState<'circle' | 'polygon'>('circle');
  const [lat, setLat] = useState('11.9416');
  const [lng, setLng] = useState('79.8083');
  const [radius, setRadius] = useState('500');
  const [rawJson, setRawJson] = useState(DEFAULT_GEOJSON);
  const [busy, setBusy] = useState(false);

  const query = (search || globalSearch).trim().toLowerCase();
  const filtered = useMemo(
    () => geofences.filter((g) => !query || g.name.toLowerCase().includes(query)),
    [geofences, query]
  );

  const isOwner = userRole === 'owner';

  const openAdd = () => {
    setEditing(null);
    setName('');
    setShape('circle');
    setLat('11.9416');
    setLng('79.8083');
    setRadius('500');
    setRawJson(DEFAULT_GEOJSON);
    setModalOpen(true);
  };

  const openEdit = (g: Geofence) => {
    setEditing(g);
    setName(g.name);
    const props = (g.boundary_geojson as { properties?: { shape?: string; radiusMeters?: number } })?.properties;
    const coords = (g.boundary_geojson as { geometry?: { coordinates?: number[] } })?.geometry?.coordinates;
    if (props?.shape === 'circle' && Array.isArray(coords) && coords.length === 2) {
      setShape('circle');
      setLng(String(coords[0]));
      setLat(String(coords[1]));
      setRadius(String(props.radiusMeters ?? 500));
    } else {
      setShape('polygon');
    }
    setRawJson(JSON.stringify(g.boundary_geojson, null, 2));
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      onNotify('error', 'Geofence name must be at least 2 characters.');
      return;
    }

    let boundaryGeojson: Record<string, unknown>;
    if (shape === 'circle') {
      const latN = Number(lat);
      const lngN = Number(lng);
      const radN = Number(radius);
      if (!Number.isFinite(latN) || !Number.isFinite(lngN) || !Number.isFinite(radN) || radN <= 0) {
        onNotify('error', 'Enter valid latitude, longitude, and radius values.');
        return;
      }
      boundaryGeojson = {
        type: 'Feature',
        properties: { shape: 'circle', radiusMeters: radN },
        geometry: { type: 'Point', coordinates: [lngN, latN] },
      };
    } else {
      try {
        boundaryGeojson = JSON.parse(rawJson) as Record<string, unknown>;
      } catch {
        onNotify('error', 'Invalid GeoJSON syntax.');
        return;
      }
    }

    setBusy(true);
    try {
      const res = editing
        ? await updateGeofence(orgId, editing.id, { name: name.trim(), boundaryGeojson })
        : await createGeofence(orgId, { name: name.trim(), boundaryGeojson });
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      onNotify('success', editing ? 'Geofence updated.' : 'Geofence created.');
      setModalOpen(false);
      await onReload();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await deleteGeofence(orgId, deleting.id);
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      onNotify('success', `Geofence "${deleting.name}" deleted.`);
      setDeleting(null);
      await onReload();
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Geofences
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Configure virtual perimeter zones stored as GeoJSON in DB_FMS.
            {!isOwner && ' (Read-only for Manager role.)'}
          </p>
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 dark:bg-cyan-500 dark:text-slate-950"
          >
            <Plus className="h-4 w-4" />
            <span>Create Geofence</span>
          </button>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search geofences by name..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs outline-none focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <LoadingRows rows={4} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Waypoints className="h-6 w-6" />}
            title="No geofences defined"
            description="Create a circular or GeoJSON polygon boundary to monitor fleet zones."
            action={
              isOwner ? (
                <button
                  type="button"
                  onClick={openAdd}
                  className="cursor-pointer rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-cyan-500 dark:text-slate-950"
                >
                  Create Geofence
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((g) => {
              const props = (g.boundary_geojson as { properties?: { shape?: string; radiusMeters?: number } })?.properties;
              const geom = (g.boundary_geojson as { geometry?: { type?: string; coordinates?: number[] } })?.geometry;
              return (
                <article
                  key={g.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{g.name}</h3>
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700 capitalize dark:bg-cyan-500/20 dark:text-cyan-300">
                        {props?.shape || geom?.type || 'GeoJSON'}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      {props?.radiusMeters
                        ? `Radius: ${props.radiusMeters} m`
                        : 'Custom GeoJSON boundary'}
                    </p>
                    {Array.isArray(geom?.coordinates) && typeof geom.coordinates[0] === 'number' && (
                      <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {geom.coordinates[1]?.toFixed(4)}, {geom.coordinates[0]?.toFixed(4)}
                      </p>
                    )}
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 text-[11px] text-slate-400 dark:border-slate-800">
                    <span>Updated {new Date(g.updated_at).toLocaleDateString()}</span>
                    {isOwner && (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(g)}
                          aria-label={`Edit ${g.name}`}
                          className="cursor-pointer rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(g)}
                          aria-label={`Delete ${g.name}`}
                          className="cursor-pointer rounded p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        title={editing ? `Edit ${editing.name}` : 'Create Geofence'}
        description="Define a circular zone or paste a valid GeoJSON polygon."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Geofence Name *
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Puducherry Depot"
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
            {(['circle', 'polygon'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setShape(s)}
                className={`cursor-pointer rounded-md py-1.5 capitalize transition ${
                  shape === s
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {s === 'circle' ? 'Circle Zone' : 'GeoJSON Polygon'}
              </button>
            ))}
          </div>

          {shape === 'circle' ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Latitude
                </label>
                <input value={lat} onChange={(e) => setLat(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Longitude
                </label>
                <input value={lng} onChange={(e) => setLng(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Radius (m)
                </label>
                <input value={radius} onChange={(e) => setRadius(e.target.value)} className={inputCls} />
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                GeoJSON Boundary
              </label>
              <textarea
                rows={7}
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
                className={`${inputCls} font-mono text-xs`}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="cursor-pointer rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 dark:bg-cyan-500 dark:text-slate-950"
            >
              {busy ? 'Saving…' : editing ? 'Save Changes' : 'Create Geofence'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete Geofence"
        message={`Delete geofence "${deleting?.name}"?`}
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
