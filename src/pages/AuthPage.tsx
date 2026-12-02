import React, { useEffect, useRef, useState } from 'react';
import type { EmailOtpType } from '@supabase/supabase-js';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Eye,
  EyeOff,
  MailCheck,
  AlertCircle,
  Loader2,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
import {
  authService,
  classifyAuthError,
  isValidEmail,
} from '../services/auth.service';
import { useToast } from '../hooks/useToast';

type AuthMode = 'login' | 'signup' | 'forgot' | 'resend';

const RESET_COOLDOWN_KEY = 'studyspace_pw_reset_cooldown_until';
const RESEND_COOLDOWN_KEY = 'studyspace_verify_resend_cooldown_until';

function readCooldown(key: string): number {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return 0;
    const until = Number(raw);
    if (!Number.isFinite(until)) return 0;
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  } catch {
    return 0;
  }
}

function saveCooldown(key: string, seconds: number): void {
  try {
    if (seconds <= 0) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, String(Date.now() + seconds * 1000));
    }
  } catch {
    // Ignore storage unavailability
  }
}

function parseUrlAuthError(search: string, hash: string): { code: string; description: string } | null {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const errCode = searchParams.get('error_code') || hashParams.get('error_code') || '';
  const errDesc =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error') ||
    '';
  if (!errCode && !errDesc) return null;
  return {
    code: errCode,
    description: errDesc.replace(/\+/g, ' '),
  };
}

