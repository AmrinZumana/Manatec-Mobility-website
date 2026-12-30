/**
 * Manatec Mobility FMS — API client (replaces supabase.ts)
 *
 * All communication goes through the Express backend at VITE_API_BASE_URL.
 * Session authentication is handled by an HTTP-only cookie set by the server.
 * No tokens are stored in localStorage or exposed to JavaScript.
 */
import type { UserRole } from '../data/content';

// ─── Configuration ───────────────────────────────────────────────────────────

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export const isApiConfigured = Boolean(API_BASE || true); // always true — uses same-origin /api

export interface ApiFieldErrors {
  formErrors?: string[];
  fieldErrors?: Record<string, string[]>;
}

/** Typed fetch wrapper. Never throws on HTTP errors — returns { ok, ... }. */
async function apiFetch<T>(
  path: string,
  opts: RequestInit = {}
): Promise<
  | { ok: true; status: number; data: T; error?: undefined; details?: undefined }
  | { ok: false; status: number; data: null; error?: string; details?: ApiFieldErrors }
> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      credentials: 'include', // send/receive HTTP-only session cookie
      headers: {
        'Content-Type': 'application/json',
        ...(opts.headers ?? {}),
      },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const body = (data ?? {}) as { error?: string; details?: ApiFieldErrors };
      return {
        ok: false,
        status: res.status,
        data: null,
        error: body.error ?? `HTTP ${res.status}`,
        details: body.details,
      };
    }
    return { ok: true, status: res.status, data: data as T, error: undefined, details: undefined };
  } catch (err) {
    return { ok: false, status: 0, data: null, error: (err as Error).message, details: undefined };
  }
}

// ─── Shared interfaces ───────────────────────────────────────────────────────

export interface MembershipRecord {
  id: string;
  user_id: string;
  organisation_id: string;
  role: UserRole;
  full_name: string;
  phone: string | null;
  created_at: string;
}

export interface OnboardingResult {
  ok: boolean;
  organisationId?: string;
  role?: UserRole;
  invitesSent?: number;
  invitesPendingEmail?: number;
  invitesFailed?: number;
  invitesNotificationsDisabled?: number;
  message: string;
}

export interface PendingManagerContact {
  name: string;
  phone: string;
  email: string;
  notify: boolean;
}

// ─── Auth state ──────────────────────────────────────────────────────────────

interface MeResponse {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  organisationId: string;
  organisationName: string;
}

export async function getCurrentMembership(): Promise<MembershipRecord | null> {
  const { ok, data } = await apiFetch<MeResponse>('/api/auth/me');
  if (!ok || !data) return null;
  return {
    id: data.id,
    user_id: data.id,
    organisation_id: data.organisationId,
    role: data.role,
    full_name: data.fullName,
    phone: null,
    created_at: new Date().toISOString(),
  };
}

// ─── Public website forms ────────────────────────────────────────────────────

export async function submitContactInquiry(payload: {
  name: string;
  email: string;
  subject?: string;
  message: string;
}): Promise<{ ok: true } | { ok: false; reason: 'not_configured' | 'error'; message?: string }> {
  const { ok, error } = await apiFetch('/api/contact', {
    method: 'POST',
    body: JSON.stringify({
      name: payload.name.trim(),
      email: payload.email.trim(),
      subject: payload.subject?.trim() || undefined,
      message: payload.message.trim(),
    }),
  });
  if (!ok) return { ok: false, reason: 'error', message: error };
  return { ok: true };
}

export async function submitDemoRequest(payload: {
  name: string;
  company?: string;
  email: string;
  phone: string;
  fleetSize: string;
  preferredDate?: string;
  message?: string;
}): Promise<{ ok: true } | { ok: false; reason: 'not_configured' | 'error'; message?: string }> {
  const { ok, error } = await apiFetch('/api/demo-request', {
    method: 'POST',
    body: JSON.stringify({
      name: payload.name.trim(),
      company: payload.company?.trim() || undefined,
      email: payload.email.trim(),
      phone: payload.phone.trim(),
      fleetSize: payload.fleetSize,
      preferredDate: payload.preferredDate || undefined,
      message: payload.message?.trim() || undefined,
    }),
  });
  if (!ok) return { ok: false, reason: 'error', message: error };
  return { ok: true };
}

