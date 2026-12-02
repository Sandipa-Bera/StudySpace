import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { authService, classifyAuthError } from '../services/auth.service';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';

export function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isPasswordRecovery } = useAuth();
  const { showToast } = useToast();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [checking, setChecking] = useState(true);
  const [ready, setReady] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    // 1. Check URL query/hash for explicit Supabase errors (expired/used link)
    const searchParams = new URLSearchParams(location.search);
    const hashParams = new URLSearchParams(
      location.hash.startsWith('#') ? location.hash.slice(1) : location.hash
    );

    const urlErr =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');

    if (urlErr) {
      setLinkError(
        `${urlErr.replace(/\+/g, ' ')}. Please request a new password reset link.`
      );
      setChecking(false);
      return;
    }

    // 2. Listen for PASSWORD_RECOVERY / SIGNED_IN events
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session)) {
        setReady(true);
        setChecking(false);
      }
    });

    // 3. Handle PKCE (?code=...) OR already-initialized recovery session
    const code = searchParams.get('code');
    if (code) {
      authService
        .exchangeCodeForSession(code)
        .then((session) => {
          if (!active) return;
          if (session) {
            setReady(true);
          } else {
            setLinkError('This password reset link is invalid or has expired.');
          }
          setChecking(false);
        })
        .catch((err) => {
          if (!active) return;
          setLinkError(classifyAuthError(err).message);
          setChecking(false);
        });
    } else {
      // Check if Supabase already processed the hash token before this component mounted
      supabase.auth.getSession().then(({ data }) => {
        if (!active) return;
        if (data.session || isPasswordRecovery) {
          setReady(true);
          setChecking(false);
        }
      });
    }

    // 4. Safety timeout so users never get stuck infinitely on "Verifying..."
    const timer = window.setTimeout(() => {
      if (!active) return;
      setChecking(false);
    }, 4500);

    return () => {
      active = false;
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [location.search, location.hash, isPasswordRecovery]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await authService.updatePassword(password);
      // Clear recovery session so the user signs in cleanly with their new password
      await authService.signOut().catch(() => {});
      setDone(true);
      showToast('Password updated! You can now sign in.');
    } catch (err) {
      setError(classifyAuthError(err).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">StudySpace</div>
        <p className="auth-tagline">Set a new password</p>

        {done ? (
          <div className="auth-status-panel">
            <div className="auth-status-icon success">
              <CheckCircle2 size={28} />
            </div>
            <h2 className="auth-status-heading">Password updated</h2>
            <p className="auth-status-text">
              Your password has been changed successfully. Sign in using your new password.
            </p>
            <button
              type="button"
              className="btn btn-primary auth-full-btn"
              onClick={() => navigate('/auth?mode=login', { replace: true })}
            >
              Sign in with new password
            </button>
          </div>
        ) : linkError || (!checking && !ready) ? (
          <div className="auth-status-panel">
            <div className="auth-status-icon error">
              <AlertCircle size={28} />
            </div>
            <h2 className="auth-status-heading">Reset link expired or invalid</h2>
            <p className="auth-status-text">
              {linkError ||
                'This password reset link is missing, expired, or has already been used.'}
            </p>
            <button
              type="button"
              className="btn btn-primary auth-full-btn"
              onClick={() => navigate('/auth?mode=forgot', { replace: true })}
            >
              Request a new reset link
            </button>
            <button
              type="button"
              className="btn btn-ghost auth-full-btn"
              style={{ marginTop: '0.5rem' }}
              onClick={() => navigate('/auth?mode=login', { replace: true })}
            >
              Back to Sign In
            </button>
          </div>
        ) : checking ? (
          <div className="auth-center-state">
            <Loader2 size={24} className="auth-spin" />
            <p className="auth-helper-copy" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
              Verifying your reset link…
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <div className="form-group">
              <label className="form-label" htmlFor="new-password">
                New password
              </label>
              <div className="auth-pw-wrap">
                <input
                  id="new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="form-input auth-pw-input"
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  autoFocus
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

            <div className="form-group">
              <label className="form-label" htmlFor="confirm-password">
                Confirm new password
              </label>
              <div className="auth-pw-wrap">
                <input
                  id="confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="form-input auth-pw-input"
                  placeholder="Re-enter your new password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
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
              {confirm && password !== confirm && (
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
              <span>{loading ? 'Updating password…' : 'Update password'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
