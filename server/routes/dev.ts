/**
 * Development-only routes.
 * Every handler in this file returns 404 when NODE_ENV === 'production'.
 * These routes are NEVER mounted in production — the isProd guard inside each
 * handler is a belt-and-suspenders fallback; the real guard is in server/index.ts
 * which skips mounting this router entirely when isProd is true.
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  sendEmail,
  getEmailProviderName,
  verifyEmailTransport,
  isEmailConfigured,
} from '../email/mailer.js';

const router = Router();
const isProd = process.env.NODE_ENV === 'production';

const TestEmailSchema = z.object({
  to: z.string().email('A valid recipient email address is required.'),
});

// ─── POST /api/dev/test-email ─────────────────────────────────────────────────
router.post('/test-email', async (req: Request, res: Response) => {
  // Belt-and-suspenders: return 404 if somehow reached in production
  if (isProd) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }

  const parse = TestEmailSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({
      error: parse.error.issues[0]?.message ?? 'Validation failed.',
    });
    return;
  }

  const { to } = parse.data;
  const provider = getEmailProviderName();

  // If running the console stub, still return a useful informational response
  // rather than attempting a no-op send.
  if (!isEmailConfigured()) {
    res.status(200).json({
      ok: true,
      delivered: false,
      provider: 'stub',
      message:
        'Email provider is not configured. Set EMAIL_HOST/EMAIL_USER/EMAIL_PASS (SMTP) ' +
        'or RESEND_API_KEY in your .env to test real delivery. ' +
        'In stub mode the message would be printed to the server console.',
      recipient: to,
    });
    return;
  }

  // Verify transport connectivity before attempting to send
  const verify = await verifyEmailTransport();
  if (!verify.ok) {
    res.status(502).json({
      ok: false,
      provider: verify.mode,
      error: verify.error ?? 'Email transport verification failed.',
      hint: 'Check EMAIL_HOST, EMAIL_PORT, EMAIL_USER and EMAIL_PASS in your .env file. ' +
            'For Gmail use port 587 with EMAIL_SECURE=false and an App Password — ' +
            'not your account password.',
    });
    return;
  }

  try {
    await sendEmail({
      to,
      subject: 'Manatec Mobility - SMTP Test',
      text: 'SMTP email delivery is working successfully.',
      html: '<p>SMTP email delivery is working successfully.</p>',
    });

    res.status(200).json({
      ok: true,
      delivered: true,
      provider,
      recipient: to,
      message: 'Test email accepted by the mail server.',
    });
  } catch (err) {
    // sendEmail already strips sensitive detail from the thrown message.
    // Log internally; return a safe summary to the caller.
    const safeMsg = (err as Error).message;
    console.error('[dev/test-email] send failed:', safeMsg);

    // Classify common SMTP errors into actionable hints without leaking secrets
    let hint = 'Check your email provider settings in .env.';
    const code = (err as { code?: string }).code ?? '';
    if (code === 'EAUTH' || safeMsg.includes('535') || safeMsg.includes('EAUTH')) {
      hint =
        'Authentication failed. For Gmail, use an App Password ' +
        '(https://myaccount.google.com/apppasswords) with EMAIL_PASS, ' +
        'not your regular account password.';
    } else if (code === 'ECONNREFUSED' || safeMsg.includes('ECONNREFUSED')) {
      hint = 'Connection refused. Verify EMAIL_HOST and EMAIL_PORT are correct.';
    } else if (code === 'ETIMEDOUT' || safeMsg.includes('timeout')) {
      hint =
        'Connection timed out. Check that EMAIL_HOST is reachable and that ' +
        'your firewall allows outbound connections on the configured port.';
    } else if (safeMsg.includes('STARTTLS') || safeMsg.includes('TLS')) {
      hint =
        'TLS negotiation failed. Try setting EMAIL_SECURE=false and EMAIL_PORT=587, ' +
        'or EMAIL_SECURE=true and EMAIL_PORT=465.';
    } else if (safeMsg.includes('550') || safeMsg.includes('553')) {
      hint =
        'Recipient rejected by the mail server. ' +
        'Verify the recipient address is correct and the sender is authorised.';
    }

    res.status(502).json({
      ok: false,
      provider,
      error: safeMsg,
      hint,
    });
  }
});

export default router;
