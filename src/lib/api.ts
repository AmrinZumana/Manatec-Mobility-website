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

// ─── OTP two-step login ───────────────────────────────────────────────────────

/** Step 1: validate password, receive OTP challenge token (no session yet). */
export interface OtpChallengeResult {
  ok: true;
  otpRequired: true;
  challenge: string;
  emailMasked: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  emailSent: boolean;
  message?: string;
}

export async function loginStep1(
  email: string,
  password: string
): Promise<
  | OtpChallengeResult
  | { ok: false; message: string; status?: number; fieldErrors?: Record<string, string[]> }
> {
  const { ok, data, error, status, details } = await apiFetch<OtpChallengeResult>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  });
  if (!ok || !data) {
    return {
      ok: false,
      message: error ?? 'Sign-in failed.',
      status,
      fieldErrors: details?.fieldErrors,
    };
  }
  return data;
}

/** Step 2: submit OTP code, receive session cookie on success. */
export async function loginStep2(
  challenge: string,
  otp: string,
  inviteToken?: string | null
): Promise<
  | { ok: true; role: UserRole; organisationId: string; organisationName: string; fullName: string }
  | { ok: false; message: string; status?: number; attemptsRemaining?: number }
> {
  const { ok, data, error, status } = await apiFetch<{
    ok: true;
    role: string;
    organisationId: string;
    organisationName: string;
    fullName: string;
  }>('/api/auth/login/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ challenge, otp, inviteToken: inviteToken?.trim() || undefined }),
  });
  if (!ok || !data) {
    return { ok: false, message: error ?? 'Verification failed.', status };
  }
  return {
    ok: true,
    role: data.role as UserRole,
    organisationId: data.organisationId,
    organisationName: data.organisationName,
    fullName: data.fullName,
  };
}

/** Resend email verification link to an unverified account.
 * Always returns 200 to prevent email enumeration — the backend
 * only sends if an unverified account exists for the given address. */
export async function resendVerification(email: string): Promise<{ ok: true; message: string }> {
  const { data, error } = await apiFetch<{ ok: boolean; message?: string }>(
    '/api/auth/resend-verification',
    {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    }
  );
  void error;
  return {
    ok: true,
    message:
      data?.message ??
      'If an unverified account exists for this email, a new verification link has been sent.',
  };
}

/** Resend an OTP using the same challenge token. */
export async function resendOtp(challenge: string): Promise<
  | { ok: true; emailSent: boolean; expiresInSeconds: number; resendCooldownSeconds: number; message?: string }
  | { ok: false; message: string; status?: number; retryAfter?: number }
> {
  const { ok, data, error, status } = await apiFetch<{
    ok: true;
    emailSent: boolean;
    expiresInSeconds: number;
    resendCooldownSeconds: number;
    message?: string;
  }>('/api/auth/login/resend-otp', {
    method: 'POST',
    body: JSON.stringify({ challenge }),
  });
  if (!ok || !data) {
    // Extract retryAfter from error body if present
    const rA = (() => {
      try { return (JSON.parse(error ?? '{}') as { retryAfter?: number }).retryAfter; } catch { return undefined; }
    })();
    return { ok: false, message: error ?? 'Could not resend code.', status, retryAfter: rA };
  }
  return data;
}

/** Verify email address (read-only token check). */
export async function verifyEmailToken(token: string): Promise<
  { valid: true; email: string } | { valid: false; reason: string }
> {
  const { ok, data, error } = await apiFetch<{ valid: boolean; email?: string; reason?: string }>(
    `/api/auth/verify-email?token=${encodeURIComponent(token)}`
  );
  if (!ok || !data?.valid) return { valid: false, reason: data?.reason ?? error ?? 'invalid_or_expired' };
  return { valid: true, email: data.email ?? '' };
}

/** Activate account (state-changing). */
export async function activateEmailToken(token: string): Promise<
  { verified: true } | { ok: false; message: string }
> {
  const { ok, data, error } = await apiFetch<{ verified: boolean }>(
    '/api/auth/verify-email',
    { method: 'POST', body: JSON.stringify({ token }) }
  );
  if (!ok || !data?.verified) return { ok: false, message: error ?? 'Activation failed.' };
  return { verified: true };
}

/** Submit a new password using a reset token. */
export async function submitPasswordReset(token: string, newPassword: string): Promise<
  { reset: true } | { ok: false; message: string }
> {
  const { ok, data, error } = await apiFetch<{ reset: boolean }>(
    '/api/auth/reset-password',
    { method: 'POST', body: JSON.stringify({ token, newPassword }) }
  );
  if (!ok || !data?.reset) return { ok: false, message: error ?? 'Reset failed.' };
  return { reset: true };
}

// ─── Sign in (legacy wrapper — still used by FmsPortal) ──────────────────────
// The portal now uses the OTP two-step flow, but this wrapper is kept as
// a named export so imports don't break.

export async function signInWithSupabase(
  email: string,
  password: string,
  _inviteToken?: string | null
): Promise<
  | { ok: true; user: { id: string; email: string }; membership: MembershipRecord }
  | { ok: false; message: string; status?: number; fieldErrors?: Record<string, string[]>; formErrors?: string[] }
> {
  // The real login now goes through loginStep1 / loginStep2 in FmsPortal.
  // This wrapper returns a typed shape compatible with any remaining callers.
  const step1 = await loginStep1(email, password);
  if (!step1.ok) {
    return {
      ok: false,
      message: step1.message,
      status: step1.status,
      fieldErrors: step1.fieldErrors,
    };
  }
  // If OTP is required (always after migration 003), the portal handles step 2.
  // Return a sentinel so callers know the flow continues at OTP input.
  return {
    ok: false,
    message: '__OTP_REQUIRED__',
    status: 200,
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
