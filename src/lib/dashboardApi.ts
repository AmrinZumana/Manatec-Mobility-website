/**
 * Typed client for the authenticated Manatec Mobility FMS Dashboard.
 * All requests use HTTP-only session cookies via `credentials: 'include'`.
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

async function request<T>(
  path: string,
  opts: RequestInit = {}
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number; error: string; retryAfter?: number }> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.headers ?? {}),
      },
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const errObj = (body ?? {}) as { error?: string; retryAfter?: number };
      return {
        ok: false,
        status: res.status,
        error: errObj.error ?? `Request failed (HTTP ${res.status})`,
        retryAfter: errObj.retryAfter,
      };
    }
    return { ok: true, status: res.status, data: body as T };
  } catch (err) {
    return { ok: false, status: 0, error: (err as Error).message || 'Network error' };
  }
}

// ─── Auth / Session / OTP ────────────────────────────────────────────────────

export interface AuthSessionUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  lastLoginAt: string | null;
  createdAt: string | null;
  role: 'owner' | 'manager';
  organisationId: string;
  organisationName: string;
}

export const getCurrentUser = () => request<AuthSessionUser>('/api/auth/me');

export const updateMyProfile = (payload: { fullName?: string; phone?: string | null }) =>
  request<{ updated: boolean }>('/api/auth/me', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

export const logoutSession = () =>
  request<{ loggedOut: boolean }>('/api/auth/logout', { method: 'POST' });

export interface OtpChallengeResponse {
  ok: true;
  otpRequired: true;
  challenge: string;
  emailMasked: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  emailSent: boolean;
  message?: string;
}

export const loginStep1Password = (email: string, password: string) =>
  request<OtpChallengeResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  });

export const loginStep2VerifyOtp = (challenge: string, otp: string, inviteToken?: string | null) =>
  request<{
    ok: true;
    role: 'owner' | 'manager';
    organisationId: string;
    organisationName: string;
    fullName: string;
  }>('/api/auth/login/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ challenge, otp, inviteToken: inviteToken?.trim() || undefined }),
  });

export const loginResendOtp = (challenge: string) =>
  request<{
    ok: true;
    emailSent: boolean;
    expiresInSeconds: number;
    resendCooldownSeconds: number;
    message?: string;
  }>('/api/auth/login/resend-otp', {
    method: 'POST',
    body: JSON.stringify({ challenge }),
  });

// ─── Dashboard Overview ──────────────────────────────────────────────────────

export interface DashboardOverview {
  kpis: {
    totalVehicles: number;
    activeVehicles: number;
    inactiveVehicles: number;
    maintenanceVehicles: number;
    vehiclesWithAlerts: number;
    unacknowledgedAlerts: number;
    totalEmployees: number;
    activeGeofences: number;
  };
  recentAlerts: AlertItem[];
  vehicleDistribution: Array<{ label: string; count: number }>;
  latestReadings: TyreReading[];
}

export const getDashboardOverview = (orgId: string) =>
  request<DashboardOverview>(`/api/org/${orgId}/dashboard`);

// ─── Vehicles ────────────────────────────────────────────────────────────────

export interface Vehicle {
  id: string;
  registration_number: string;
  vehicle_type: string | null;
  make: string | null;
  model: string | null;
  status: 'active' | 'inactive' | 'maintenance';
  assigned_employee_id: string | null;
  assigned_employee_name: string | null;
  last_pressure_psi: string | number | null;
  last_temperature_c: string | number | null;
  last_telemetry_at: string | null;
  created_at: string;
  updated_at: string;
}

export const getVehicles = (orgId: string) => request<Vehicle[]>(`/api/org/${orgId}/vehicles`);

export const createVehicle = (
  orgId: string,
  payload: {
    registrationNumber: string;
    vehicleType?: string | null;
    make?: string | null;
    model?: string | null;
    status?: 'active' | 'inactive' | 'maintenance';
    assignedEmployeeId?: string | null;
  }
) =>
  request<{ id: string }>(`/api/org/${orgId}/vehicles`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const updateVehicle = (
  orgId: string,
  vehicleId: string,
  payload: Partial<{
    registrationNumber: string;
    vehicleType: string | null;
    make: string | null;
    model: string | null;
    status: 'active' | 'inactive' | 'maintenance';
    assignedEmployeeId: string | null;
  }>
) =>
  request<{ updated: boolean }>(`/api/org/${orgId}/vehicles/${vehicleId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

export const deleteVehicle = (orgId: string, vehicleId: string) =>
  request<{ removed: boolean }>(`/api/org/${orgId}/vehicles/${vehicleId}`, {
    method: 'DELETE',
  });

// ─── Employees (business records only — no login) ────────────────────────────

export interface Employee {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  employee_code: string | null;
  designation: string | null;
  experience_years: string | number | null;
  license_number: string | null;
  assigned_vehicle_id: string | null;
  assigned_vehicle_reg: string | null;
  created_at: string;
  updated_at: string;
}

export const getEmployees = (orgId: string) => request<Employee[]>(`/api/org/${orgId}/employees`);

export const createEmployee = (
  orgId: string,
  payload: {
    fullName: string;
    phone?: string | null;
    email?: string | null;
    employeeCode?: string | null;
    designation?: string | null;
    experienceYears?: number | null;
    licenseNumber?: string | null;
  }
) =>
  request<{ id: string }>(`/api/org/${orgId}/employees`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const updateEmployee = (
  orgId: string,
  employeeId: string,
  payload: Partial<{
    fullName: string;
    phone: string | null;
    email: string | null;
    employeeCode: string | null;
    designation: string | null;
    experienceYears: number | null;
    licenseNumber: string | null;
  }>
) =>
  request<{ updated: boolean }>(`/api/org/${orgId}/employees/${employeeId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

export const deleteEmployee = (orgId: string, employeeId: string) =>
  request<{ removed: boolean }>(`/api/org/${orgId}/employees/${employeeId}`, {
    method: 'DELETE',
  });

// ─── Alerts & Alert Settings ─────────────────────────────────────────────────

export interface AlertItem {
  id: string;
  vehicle_id: string;
  registration_number: string;
  severity: 'OK' | 'WARN' | 'BAD';
  category: string;
  message: string;
  acknowledged: boolean;
  acknowledged_by?: string | null;
  acknowledged_at?: string | null;
  created_at: string;
}

export interface TyreReading {
  id: string;
  vehicle_id: string;
  registration_number: string;
  position: string;
  pressure_psi: string | number;
  temperature_c: string | number;
  recorded_at: string;
}

export interface VehicleAlertSettings {
  vehicle_id: string;
  min_pressure_psi: string | number | null;
  max_pressure_psi: string | number | null;
  max_temperature_c: string | number | null;
  min_battery_pct: string | number | null;
  max_speed_kmh: string | number | null;
  enabled: boolean;
  updated_at: string | null;
}

export const getAlerts = (orgId: string, params?: { severity?: string; status?: string }) => {
  const qs = new URLSearchParams();
  if (params?.severity) qs.set('severity', params.severity);
  if (params?.status) qs.set('status', params.status);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return request<AlertItem[]>(`/api/org/${orgId}/alerts${query}`);
};

export const acknowledgeAlert = (orgId: string, alertId: string) =>
  request<{ acknowledged: boolean }>(`/api/org/${orgId}/alerts/${alertId}/acknowledge`, {
    method: 'PATCH',
  });

export const getTyreReadings = (orgId: string, vehicleId?: string) => {
  const qs = vehicleId ? `?vehicleId=${encodeURIComponent(vehicleId)}&limit=100` : '?limit=100';
  return request<TyreReading[]>(`/api/org/${orgId}/tyre-readings${qs}`);
};

export const getVehicleAlertSettings = (orgId: string, vehicleId: string) =>
  request<VehicleAlertSettings>(`/api/org/${orgId}/vehicles/${vehicleId}/alert-settings`);

export const saveVehicleAlertSettings = (
  orgId: string,
  vehicleId: string,
  payload: {
    minPressurePsi: number | null;
    maxPressurePsi: number | null;
    maxTemperatureC: number | null;
    minBatteryPct: number | null;
    maxSpeedKmh: number | null;
    enabled: boolean;
  }
) =>
  request<{ ok: boolean; settings: VehicleAlertSettings }>(
    `/api/org/${orgId}/vehicles/${vehicleId}/alert-settings`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );

// ─── Geofences ───────────────────────────────────────────────────────────────

export interface Geofence {
  id: string;
  name: string;
  boundary_geojson: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export const getGeofences = (orgId: string) => request<Geofence[]>(`/api/org/${orgId}/geofences`);

export const createGeofence = (
  orgId: string,
  payload: { name: string; boundaryGeojson: Record<string, unknown> }
) =>
  request<{ id: string }>(`/api/org/${orgId}/geofences`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const updateGeofence = (
  orgId: string,
  geofenceId: string,
  payload: Partial<{ name: string; boundaryGeojson: Record<string, unknown> }>
) =>
  request<{ updated: boolean }>(`/api/org/${orgId}/geofences/${geofenceId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

export const deleteGeofence = (orgId: string, geofenceId: string) =>
  request<{ removed: boolean }>(`/api/org/${orgId}/geofences/${geofenceId}`, {
    method: 'DELETE',
  });

// ─── Organisation, Members, Invites & Contacts ───────────────────────────────

export interface OrgDetails {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  memberCount: number;
}

export interface OrgMember {
  id: string;
  user_id: string;
  role: 'owner' | 'manager';
  full_name: string;
  phone: string | null;
  email: string;
  last_login_at: string | null;
  created_at: string;
}

export interface OrgInvite {
  id: string;
  email: string | null;
  role: 'manager';
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface ManagerContactItem {
  id: string;
  name: string;
  phone: string;
  email: string;
  send_notification: boolean;
  created_at: string;
}

export const getOrgDetails = (orgId: string) => request<OrgDetails>(`/api/org/${orgId}`);

export const updateOrgName = (orgId: string, name: string) =>
  request<{ updated: boolean; name: string }>(`/api/org/${orgId}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });

export const getOrgMembers = (orgId: string) => request<OrgMember[]>(`/api/org/${orgId}/members`);

export const removeOrgMember = (orgId: string, userId: string) =>
  request<{ removed: boolean }>(`/api/org/${orgId}/members/${userId}`, {
    method: 'DELETE',
  });

export const getOrgInvites = (orgId: string) => request<OrgInvite[]>(`/api/org/${orgId}/invites`);

export const sendOrgManagerInvite = (orgId: string, email: string, managerName: string) =>
  request<{ created: boolean; sent: boolean; inviteId: string; emailError?: string }>(
    '/api/invites/send',
    {
      method: 'POST',
      body: JSON.stringify({ organisationId: orgId, email, managerName }),
    }
  );

export const resendOrgManagerInvite = (orgId: string, email: string, managerName: string) =>
  request<{ created: boolean; sent: boolean; inviteId: string; emailError?: string }>(
    '/api/invites/resend',
    {
      method: 'POST',
      body: JSON.stringify({ organisationId: orgId, email, managerName }),
    }
  );

export const getManagerContacts = (orgId: string) =>
  request<ManagerContactItem[]>(`/api/org/${orgId}/manager-contacts`);

export const saveManagerContact = (
  orgId: string,
  payload: { name: string; phone: string; email: string; sendNotification: boolean }
) =>
  request<{ id: string }>(`/api/org/${orgId}/manager-contacts`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const deleteManagerContact = (orgId: string, contactId: string) =>
  request<{ removed: boolean }>(`/api/org/${orgId}/manager-contacts/${contactId}`, {
    method: 'DELETE',
  });
