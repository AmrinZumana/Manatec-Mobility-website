import { useMemo, useState, type FormEvent } from 'react';
import { Eye, Pencil, Plus, Search, Trash2, Truck } from 'lucide-react';
import {
  createVehicle,
  deleteVehicle,
  updateVehicle,
  type Employee,
  type Vehicle,
} from '../../lib/dashboardApi';
import {
  ConfirmDialog,
  EmptyState,
  LoadingRows,
  Modal,
  StatusBadge,
} from './DashboardPrimitives';

const EMPTY_FORM = {
  registrationNumber: '',
  vehicleType: '',
  make: '',
  model: '',
  status: 'active' as 'active' | 'inactive' | 'maintenance',
  assignedEmployeeId: '',
};

export default function VehiclesPage({
  orgId,
  userRole,
  vehicles,
  employees,
  loading,
  globalSearch,
  onReload,
  onNotify,
}: {
  orgId: string;
  userRole: 'owner' | 'manager';
  vehicles: Vehicle[];
  employees: Employee[];
  loading: boolean;
  globalSearch: string;
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [viewing, setViewing] = useState<Vehicle | null>(null);
  const [deleting, setDeleting] = useState<Vehicle | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  const types = useMemo(
    () => Array.from(new Set(vehicles.map((v) => v.vehicle_type).filter(Boolean) as string[])).sort(),
    [vehicles]
  );

  const query = (search || globalSearch).trim().toLowerCase();
  const filtered = useMemo(
    () =>
      vehicles.filter((v) => {
        if (statusFilter !== 'all' && v.status !== statusFilter) return false;
        if (typeFilter !== 'all' && (v.vehicle_type ?? '') !== typeFilter) return false;
        if (!query) return true;
        return (
          v.registration_number.toLowerCase().includes(query) ||
          (v.vehicle_type ?? '').toLowerCase().includes(query) ||
          (v.make ?? '').toLowerCase().includes(query) ||
          (v.model ?? '').toLowerCase().includes(query) ||
          (v.assigned_employee_name ?? '').toLowerCase().includes(query)
        );
      }),
    [vehicles, statusFilter, typeFilter, query]
  );

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (v: Vehicle) => {
    setEditing(v);
    setForm({
      registrationNumber: v.registration_number,
      vehicleType: v.vehicle_type ?? '',
      make: v.make ?? '',
      model: v.model ?? '',
      status: v.status,
      assignedEmployeeId: v.assigned_employee_id ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.registrationNumber.trim().length < 2) {
      onNotify('error', 'Registration number must be at least 2 characters.');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        registrationNumber: form.registrationNumber.trim().toUpperCase(),
        vehicleType: form.vehicleType.trim() || null,
        make: form.make.trim() || null,
        model: form.model.trim() || null,
        status: form.status,
        assignedEmployeeId: form.assignedEmployeeId || null,
      };
      const res = editing
        ? await updateVehicle(orgId, editing.id, payload)
        : await createVehicle(orgId, payload);
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      onNotify('success', editing ? 'Vehicle updated.' : 'Vehicle added.');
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
      const res = await deleteVehicle(orgId, deleting.id);
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      onNotify('success', `Vehicle ${deleting.registration_number} deleted.`);
      setDeleting(null);
      await onReload();
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Vehicles
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage fleet vehicles, status, and driver assignments.
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
        >
          <Plus className="h-4 w-4" />
          <span>Add Vehicle</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by registration number, make, model..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs outline-none focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="maintenance">Maintenance</option>
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by vehicle type"
          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="all">All Types</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <LoadingRows rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Truck className="h-6 w-6" />}
            title="No vehicles match"
            description="Add a vehicle to your organisation fleet or clear the current filters."
            action={
              <button
                type="button"
                onClick={openAdd}
                className="cursor-pointer rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-cyan-500 dark:text-slate-950"
              >
                Add Vehicle
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="pb-3 pr-4 font-semibold">Registration</th>
                  <th className="pb-3 pr-4 font-semibold">Type</th>
                  <th className="pb-3 pr-4 font-semibold">Make / Model</th>
                  <th className="pb-3 pr-4 font-semibold">Driver</th>
                  <th className="pb-3 pr-4 font-semibold">Status</th>
                  <th className="pb-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-4 font-bold text-slate-900 dark:text-white">
                      {v.registration_number}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                      {v.vehicle_type || '—'}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                      {[v.make, v.model].filter(Boolean).join(' ') || '—'}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                      {v.assigned_employee_name || 'Unassigned'}
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={v.status} />
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewing(v)}
                          title="View details"
                          aria-label={`View ${v.registration_number}`}
                          className="cursor-pointer rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(v)}
                          title="Edit"
                          aria-label={`Edit ${v.registration_number}`}
                          className="cursor-pointer rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-sky-600 dark:hover:bg-slate-800 dark:hover:text-cyan-400"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {userRole === 'owner' && (
                          <button
                            type="button"
                            onClick={() => setDeleting(v)}
                            title="Delete"
                            aria-label={`Delete ${v.registration_number}`}
                            className="cursor-pointer rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit ${editing.registration_number}` : 'Add Vehicle'}
        description="All changes persist directly to DB_FMS."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Registration Number *
              </label>
              <input
                required
                value={form.registrationNumber}
                onChange={(e) => setForm((f) => ({ ...f, registrationNumber: e.target.value }))}
                placeholder="e.g. PY01AB1234"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Vehicle Type
              </label>
              <input
                value={form.vehicleType}
                onChange={(e) => setForm((f) => ({ ...f, vehicleType: e.target.value }))}
                placeholder="e.g. HCV, LCV, SUV, EV"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Manufacturer / Make
              </label>
              <input
                value={form.make}
                onChange={(e) => setForm((f) => ({ ...f, make: e.target.value }))}
                placeholder="Optional"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Model
              </label>
              <input
                value={form.model}
                onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
                placeholder="Optional"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status: e.target.value as 'active' | 'inactive' | 'maintenance' }))
                }
                className={inputCls}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="maintenance">Maintenance</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Assigned Driver / Employee
              </label>
              <select
                value={form.assignedEmployeeId}
                onChange={(e) => setForm((f) => ({ ...f, assignedEmployeeId: e.target.value }))}
                className={inputCls}
              >
                <option value="">Unassigned</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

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
              {busy ? 'Saving…' : editing ? 'Save Changes' : 'Add Vehicle'}
            </button>
          </div>
        </form>
      </Modal>

      {/* View Modal */}
      <Modal
        open={Boolean(viewing)}
        title={viewing ? `Vehicle: ${viewing.registration_number}` : ''}
        onClose={() => setViewing(null)}
      >
        {viewing && (
          <dl className="grid gap-3 text-xs sm:grid-cols-2">
            {[
              ['Registration', viewing.registration_number],
              ['Type', viewing.vehicle_type || '—'],
              ['Make', viewing.make || '—'],
              ['Model', viewing.model || '—'],
              ['Status', viewing.status],
              ['Assigned Driver', viewing.assigned_employee_name || 'Unassigned'],
              ['Last Pressure', viewing.last_pressure_psi != null ? `${viewing.last_pressure_psi} PSI` : 'No telemetry'],
              ['Last Temp', viewing.last_temperature_c != null ? `${viewing.last_temperature_c} °C` : 'No telemetry'],
              ['Created', new Date(viewing.created_at).toLocaleString()],
              ['Updated', new Date(viewing.updated_at).toLocaleString()],
            ].map(([k, val]) => (
              <div key={k} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{k}</dt>
                <dd className="mt-0.5 font-semibold text-slate-900 capitalize dark:text-white">{val}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete Vehicle"
        message={`Permanently delete ${deleting?.registration_number}? Associated readings and alerts will also be removed.`}
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
