import { createClient } from '@supabase/supabase-js';
import type { UserRole } from '../data/content';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL ?? '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export interface MembershipRecord {
  id: string;
  user_id: string;
  organisation_id: string;
  role: UserRole;
  full_name: string;
  phone: string | null;
  created_at: string;
}

export async function getCurrentMembership(): Promise<MembershipRecord | null> {
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from('memberships')
    .select('id, user_id, organisation_id, role, full_name, phone, created_at')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return data as MembershipRecord;
}

export async function submitContactInquiry(payload: {
  name: string;
  email: string;
  subject?: string;
  message: string;
}) {
  if (!supabase) return { ok: false as const, reason: 'not_configured' as const };
  const { error } = await supabase.from('contact_inquiries').insert({
    name: payload.name.trim(),
    email: payload.email.trim(),
    subject: payload.subject?.trim() || null,
    message: payload.message.trim(),
  });
  if (error) return { ok: false as const, reason: 'error' as const, message: error.message };
  return { ok: true as const };
}

export async function submitDemoRequest(payload: {
  name: string;
  company?: string;
  email: string;
  phone: string;
  fleetSize: string;
  preferredDate?: string;
  message?: string;
}) {
  if (!supabase) return { ok: false as const, reason: 'not_configured' as const };
  const { error } = await supabase.from('demo_requests').insert({
    name: payload.name.trim(),
    company: payload.company?.trim() || null,
    email: payload.email.trim(),
    phone: payload.phone.trim(),
    fleet_size: payload.fleetSize,
    preferred_date: payload.preferredDate || null,
    message: payload.message?.trim() || null,
  });
  if (error) return { ok: false as const, reason: 'error' as const, message: error.message };
  return { ok: true as const };
}

export interface PendingManagerContact {
  name: string;
  phone: string;
  email: string;
  notify: boolean;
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

// Module-level in-flight promise coalescing so manual login and auth-state listeners
// share the exact same single request for a given user/token.
const inFlightInviteAcceptances = new Map<string, Promise<OnboardingResult>>();
const inFlightOwnerOnboardings = new Map<string, Promise<OnboardingResult>>();

export async function completePendingInviteAcceptance(fallbackToken?: string | null): Promise<OnboardingResult> {
  if (!supabase) {
    return { ok: false, message: 'Supabase is not configured.' };
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: 'Authentication required.' };
  }
  if (!user.email_confirmed_at) {
    return {
      ok: false,
      message: 'Please confirm your email address before accepting the invitation.',
    };
  }

  const meta = (user.user_metadata || {}) as {
    pending_invite_token?: string | null;
    full_name?: string;
    phone?: string;
  };

  const token = (fallbackToken || meta.pending_invite_token || '').trim();
  if (!token) {
    return { ok: false, message: 'No pending invitation token found.' };
  }

  const key = `${user.id}:${token}`;
  const existing = inFlightInviteAcceptances.get(key);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<OnboardingResult> => {
    const { data: orgId, error: rpcErr } = await supabase.rpc('accept_role_invite', {
      p_token: token,
      p_full_name: (meta.full_name || user.email || 'Manager').trim(),
      p_phone: (meta.phone || '').trim() || null,
    });

    if (rpcErr || !orgId) {
      return {
        ok: false,
        message: rpcErr?.message || 'Unable to accept invitation.',
      };
    }

    const { error: metaErr } = await supabase.auth.updateUser({
      data: { pending_invite_token: null },
    });

    const membership = await getCurrentMembership();
    if (metaErr) {
      return {
        ok: true,
        organisationId: orgId as string,
        role: membership?.role,
        message: `Invitation accepted (role: ${(membership?.role || 'manager').toUpperCase()}), though clearing pending token metadata failed and will retry safely on next load.`,
      };
    }

    return {
      ok: true,
      organisationId: orgId as string,
      role: membership?.role,
      message: `Invitation accepted! Database-verified role: ${(membership?.role || 'manager').toUpperCase()}.`,
    };
  })();

  inFlightInviteAcceptances.set(key, run);
  try {
    return await run;
  } finally {
    inFlightInviteAcceptances.delete(key);
  }
}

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
  if (!supabase) {
    return {
      ok: false,
      sent: false,
      canRetry: false,
      message: 'Supabase is not configured.',
    };
  }
  const normalizedEmail = params.email.trim().toLowerCase();
  const { data, error } = await supabase.functions.invoke('send-manager-invite', {
    body: {
      organisationId: params.organisationId,
      email: normalizedEmail,
      managerName: params.managerName?.trim() || 'Manager',
      resend: true,
      rotate: true,
    },
  });

  if (error) {
    return {
      ok: false,
      sent: false,
      canRetry: true,
      message: error.message || 'Unable to resend invitation. Please try again.',
    };
  }

  if (data?.sent) {
    return {
      ok: true,
      sent: true,
      inviteId: data.inviteId,
      expiresAt: data.expiresAt,
      canRetry: true,
      message: `A fresh invitation link has been emailed to ${normalizedEmail}. Any previous link was revoked.`,
    };
  }

  return {
    ok: false,
    sent: false,
    inviteId: data?.inviteId,
    expiresAt: data?.expiresAt,
    canRetry: true,
    message:
      data?.error ||
      data?.reason ||
      'Invitation rotated in database, but email delivery failed. Please retry.',
  };
}