export function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();

  const initialModeParam = searchParams.get('mode');
  const [mode, setMode] = useState<AuthMode>(
    initialModeParam === 'signup'
      ? 'signup'
      : initialModeParam === 'forgot'
      ? 'forgot'
      : initialModeParam === 'resend'
      ? 'resend'
      : 'login'
  );

  // Form fields
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // State
  const [loading, setLoading] = useState(false);
  const [verifyingCallback, setVerifyingCallback] = useState(false);
  const [error, setError] = useState('');
  const [verifiedNotice, setVerifiedNotice] = useState('');
  const [unverifiedEmail, setUnverifiedEmail] = useState('');
  const [offerResendAction, setOfferResendAction] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [forgotSentEmail, setForgotSentEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(() => readCooldown(RESEND_COOLDOWN_KEY));
  const [forgotCooldown, setForgotCooldown] = useState(() => readCooldown(RESET_COOLDOWN_KEY));
  const processedCallbackRef = useRef<string | null>(null);

  // Sync mode if navigated via ?mode=forgot, ?mode=signup, or ?mode=resend
  useEffect(() => {
    const m = searchParams.get('mode');
    if (m === 'forgot' || m === 'signup' || m === 'login' || m === 'resend') {
      setMode(m);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Cooldown timer for resend verification email
  useEffect(() => {
    if (resendCooldown <= 0) {
      saveCooldown(RESEND_COOLDOWN_KEY, 0);
      return;
    }
    const t = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  // Cooldown timer for forgot-password requests (prevents accidental double/spam calls)
  useEffect(() => {
    if (forgotCooldown <= 0) {
      saveCooldown(RESET_COOLDOWN_KEY, 0);
      return;
    }
    const t = window.setTimeout(() => setForgotCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [forgotCooldown]);

  // Handle /auth/callback across all Supabase email verification flows:
  // 1) URL errors (?error=... / #error_description=...)
  // 2) Email OTP template links (?token_hash=...&type=signup|email|magiclink)
  // 3) PKCE code exchange (?code=...) without double-exchanging in StrictMode
  // 4) Implicit hash tokens (#access_token=...)
  useEffect(() => {
    const callbackSig = `${location.pathname}|${location.search}|${location.hash}`;
    if (processedCallbackRef.current === callbackSig) return;

    const urlError = parseUrlAuthError(location.search, location.hash);
    const search = new URLSearchParams(location.search);
    const hash = new URLSearchParams(
      location.hash.startsWith('#') ? location.hash.slice(1) : location.hash
    );

    const tokenHash = search.get('token_hash');
    const otpType = (search.get('type') || 'signup') as EmailOtpType;
    const code = search.get('code');
    const hasAccessToken = Boolean(hash.get('access_token'));

    if (!urlError && !tokenHash && !code && !hasAccessToken) {
      return;
    }

    processedCallbackRef.current = callbackSig;

    const cleanAuthUrl = () => {
      try {
        window.history.replaceState({}, '', '/auth');
      } catch {
        // Ignore history errors
      }
    };

    if (urlError) {
      const info = classifyAuthError({
        code: urlError.code,
        message: urlError.description,
      });
      setError(info.message);
      setOfferResendAction(true);
      cleanAuthUrl();
      return;
    }

    if (tokenHash) {
      setVerifyingCallback(true);
      authService
        .verifyEmailOtp(tokenHash, otpType)
        .then(({ user: verifiedUser, session }) => {
          cleanAuthUrl();
          if (session) {
            showToast('Email verified! Your account is now active.');
            navigate('/', { replace: true });
            return;
          }
          if (verifiedUser) {
            setMode('login');
            setEmail(verifiedUser.email || '');
            setVerifiedNotice('Your email has been verified! You can now sign in with your password.');
            setError('');
          } else {
            setError('Verification completed without user details. Please try signing in.');
          }
          setVerifyingCallback(false);
        })
        .catch((err) => {
          cleanAuthUrl();
          setError(classifyAuthError(err).message);
          setOfferResendAction(true);
          setVerifyingCallback(false);
        });
      return;
    }

    if (code) {
      setVerifyingCallback(true);
      // Check getSession first because detectSessionInUrl: true may have exchanged the code on boot
      authService
        .getSession()
        .then(async (existingSession) => {
          if (existingSession) return existingSession;
          return authService.exchangeCodeForSession(code);
        })
        .then((session) => {
          cleanAuthUrl();
          if (session) {
            showToast('Email verified! Welcome to StudySpace.');
            navigate('/', { replace: true });
          } else {
            setError(
              'Unable to complete email verification session. If you opened this link in another browser, sign in or request a fresh verification email.'
            );
            setOfferResendAction(true);
            setVerifyingCallback(false);
          }
        })
        .catch((err) => {
          cleanAuthUrl();
          setError(classifyAuthError(err).message);
          setOfferResendAction(true);
          setVerifyingCallback(false);
        });
      return;
    }

    if (hasAccessToken) {
      setVerifyingCallback(true);
      authService
        .getSession()
        .then((session) => {
          cleanAuthUrl();
          if (session) {
            showToast('Email verified! Welcome to StudySpace.');
            navigate('/', { replace: true });
          } else {
            setVerifyingCallback(false);
          }
        })
        .catch(() => {
          cleanAuthUrl();
          setVerifyingCallback(false);
        });
    }
  }, [location.pathname, location.search, location.hash, navigate, showToast]);

  const switchMode = (next: AuthMode) => {
    if (loading || resending) return;
    setMode(next);
    setError('');
    setVerifiedNotice('');
    setUnverifiedEmail('');
    setOfferResendAction(false);
    setPendingVerificationEmail('');
    setForgotSentEmail('');
    setShowPassword(false);
    setShowConfirm(false);
    setPassword('');
    setConfirmPassword('');
  };

  const handleResendVerification = async (targetEmail: string): Promise<boolean> => {
    const cleanEmail = targetEmail.trim();
    if (!isValidEmail(cleanEmail)) {
      setError('Please enter a valid email address.');
      return false;
    }
    if (resending || resendCooldown > 0) return false;
    setResending(true);
    setError('');
    try {
      await authService.resendConfirmationEmail(cleanEmail);
      const wait = 60;
      saveCooldown(RESEND_COOLDOWN_KEY, wait);
      setResendCooldown(wait);
      showToast('Verification email sent! Please check your inbox and spam folder.');
      return true;
    } catch (err) {
      const info = classifyAuthError(err);
      setError(info.message);
      if (info.code === 'rate_limited') {
        const wait = info.retryAfterSeconds || 60;
        saveCooldown(RESEND_COOLDOWN_KEY, wait);
        setResendCooldown(wait);
      }
      return false;
    } finally {
      setResending(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    setUnverifiedEmail('');

    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      await authService.signIn(cleanEmail, password);
      showToast('Welcome back!');
      navigate('/', { replace: true });
    } catch (err) {
      const info = classifyAuthError(err);
      setError(info.message);
      if (info.code === 'email_not_confirmed') {
        setUnverifiedEmail(cleanEmail);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const outcome = await authService.signUp(cleanEmail, password, displayName);

      if (outcome.status === 'already_registered') {
        setError(
          'An account with this email already exists. Please sign in or reset your password.'
        );
        return;
      }

      if (outcome.status === 'confirmation_required') {
        setPendingVerificationEmail(outcome.email);
        setPassword('');
        setConfirmPassword('');
        return;
      }

      if (outcome.status === 'signed_in') {
        showToast('Account created! Welcome to StudySpace.');
        navigate('/', { replace: true });
      }
    } catch (err) {
      setError(classifyAuthError(err).message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || forgotCooldown > 0) return;
    setError('');

    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);
    try {
      await authService.requestPasswordReset(cleanEmail);
      saveCooldown(RESET_COOLDOWN_KEY, 60);
      setForgotCooldown(60);
      // Never disclose whether the account exists
      setForgotSentEmail(cleanEmail);
    } catch (err) {
      const info = classifyAuthError(err);
      setError(info.message);
      if (info.code === 'rate_limited') {
        const wait = info.retryAfterSeconds || 60;
        saveCooldown(RESET_COOLDOWN_KEY, wait);
        setForgotCooldown(wait);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await handleResendVerification(email);
    if (ok) {
      setPendingVerificationEmail(email.trim().toLowerCase());
    }
  };

  if (verifyingCallback) {
    return (
      <div className="auth-page">
        <div className="auth-card auth-center-state">
          <Loader2 size={28} className="auth-spin" />
          <h1 className="auth-brand" style={{ marginTop: '0.75rem' }}>
            Verifying your account…
          </h1>
          <p className="auth-tagline" style={{ marginBottom: 0 }}>
            Please wait a moment while we complete verification.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">StudySpace</div>
        <p className="auth-tagline">
          {mode === 'login'
            ? 'Sign in to your personal space'
            : mode === 'signup'
            ? 'Create your personal account'
            : mode === 'resend'
            ? 'Resend email verification'
            : 'Reset your password'}
        </p>

        {/* Mode Switcher Tabs (Sign In / Create Account) */}
        {mode !== 'forgot' && mode !== 'resend' && !pendingVerificationEmail && (
          <div className="auth-mode-tabs" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-mode-tab${mode === 'login' ? ' active' : ''}`}
              onClick={() => switchMode('login')}
              disabled={loading}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={`auth-mode-tab${mode === 'signup' ? ' active' : ''}`}
              onClick={() => switchMode('signup')}
              disabled={loading}
            >
              Create Account
            </button>
          </div>
        )}

        {/* ── Screen: Email Confirmation Pending ───────────────── */}
        {pendingVerificationEmail ? (
          <div className="auth-status-panel">
            <div className="auth-status-icon">
              <MailCheck size={28} />
            </div>
            <h2 className="auth-status-heading">Verify your email address</h2>
            <p className="auth-status-text">
              We sent a verification link to <strong>{pendingVerificationEmail}</strong>. Open the
              link in your inbox (or spam folder) to activate your account before signing in.
            </p>

            {error && (
              <div className="auth-alert error" role="alert">
                <AlertCircle size={15} />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              className="btn btn-secondary auth-full-btn"
              onClick={() => handleResendVerification(pendingVerificationEmail)}
              disabled={resending || resendCooldown > 0}
            >
              {resending
                ? 'Sending…'
                : resendCooldown > 0
                ? `Resend email in ${resendCooldown}s`
                : 'Resend verification email'}
            </button>

            <button
              type="button"
              className="btn btn-primary auth-full-btn"
              style={{ marginTop: '0.6rem' }}
              onClick={() => switchMode('login')}
            >
              Go to Sign In
            </button>
          </div>
        ) : mode === 'resend' ? (
          /* ── Screen: Resend Verification Email ────────────────── */
          <form onSubmit={handleResendFormSubmit} noValidate>
            <p className="auth-helper-copy">
              Enter your registered email address to receive a fresh verification link.
            </p>

            <div className="form-group">
              <label className="form-label" htmlFor="resend-email">
                Email address
              </label>
              <input
                id="resend-email"
                type="email"
                autoComplete="email"
                className="form-input"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
              />
            </div>

            {error && (
              <div className="auth-alert error" role="alert">
                <AlertCircle size={15} />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary auth-full-btn"
              disabled={resending || resendCooldown > 0}
            >
              {resending && <Loader2 size={16} className="auth-spin" />}
              <span>
                {resending
                  ? 'Sending verification email…'
                  : resendCooldown > 0
                  ? `Wait ${resendCooldown}s before resending`
                  : 'Resend verification email'}
              </span>
            </button>

            <button
              type="button"
              className="auth-back-link"
              onClick={() => switchMode('login')}
              disabled={resending}
            >
              <ArrowLeft size={14} /> Back to Sign In
            </button>
          </form>
        ) : mode === 'forgot' ? (
          /* ── Screen: Forgot Password ──────────────────────────── */
          forgotSentEmail ? (
            <div className="auth-status-panel">
              <div className="auth-status-icon success">
                <CheckCircle2 size={28} />
              </div>
              <h2 className="auth-status-heading">Check your inbox</h2>
              <p className="auth-status-text">
                If an account exists for <strong>{forgotSentEmail}</strong>, a password-reset link
                has been sent.
              </p>
              <button
                type="button"
                className="btn btn-primary auth-full-btn"
                onClick={() => switchMode('login')}
              >
                Back to Sign In
              </button>
            </div>
          ) : (
            <form onSubmit={handleForgotSubmit} noValidate>
              <p className="auth-helper-copy">
                Enter your registered email address and we’ll send you a link to reset your password.
              </p>

              <div className="form-group">
                <label className="form-label" htmlFor="fp-email">
                  Email address
                </label>
                <input
                  id="fp-email"
                  type="email"
                  autoComplete="email"
                  className="form-input"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              {error && (
                <div className="auth-alert error" role="alert">
                  <AlertCircle size={15} />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary auth-full-btn"
                disabled={loading || forgotCooldown > 0}
              >
                {loading && <Loader2 size={16} className="auth-spin" />}
                <span>
                  {loading
                    ? 'Sending reset link…'
                    : forgotCooldown > 0
                    ? `Wait ${forgotCooldown}s before retrying`
                    : 'Send reset link'}
                </span>
              </button>

              <button
                type="button"
                className="auth-back-link"
                onClick={() => switchMode('login')}
                disabled={loading}
              >
                <ArrowLeft size={14} /> Back to Sign In
              </button>
            </form>
          )
        ) : mode === 'signup' ? (
          /* ── Screen: Create Account ───────────────────────────── */
          <form onSubmit={handleSignUpSubmit} noValidate>
            <div className="form-group">
              <label className="form-label" htmlFor="signup-name">
                Name <span className="auth-optional">(optional)</span>
              </label>
              <input
                id="signup-name"
                type="text"
                autoComplete="name"
                className="form-input"
                placeholder="Your display name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="signup-email">
                Email address
              </label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                className="form-input"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="signup-password">
                Password
              </label>
              <div className="auth-pw-wrap">
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="form-input auth-pw-input"
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                />
                <button
                  type="button"
                  className="auth-pw-toggle"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <span className="auth-field-hint">Must be at least 6 characters.</span>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="signup-confirm">
                Confirm password
              </label>
              <div className="auth-pw-wrap">
                <input
                  id="signup-confirm"
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="form-input auth-pw-input"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                />
                <button
                  type="button"
                  className="auth-pw-toggle"
                  aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                  onClick={() => setShowConfirm((v) => !v)}
                >
                  {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {confirmPassword && password !== confirmPassword && (
                <span className="auth-field-error">Passwords do not match.</span>
              )}
            </div>

            {error && (
              <div className="auth-alert error" role="alert">
                <AlertCircle size={15} />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary auth-full-btn"
              disabled={loading}
            >
              {loading && <Loader2 size={16} className="auth-spin" />}
              <span>{loading ? 'Creating Account…' : 'Create Account'}</span>
            </button>

            <p className="auth-switch">
              Already have an account?{' '}
              <button type="button" onClick={() => switchMode('login')}>
                Sign In
              </button>
            </p>
          </form>
        ) : (
          /* ── Screen: Sign In ──────────────────────────────────── */
          <form onSubmit={handleLoginSubmit} noValidate>
            <div className="form-group">
              <label className="form-label" htmlFor="login-email">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                className="form-input"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="form-group">
              <div className="auth-label-row">
                <label className="form-label" htmlFor="login-password" style={{ margin: 0 }}>
                  Password
                </label>
                <button
                  type="button"
                  className="auth-forgot-link"
                  onClick={() => switchMode('forgot')}
                  disabled={loading}
                >
                  Forgot password?
                </button>
              </div>
              <div className="auth-pw-wrap">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="form-input auth-pw-input"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="auth-pw-toggle"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {verifiedNotice && (
              <div className="auth-alert success" role="status">
                <CheckCircle2 size={15} />
                <span>{verifiedNotice}</span>
              </div>
            )}

            {error && (
              <div className="auth-alert error" role="alert">
                <AlertCircle size={15} />
                <div style={{ flex: 1 }}>
                  <div>{error}</div>
                  {unverifiedEmail && (
                    <button
                      type="button"
                      className="auth-inline-action"
                      onClick={() => handleResendVerification(unverifiedEmail)}
                      disabled={resending || resendCooldown > 0}
                    >
                      {resending
                        ? 'Sending…'
                        : resendCooldown > 0
                        ? `Resend again in ${resendCooldown}s`
                        : 'Resend verification email'}
                    </button>
                  )}
                  {offerResendAction && !unverifiedEmail && (
                    <button
                      type="button"
                      className="auth-inline-action"
                      onClick={() => switchMode('resend')}
                    >
                      Request a fresh verification email
                    </button>
                  )}
                </div>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary auth-full-btn"
              disabled={loading}
            >
              {loading && <Loader2 size={16} className="auth-spin" />}
              <span>{loading ? 'Signing in…' : 'Sign In'}</span>
            </button>

            <p className="auth-switch">
              Don’t have an account?{' '}
              <button type="button" onClick={() => switchMode('signup')}>
                Create Account
              </button>
            </p>
            <p className="auth-switch" style={{ marginTop: '0.45rem' }}>
              Account unverified?{' '}
              <button type="button" onClick={() => switchMode('resend')}>
                Resend verification link
              </button>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
