import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import DotGrid from './reactbits/DotGrid';
import SpecularButton from './reactbits/SpecularButton';
import { AnimatedThemeToggler } from './ui/animated-theme-toggler';
import { BRAND } from '../data/content';
import {
  completePendingInviteAcceptance,
  completePendingOwnerOnboarding,
  loginStep1,
  loginStep2,
  resendOtp,
  resendVerification,
  verifyEmailToken,
  activateEmailToken,
  submitPasswordReset,
  requestPasswordReset,
  signUpInvitedWithSupabase,
  signUpOwnerWithSupabase,
  supabase,
  type OtpChallengeResult,
} from '../lib/api';

import { OtpInput } from './dashboard/DashboardPrimitives';

interface FmsPortalProps {
  onBackHome: () => void;
  onAuthSuccess?: () => void;
}

type AuthMode = 'signin' | 'signup' | 'forgot' | 'otp' | 'verify' | 'reset';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9+\-\s()]{10,15}$/;

/** Human-readable message for a backend Zod field key (contract: server/routes/auth.ts & invites.ts). */
function backendFieldMessage(key: string, _msgs?: string[]): string {
  switch (key) {
    case 'email':
      return 'Enter a valid email address.';
    case 'password':
      return 'Password must be at least 8 characters.';
    case 'fullName':
      return 'Enter your full name (at least 2 characters).';
    case 'phone':
      return 'Enter a valid phone number (at least 10 digits).';
    case 'orgName':
      return 'Organisation name must be at least 2 characters.';
    case 'managerContacts':
      return 'One or more manager contact entries are incomplete. Open Manager Contact Information to fix them.';
    case 'token':
    case 'inviteToken':
      return 'This invitation link is missing, invalid, or expired. Ask the Owner to resend it.';
    default:
      return (_msgs && _msgs[0]) || 'This field is invalid.';
  }
}

/** Swap the normal input border/ring classes for the visible invalid state. */
function invalidInputCls(base: string): string {
  return base
    .replace('border-slate-300', 'border-red-500')
    .replace('dark:border-cyan-400/25', 'dark:border-red-400/70')
    .replace('focus:border-[#06b6d4]', 'focus:border-red-500')
    .replace('focus:ring-[#06b6d4]/25', 'focus:ring-red-500/25');
}

interface ManagerContact {
  id: string;
  name: string;
  phone: string;
  email: string;
  notify: boolean;
}

