import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

const DEFAULT_SENDER_EMAIL = 'manatectesting@gmail.com';
const DEFAULT_SENDER_NAME = 'Manatec Mobility';

let _transporter: Transporter | null = null;

function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.EMAIL_HOST?.trim() &&
    process.env.EMAIL_USER?.trim() &&
    process.env.EMAIL_PASS?.trim()
  );
}

export function isEmailConfigured(): boolean {
  return isResendConfigured() || isSmtpConfigured();
}

export function getEmailProviderName(): 'resend' | 'smtp' | 'stub' {
  if (isResendConfigured()) return 'resend';
  if (isSmtpConfigured()) return 'smtp';
  return 'stub';
}

function getFromAddress(): string {
  const configured = process.env.EMAIL_FROM?.trim();
  if (configured) return configured;
  if (isSmtpConfigured() && process.env.EMAIL_USER?.trim()) {
    return `${DEFAULT_SENDER_NAME} <${process.env.EMAIL_USER.trim()}>`;
  }
  return `${DEFAULT_SENDER_NAME} <${DEFAULT_SENDER_EMAIL}>`;
}

function getTransporter(): Transporter {
  if (!_transporter) {
    if (!isSmtpConfigured()) {
      _transporter = nodemailer.createTransport({ jsonTransport: true });
    } else {
      const port = Number(process.env.EMAIL_PORT || 587);
      const secure = process.env.EMAIL_SECURE === 'true' || port === 465;
      _transporter = nodemailer.createTransport({
        host: process.env.EMAIL_HOST!.trim(),
        port,
        secure,
        requireTLS: !secure && port === 587,
        auth: {
          user: process.env.EMAIL_USER!.trim(),
          pass: process.env.EMAIL_PASS!.trim(),
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
    }
  }
  return _transporter;
}

/** Verify email provider readiness without exposing credentials. */
export async function verifyEmailTransport(): Promise<{ ok: boolean; mode: 'resend' | 'smtp' | 'stub'; error?: string }> {
  const mode = getEmailProviderName();
  if (mode === 'stub') {
    return { ok: process.env.NODE_ENV !== 'production', mode };
  }
  if (mode === 'resend') {
    return { ok: true, mode };
  }
  try {
    await getTransporter().verify();
    return { ok: true, mode: 'smtp' };
  } catch (err) {
    const e = err as { code?: string; responseCode?: number };
    return {
      ok: false,
      mode: 'smtp',
      error: `SMTP verify failed${e.code ? ` (${e.code})` : ''}${e.responseCode ? ` [${e.responseCode}]` : ''}`,
    };
  }
}

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendEmail(opts: EmailOptions): Promise<void> {
  const from = getFromAddress();
  const isProd = process.env.NODE_ENV === 'production';

  // 1. Prefer transactional API (Resend) when configured
  if (isResendConfigured()) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      }),
    });
    if (!res.ok) {
      const safeMsg = `Resend delivery failed (HTTP ${res.status})`;
      console.error('[email]', safeMsg);
      throw new Error(safeMsg);
    }
    return;
  }

  // 2. Fallback to Nodemailer SMTP when configured
  if (isSmtpConfigured()) {
    try {
      await getTransporter().sendMail({
        from,
        to: opts.to,
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      });
      return;
    } catch (err) {
      const e = err as { code?: string; responseCode?: number; command?: string };
      const safeMsg = `SMTP delivery failed${e.code ? ` (${e.code})` : ''}${e.responseCode ? ` [${e.responseCode}]` : ''}${e.command ? ` during ${e.command}` : ''}`;
      console.error('[email]', safeMsg);
      throw new Error(safeMsg);
    }
  }

  // 3. Console stub strictly limited to local development
  if (isProd) {
    throw new Error('Email provider is not configured (set RESEND_API_KEY or EMAIL_HOST/EMAIL_USER/EMAIL_PASS).');
  }

  console.log('\n[EMAIL STUB] ─────────────────────────────────');
  console.log(`  From:    ${from}`);
  console.log(`  To:      ${opts.to}`);
  console.log(`  Subject: ${opts.subject}`);
  console.log(`  Body:    ${opts.text || opts.html.replace(/<[^>]*>/g, ' ')}`);
  console.log('───────────────────────────────────────────────\n');
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendLoginOtpEmail(to: string, otp: string): Promise<void> {
  await sendEmail({
    to,
    subject: 'Your Manatec Mobility login verification code',
    text: `Your Manatec Mobility one-time login code is: ${otp}\n\nThis code expires in 5 minutes and can only be used once. If you did not attempt to sign in, please ignore this email.`,
    html: `
      <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;color:#0f172a">
        <h2 style="margin-bottom:8px">Manatec Mobility Login Code</h2>
        <p style="color:#475569;font-size:14px">Enter this one-time verification code to complete your sign-in:</p>
        <div style="margin:24px 0;padding:18px;border-radius:12px;background:#f1f5f9;border:1px solid #cbd5e1;text-align:center;font-size:32px;font-weight:700;letter-spacing:8px;color:#0f172a">
          ${escHtml(otp)}
        </div>
        <p style="color:#64748b;font-size:12px">This code expires in <strong>5 minutes</strong> and can only be used once. If you did not attempt to sign in, you can safely ignore this email.</p>
      </div>
    `,
  });
}

