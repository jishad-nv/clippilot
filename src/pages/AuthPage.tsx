import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2, Mail, RefreshCw } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../contexts/AuthContext';

type AuthMode = 'login' | 'register' | 'reset';

export const AuthPage: React.FC = () => {
  const {
    user,
    isVerified,
    loginWithEmail,
    registerWithEmail,
    loginWithGoogle,
    sendPasswordReset,
    resendVerificationEmail,
    refreshAuthUser,
    logout,
  } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTarget = searchParams.get('redirect') || '/dashboard';

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (user && isVerified) {
      navigate(redirectTarget, { replace: true });
    }
  }, [user, isVerified, navigate, redirectTarget]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim()) {
      setError('Email address is required.');
      return;
    }

    if (mode !== 'reset' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'register' && !name.trim()) {
      setError('Full name is required to create your account.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await loginWithEmail(email, password);
      } else if (mode === 'register') {
        await registerWithEmail(name, email, password);
        setNotice(
          'Account created. Check your inbox and click the verification link before entering the dashboard.'
        );
      } else {
        await sendPasswordReset(email);
        setNotice('Password reset instructions have been sent to your email address.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckVerification = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const verified = await refreshAuthUser();
      if (verified) {
        navigate(redirectTarget, { replace: true });
      } else {
        setError('Your email is still unverified. Click the link in your inbox, then check again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh verification status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await resendVerificationEmail();
      setNotice('Verification email resent. Please check your inbox and spam folder.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend verification email.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0D17] text-[#F8FAFC]">
      <header className="border-b border-white/10 px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <Link to="/">
            <BrandLogo />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-[#94A3B8] hover:text-[#F8FAFC] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Home
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-12 sm:px-8">
        <div className="grid w-full grid-cols-1 overflow-hidden rounded-xl border border-white/10 bg-[#121626] lg:grid-cols-12">
          {/* Left Editorial Column */}
          <div className="hidden flex-col justify-between border-r border-white/10 bg-[#0B0D17]/50 p-10 lg:col-span-5 lg:flex">
            <div>
              <p className="text-xs font-medium text-[#38BDF8]">ClipPilot AI Studio</p>
              <h1 className="mt-3 font-display text-2xl font-bold text-[#F8FAFC]">
                Secure workspace for your long-form video library
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[#94A3B8]">
                Every project, uploaded video, and clip timeline is protected by Firebase
                Authentication and per-user Firestore access rules.
              </p>
            </div>

            <div className="space-y-4 border-t border-white/10 pt-6 text-sm text-[#94A3B8]">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
                <span>Resumable uploads for MP4, MOV, WEBM, and M4V files</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
                <span>YouTube Shorts & Instagram Reels target templates</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
                <span>Multilingual caption presets & Phase 2 AI job queue</span>
              </div>
            </div>
          </div>

          {/* Right Form Column */}
          <div className="p-6 sm:p-10 lg:col-span-7">
            {user && !isVerified ? (
              <div className="space-y-5">
                <div className="flex items-center gap-3 text-[#38BDF8]">
                  <Mail className="h-6 w-6" />
                  <h2 className="font-display text-xl font-bold text-[#F8FAFC]">
                    Verify your email address
                  </h2>
                </div>
                <p className="text-sm leading-relaxed text-[#94A3B8]">
                  Signed in as <span className="font-medium text-[#F8FAFC]">{user.email}</span>.
                  To protect your video projects and database writes, please verify your email
                  address using the link sent to your inbox.
                </p>

                {error && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-300">
                    {error}
                  </div>
                )}
                {notice && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-sm text-emerald-300">
                    {notice}
                  </div>
                )}

                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCheckVerification()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    I&apos;ve Verified — Continue
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleResendVerification()}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0B0D17] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] hover:border-white/30 disabled:opacity-60 cursor-pointer"
                  >
                    Resend Email
                  </button>
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="inline-flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    Use Different Account
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0B0D17] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                      setNotice(null);
                    }}
                    className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'login'
                        ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                      setNotice(null);
                    }}
                    className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'register'
                        ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                      setNotice(null);
                    }}
                    className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'reset'
                        ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Forgot Password
                  </button>
                </div>

                <h2 className="mt-6 font-display text-2xl font-bold text-[#F8FAFC]">
                  {mode === 'login' && 'Sign in to ClipPilot AI'}
                  {mode === 'register' && 'Create your ClipPilot AI account'}
                  {mode === 'reset' && 'Reset your password'}
                </h2>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-300"
                  >
                    {error}
                  </div>
                )}

                {notice && (
                  <div
                    role="status"
                    className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-sm text-emerald-300"
                  >
                    {notice}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                  {mode === 'register' && (
                    <div>
                      <label htmlFor="auth-name" className="block text-xs font-medium text-[#94A3B8]">
                        Full Name
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Alex Rivera"
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/50 focus:border-[#8B5CF6] focus:outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="auth-email" className="block text-xs font-medium text-[#94A3B8]">
                      Email Address
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@studio.com"
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/50 focus:border-[#8B5CF6] focus:outline-none"
                    />
                  </div>

                  {mode !== 'reset' && (
                    <div>
                      <label htmlFor="auth-password" className="block text-xs font-medium text-[#94A3B8]">
                        Password
                      </label>
                      <input
                        id="auth-password"
                        type="password"
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/50 focus:border-[#8B5CF6] focus:outline-none"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {mode === 'login' && 'Sign In'}
                    {mode === 'register' && 'Create Account'}
                    {mode === 'reset' && 'Send Reset Link'}
                  </button>
                </form>

                <div className="my-6 flex items-center gap-3">
                  <div className="h-px flex-1 bg-white/10" />
                  <span className="text-xs text-[#94A3B8]">or</span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleGoogleSignIn()}
                  className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-white/15 bg-[#0B0D17] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] hover:border-white/30 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
                    />
                  </svg>
                  Continue with Google
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
