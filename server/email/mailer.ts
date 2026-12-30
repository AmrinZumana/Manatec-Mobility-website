import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

let _transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (!_transporter) {
    const host = process.env.EMAIL_HOST;
    if (!host) {
      // Dev/test stub: logs to console instead of sending
      _transporter = nodemailer.createTransport({ jsonTransport: true });
    } else {
      _transporter = nodemailer.createTransport({
        host,
        port: Number(process.env.EMAIL_PORT || 587),
        secure: process.env.EMAIL_SECURE === 'true',
        auth: {
          user: process.env.EMAIL_USER || '',
          pass: process.env.EMAIL_PASS || '',
        },
      });
    }
  }
  return _transporter;
}

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendEmail(opts: EmailOptions): Promise<void> {
  const from = process.env.EMAIL_FROM || 'Manatec Mobility <noreply@manatec.in>';
  const transport = getTransporter();

  if (!process.env.EMAIL_HOST) {
    // Dev mode: log to console
    console.log('\n[EMAIL STUB] ─────────────────────────────────');
    console.log(`  To:      ${opts.to}`);
    console.log(`  Subject: ${opts.subject}`);
    console.log(`  Body:    ${opts.text || opts.html.replace(/<[^>]*>/g, ' ')}`);
    console.log('───────────────────────────────────────────────\n');
    return;
  }

  await transport.sendMail({
    from,
    to: opts.to,
    subject: opts.subject,
    html: opts.html,
    text: opts.text,
  });
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
