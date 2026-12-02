import type { EmailOtpType, Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

export type SignUpOutcome =
  | { status: 'signed_in'; user: User; session: Session }
  | { status: 'confirmation_required'; user: User; email: string }
  | { status: 'already_registered'; email: string };

export interface AuthErrorInfo {
  message: string;
  code:
    | 'invalid_credentials'
    | 'email_not_confirmed'
    | 'user_not_found'
    | 'already_registered'
    | 'weak_password'
    | 'invalid_email'
    | 'expired_or_invalid_link'
    | 'rate_limited'
    | 'smtp_error'
    | 'network'
    | 'unknown';
  retryAfterSeconds?: number;
  isEmailRateLimit?: boolean;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim());
}

export function classifyAuthError(err: unknown): AuthErrorInfo {
  const raw = err as {
    message?: string;
    msg?: string;
    error_description?: string;
    code?: string;
    error_code?: string;
    status?: number;
  };
  const msg = (raw?.message || raw?.msg || raw?.error_description || String(err || '')).trim();
  const lower = msg.toLowerCase();
  const code = (raw?.code || raw?.error_code || '').toLowerCase();

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed')
  ) {
    return {
      code: 'network',
      message: 'Network error. Please check your internet connection and try again.',
    };
  }

  if (
    code === 'email_not_confirmed' ||
    lower.includes('email not confirmed') ||
    lower.includes('confirm your email')
  ) {
    return {
      code: 'email_not_confirmed',
      message:
        'Your email address has not been confirmed yet. Open the verification link in your inbox or request a new verification email below.',
    };
  }

  if (
    code === 'user_not_found' ||
    lower.includes('user not found') ||
    lower.includes('email not found') ||
    lower.includes('no user found')
  ) {
    return {
      code: 'user_not_found',
      message:
        'Account not found for this email address. Please check the email spelling or create a new account.',
    };
  }

  if (
    code === 'otp_expired' ||
    code === 'flow_state_not_found' ||
    code === 'flow_state_expired' ||
    code === 'bad_oauth_callback' ||
    lower.includes('link is invalid') ||
    lower.includes('has expired') ||
    lower.includes('token has expired') ||
    lower.includes('code verifier')
  ) {
    return {
      code: 'expired_or_invalid_link',
      message:
        'This verification link is invalid or has expired (or was opened in a different browser session). Please request a fresh verification email below.',
    };
  }

  if (
    code === 'invalid_credentials' ||
    lower.includes('invalid login credentials') ||
    lower.includes('invalid email or password')
  ) {
    return {
      code: 'invalid_credentials',
      message:
        'Incorrect password or unrecognized credentials. Please double-check your password and email, or reset your password if needed.',
    };
  }

  if (
    code === 'user_already_exists' ||
    lower.includes('user already registered') ||
    lower.includes('already been registered') ||
    lower.includes('already exists')
  ) {
    return {
      code: 'already_registered',
      message: 'An account with this email is already registered. Please sign in instead.',
    };
  }

  if (code === 'weak_password' || lower.includes('password should be')) {
    return {
      code: 'weak_password',
      message: msg || 'Password does not meet security requirements (at least 6 characters).',
    };
  }

  if (code === 'validation_failed' || lower.includes('unable to validate email')) {
    return {
      code: 'invalid_email',
      message: 'Please enter a valid email address.',
    };
  }

  if (
    code === 'over_email_send_rate_limit' ||
    lower.includes('email rate limit')
  ) {
    return {
      code: 'rate_limited',
      isEmailRateLimit: true,
      retryAfterSeconds: 60,
      message:
        'Email sending limit reached on Supabase Auth (built-in email is capped at 2 emails/hour across all signups and resets). Please wait before retrying, or configure custom SMTP in Supabase.',
    };
  }

  if (
    raw?.status === 429 ||
    code === 'over_request_rate_limit' ||
    lower.includes('rate limit') ||
    lower.includes('security purposes') ||
    lower.includes('too many requests')
  ) {
    const match = msg.match(/(\d+)\s*seconds?/i);
    const waitSeconds = match ? Number(match[1]) : 60;
    return {
      code: 'rate_limited',
      retryAfterSeconds: Number.isFinite(waitSeconds) && waitSeconds > 0 ? waitSeconds : 60,
      message: match
        ? `Too many requests. For security, please wait ${waitSeconds} seconds before trying again.`
        : 'Too many requests. Please wait at least 60 seconds before trying again.',
    };
  }

  if (
    lower.includes('error sending') ||
    lower.includes('smtp') ||
    code === 'unexpected_failure'
  ) {
    return {
      code: 'smtp_error',
      message:
        'Email delivery failed on the authentication server. Check Supabase SMTP / Auth email configuration and logs.',
    };
  }

  return {
    code: 'unknown',
    message: msg || 'Something went wrong. Please try again.',
  };
}

export const authService = {
  async signUp(
    email: string,
    password: string,
    displayName?: string
  ): Promise<SignUpOutcome> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = (displayName || '').trim();

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: cleanName ? { display_name: cleanName } : undefined,
      },
    });

    if (error) {
      throw error;
    }

    // Supabase returns a user with empty `identities` (and no session) when an email
    // is already registered and email confirmation / anti-enumeration is enabled.
    if (
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      return { status: 'already_registered', email: cleanEmail };
    }

    if (data.session && data.user) {
      return {
        status: 'signed_in',
        user: data.user,
        session: data.session,
      };
    }

    if (data.user) {
      return {
        status: 'confirmation_required',
        user: data.user,
        email: cleanEmail,
      };
    }

    throw new Error('Account creation did not return a valid response. Please try again.');
  },

  async resendConfirmationEmail(email: string): Promise<void> {
    const cleanEmail = email.trim().toLowerCase();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: cleanEmail,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) throw error;
  },

  async signIn(
    email: string,
    password: string
  ): Promise<{ user: User; session: Session }> {
    const cleanEmail = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error) throw error;
    if (!data.session || !data.user) {
      throw new Error('Sign in succeeded without an active session. Please try again.');
    }
    return { user: data.user, session: data.session };
  },

  async signOut(): Promise<void> {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  },

  async getSession(): Promise<Session | null> {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return data.session;
  },

  async requestPasswordReset(email: string): Promise<void> {
    const cleanEmail = email.trim().toLowerCase();
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw error;
  },

  async updatePassword(newPassword: string): Promise<void> {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
  },

  async exchangeCodeForSession(code: string): Promise<Session | null> {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return data.session;
  },

  async verifyEmailOtp(
    tokenHash: string,
    type: EmailOtpType = 'signup'
  ): Promise<{ user: User | null; session: Session | null }> {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (error) throw error;
    return { user: data.user ?? null, session: data.session ?? null };
  },
};