export async function completePendingOwnerOnboarding(): Promise<OnboardingResult> {
  if (!supabase) {
    return { ok: false, message: 'Supabase is not configured.' };
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: 'Authentication required.' };
  }
  if (!user.email_confirmed_at) {
    return {
      ok: false,
      message: 'Please confirm your email address before completing Owner onboarding.',
    };
  }

  const key = user.id;
  const existingRun = inFlightOwnerOnboardings.get(key);
  if (existingRun) {
    return existingRun;
  }

  const run = (async (): Promise<OnboardingResult> => {
  const meta = (user.user_metadata || {}) as {
    pending_owner_onboarding?: boolean;
    pending_org_name?: string | null;
    pending_manager_contacts?: PendingManagerContact[];
    full_name?: string;
    phone?: string;
  };

  let membership = await getCurrentMembership();
  if (membership && membership.role !== 'owner') {
    return {
      ok: false,
      role: membership.role,
      message: 'Access denied. Only authorised Owner accounts may complete organisation onboarding.',
    };
  }

  if (!membership && !meta.pending_owner_onboarding) {
    return {
      ok: false,
      message: 'No organisation membership found for this account.',
    };
  }

  const fullName = (meta.full_name || user.email || 'Owner').trim();
  const phone = (meta.phone || '').trim();
  const orgName = (meta.pending_org_name || `${fullName} Fleet`).trim();

  let orgId = membership?.organisation_id;
  if (!orgId) {
    const { data: createdOrgId, error: rpcErr } = await supabase.rpc('onboard_owner_org', {
      p_org_name: orgName,
      p_full_name: fullName,
      p_phone: phone || null,
    });
    if (rpcErr || !createdOrgId) {
      return {
        ok: false,
        message: rpcErr?.message || 'Unable to create organisation. Your pending details were preserved so you can retry.',
      };
    }
    orgId = createdOrgId as string;
    membership = await getCurrentMembership();
  }

  const contacts = Array.isArray(meta.pending_manager_contacts)
    ? meta.pending_manager_contacts.filter((c) => c?.name?.trim() && c?.email?.trim() && c?.phone?.trim())
    : [];

  let invitesSent = 0;
  let invitesPendingEmail = 0;
  let invitesFailed = 0;
  let invitesNotificationsDisabled = 0;
  const remainingPendingContacts: PendingManagerContact[] = [];

  if (contacts.length > 0) {
    // Load existing contacts to prevent duplicates on retry
    const { data: existingContacts } = await supabase
      .from('manager_contacts')
      .select('email')
      .eq('organisation_id', orgId);

    const existingEmails = new Set(
      (existingContacts || []).map((r) => String(r.email || '').trim().toLowerCase())
    );

    const newContacts = contacts.filter(
      (c) => !existingEmails.has(c.email.trim().toLowerCase())
    );

    if (newContacts.length > 0) {
      const { error: contactErr } = await supabase.from('manager_contacts').insert(
        newContacts.map((c) => ({
          organisation_id: orgId,
          owner_user_id: user.id,
          name: c.name.trim(),
          phone: c.phone.trim(),
          email: c.email.trim().toLowerCase(),
          send_notification: c.notify,
        }))
      );
      if (contactErr) {
        return {
          ok: false,
          organisationId: orgId,
          role: 'owner',
          message: `Organisation created, but saving manager contacts failed: ${contactErr.message}. Retry sign-in to complete.`,
        };
      }
    }

    // Issue hashed-token Manager invitations via Edge Function (preferred, sends email).
    // Respect each contact's `notify` flag; rotate unrecoverable active invites on retry.
    for (const contact of contacts) {
      if (!contact.notify) {
        // Contact saved in manager_contacts, email notification explicitly disabled
        invitesNotificationsDisabled += 1;
        continue;
      }

      const normalizedEmail = contact.email.trim().toLowerCase();
      const { data: fnData, error: fnErr } = await supabase.functions.invoke('send-manager-invite', {
        body: {
          organisationId: orgId,
          email: normalizedEmail,
          managerName: contact.name.trim(),
          rotate: false,
        },
      });

      if (!fnErr && fnData?.sent) {
        invitesSent += 1;
      } else if (!fnErr && fnData?.alreadyExists) {
        // Original plaintext token cannot be recovered from SHA-256 hash; rotate & resend
        const { data: resendData, error: resendErr } = await supabase.functions.invoke(
          'send-manager-invite',
          {
            body: {
              organisationId: orgId,
              email: normalizedEmail,
              managerName: contact.name.trim(),
              resend: true,
              rotate: true,
            },
          }
        );
        if (!resendErr && resendData?.sent) {
          invitesSent += 1;
        } else {
          invitesPendingEmail += 1;
          remainingPendingContacts.push(contact);
        }
      } else if (!fnErr && fnData?.inviteId) {
        // Invite exists in DB, but email was not configured or delivery failed; retain for retry
        invitesPendingEmail += 1;
        remainingPendingContacts.push(contact);
      } else {
        const { error: invErr } = await supabase.rpc('create_manager_invite', {
          p_organisation_id: orgId,
          p_email: normalizedEmail,
          p_rotate: false,
        });
        if (!invErr) {
          invitesPendingEmail += 1;
          remainingPendingContacts.push(contact);
        } else {
          invitesFailed += 1;
          remainingPendingContacts.push(contact);
        }
      }
    }
  }

  // Only clear pending_manager_contacts once EVERY notify-enabled invitation has been emailed.
  const hasUnfinishedInvites = remainingPendingContacts.length > 0;
  const { error: metaErr } = await supabase.auth.updateUser({
    data: {
      pending_owner_onboarding: hasUnfinishedInvites,
      pending_org_name: hasUnfinishedInvites ? orgName : null,
      pending_manager_contacts: remainingPendingContacts,
    },
  });

  const parts: string[] = [];
  if (invitesSent > 0) parts.push(`${invitesSent} invitation(s) successfully emailed`);
  if (invitesNotificationsDisabled > 0) {
    parts.push(`${invitesNotificationsDisabled} contact(s) saved with notifications disabled (no email sent)`);
  }
  if (invitesPendingEmail > 0) {
    parts.push(`${invitesPendingEmail} invitation(s) created in DB but email not sent/configured (preserved for retry)`);
  }
  if (invitesFailed > 0) {
    parts.push(`${invitesFailed} invitation(s) failed to create (preserved for retry)`);
  }
  if (metaErr) {
    parts.push(`warning: could not update onboarding metadata (${metaErr.message})`);
  }
  const inviteNote = parts.length > 0 ? ` ${parts.join('; ')}.` : '';

  if (invitesFailed > 0 || metaErr) {
    return {
      ok: false,
      organisationId: orgId,
      role: 'owner',
      invitesSent,
      invitesPendingEmail,
      invitesFailed,
      invitesNotificationsDisabled,
      message: `Organisation is active, but onboarding/invitation processing is incomplete.${inviteNote}`,
    };
  }

  return {
    ok: true,
    organisationId: orgId,
    role: 'owner',
    invitesSent,
    invitesPendingEmail,
    invitesFailed,
    invitesNotificationsDisabled,
    message: `Owner organisation onboarding completed.${inviteNote}`,
  };
  })();

  inFlightOwnerOnboardings.set(key, run);
  try {
    return await run;
  } finally {
    inFlightOwnerOnboardings.delete(key);
  }
}