export default function FmsPortal({ onBackHome, onAuthSuccess }: FmsPortalProps) {
  const [isDark, setIsDark] = useState(() =>
    typeof window !== 'undefined' ? document.documentElement.classList.contains('dark') : true
  );
  const [mode, setMode] = useState<AuthMode>('signin');
  const [notice, setNotice] = useState('');
  const [noticeType, setNoticeType] = useState<'info' | 'success' | 'error'>('info');
  const [submitting, setSubmitting] = useState(false);
  const [remember, setRemember] = useState(false);

  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [forgotEmail, setForgotEmail] = useState('');
  const [signupForm, setSignupForm] = useState({
    username: '',
    password: '',
    confirmPassword: '',
    ownerName: '',
    email: '',
    phone: '',
  });

  // Field-level validation errors keyed by the input they belong to.
  // Signup keys mirror backend Zod keys where one exists (email, password,
  // fullName -> ownerName input, phone, orgName, managerContacts, token).
  const [loginErrors, setLoginErrors] = useState<Record<string, string>>({});
  const [signupErrors, setSignupErrors] = useState<Record<string, string>>({});
  const [forgotError, setForgotError] = useState('');
  const [managerDraftErrors, setManagerDraftErrors] = useState<Record<string, string>>({});

  const clearField = (
    setter: Dispatch<SetStateAction<Record<string, string>>>,
    key: string
  ) => setter((prev) => ({ ...prev, [key]: '' }));

  // ─── OTP state ───────────────────────────────────────────────────────────
  const [otpChallenge, setOtpChallenge] = useState<OtpChallengeResult | null>(null);
  const [otpValue, setOtpValue] = useState('');
  const [otpCountdown, setOtpCountdown] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [verifyToken, setVerifyToken] = useState('');
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyActivating, setVerifyActivating] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  // Shows "Resend verification email" link after a 401 unverified-account error
  const [showResendVerify, setShowResendVerify] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);

  // Read URL params on mount for verify/reset flows
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const vt = params.get('verify')?.trim();
    const rt = params.get('reset')?.trim();
    if (vt) {
      setVerifyToken(vt);
      setMode('verify');
      // Clean URL
      const url = new URL(window.location.href);
      url.searchParams.delete('verify');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      // Validate the token
      verifyEmailToken(vt).then((res) => {
        if (res.valid) {
          setVerifyEmail(res.email);
          setStatus('info', `Confirm your email address: ${res.email}`);
        } else {
          setStatus('error', 'This verification link is invalid or has expired. Request a new one below.');
        }
      });
    } else if (rt) {
      setResetToken(rt);
      setMode('reset');
      const url = new URL(window.location.href);
      url.searchParams.delete('reset');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // OTP expiry countdown ticker
  useEffect(() => {
    if (!otpChallenge || mode !== 'otp') return;
    const end = Date.now() + otpChallenge.expiresInSeconds * 1000;
    const tick = () => setOtpCountdown(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [otpChallenge, mode]);

  // Resend cooldown ticker
  useEffect(() => {
    if (!resendCooldown) return;
    const id = window.setInterval(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  // Manager Contact Modal state (restored exactly as in previous implementation)
  const [managerModalOpen, setManagerModalOpen] = useState(false);
  const [managers, setManagers] = useState<ManagerContact[]>([]);
  const [draftManager, setDraftManager] = useState({
    name: '',
    phone: '',
    email: '',
    notify: true,
  });

  useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'));
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const [inviteToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('invite')?.trim() || null;
  });

  // Remove the invite token from the browser address bar immediately after capturing it
  useEffect(() => {
    if (!inviteToken || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('invite')) {
      url.searchParams.delete('invite');
      const clean = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, document.title, clean);
    }
  }, [inviteToken]);

  const inviteAttemptRef = useRef<Set<string>>(new Set());
  const ownerOnboardingInFlightRef = useRef(false);

  // Automatically finalize deferred Owner onboarding or Manager invite redemption after email confirmation
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;

    const finalizeIfPending = async () => {
      const {
        data: { session },
      } = await client.auth.getSession();
      const user = session?.user;
      if (!active || !user || !user.email_confirmed_at) return;
      const meta = (user.user_metadata || {}) as {
        pending_owner_onboarding?: boolean;
        pending_invite_token?: string | null;
      };

      const tokenToRedeem = (inviteToken || meta.pending_invite_token || '').trim();
      if (tokenToRedeem) {
        const attemptKey = `${user.id}:${tokenToRedeem}`;
        if (inviteAttemptRef.current.has(attemptKey)) return;
        inviteAttemptRef.current.add(attemptKey);

        const res = await completePendingInviteAcceptance(inviteToken);
        if (!res.ok) {
          inviteAttemptRef.current.delete(attemptKey);
        }
        if (!active) return;
        setStatus(res.ok ? 'success' : 'error', res.message);
        return;
      }

      if (meta.pending_owner_onboarding) {
        if (ownerOnboardingInFlightRef.current) return;
        ownerOnboardingInFlightRef.current = true;
        try {
          const res = await completePendingOwnerOnboarding();
          if (!active) return;
          setStatus(res.ok ? 'success' : 'error', res.message);
        } finally {
          ownerOnboardingInFlightRef.current = false;
        }
      }
    };

    finalizeIfPending();
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN') {
        finalizeIfPending();
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [inviteToken]);

  const setStatus = (type: 'info' | 'success' | 'error', message: string) => {
    setNoticeType(type);
    setNotice(message);
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setNotice('');
    setNoticeType('info');
    setLoginErrors({});
    setSignupErrors({});
    setForgotError('');
    setManagerDraftErrors({});
    setShowResendVerify(false);
  };

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();

    const errs: Record<string, string> = {};
    const email = loginForm.email.trim();
    const password = loginForm.password;
    if (!email) errs.email = 'Email address is required.';
    else if (!EMAIL_RE.test(email)) errs.email = 'Enter a valid email address.';
    if (!password) errs.password = 'Password is required.';

    setLoginErrors(errs);
    if (Object.values(errs).some(Boolean)) {
      setStatus('error', 'Please correct the highlighted fields and try again.');
      return;
    }

    setSubmitting(true);
    setShowResendVerify(false);
    try {
      const res = await loginStep1(loginForm.email, loginForm.password);
      if (!res.ok) {
        const mapped: Record<string, string> = {};
        for (const [key, msgs] of Object.entries((res as { fieldErrors?: Record<string, string[]> }).fieldErrors ?? {})) {
          if (key === 'email' || key === 'password') mapped[key] = backendFieldMessage(key, msgs);
        }
        if (Object.keys(mapped).length) setLoginErrors(mapped);

        let formMessage: string;
        const st = (res as { status?: number }).status;
        switch (st) {
          case 401:
            formMessage = res.message || 'Invalid email or password, or account not yet verified.';
            // Surface the resend-verification link whenever a 401 arrives — the
            // server returns the same message for wrong password AND unverified
            // account (intentionally vague), so we show the link in both cases.
            // For verified users with wrong passwords the button is harmless:
            // the backend will silently no-op because the account is already active.
            setShowResendVerify(true);
            break;
          case 403:
            formMessage = res.message || 'Access denied. Only authorised Owner or activated Manager accounts may sign in.';
            break;
          case 429:
            formMessage = 'Too many sign-in attempts. Please wait a few minutes and try again.';
            break;
          case 0:
          case 500:
          case 503:
            formMessage = 'Cannot reach the sign-in service. Check your connection and try again shortly.';
            break;
          default:
            formMessage = res.message || 'Sign-in failed. Please try again.';
        }
        setStatus('error', formMessage);
        return;
      }
      // Step 1 succeeded — OTP sent; switch to OTP entry screen
      setOtpChallenge(res);
      setOtpValue('');
      setResendCooldown(res.resendCooldownSeconds ?? 30);
      setNotice('');
      setMode('otp');
      if (!res.emailSent) {
        setStatus('info', res.message || 'Verification code generated. Email delivery may be delayed — check the server console in development.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    const email = loginForm.email.trim();
    if (!email || resendingVerify) return;
    setResendingVerify(true);
    try {
      const res = await resendVerification(email);
      setShowResendVerify(false);
      setStatus('success', res.message);
    } finally {
      setResendingVerify(false);
    }
  };

  const handleOtpVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!otpChallenge || otpValue.length !== 6) {
      setStatus('error', 'Enter the 6-digit code sent to your email.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await loginStep2(otpChallenge.challenge, otpValue, inviteToken);
      if (!res.ok) {
        const st = (res as { status?: number }).status;
        switch (st) {
          case 429:
            setStatus('error', res.message || 'Too many incorrect attempts. Please sign in again to get a new code.');
            setOtpValue('');
            break;
          case 401:
            if (res.message?.includes('expired')) {
              setStatus('error', 'The code has expired. Click "Resend code" to get a new one.');
            } else {
              setStatus('error', res.message || 'Incorrect code. Please check and try again.');
            }
            setOtpValue('');
            break;
          default:
            setStatus('error', res.message || 'Verification failed. Please try again.');
            setOtpValue('');
        }
        return;
      }
      // Session cookie is set — navigate to dashboard
      setStatus('success', `Signed in as ${res.role.toUpperCase()}. Redirecting…`);
      window.setTimeout(() => onAuthSuccess?.(), 400);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpResend = async () => {
    if (!otpChallenge || resendCooldown > 0 || submitting) return;
    setSubmitting(true);
    try {
      const res = await resendOtp(otpChallenge.challenge);
      if (!res.ok) {
        const st = (res as { status?: number }).status;
        if (st === 429) {
          const retry = (res as { retryAfter?: number }).retryAfter;
          if (retry) setResendCooldown(retry);
          setStatus('error', res.message || 'Please wait before requesting a new code.');
        } else {
          setStatus('error', res.message || 'Could not resend code. Please sign in again.');
        }
        return;
      }
      setResendCooldown(res.resendCooldownSeconds ?? 30);
      setOtpValue('');
      setStatus(
        res.emailSent ? 'success' : 'info',
        res.emailSent
          ? 'A new code has been sent to your email.'
          : (res.message || 'Code regenerated. Email delivery may be delayed — check the server console in development.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyEmail = async () => {
    if (!verifyToken || verifyActivating) return;
    setVerifyActivating(true);
    try {
      const res = await activateEmailToken(verifyToken);
      if ('ok' in res && !res.ok) {
        setStatus('error', res.message || 'Activation failed. The link may have already been used.');
        return;
      }
      setStatus('success', 'Email verified! Your account is now active. You can sign in below.');
      setVerifyToken('');
      window.setTimeout(() => switchMode('signin'), 1800);
    } finally {
      setVerifyActivating(false);
    }
  };

  const handlePasswordReset = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setStatus('error', 'Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setStatus('error', 'Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitPasswordReset(resetToken, newPassword);
      if ('ok' in res && !res.ok) {
        setStatus('error', res.message || 'Reset failed. The link may have expired.');
        return;
      }
      setStatus('success', 'Password updated. You can now sign in with your new password.');
      setResetToken('');
      setNewPassword('');
      setConfirmNewPassword('');
      window.setTimeout(() => switchMode('signin'), 2000);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: FormEvent) => {
    e.preventDefault();
    const email = forgotEmail.trim();
    if (!email) {
      setForgotError('Email address is required.');
      setStatus('error', 'Please correct the highlighted field and try again.');
      return;
    }
    if (!EMAIL_RE.test(email)) {
      setForgotError('Enter a valid email address.');
      setStatus('error', 'Please correct the highlighted field and try again.');
      return;
    }
    setForgotError('');
    setSubmitting(true);
    try {
      const res = await requestPasswordReset(forgotEmail);
      if (!res.ok) {
        setStatus('error', res.message);
        return;
      }
      setStatus('success', res.message);
      setForgotEmail('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUp = async (e: FormEvent) => {
    e.preventDefault();

    const errs: Record<string, string> = {};
    const username = signupForm.username.trim();
    const ownerName = signupForm.ownerName.trim();
    const email = signupForm.email.trim();
    const phone = signupForm.phone.trim();
    const password = signupForm.password;

    if (!inviteToken) {
      if (username.length < 2) errs.username = 'Username must be at least 2 characters.';
      if (username.length > 120) errs.username = 'Username must be at most 120 characters.';
    }
    if (!ownerName) errs.ownerName = 'Full name is required.';
    else if (ownerName.length < 2) errs.ownerName = 'Enter your full name (at least 2 characters).';
    else if (ownerName.length > 120) errs.ownerName = 'Full name must be at most 120 characters.';

    if (!email) errs.email = 'Email address is required.';
    else if (!EMAIL_RE.test(email)) errs.email = 'Enter a valid email address.';

    if (!phone) errs.phone = 'Phone number is required.';
    else if (!PHONE_RE.test(phone)) errs.phone = 'Enter a valid phone number (10–15 digits).';

    if (!password) errs.password = 'Password is required.';
    else if (password.length < 8) errs.password = 'Password must be at least 8 characters.';
    else if (password.length > 128) errs.password = 'Password must be at most 128 characters.';

    if (signupForm.confirmPassword !== password) {
      errs.confirmPassword = 'Passwords do not match. Re-enter your password.';
    }

    if (!inviteToken) {
      const badContact = managers.find(
        (m) =>
          m.name.trim().length < 2 ||
          !PHONE_RE.test(m.phone.trim()) ||
          !EMAIL_RE.test(m.email.trim())
      );
      if (badContact) {
        errs.managerContacts = backendFieldMessage('managerContacts');
      }
    }

    setSignupErrors(errs);
    if (Object.values(errs).some(Boolean)) {
      setStatus('error', 'Please correct the highlighted fields and try again.');
      return;
    }

    setSubmitting(true);
    try {
      const res = inviteToken
        ? await signUpInvitedWithSupabase({
            email: signupForm.email,
            password: signupForm.password,
            fullName: signupForm.ownerName,
            phone: signupForm.phone,
            inviteToken,
          })
        : await signUpOwnerWithSupabase({
            username: signupForm.username,
            email: signupForm.email,
            password: signupForm.password,
            fullName: signupForm.ownerName,
            phone: signupForm.phone,
            orgName: `${signupForm.ownerName.trim()} Fleet`,
            managerContacts: managers,
          });
      if (!res.ok) {
        const mapped: Record<string, string> = {};
        for (const [key, msgs] of Object.entries(res.fieldErrors ?? {})) {
          if (key === 'email' || key === 'password' || key === 'fullName' || key === 'phone') {
            mapped[key === 'fullName' ? 'ownerName' : key] = backendFieldMessage(key, msgs);
          } else if (key === 'orgName' || key === 'managerContacts' || key === 'token' || key === 'inviteToken') {
            mapped._form = backendFieldMessage(key, msgs);
          }
        }
        if (res.status === 409) {
          mapped.email = 'An account with this email already exists.';
        }
        if (Object.keys(mapped).length) setSignupErrors(mapped);

        let formMessage: string;
        switch (res.status) {
          case 409:
            formMessage = 'An account with this email already exists. Try logging in instead.';
            break;
          case 429:
            formMessage = 'Too many sign-up attempts. Please wait a while and try again.';
            break;
          case 0:
          case 500:
          case 503:
            formMessage = 'Cannot reach the registration service. Check your connection and try again shortly.';
            break;
          default:
            formMessage = res.message || 'Sign-up failed. Please try again.';
        }
        setStatus('error', formMessage);
        return;
      }
      setStatus('success', res.message);
    } finally {
      setSubmitting(false);
    }
  };

  const addManager = () => {
    const draftErrs: Record<string, string> = {};
    if (draftManager.name.trim().length < 2) draftErrs.name = 'Name must be at least 2 characters.';
    if (!PHONE_RE.test(draftManager.phone.trim())) draftErrs.phone = 'Enter a valid phone number (10–15 digits).';
    if (!EMAIL_RE.test(draftManager.email.trim())) draftErrs.email = 'Enter a valid email address.';
    setManagerDraftErrors(draftErrs);
    if (Object.values(draftErrs).some(Boolean)) return;

    setManagers((prev) => [...prev, { id: crypto.randomUUID(), ...draftManager }]);
    setDraftManager({ name: '', phone: '', email: '', notify: true });
    setManagerDraftErrors({});
    setSignupErrors((prev) => ({ ...prev, managerContacts: '' }));
  };

  const removeManager = (id: string) => {
    setManagers((prev) => prev.filter((m) => m.id !== id));
    setSignupErrors((prev) => ({ ...prev, managerContacts: '' }));
  };

  const toggleManagerNotify = (id: string) => {
    setManagers((prev) =>
      prev.map((m) => (m.id === id ? { ...m, notify: !m.notify } : m))
    );
  };

  const noticeClasses =
    noticeType === 'error'
      ? 'border-red-400/60 bg-red-50/90 text-red-800 dark:border-red-400/40 dark:bg-red-500/12 dark:text-red-200'
      : noticeType === 'success'
        ? 'border-emerald-400/60 bg-emerald-50/90 text-emerald-800 dark:border-emerald-400/40 dark:bg-emerald-500/12 dark:text-emerald-200'
        : 'border-[#06b6d4]/50 bg-[#06b6d4]/12 text-[#0e4f66] dark:border-cyan-400/40 dark:text-[#cffafe]';

  // Base input classes (unchanged styling) reused with the invalid-state swap helper.
  const loginInputCls =
    'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-[#06b6d4] focus:ring-2 focus:ring-[#06b6d4]/25 dark:border-cyan-400/25 dark:bg-[#07101c] dark:text-white';
  const signupInputCls =
    'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#06b6d4] dark:border-cyan-400/25 dark:bg-[#07101c] dark:text-white';
  const managerDraftCls =
    'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#06b6d4] dark:border-cyan-400/25 dark:bg-[#080d14] dark:text-white';
  const fieldErrorCls = 'mt-1.5 text-[11px] font-semibold text-red-600 dark:text-red-300';

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-[#0a1628] text-[#0f172a] transition-colors duration-300 dark:bg-[#060c14] dark:text-white">
      {/* Full-page automotive fleet background image (exclusive to login page) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: `url(${BRAND.loginBg})` }}
      />

      {/* Theme-aware tinted overlay keeping background visible and form readable */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-br from-[#d9eaf5]/68 via-[#e8f2f8]/58 to-[#c9e0ef]/72 dark:from-[#040a14]/78 dark:via-[#071525]/70 dark:to-[#081d2e]/80"
      />

      {/* Restored original React Bits DotGrid layered OVER the vehicle background */}
      <div className="pointer-events-none fixed inset-0 z-[1]" aria-hidden="true">
        <DotGrid
          baseColor={isDark ? '#06b6d4' : '#0891b2'}
          activeColor={isDark ? '#67e8f9' : '#0284c7'}
          shape="circle"
          dotSize={5}
          gap={18}
          proximity={140}
          strength={1}
          bounce={0.6}
          tension={0.4}
          returnDuration={0.8}
          shockRadius={320}
          shockStrength={5}
          swell={0.8}
          stretch={0.5}
          glow={0.85}
          fade={0}
          opacity={isDark ? 0.36 : 0.24}
          intro={false}
        />
      </div>

      {/* Portal Header */}
      <header className="relative z-10 border-b border-slate-300/60 bg-white/75 backdrop-blur-md dark:border-cyan-400/25 dark:bg-[#08111c]/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-[#0f172a] transition hover:text-[#0891b2] dark:text-white/90 dark:hover:text-[#67e8f9]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Website</span>
          </button>

          <div className="flex items-center gap-3">
            <AnimatedThemeToggler className="h-9 w-9 border border-slate-300 bg-white/90 shadow-sm hover:bg-slate-100 dark:border-cyan-400/35 dark:bg-white/10 dark:hover:bg-white/15" />
            <img
              src={BRAND.logo}
              alt="Manatec Mobility"
              className="h-8 w-auto rounded bg-[#101820]/90 p-1 object-contain dark:bg-transparent dark:p-0"
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto flex w-full max-w-xl flex-1 items-center justify-center px-4 py-10 sm:py-14">
        <div className="w-full rounded-3xl border border-slate-300/80 bg-white/90 p-7 shadow-2xl backdrop-blur-xl dark:border-cyan-400/30 dark:bg-[#0b1524]/88 sm:p-9">
          <div className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-[#0f172a] dark:text-white">
              {mode === 'signin'
                ? 'Login'
                : mode === 'otp'
                  ? 'Verification Code'
                  : mode === 'forgot'
                    ? 'Reset Password'
                    : mode === 'verify'
                      ? 'Verify Your Email'
                      : mode === 'reset'
                        ? 'New Password'
                        : 'Create Account'}
            </h1>
            <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94a3b8]">
              {mode === 'signin'
                ? 'Sign in to access your Manatec Mobility FMS workspace.'
                : mode === 'otp'
                  ? `Enter the 6-digit code sent to ${otpChallenge?.emailMasked ?? 'your email'}.`
                  : mode === 'forgot'
                    ? 'Enter your registered email address to receive a password recovery link.'
                    : mode === 'verify'
                      ? 'Click the button below to activate your account.'
                      : mode === 'reset'
                        ? 'Choose a new password for your account.'
                        : 'Register your owner account and optional manager contact details.'}
            </p>
          </div>

          {notice && (
            <div role="status" className={`mb-5 rounded-xl border p-3 text-xs leading-relaxed ${noticeClasses}`}>
              {notice}
            </div>
          )}

          {/* ─── OTP verification screen ─────────────────────────── */}
          {mode === 'otp' && (
            <form onSubmit={handleOtpVerify} className="space-y-6">
              <OtpInput value={otpValue} onChange={setOtpValue} disabled={submitting} />

              {otpCountdown > 0 && (
                <p className="text-center text-xs text-[#475569] dark:text-[#94a3b8]">
                  Code expires in <span className="font-semibold tabular-nums">{otpCountdown}s</span>
                </p>
              )}

              <SpecularButton
                type="submit"
                size="md"
                radius={12}
                tint={isDark ? '#06b6d4' : '#0284c7'}
                tintOpacity={isDark ? 0.28 : 0.94}
                textColor="#ffffff"
                lineColor="#67e8f9"
                baseColor={isDark ? '#155e75' : '#0369a1'}
                className="w-full font-bold"
                disabled={submitting || otpValue.length !== 6}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{submitting ? 'Verifying…' : 'Verify & Sign In'}</span>
              </SpecularButton>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={resendCooldown > 0 || submitting}
                  onClick={handleOtpResend}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#0e7490] underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#67e8f9]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>
                    {resendCooldown > 0 ? `Resend code (${resendCooldown}s)` : 'Resend code'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => { setOtpChallenge(null); setOtpValue(''); switchMode('signin'); }}
                  className="cursor-pointer text-xs font-semibold text-[#475569] underline-offset-4 hover:underline dark:text-[#94a3b8]"
                >
                  ← Back to sign in
                </button>
              </div>
            </form>
          )}

          {/* ─── Email verify confirmation screen ────────────────── */}
          {mode === 'verify' && (
            <div className="space-y-5">
              {verifyEmail && (
                <div className="rounded-xl bg-[#06b6d4]/10 px-4 py-3 text-center text-sm font-medium text-[#0e4f66] dark:text-[#cffafe]">
                  {verifyEmail}
                </div>
              )}
              <button
                type="button"
                disabled={verifyActivating || !verifyToken}
                onClick={handleVerifyEmail}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#06b6d4] py-2.5 text-sm font-bold text-[#081018] transition hover:bg-[#22d3ee] disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{verifyActivating ? 'Activating…' : 'Confirm Email & Activate Account'}</span>
              </button>
              <p className="text-center text-xs text-[#475569] dark:text-[#94a3b8]">
                Already verified?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="cursor-pointer font-semibold text-[#0e7490] underline-offset-4 hover:underline dark:text-[#67e8f9]"
                >
                  Sign in
                </button>
              </p>
            </div>
          )}

          {/* ─── Password reset form ──────────────────────────────── */}
          {mode === 'reset' && (
            <form onSubmit={handlePasswordReset} className="space-y-4">
              <div>
                <label htmlFor="reset-new-password" className="mb-1.5 block text-xs font-semibold">
                  New Password
                </label>
                <input
                  id="reset-new-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 8 characters"
                  className={loginInputCls}
                />
              </div>
              <div>
                <label htmlFor="reset-confirm-password" className="mb-1.5 block text-xs font-semibold">
                  Confirm New Password
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className={loginInputCls}
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#06b6d4] py-2.5 text-sm font-bold text-[#081018] transition hover:bg-[#22d3ee] disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                <span>{submitting ? 'Saving…' : 'Set New Password'}</span>
              </button>
              <p className="text-center text-xs text-[#475569] dark:text-[#94a3b8]">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="cursor-pointer font-semibold text-[#0e7490] underline-offset-4 hover:underline dark:text-[#67e8f9]"
                >
                  Back to sign in
                </button>
              </p>
            </form>
          )}

          {mode === 'signin' && (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="mb-1.5 block text-xs font-semibold">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={loginForm.email}
                  onChange={(e) => {
                    setLoginForm((f) => ({ ...f, email: e.target.value }));
                    clearField(setLoginErrors, 'email');
                  }}
                  aria-invalid={Boolean(loginErrors.email)}
                  aria-describedby={loginErrors.email ? 'login-email-error' : undefined}
                  placeholder="you@company.com"
                  className={loginErrors.email ? invalidInputCls(loginInputCls) : loginInputCls}
                />
                {loginErrors.email && (
                  <p id="login-email-error" role="alert" className="mt-1.5 text-[11px] font-semibold text-red-600 dark:text-red-300">
                    {loginErrors.email}
                  </p>
                )}
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor="login-password" className="block text-xs font-semibold">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotEmail(loginForm.email);
                      switchMode('forgot');
                    }}
                    className="cursor-pointer text-xs font-semibold text-[#0e7490] underline-offset-4 hover:underline dark:text-[#67e8f9]"
                  >
                    Forgot Password?
                  </button>
                </div>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={loginForm.password}
                  onChange={(e) => {
                    setLoginForm((f) => ({ ...f, password: e.target.value }));
                    clearField(setLoginErrors, 'password');
                  }}
                  aria-invalid={Boolean(loginErrors.password)}
                  aria-describedby={loginErrors.password ? 'login-password-error' : undefined}
                  placeholder="Enter password"
                  className={loginErrors.password ? invalidInputCls(loginInputCls) : loginInputCls}
                />
                {loginErrors.password && (
                  <p id="login-password-error" role="alert" className={fieldErrorCls}>
                    {loginErrors.password}
                  </p>
                )}
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#475569] dark:text-[#cbd5e1]">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="accent-[#06b6d4]"
                />
                <span>Remember me</span>
              </label>
              <div className="pt-2">
                <SpecularButton
                  type="submit"
                  size="md"
                  radius={12}
                  tint={isDark ? '#06b6d4' : '#0284c7'}
                  tintOpacity={isDark ? 0.28 : 0.94}
                  textColor="#ffffff"
                  lineColor="#67e8f9"
                  baseColor={isDark ? '#155e75' : '#0369a1'}
                  className="w-full font-bold"
                  disabled={submitting}
                >
                  <Lock className="h-4 w-4" />
                  <span>{submitting ? 'Signing in...' : 'Login'}</span>
                </SpecularButton>
              </div>

              <p className="pt-3 text-center text-sm text-[#475569] dark:text-[#94a3b8]">
                Don&apos;t have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="cursor-pointer font-semibold text-[#0e7490] underline-offset-4 hover:underline dark:text-[#67e8f9]"
                >
                  Sign up
                </button>
              </p>

              {showResendVerify && (
                <p className="rounded-xl border border-amber-400/50 bg-amber-50/80 px-3.5 py-3 text-xs leading-relaxed text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-200">
                  If your account has not been verified yet, click below and we will send a new verification link to <strong>{loginForm.email.trim() || 'your email address'}</strong>.{' '}
                  <button
                    type="button"
                    disabled={resendingVerify || !EMAIL_RE.test(loginForm.email.trim())}
                    onClick={handleResendVerification}
                    className="cursor-pointer font-semibold underline underline-offset-2 hover:no-underline disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {resendingVerify ? 'Sending…' : 'Resend verification email'}
                  </button>
                </p>
              )}
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <label htmlFor="forgot-email" className="mb-1.5 block text-xs font-semibold">
                  Registered Email Address
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => {
                    setForgotEmail(e.target.value);
                    setForgotError('');
                  }}
                  aria-invalid={Boolean(forgotError)}
                  aria-describedby={forgotError ? 'forgot-email-error' : undefined}
                  placeholder="you@company.com"
                  className={forgotError ? invalidInputCls(loginInputCls) : loginInputCls}
                />
                {forgotError && (
                  <p id="forgot-email-error" role="alert" className={fieldErrorCls}>
                    {forgotError}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#06b6d4] py-2.5 text-sm font-bold text-[#081018] transition hover:bg-[#22d3ee] disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                <span>{submitting ? 'Sending...' : 'Send Recovery Email'}</span>
              </button>
              <p className="pt-2 text-center text-sm text-[#475569] dark:text-[#94a3b8]">
                Remembered your password?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="cursor-pointer font-semibold text-[#0e7490] underline-offset-4 hover:underline dark:text-[#67e8f9]"
                >
                  Back to Login
                </button>
              </p>
            </form>
          )}

          {mode === 'signup' && (
            <form onSubmit={handleSignUp} className="space-y-4" noValidate>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="signup-username" className="mb-1 block text-xs font-semibold">
                    Username *
                  </label>
                  <input
                    id="signup-username"
                    type="text"
                    required
                    value={signupForm.username}
                    onChange={(e) => {
                      setSignupForm((f) => ({ ...f, username: e.target.value }));
                      clearField(setSignupErrors, 'username');
                    }}
                    aria-invalid={Boolean(signupErrors.username)}
                    aria-describedby={signupErrors.username ? 'signup-username-error' : undefined}
                    placeholder="Choose username"
                    className={signupErrors.username ? invalidInputCls(signupInputCls) : signupInputCls}
                  />
                  {signupErrors.username && (
                    <p id="signup-username-error" role="alert" className={fieldErrorCls}>
                      {signupErrors.username}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="signup-owner-name" className="mb-1 block text-xs font-semibold">
                    Owner Name *
                  </label>
                  <input
                    id="signup-owner-name"
                    type="text"
                    required
                    value={signupForm.ownerName}
                    onChange={(e) => {
                      setSignupForm((f) => ({ ...f, ownerName: e.target.value }));
                      clearField(setSignupErrors, 'ownerName');
                    }}
                    aria-invalid={Boolean(signupErrors.ownerName)}
                    aria-describedby={signupErrors.ownerName ? 'signup-owner-name-error' : undefined}
                    placeholder="Full name"
                    className={signupErrors.ownerName ? invalidInputCls(signupInputCls) : signupInputCls}
                  />
                  {signupErrors.ownerName && (
                    <p id="signup-owner-name-error" role="alert" className={fieldErrorCls}>
                      {signupErrors.ownerName}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="signup-email" className="mb-1 block text-xs font-semibold">
                    Email *
                  </label>
                  <input
                    id="signup-email"
                    type="email"
                    required
                    value={signupForm.email}
                    onChange={(e) => {
                      setSignupForm((f) => ({ ...f, email: e.target.value }));
                      clearField(setSignupErrors, 'email');
                    }}
                    aria-invalid={Boolean(signupErrors.email)}
                    aria-describedby={signupErrors.email ? 'signup-email-error' : undefined}
                    placeholder="owner@company.com"
                    className={signupErrors.email ? invalidInputCls(signupInputCls) : signupInputCls}
                  />
                  {signupErrors.email && (
                    <p id="signup-email-error" role="alert" className={fieldErrorCls}>
                      {signupErrors.email}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="signup-phone" className="mb-1 block text-xs font-semibold">
                    Phone Number *
                  </label>
                  <input
                    id="signup-phone"
                    type="tel"
                    required
                    value={signupForm.phone}
                    onChange={(e) => {
                      setSignupForm((f) => ({ ...f, phone: e.target.value }));
                      clearField(setSignupErrors, 'phone');
                    }}
                    aria-invalid={Boolean(signupErrors.phone)}
                    aria-describedby={signupErrors.phone ? 'signup-phone-error' : undefined}
                    placeholder="10-digit mobile number"
                    className={signupErrors.phone ? invalidInputCls(signupInputCls) : signupInputCls}
                  />
                  {signupErrors.phone && (
                    <p id="signup-phone-error" role="alert" className={fieldErrorCls}>
                      {signupErrors.phone}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="signup-password" className="mb-1 block text-xs font-semibold">
                    Password *
                  </label>
                  <input
                    id="signup-password"
                    type="password"
                    required
                    value={signupForm.password}
                    onChange={(e) => {
                      setSignupForm((f) => ({ ...f, password: e.target.value }));
                      clearField(setSignupErrors, 'password');
                    }}
                    aria-invalid={Boolean(signupErrors.password)}
                    aria-describedby={signupErrors.password ? 'signup-password-error' : undefined}
                    placeholder="Min. 8 characters"
                    className={signupErrors.password ? invalidInputCls(signupInputCls) : signupInputCls}
                  />
                  {signupErrors.password && (
                    <p id="signup-password-error" role="alert" className={fieldErrorCls}>
                      {signupErrors.password}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="signup-confirm-password" className="mb-1 block text-xs font-semibold">
                    Confirm Password *
                  </label>
                  <input
                    id="signup-confirm-password"
                    type="password"
                    required
                    value={signupForm.confirmPassword}
                    onChange={(e) => {
                      setSignupForm((f) => ({ ...f, confirmPassword: e.target.value }));
                      clearField(setSignupErrors, 'confirmPassword');
                    }}
                    aria-invalid={Boolean(signupErrors.confirmPassword)}
                    aria-describedby={signupErrors.confirmPassword ? 'signup-confirm-password-error' : undefined}
                    placeholder="Re-enter password"
                    className={signupErrors.confirmPassword ? invalidInputCls(signupInputCls) : signupInputCls}
                  />
                  {signupErrors.confirmPassword && (
                    <p id="signup-confirm-password-error" role="alert" className={fieldErrorCls}>
                      {signupErrors.confirmPassword}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setManagerModalOpen(true)}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#06b6d4]/60 bg-[#06b6d4]/12 py-2.5 text-xs font-semibold text-[#0e7490] transition hover:bg-[#06b6d4]/20 dark:text-[#67e8f9]"
              >
                <Users className="h-4 w-4" />
                <span>Add Manager Contact Information ({managers.length})</span>
              </button>
              {signupErrors.managerContacts && (
                <p role="alert" className={fieldErrorCls}>
                  {signupErrors.managerContacts}
                </p>
              )}

              {signupErrors._form && (
                <p role="alert" className="rounded-lg border border-red-400/60 bg-red-50/90 px-3 py-2 text-[11px] font-semibold text-red-800 dark:border-red-400/40 dark:bg-red-500/12 dark:text-red-200">
                  {signupErrors._form}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#06b6d4] py-2.5 text-sm font-bold text-[#081018] transition hover:bg-[#22d3ee] disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" />
                <span>{submitting ? 'Creating Account...' : 'Create Account'}</span>
              </button>

              <p className="pt-2 text-center text-sm text-[#475569] dark:text-[#94a3b8]">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="cursor-pointer font-semibold text-[#0e7490] underline-offset-4 hover:underline dark:text-[#67e8f9]"
                >
                  Login
                </button>
              </p>
            </form>
          )}

          <div className="mt-6 border-t border-slate-200 pt-5 text-center dark:border-cyan-400/20">
            <a href={BRAND.googlePlayUrl} target="_blank" rel="noreferrer" className="inline-block">
              <img
                src={BRAND.googlePlayBadge}
                alt="Get TyreMate on Google Play"
                className="h-10 w-auto opacity-95 transition hover:opacity-100"
              />
            </a>
          </div>
        </div>
      </main>

      {/* Owner-only Manager Contact Details Modal (restored exactly as in previous implementation) */}
      {managerModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Fleet Owners Manager Contact Details"
          onClick={() => setManagerModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-slate-300 bg-white p-6 text-[#0f172a] shadow-2xl dark:border-cyan-400/35 dark:bg-[#0f1722] dark:text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-cyan-400/20">
              <h2 className="text-lg font-bold">Fleet Owners Manager Contact Details (Owner Only)</h2>
              <button
                type="button"
                onClick={() => setManagerModalOpen(false)}
                className="cursor-pointer rounded-full p-1.5 text-slate-500 hover:bg-slate-100 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div>
                <input
                  type="text"
                  placeholder="Name *"
                  aria-label="Manager contact name"
                  value={draftManager.name}
                  onChange={(e) => {
                    setDraftManager((d) => ({ ...d, name: e.target.value }));
                    clearField(setManagerDraftErrors, 'name');
                  }}
                  aria-invalid={Boolean(managerDraftErrors.name)}
                  className={managerDraftErrors.name ? invalidInputCls(managerDraftCls) : managerDraftCls}
                />
                {managerDraftErrors.name && (
                  <p role="alert" className={fieldErrorCls}>{managerDraftErrors.name}</p>
                )}
              </div>
              <div>
                <input
                  type="tel"
                  placeholder="Phone No *"
                  aria-label="Manager contact phone number"
                  value={draftManager.phone}
                  onChange={(e) => {
                    setDraftManager((d) => ({ ...d, phone: e.target.value }));
                    clearField(setManagerDraftErrors, 'phone');
                  }}
                  aria-invalid={Boolean(managerDraftErrors.phone)}
                  className={managerDraftErrors.phone ? invalidInputCls(managerDraftCls) : managerDraftCls}
                />
                {managerDraftErrors.phone && (
                  <p role="alert" className={fieldErrorCls}>{managerDraftErrors.phone}</p>
                )}
              </div>
              <div>
                <input
                  type="email"
                  placeholder="EmailId *"
                  aria-label="Manager contact email"
                  value={draftManager.email}
                  onChange={(e) => {
                    setDraftManager((d) => ({ ...d, email: e.target.value }));
                    clearField(setManagerDraftErrors, 'email');
                  }}
                  aria-invalid={Boolean(managerDraftErrors.email)}
                  className={managerDraftErrors.email ? invalidInputCls(managerDraftCls) : managerDraftCls}
                />
                {managerDraftErrors.email && (
                  <p role="alert" className={fieldErrorCls}>{managerDraftErrors.email}</p>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#475569] dark:text-[#cbd5e1]">
                <input
                  type="checkbox"
                  checked={draftManager.notify}
                  onChange={(e) => setDraftManager((d) => ({ ...d, notify: e.target.checked }))}
                  className="accent-[#06b6d4]"
                />
                <span>Send Notification (On/Off)</span>
              </label>
              <button
                type="button"
                onClick={addManager}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#06b6d4] px-4 py-2 text-xs font-bold text-[#081018] hover:bg-[#22d3ee]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>

            <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200 dark:border-cyan-400/25">
              <table className="w-full min-w-[480px] text-left text-xs">
                <thead className="bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-[#94a3b8]">
                  <tr>
                    <th className="px-3 py-2.5">Name</th>
                    <th className="px-3 py-2.5">Phone No.</th>
                    <th className="px-3 py-2.5">EmailId</th>
                    <th className="px-3 py-2.5">Notification</th>
                    <th className="px-3 py-2.5 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/5">
                  {managers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-5 text-center text-[#64748b] dark:text-[#6B7785]">
                        No manager contacts added yet.
                      </td>
                    </tr>
                  ) : (
                    managers.map((m) => (
                      <tr key={m.id}>
                        <td className="px-3 py-2.5 font-medium">{m.name}</td>
                        <td className="px-3 py-2.5 text-[#475569] dark:text-[#cbd5e1]">{m.phone}</td>
                        <td className="px-3 py-2.5 text-[#475569] dark:text-[#cbd5e1]">{m.email}</td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => toggleManagerNotify(m.id)}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                              m.notify
                                ? 'bg-[#34C759]/15 text-[#1f8a3b] dark:text-[#34C759]'
                                : 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-[#94a3b8]'
                            }`}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            <span>{m.notify ? 'On' : 'Off'}</span>
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => removeManager(m.id)}
                            className="cursor-pointer text-[#FF453A] hover:opacity-80"
                            aria-label={`Remove ${m.name}`}
                          >
                            <Trash2 className="inline h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setManagerModalOpen(false)}
                className="cursor-pointer rounded-lg border border-slate-300 px-5 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-white/20 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
