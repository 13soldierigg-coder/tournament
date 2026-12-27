'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { UserProfile, UserRole, AuthSession, RegisterOrganizerData } from '@/types/auth';
import {
  getCurrentSession,
  signInWithQuickRole,
  signInWithEmail,
  signUpOrganizer,
  signInWithCourtPin,
  signInWithCourtPinAsync,
  signOut,
  subscribeToAuthState,
  type CourtPinLoginResult,
} from '@/lib/services/authService';
import { isSupabaseConfigured } from '@/lib/services/tournamentService';
import { profileFields } from '@/lib/account';
import { createClient } from '@/lib/supabase/client';

interface AuthContextType {
  user: UserProfile | null;
  session: AuthSession | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isOrganizer: boolean;
  isReferee: boolean;
  isAdmin: boolean;
  loginWithRole: (role: UserRole) => void;
  loginWithEmail: (
    email: string,
    password?: string
  ) => Promise<{ success: boolean; role?: UserRole; error?: string }>;
  loginWithCourtPin: (
    courtNumber: number,
    pin: string,
    tournamentId?: string
  ) => Promise<{
    success: boolean;
    tournamentSlug?: string;
    courtNumber?: number;
    error?: string;
  }>;
  registerOrganizer: (
    data: RegisterOrganizerData
  ) => Promise<{ success: boolean; error?: string; pendingApproval?: boolean }>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function toUserProfile(activeUser: SupabaseUser): UserProfile {
  const meta = profileFields(activeUser.user_metadata);
  const role: UserRole = (activeUser.app_metadata?.role as UserRole) || 'athlete';
  return {
    id: activeUser.id,
    email: activeUser.email || '',
    fullName: meta.full_name || meta.name || activeUser.email?.split('@')[0] || 'User',
    role,
    clubName: meta.club_name,
    phoneNumber: meta.phone,
    avatarUrl: meta.avatar_url,
    createdAt: activeUser.created_at,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let revision = 0;

    // 1. Initial hydration from local storage / cache
    const current = getCurrentSession();
    if (current) {
      setSession(current);
      setUser(current.user);
    }

    // 2. Synchronize with real Supabase Auth session if configured
    let supabaseUnsubscribe: (() => void) | undefined;
    if (isSupabaseConfigured()) {
      try {
        const supabase = createClient();
        supabase.auth
          .getSession()
          .then(async ({ data: { session: sbSession } }) => {
            if (!active || revision) return;
            if (sbSession?.user) {
              const initialProfile = toUserProfile(sbSession.user);
              setUser(initialProfile);
              setSession({
                user: initialProfile,
                token: sbSession.access_token,
                expiresAt: (sbSession.expires_at || 0) * 1000,
              });
              setIsLoading(false);

              try {
                const { data: freshData } = await supabase.auth.getUser();
                if (active && !revision && freshData?.user) {
                  const freshProfile = toUserProfile(freshData.user);
                  setUser(freshProfile);
                  setSession({
                    user: freshProfile,
                    token: sbSession.access_token,
                    expiresAt: (sbSession.expires_at || 0) * 1000,
                  });
                }
              } catch {
                // Keep cached session user if offline
              }
            } else {
              setIsLoading(false);
            }
          })
          .catch(() => {
            if (active) setIsLoading(false);
          });

        const { data: authListener } = supabase.auth.onAuthStateChange((_event, sbSession) => {
          if (!active) return;
          revision++;
          setIsLoading(false);
          if (sbSession) {
            const profile = toUserProfile(sbSession.user);
            setUser(profile);
            setSession({
              user: profile,
              token: sbSession.access_token,
              expiresAt: (sbSession.expires_at || 0) * 1000,
            });
          } else {
            // User signed out in another tab or expired
            const localSession = getCurrentSession();
            // If local session was not a demo account, clear it
            if (!localSession || !localSession.user.id.startsWith('user-')) {
              setUser(null);
              setSession(null);
            }
          }
        });

        supabaseUnsubscribe = () => {
          authListener?.subscription.unsubscribe();
        };
      } catch (err) {
        console.warn('Supabase AuthContext sync error:', err);
        setIsLoading(false);
      }
    } else {
      setIsLoading(false);
    }

    // 3. Subscribe to auth state updates from authService
    const unsubscribe = subscribeToAuthState((newSession) => {
      setSession(newSession);
      setUser(newSession ? newSession.user : null);
    });

    return () => {
      active = false;
      unsubscribe();
      if (supabaseUnsubscribe) supabaseUnsubscribe();
    };
  }, []);

  const loginWithRole = useCallback((role: UserRole) => {
    const sess = signInWithQuickRole(role);
    setSession(sess);
    setUser(sess.user);
  }, []);

  const loginWithEmailCallback = useCallback(async (email: string, password?: string) => {
    const res = await signInWithEmail(email, password);
    if (res.success && res.session) {
      setSession(res.session);
      setUser(res.session.user);
      return { success: true, role: res.session.user.role };
    }
    return { success: false, error: res.error || 'Đăng nhập thất bại' };
  }, []);

  const loginWithCourtPinCallback = useCallback(
    async (courtNumber: number, pin: string, tournamentId?: string) => {
      const res: CourtPinLoginResult = isSupabaseConfigured()
        ? await signInWithCourtPinAsync(courtNumber, pin, tournamentId)
        : signInWithCourtPin(courtNumber, pin);
      if (res.success && res.session) {
        setSession(res.session);
        setUser(res.session.user);
        return {
          success: true,
          role: res.session.user.role,
          tournamentSlug: res.tournamentSlug,
          courtNumber: res.courtNumber || courtNumber,
        };
      }
      return { success: false, error: res.error || 'Mã PIN sân không đúng' };
    },
    []
  );

  const registerOrganizerCallback = useCallback(async (data: RegisterOrganizerData) => {
    const res = await signUpOrganizer(data);
    if (res.success && res.pendingApproval) {
      return { success: true, pendingApproval: true };
    }
    if (res.success && res.session) {
      setSession(res.session);
      setUser(res.session.user);
      return { success: true, role: res.session.user.role };
    }
    return { success: false, error: res.error || 'Đăng ký thất bại' };
  }, []);

  const logout = useCallback(() => {
    signOut();
    setSession(null);
    setUser(null);
  }, []);

  const isAuthenticated = Boolean(user);
  const isOrganizer = Boolean(user && (user.role === 'organizer' || user.role === 'admin'));
  const isReferee = Boolean(user && (user.role === 'referee' || user.role === 'admin'));
  const isAdmin = Boolean(user && user.role === 'admin');

  const contextValue = useMemo<AuthContextType>(
    () => ({
      user,
      session,
      isLoading,
      isAuthenticated,
      isOrganizer,
      isReferee,
      isAdmin,
      loginWithRole,
      loginWithEmail: loginWithEmailCallback,
      loginWithCourtPin: loginWithCourtPinCallback,
      registerOrganizer: registerOrganizerCallback,
      logout,
    }),
    [
      user,
      session,
      isLoading,
      isAuthenticated,
      isOrganizer,
      isReferee,
      isAdmin,
      loginWithRole,
      loginWithEmailCallback,
      loginWithCourtPinCallback,
      registerOrganizerCallback,
      logout,
    ]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