export async function signInWithSupabase(
  email: string,
  password: string,
  inviteToken?: string | null
) {
  if (!supabase) {
    return {
      ok: false as const,
      message: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.',
    };
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error || !data.user) {
    return { ok: false as const, message: error?.message || 'Unable to sign in.' };
  }

  let membership = await getCurrentMembership();
  const meta = (data.user.user_metadata || {}) as {
    pending_owner_onboarding?: boolean;
    pending_invite_token?: string | null;
  };

  // Complete deferred Manager invite redemption after email confirmation
  if (!membership && (inviteToken || meta.pending_invite_token) && data.user.email_confirmed_at) {
    const redeemed = await completePendingInviteAcceptance(inviteToken);
    if (!redeemed.ok) {
      await supabase.auth.signOut();
      return { ok: false as const, message: redeemed.message };
    }
    membership = await getCurrentMembership();
  }

  // Complete deferred Owner onboarding after email confirmation
  if (!membership && meta.pending_owner_onboarding && data.user.email_confirmed_at) {
    const onboard = await completePendingOwnerOnboarding();
    if (!onboard.ok) {
      return { ok: false as const, message: onboard.message };
    }
    membership = await getCurrentMembership();
  }

  // Allow activated Owners and Managers; reject Employees and un-onboarded accounts
  if (!membership || (membership.role !== 'owner' && membership.role !== 'manager')) {
    await supabase.auth.signOut();
    return {
      ok: false as const,
      message: 'Access denied. Only authorised Owner or activated Manager accounts may sign in to this portal.',
    };
  }
  return { ok: true as const, user: data.user, membership };
}

