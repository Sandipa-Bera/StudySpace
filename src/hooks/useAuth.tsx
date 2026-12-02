import React, { createContext, useContext, useEffect, useState } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { pushNotificationsService } from '../services/pushNotifications.service';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isPasswordRecovery: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  loading: true,
  isPasswordRecovery: false,
  signOut: async () => {},
});

function hasRecoveryUrlSignal(): boolean {
  if (typeof window === 'undefined') return false;
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(
    window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash
  );
  return search.get('type') === 'recovery' || hash.get('type') === 'recovery';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(() => hasRecoveryUrlSignal());

  useEffect(() => {
    let mounted = true;

    // 1. Hydrate any persisted session immediately (works reliably across refreshes & APK restarts)
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) {
          console.warn('[AuthProvider] getSession warning:', error.message);
        }
        setSession(data.session ?? null);
        setUser(data.session?.user ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    // 2. Keep auth state synchronized on login, logout, token refresh, and recovery
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
      }
      setSession(newSession);
      setUser((prev) => {
        const nextUser = newSession?.user ?? null;
        if (
          prev &&
          nextUser &&
          prev.id === nextUser.id &&
          prev.email === nextUser.email &&
          prev.updated_at === nextUser.updated_at
        ) {
          return prev;
        }
        return nextUser;
      });
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Globally register & keep device FCM push token updated for the signed-in user
  useEffect(() => {
    if (!user?.id) {
      delete window.__onAndroidFcmToken;
      return;
    }

    pushNotificationsService.syncPushRegistration(user.id).catch(() => {});

    window.__onAndroidFcmToken = (token: string) => {
      if (token && user?.id) {
        pushNotificationsService
          .saveDeviceToken(user.id, 'android_fcm', token, 'Android WebView APK')
          .catch(() => {});
      }
    };

    return () => {
      delete window.__onAndroidFcmToken;
    };
  }, [user?.id]);

  const signOut = async () => {
    await pushNotificationsService.unregisterCurrentDeviceToken();
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setIsPasswordRecovery(false);
    setSession(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, isPasswordRecovery, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