// ─── Sign in ─────────────────────────────────────────────────────────────────

export async function signInWithSupabase(
  email: string,
  password: string,
  inviteToken?: string | null
): Promise<
  | { ok: true; user: { id: string; email: string }; membership: MembershipRecord }
  | { ok: false; message: string; status?: number; fieldErrors?: Record<string, string[]>; formErrors?: string[] }
> {
  const { ok, data, error, status, details } = await apiFetch<{
    ok?: boolean;
    role?: string;
    organisationId?: string;
    fullName?: string;
    requiresOrgSelection?: boolean;
    memberships?: Array<{ organisationId: string; organisationName: string; role: string }>;
  }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: email.trim(),
      password,
      inviteToken: inviteToken?.trim() || undefined,
    }),
  });

  if (!ok || !data) {
    return {
      ok: false,
      message: error ?? 'Sign-in failed.',
      status,
      fieldErrors: details?.fieldErrors,
      formErrors: details?.formErrors,
    };
  }
  if (data.requiresOrgSelection) {
    // Store memberships for the UI to present an org-selector — for now surface as a message
    return {
      ok: false,
      message: 'You belong to multiple organisations. Please select one to continue. (Multi-org selector coming soon.)',
    };
  }

  const membership: MembershipRecord = {
    id: '',
    user_id: '',
    organisation_id: data.organisationId ?? '',
    role: (data.role as UserRole) ?? 'manager',
    full_name: data.fullName ?? '',
    phone: null,
    created_at: new Date().toISOString(),
  };

  return {
    ok: true,
    user: { id: '', email: email.trim() },
    membership,
  };
}

// ─── Sign up Owner ───────────────────────────────────────────────────────────

export async function signUpOwnerWithSupabase(params: {
  username?: string;
  email: string;
  password: string;
  fullName: string;
  phone: string;
  orgName: string;
  managerContacts?: Array<{ name: string; phone: string; email: string; notify: boolean }>;
}): Promise<
  | { ok: true; message: string }
  | { ok: false; message: string; status?: number; fieldErrors?: Record<string, string[]>; formErrors?: string[] }
> {
  const { ok, data, error, status, details } = await apiFetch<{ message?: string }>('/api/auth/signup-owner', {
    method: 'POST',
    body: JSON.stringify({
      email: params.email.trim(),
      password: params.password,
      fullName: params.fullName.trim(),
      phone: params.phone.trim(),
      orgName: params.orgName.trim(),
      managerContacts: (params.managerContacts ?? []).map(c => ({
        name: c.name.trim(),
        phone: c.phone.trim(),
        email: c.email.trim().toLowerCase(),
        notify: c.notify,
      })),
    }),
  });
  if (!ok) {
    return {
      ok: false,
      message: error ?? 'Sign-up failed.',
      status,
      fieldErrors: details?.fieldErrors,
      formErrors: details?.formErrors,
    };
  }
  return {
    ok: true,
    message: data?.message ?? 'Account created. Check your email to verify and activate your account.',
  };
}

// ─── Sign up with invitation ─────────────────────────────────────────────────

export async function signUpInvitedWithSupabase(params: {
  email: string;
  password: string;
  fullName: string;
  phone: string;
  inviteToken: string;
}): Promise<
  | { ok: true; message: string }
  | { ok: false; message: string; status?: number; fieldErrors?: Record<string, string[]>; formErrors?: string[] }
> {
  const { ok, data, error, status, details } = await apiFetch<{ ok?: boolean; role?: string; organisationId?: string }>('/api/invites/accept', {
    method: 'POST',
    body: JSON.stringify({
      token: params.inviteToken.trim(),
      email: params.email.trim(),
      password: params.password,
      fullName: params.fullName.trim(),
      phone: params.phone.trim(),
    }),
  });
  if (!ok) {
    return {
      ok: false,
      message: error ?? 'Failed to accept invitation.',
      status,
      fieldErrors: details?.fieldErrors,
      formErrors: details?.formErrors,
    };
  }
  return {
    ok: true,
    message: `Invitation accepted! You are now a Manager. Please sign in.`,
  };
  void data;
}