export async function requestPasswordReset(email: string) {
  if (!supabase) {
    return {
      ok: false as const,
      message: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.',
    };
  }
  const trimmed = email.trim();
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(
    trimmed,
    redirectTo ? { redirectTo } : undefined
  );
  if (error) {
    return { ok: false as const, message: error.message };
  }
  return {
    ok: true as const,
    message: `Password recovery link sent to ${trimmed}. Please check your inbox and spam folder.`,
  };
}

export async function signUpOwnerWithSupabase(params: {
  username?: string;
  email: string;
  password: string;
  fullName: string;
  phone: string;
  orgName: string;
  managerContacts?: Array<{ name: string; phone: string; email: string; notify: boolean }>;
}) {
  if (!supabase) {
    return {
      ok: false as const,
      message: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.',
    };
  }

  const orgName = params.orgName.trim() || `${params.fullName.trim()} Fleet`;
  const emailRedirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;

  const { data, error } = await supabase.auth.signUp({
    email: params.email.trim(),
    password: params.password,
    options: {
      emailRedirectTo,
      data: {
        username: params.username?.trim() || undefined,
        full_name: params.fullName.trim(),
        phone: params.phone.trim(),
        pending_owner_onboarding: true,
        pending_org_name: orgName,
        pending_manager_contacts: (params.managerContacts || []).map((c) => ({
          name: c.name.trim(),
          phone: c.phone.trim(),
          email: c.email.trim().toLowerCase(),
          notify: c.notify,
        })),
      },
    },
  });
  if (error || !data.user) {
    return { ok: false as const, message: error?.message || 'Sign-up failed.' };
  }

  // If session is active immediately (email confirmation disabled), complete onboarding right away
  if (data.session) {
    const onboard = await completePendingOwnerOnboarding();
    if (!onboard.ok) {
      return { ok: false as const, message: onboard.message };
    }
    return { ok: true as const, message: onboard.message };
  }

  return {
    ok: true as const,
    message:
      'Account created. Please check your email and click the confirmation link to activate your Owner account, organisation, and manager invitations.',
  };
}

export async function signUpInvitedWithSupabase(params: {
  email: string;
  password: string;
  fullName: string;
  phone: string;
  inviteToken: string;
}) {
  if (!supabase) {
    return {
      ok: false as const,
      message: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.',
    };
  }
  const emailRedirectTo =
    typeof window !== 'undefined'
      ? `${window.location.origin}/login?invite=${encodeURIComponent(params.inviteToken.trim())}`
      : undefined;

  const { data, error } = await supabase.auth.signUp({
    email: params.email.trim(),
    password: params.password,
    options: {
      emailRedirectTo,
      data: {
        full_name: params.fullName.trim(),
        phone: params.phone.trim(),
        pending_invite_token: params.inviteToken.trim(),
      },
    },
  });
  if (error || !data.user) {
    return { ok: false as const, message: error?.message || 'Sign-up failed.' };
  }

  if (data.session) {
    const redeemed = await completePendingInviteAcceptance(params.inviteToken.trim());
    if (!redeemed.ok) {
      await supabase.auth.signOut();
      return { ok: false as const, message: redeemed.message };
    }
    return { ok: true as const, message: redeemed.message };
  }

  return {
    ok: true as const,
    message: 'Account created. Please confirm your email to activate your Manager invitation.',
  };
}
