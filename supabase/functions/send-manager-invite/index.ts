// Supabase Edge Function: send-manager-invite
// Deploy with: supabase functions deploy send-manager-invite
// Required Edge Function secrets (NEVER put in frontend .env):
//   SUPABASE_URL
//   SUPABASE_ANON_KEY
//   APP_ORIGIN          (REQUIRED — exact HTTPS app origin, e.g. "https://app.yourdomain.com")
//   RESEND_API_KEY      (required for live email delivery)
//   INVITE_FROM_EMAIL   (e.g. "Manatec Mobility <no-reply@yourdomain.com>")

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const MAX_BODY_BYTES = 4096;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function validateAppOrigin(raw: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const isLocalhost =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalhost)) {
      return null;
    }
    if (parsed.pathname !== '/' && parsed.pathname !== '') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const configuredOrigin = validateAppOrigin((Deno.env.get('APP_ORIGIN') ?? '').trim());
  if (!configuredOrigin) {
    return new Response(
      JSON.stringify({
        ok: false,
        sent: false,
        error: 'Server misconfiguration: APP_ORIGIN must be set to a valid HTTPS origin.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const corsHeaders = {
    'Access-Control-Allow-Origin': configuredOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const contentLength = Number(req.headers.get('content-length') || '0');
  if (contentLength > MAX_BODY_BYTES) {
    return new Response(JSON.stringify({ ok: false, error: 'Request body too large' }), {
      status: 413,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return new Response(JSON.stringify({ ok: false, error: 'Missing Authorization header' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const fromEmail = Deno.env.get('INVITE_FROM_EMAIL') ?? '';

  // Bind client strictly to the caller's JWT so DB RLS & Owner check enforce authorization
  const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: userErr,
  } = await callerClient.auth.getUser();

  if (userErr || !user) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const rawBody = await req.text();
  if (rawBody.length > MAX_BODY_BYTES) {
    return new Response(JSON.stringify({ ok: false, error: 'Request body too large' }), {
      status: 413,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body: {
    organisationId?: string;
    email?: string;
    managerName?: string;
    rotate?: boolean;
    resend?: boolean;
  };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON payload' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const organisationId = (body.organisationId || '').trim();
  const email = (body.email || '').trim().toLowerCase();
  const managerName = (body.managerName || 'Manager').trim().slice(0, 120);
  const rotate = Boolean(body.rotate || body.resend);

  if (!UUID_RE.test(organisationId) || !EMAIL_RE.test(email)) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Valid organisationId (UUID) and email are required' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // Only confirmed Owners can execute create_manager_invite (enforced in PostgreSQL)
  const { data: inviteRows, error: rpcErr } = await callerClient.rpc('create_manager_invite', {
    p_organisation_id: organisationId,
    p_email: email,
    p_rotate: rotate,
  });

  if (rpcErr || !inviteRows || !inviteRows[0]) {
    return new Response(
      JSON.stringify({
        ok: false,
        sent: false,
        error: rpcErr?.message || 'Unable to create manager invitation',
      }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const invite = inviteRows[0] as {
    invite_id: string;
    token: string | null;
    expires_at: string;
    already_exists: boolean;
  };

  // Existing active invitation reused; plaintext token is not stored in DB so cannot be re-emailed without rotate=true
  if (invite.already_exists || !invite.token) {
    return new Response(
      JSON.stringify({
        ok: true,
        sent: false,
        alreadyExists: true,
        inviteId: invite.invite_id,
        expiresAt: invite.expires_at,
        reason: 'An active invitation already exists for this email. Pass rotate: true to revoke it and send a new link.',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const inviteUrl = `${configuredOrigin}/login?invite=${encodeURIComponent(invite.token)}`;

  if (!resendApiKey || !fromEmail) {
    return new Response(
      JSON.stringify({
        ok: true,
        sent: false,
        alreadyExists: false,
        inviteId: invite.invite_id,
        expiresAt: invite.expires_at,
        reason: 'Email provider secrets (RESEND_API_KEY / INVITE_FROM_EMAIL) are not configured on this Edge Function.',
      }),
      { status: 202, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const safeName = escapeHtml(managerName);
  const safeEmail = escapeHtml(email);
  const safeUrl = escapeHtml(inviteUrl);

  const emailRes = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [email],
      subject: 'You are invited to Manatec Mobility FMS as Manager',
      html: `
        <p>Hello ${safeName},</p>
        <p>You have been invited to join Manatec Mobility FMS as a <strong>Manager</strong>.</p>
        <p>Click the link below to create your account using this email address (${safeEmail}) and accept your invitation. This link expires in 7 days and can only be used once:</p>
        <p><a href="${safeUrl}">Accept Manager Invitation</a></p>
      `,
    }),
  });

  if (!emailRes.ok) {
    // Log status code only; never log raw invitation tokens or provider secrets
    console.error('send-manager-invite: email provider rejected request', { status: emailRes.status });
    return new Response(
      JSON.stringify({
        ok: false,
        sent: false,
        canRetry: true,
        inviteId: invite.invite_id,
        error: `Invite created, but email delivery failed (provider status ${emailRes.status}). Retry with resend: true to revoke this token and email a new link.`,
      }),
      { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  return new Response(
    JSON.stringify({
      ok: true,
      sent: true,
      alreadyExists: false,
      inviteId: invite.invite_id,
      expiresAt: invite.expires_at,
    }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
});