export async function sendVerificationEmail(
  to: string,
  rawToken: string
): Promise<void> {
  const origin = process.env.APP_ORIGIN || 'http://localhost:5173';
  const url = `${origin}/login?verify=${encodeURIComponent(rawToken)}`;
  await sendEmail({
    to,
    subject: 'Verify your Manatec Mobility account',
    text: `Click the link to verify your account: ${url}`,
    html: `
      <p>Welcome to Manatec Mobility FMS.</p>
      <p>Click the button below to verify your email address. This link expires in 24 hours.</p>
      <p><a href="${escHtml(url)}" style="
        display:inline-block;padding:12px 28px;background:#06b6d4;
        color:#081018;font-weight:bold;border-radius:999px;text-decoration:none
      ">Verify Email</a></p>
      <p>Or copy this link:<br>${escHtml(url)}</p>
    `,
  });
}

export async function sendPasswordResetEmail(
  to: string,
  rawToken: string
): Promise<void> {
  const origin = process.env.APP_ORIGIN || 'http://localhost:5173';
  const url = `${origin}/login?reset=${encodeURIComponent(rawToken)}`;
  await sendEmail({
    to,
    subject: 'Reset your Manatec Mobility password',
    text: `Click the link to reset your password: ${url}  (expires in 1 hour)`,
    html: `
      <p>You requested a password reset for your Manatec Mobility FMS account.</p>
      <p><a href="${escHtml(url)}" style="
        display:inline-block;padding:12px 28px;background:#06b6d4;
        color:#081018;font-weight:bold;border-radius:999px;text-decoration:none
      ">Reset Password</a></p>
      <p>This link expires in 1 hour. If you did not request this, ignore this email.</p>
    `,
  });
}

export async function sendManagerInviteEmail(
  to: string,
  managerName: string,
  organisationName: string,
  rawToken: string
): Promise<void> {
  const origin = process.env.APP_ORIGIN || 'http://localhost:5173';
  const url = `${origin}/login?invite=${encodeURIComponent(rawToken)}`;
  await sendEmail({
    to,
    subject: `You have been invited to join ${organisationName} on Manatec Mobility`,
    text: `Hello ${managerName},\n\nYou have been invited as a Manager. Click to accept:\n${url}\n\nThis link expires in 7 days.`,
    html: `
      <p>Hello ${escHtml(managerName)},</p>
      <p>You have been invited to join <strong>${escHtml(organisationName)}</strong>
         as a Manager on Manatec Mobility FMS.</p>
      <p><a href="${escHtml(url)}" style="
        display:inline-block;padding:12px 28px;background:#06b6d4;
        color:#081018;font-weight:bold;border-radius:999px;text-decoration:none
      ">Accept Invitation</a></p>
      <p>This link expires in 7 days and can only be used once.</p>
      <p>If you were not expecting this invitation, you can safely ignore this email.</p>
    `,
  });
}
