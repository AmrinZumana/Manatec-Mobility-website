import { useMemo, useState, type FormEvent } from 'react';
import { Eye, Pencil, Plus, Search, Trash2, Users } from 'lucide-react';
import {
  createEmployee,
  deleteEmployee,
  updateEmployee,
  updateVehicle,
  type Employee,
  type Vehicle,
} from '../../lib/dashboardApi';
import { ConfirmDialog, EmptyState, LoadingRows, Modal } from './DashboardPrimitives';

const EMPTY_FORM = {
  fullName: '',
  employeeCode: '',
  phone: '',
  email: '',
  designation: '',
  experienceYears: '',
  licenseNumber: '',
  assignedVehicleId: '',
};

export default function EmployeesPage({
  orgId,
  userRole,
  employees,
  vehicles,
  loading,
  globalSearch,
  onReload,
  onNotify,
}: {
  orgId: string;
  userRole: 'owner' | 'manager';
  employees: Employee[];
  vehicles: Vehicle[];
  loading: boolean;
  globalSearch: string;
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [viewing, setViewing] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState<Employee | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  const query = (search || globalSearch).trim().toLowerCase();
  const filtered = useMemo(
    () =>
      employees.filter((e) => {
        if (!query) return true;
        return (
          e.full_name.toLowerCase().includes(query) ||
          (e.employee_code ?? '').toLowerCase().includes(query) ||
          (e.designation ?? '').toLowerCase().includes(query) ||
          (e.license_number ?? '').toLowerCase().includes(query) ||
          (e.assigned_vehicle_reg ?? '').toLowerCase().includes(query)
        );
      }),
    [employees, query]
  );

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (e: Employee) => {
    setEditing(e);
    setForm({
      fullName: e.full_name,
      employeeCode: e.employee_code ?? '',
      phone: e.phone ?? '',
      email: e.email ?? '',
      designation: e.designation ?? '',
      experienceYears: e.experience_years != null ? String(e.experience_years) : '',
      licenseNumber: e.license_number ?? '',
      assignedVehicleId: e.assigned_vehicle_id ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (form.fullName.trim().length < 2) {
      onNotify('error', 'Employee name must be at least 2 characters.');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        fullName: form.fullName.trim(),
        phone: form.phone.trim() || null,
        email: form.email.trim().toLowerCase() || null,
        employeeCode: form.employeeCode.trim() || null,
        designation: form.designation.trim() || null,
        experienceYears: form.experienceYears.trim() ? Number(form.experienceYears) : null,
        licenseNumber: form.licenseNumber.trim() || null,
      };
      const res = editing
        ? await updateEmployee(orgId, editing.id, payload)
        : await createEmployee(orgId, payload);

      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }

      const empId = editing ? editing.id : (res.data as { id: string }).id;
      const prevVehicleId = editing?.assigned_vehicle_id ?? '';
      const nextVehicleId = form.assignedVehicleId;

      if (empId && prevVehicleId !== nextVehicleId) {
        if (prevVehicleId) {
          await updateVehicle(orgId, prevVehicleId, { assignedEmployeeId: null });
        }
        if (nextVehicleId) {
          const assignRes = await updateVehicle(orgId, nextVehicleId, { assignedEmployeeId: empId });
          if (!assignRes.ok) {
            onNotify('error', `Employee saved, but vehicle assignment failed: ${assignRes.error}`);
            await onReload();
            setModalOpen(false);
            return;
          }
        }
      }

      onNotify('success', editing ? 'Employee updated.' : 'Employee added.');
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
      const res = await deleteEmployee(orgId, deleting.id);
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      onNotify('success', `${deleting.full_name} removed.`);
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
            Employees &amp; Drivers
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Organisation-owned business records (no login accounts or dashboard access).
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
        >
          <Plus className="h-4 w-4" />
          <span>Add Employee</span>
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, ID, licence, or assigned vehicle..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs outline-none focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <LoadingRows rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No employees found"
            description="Add drivers or field employees to assign them to fleet vehicles."
            action={
              <button
                type="button"
                onClick={openAdd}
                className="cursor-pointer rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-cyan-500 dark:text-slate-950"
              >
                Add Employee
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="pb-3 pr-4 font-semibold">Name</th>
                  <th className="pb-3 pr-4 font-semibold">ID</th>
                  <th className="pb-3 pr-4 font-semibold">Designation</th>
                  <th className="pb-3 pr-4 font-semibold">Phone</th>
                  <th className="pb-3 pr-4 font-semibold">Assigned Vehicle</th>
                  <th className="pb-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-4 font-bold text-slate-900 dark:text-white">
                      {emp.full_name}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                      {emp.employee_code || '—'}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                      {emp.designation || '—'}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                      {emp.phone || '—'}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                      {emp.assigned_vehicle_reg || 'Unassigned'}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewing(emp)}
                          title="View profile"
                          aria-label={`View ${emp.full_name}`}
                          className="cursor-pointer rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(emp)}
                          title="Edit"
                          aria-label={`Edit ${emp.full_name}`}
                          className="cursor-pointer rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-sky-600 dark:hover:bg-slate-800 dark:hover:text-cyan-400"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {userRole === 'owner' && (
                          <button
                            type="button"
                            onClick={() => setDeleting(emp)}
                            title="Delete"
                            aria-label={`Delete ${emp.full_name}`}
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
        title={editing ? `Edit ${editing.full_name}` : 'Add Employee / Driver'}
        description="Business record only — employees do not receive login credentials."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Full Name *
              </label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Employee ID
              </label>
              <input
                value={form.employeeCode}
                onChange={(e) => setForm((f) => ({ ...f, employeeCode: e.target.value }))}
                placeholder="Optional"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Phone Number
              </label>
              <input
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="Optional"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Email (Contact Only)
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="Optional"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Designation
              </label>
              <input
                value={form.designation}
                onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))}
                placeholder="e.g. Driver"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Experience (yrs)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="80"
                value={form.experienceYears}
                onChange={(e) => setForm((f) => ({ ...f, experienceYears: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Licence No.
              </label>
              <input
                value={form.licenseNumber}
                onChange={(e) => setForm((f) => ({ ...f, licenseNumber: e.target.value }))}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Assigned Vehicle
            </label>
            <select
              value={form.assignedVehicleId}
              onChange={(e) => setForm((f) => ({ ...f, assignedVehicleId: e.target.value }))}
              className={inputCls}
            >
              <option value="">Unassigned</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registration_number}
                </option>
              ))}
            </select>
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
              {busy ? 'Saving…' : editing ? 'Save Changes' : 'Add Employee'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Profile Modal */}
      <Modal
        open={Boolean(viewing)}
        title={viewing ? viewing.full_name : ''}
        description="Employee business record"
        onClose={() => setViewing(null)}
      >
        {viewing && (
          <dl className="grid gap-3 text-xs sm:grid-cols-2">
            {[
              ['Employee ID', viewing.employee_code || '—'],
              ['Designation', viewing.designation || '—'],
              ['Phone', viewing.phone || '—'],
              ['Email', viewing.email || '—'],
              ['Experience', viewing.experience_years != null ? `${viewing.experience_years} yrs` : '—'],
              ['Licence Number', viewing.license_number || '—'],
              ['Assigned Vehicle', viewing.assigned_vehicle_reg || 'Unassigned'],
              ['Added', new Date(viewing.created_at).toLocaleDateString()],
            ].map(([k, val]) => (
              <div key={k} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{k}</dt>
                <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">{val}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete Employee"
        message={`Remove ${deleting?.full_name}? Any assigned vehicle will become unassigned.`}
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
