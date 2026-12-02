import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  deleteAllUserFirestoreData,
  ensureUserProfile,
  updateUserPreferencesDoc,
  updateUserProfileDoc,
} from '../services/firestoreService';
import { deleteBackendAccountData } from '../services/uploadService';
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

export function mapAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing authentication.';
    case 'auth/provider-already-linked':
      return 'A Google account is already connected to this profile.';
    case 'auth/credential-already-in-use':
      return 'That Google account is already linked to another ClipPilot AI user.';
    case 'auth/requires-recent-login':
      return 'For security, please sign out and sign back in right before deleting your account.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled yet in your Firebase Console (Authentication → Sign-in method). Enable Email/Password or Google Sign-In in Firebase Console to use it.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser && firebaseUser.emailVerified) {
        try {
          const userDoc = await ensureUserProfile({
            uid: firebaseUser.uid,
            displayName: firebaseUser.displayName,
            email: firebaseUser.email,
            photoURL: firebaseUser.photoURL,
          });
          setProfile(userDoc);
        } catch (err) {
          console.error('Failed to sync user profile:', err);
        }
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const loginWithEmail = async (email: string, password: string) => {
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (error) {
      throw new Error(mapAuthError(error));
    }
  };

  const registerWithEmail = async (name: string, email: string, password: string) => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await sendEmailVerification(cred.user);
      return { verificationSent: true };
    } catch (error) {
      throw new Error(mapAuthError(error));
    }
  };

  const loginWithGoogle = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (error) {
      throw new Error(mapAuthError(error));
    }
  };

  const linkGoogleAccount = async () => {
    if (!auth.currentUser) throw new Error('Authentication required.');
    try {
      const provider = new GoogleAuthProvider();
      const res = await linkWithPopup(auth.currentUser, provider);
      setUser(res.user);
    } catch (error) {
      throw new Error(mapAuthError(error));
    }
  };

  const sendPasswordReset = async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (error) {
      throw new Error(mapAuthError(error));
    }
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) throw new Error('No active session.');
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (error) {
      throw new Error(mapAuthError(error));
    }
  };

  const refreshAuthUser = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const refreshed = auth.currentUser;
    setUser(refreshed);
    if (refreshed.emailVerified) {
      const userDoc = await ensureUserProfile({
        uid: refreshed.uid,
        displayName: refreshed.displayName,
        email: refreshed.email,
        photoURL: refreshed.photoURL,
      });
      setProfile(userDoc);
      return true;
    }
    return false;
  };

  const updateAccountProfile = async (name: string, profileImage: string) => {
    if (!auth.currentUser) throw new Error('Authentication required.');
    await updateProfile(auth.currentUser, {
      displayName: name.trim(),
      photoURL: profileImage.trim() || null,
    });
    if (auth.currentUser.emailVerified) {
      await updateUserProfileDoc(auth.currentUser.uid, { name, profileImage });
      const refreshedProfile = await ensureUserProfile({
        uid: auth.currentUser.uid,
        displayName: name.trim(),
        email: auth.currentUser.email,
        photoURL: profileImage.trim() || null,
      });
      setProfile(refreshedProfile);
    }
  };

  const updateUserPreferences = async (prefs: UserPreferences) => {
    if (!auth.currentUser || !auth.currentUser.emailVerified) {
      throw new Error('Verified authentication required.');
    }
    await updateUserPreferencesDoc(auth.currentUser.uid, prefs);
    setProfile((prev) => (prev ? { ...prev, preferences: prefs } : prev));
  };

  const deleteAccount = async () => {
    if (!auth.currentUser) throw new Error('Authentication required.');
    const uid = auth.currentUser.uid;
    try {
      await deleteBackendAccountData().catch(() => {});
      await deleteAllUserFirestoreData(uid);
      await deleteUser(auth.currentUser);
      setProfile(null);
      setUser(null);
    } catch (error) {
      throw new Error(mapAuthError(error));
    }
  };

  const logout = async () => {
    await signOut(auth);
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        isVerified: Boolean(user?.emailVerified),
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        linkGoogleAccount,
        sendPasswordReset,
        resendVerificationEmail,
        refreshAuthUser,
        updateAccountProfile,
        updateUserPreferences,
        deleteAccount,
        logout,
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
