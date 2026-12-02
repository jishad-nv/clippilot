import React, { createContext, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { UserPreferences, UserProfile } from '../types/models';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  isVerified: boolean;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<{ verificationSent: boolean }>;
  loginWithGoogle: () => Promise<void>;
  linkGoogleAccount: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<boolean>;
  updateAccountProfile: (name: string, profileImage: string) => Promise<void>;
  updateUserPreferences: (prefs: UserPreferences) => Promise<void>;
  deleteAccount: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const GUEST_USER = {
  uid: 'guest-creator-user',
  displayName: 'ClipPilot Creator',
  email: 'creator@clippilot.ai',
  emailVerified: true,
  photoURL: '',
} as unknown as User;

const GUEST_PROFILE: UserProfile = {
  uid: 'guest-creator-user',
  name: 'ClipPilot Creator',
  email: 'creator@clippilot.ai',
  profileImage: '',
  preferences: {
    defaultClipDuration: 30,
    defaultExportFormat: 'YouTube Shorts',
    defaultCaptionLanguage: 'English',
    defaultCaptionStyle: 'Minimal White',
  },
  createdAt: new Date().toISOString(),
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user] = useState<User | null>(GUEST_USER);
  const [profile] = useState<UserProfile | null>(GUEST_PROFILE);
  const [loading] = useState(false);

  const noop = async () => {};

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        isVerified: true,
        loginWithEmail: noop,
        registerWithEmail: async () => ({ verificationSent: true }),
        loginWithGoogle: noop,
        linkGoogleAccount: noop,
        sendPasswordReset: noop,
        resendVerificationEmail: noop,
        refreshAuthUser: async () => true,
        updateAccountProfile: noop,
        updateUserPreferences: noop,
        deleteAccount: noop,
        logout: noop,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