// ─── Complete pending owner onboarding (no-op in new system) ─────────────────
// In the new system onboarding is synchronous during signup.
// This stub is kept for compatibility with FmsPortal.tsx.

export async function completePendingOwnerOnboarding(): Promise<OnboardingResult> {
  const membership = await getCurrentMembership();
  if (membership) {
    return {
      ok: true,
      organisationId: membership.organisation_id,
      role: membership.role,
      message: 'Organisation onboarding completed.',
    };
  }
  return { ok: false, message: 'No active organisation found. Please complete signup.' };
}

// ─── Complete pending invite acceptance (no-op in new system) ────────────────
// In the new system acceptance is synchronous during invite/accept.

export async function completePendingInviteAcceptance(
  _fallbackToken?: string | null
): Promise<OnboardingResult> {
  const membership = await getCurrentMembership();
  if (membership) {
    return {
      ok: true,
      organisationId: membership.organisation_id,
      role: membership.role,
      message: `Invitation accepted. Role: ${(membership.role).toUpperCase()}.`,
    };
  }
  return { ok: false, message: 'No pending invitation found.' };
}

// ─── Password reset ───────────────────────────────────────────────────────────

export async function requestPasswordReset(
  email: string
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const { ok, data, error } = await apiFetch<{ message?: string }>('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim() }),
  });
  if (!ok) return { ok: false, message: error ?? 'Failed to send reset email.' };
  return {
    ok: true,
    message: data?.message ?? `Password recovery link sent to ${email.trim()}. Check your inbox.`,
  };
}

// ─── Resend manager invite ────────────────────────────────────────────────────

export async function resendManagerInvite(params: {
  organisationId: string;
  email: string;
  managerName?: string;
}): Promise<{
  ok: boolean;
  sent: boolean;
  inviteId?: string;
  expiresAt?: string;
  canRetry?: boolean;
  message: string;
}> {
  const { ok, data, error } = await apiFetch<{
    created?: boolean;
    sent?: boolean;
    inviteId?: string;
    expiresAt?: string;
    emailError?: string;
  }>('/api/invites/resend', {
    method: 'POST',
    body: JSON.stringify({
      organisationId: params.organisationId,
      email: params.email.trim().toLowerCase(),
      managerName: params.managerName?.trim() || 'Manager',
    }),
  });

  if (!ok) {
    return { ok: false, sent: false, canRetry: true, message: error ?? 'Failed to resend invitation.' };
  }

  if (data?.sent) {
    return {
      ok: true,
      sent: true,
      inviteId: data.inviteId,
      expiresAt: data.expiresAt,
      canRetry: true,
      message: `A fresh invitation has been emailed to ${params.email.trim().toLowerCase()}.`,
    };
  }

  return {
    ok: false,
    sent: false,
    inviteId: data?.inviteId,
    canRetry: true,
    message: data?.emailError ?? 'Invitation rotated in database, but email delivery failed. Please retry.',
  };
}

// ─── Logout ──────────────────────────────────────────────────────────────────

export async function signOut(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' });
}

// ─── Re-export isSupabaseConfigured alias for FmsPortal.tsx compatibility ────
export const isSupabaseConfigured = isApiConfigured;

// ─── Org selection (multi-org support) ───────────────────────────────────────

export async function selectOrganisation(organisationId: string): Promise<
  { ok: true; role: UserRole; organisationId: string; fullName: string }
  | { ok: false; message: string }
> {
  const { ok, data, error } = await apiFetch<{
    role?: string;
    organisationId?: string;
    fullName?: string;
  }>('/api/auth/select-org', {
    method: 'POST',
    body: JSON.stringify({ organisationId }),
  });
  if (!ok || !data) return { ok: false, message: error ?? 'Failed to select organisation.' };
  return {
    ok: true,
    role: data.role as UserRole,
    organisationId: data.organisationId ?? organisationId,
    fullName: data.fullName ?? '',
  };
}

import type { SupabaseClient } from '@supabase/supabase-js';

// Keep null supabase export for any code that checks `if (!supabase)` — always null now.
// Cast through unknown to prevent TypeScript control-flow narrowing to `never`.
export const supabase: SupabaseClient | null = null as unknown as SupabaseClient | null;
