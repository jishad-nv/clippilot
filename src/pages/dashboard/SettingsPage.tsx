import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { saveAdminAiSettings } from '../../services/uploadService';
import {
  CAPTION_LANGUAGES,
  CAPTION_STYLES,
  CLIP_DURATION_PRESETS,
  EXPORT_PRESETS,
  SUPPORTED_GEMINI_MODELS,
  type CaptionLanguage,
  type CaptionStyle,
  type ExportPreset,
} from '../../types/models';
import { formatFileSize } from '../../utils/validation';

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    user,
    profile,
    updateAccountProfile,
    updateUserPreferences,
    sendPasswordReset,
    linkGoogleAccount,
    deleteAccount,
  } = useAuth();
  const {
    projects,
    uploadConfig,
    reloadUploadConfig,
    phase2Engine,
    refreshJobs,
    adminAiSettings,
    isAdmin,
    reloadAdminAiSettings,
  } = useWorkspace();

  const [name, setName] = useState(profile?.name || user?.displayName || '');
  const [profileImage, setProfileImage] = useState(profile?.profileImage || user?.photoURL || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [sendingReset, setSendingReset] = useState(false);
  const [linkingGoogle, setLinkingGoogle] = useState(false);

  // User Preferences State
  const [defaultDuration, setDefaultDuration] = useState<number>(
    profile?.preferences?.defaultClipDuration || 30
  );
  const [defaultExportFormat, setDefaultExportFormat] = useState<ExportPreset>(
    profile?.preferences?.defaultExportFormat || 'YouTube Shorts'
  );
  const [defaultCaptionLanguage, setDefaultCaptionLanguage] = useState<CaptionLanguage>(
    profile?.preferences?.defaultCaptionLanguage || 'English'
  );
  const [defaultCaptionStyle, setDefaultCaptionStyle] = useState<CaptionStyle>(
    profile?.preferences?.defaultCaptionStyle || 'Minimal White'
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Admin AI Settings State
  const [adminDefaultModel, setAdminDefaultModel] = useState(
    adminAiSettings?.defaultModel || SUPPORTED_GEMINI_MODELS[0].id
  );
  const [adminTranscribeModel, setAdminTranscribeModel] = useState(
    adminAiSettings?.transcribeModel || SUPPORTED_GEMINI_MODELS[0].id
  );
  const [adminEnabledModels, setAdminEnabledModels] = useState<string[]>(
    adminAiSettings?.enabledModels || SUPPORTED_GEMINI_MODELS.map((m) => m.id)
  );
  const [adminMaxClips, setAdminMaxClips] = useState<number>(
    adminAiSettings?.maxClipsPerJob || 12
  );
  const [adminChunkSeconds, setAdminChunkSeconds] = useState<number>(
    adminAiSettings?.chunkDurationSeconds || 600
  );
  const [savingAdmin, setSavingAdmin] = useState(false);

  // Delete Account Modal
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.name || user?.displayName || '');
    setProfileImage(profile?.profileImage || user?.photoURL || '');
    if (profile?.preferences) {
      setDefaultDuration(profile.preferences.defaultClipDuration || 30);
      setDefaultExportFormat(profile.preferences.defaultExportFormat || 'YouTube Shorts');
      setDefaultCaptionLanguage(profile.preferences.defaultCaptionLanguage || 'English');
      setDefaultCaptionStyle(profile.preferences.defaultCaptionStyle || 'Minimal White');
    }
  }, [profile, user]);

  useEffect(() => {
    if (!adminAiSettings) return;
    setAdminDefaultModel(adminAiSettings.defaultModel);
    setAdminTranscribeModel(adminAiSettings.transcribeModel);
    setAdminEnabledModels(adminAiSettings.enabledModels);
    setAdminMaxClips(adminAiSettings.maxClipsPerJob);
    setAdminChunkSeconds(adminAiSettings.chunkDurationSeconds);
  }, [adminAiSettings]);

  const googleConnected = Boolean(
    user?.providerData?.some((p) => p.providerId === 'google.com')
  );
  const totalStorageUsedBytes = projects.reduce((sum, p) => sum + (p.fileSize || 0), 0);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    if (!name.trim()) {
      setProfileError('Display name is required.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateAccountProfile(name, profileImage);
      showToast({ variant: 'success', title: 'Profile Updated' });
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!user?.email) return;
    setSendingReset(true);
    try {
      await sendPasswordReset(user.email);
      showToast({
        variant: 'success',
        title: 'Password Reset Email Sent',
        message: `Check ${user.email} for password reset instructions.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Reset Email Failed',
        message: err instanceof Error ? err.message : 'Unable to send password reset email.',
      });
    } finally {
      setSendingReset(false);
    }
  };

  const handleLinkGoogle = async () => {
    setLinkingGoogle(true);
    try {
      await linkGoogleAccount();
      showToast({
        variant: 'success',
        title: 'Google Account Connected',
        message: 'You can now sign in with Google as well.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Google Link Failed',
        message: err instanceof Error ? err.message : 'Unable to link Google account.',
      });
    } finally {
      setLinkingGoogle(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await updateUserPreferences({
        defaultClipDuration: defaultDuration,
        defaultExportFormat,
        defaultCaptionLanguage,
        defaultCaptionStyle,
      });
      showToast({
        variant: 'success',
        title: 'Default Preferences Saved',
        message: 'New projects and exports will prefill these defaults.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Preferences Save Failed',
        message: err instanceof Error ? err.message : 'Unable to update preferences.',
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleToggleAdminModel = (modelId: string) => {
    setAdminEnabledModels((prev) => {
      if (prev.includes(modelId)) {
        if (prev.length === 1) return prev;
        return prev.filter((id) => id !== modelId);
      }
      return [...prev, modelId];
    });
  };

  const handleSaveAdminSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAdmin(true);
    try {
      await saveAdminAiSettings({
        defaultModel: adminDefaultModel,
        transcribeModel: adminTranscribeModel,
        enabledModels: adminEnabledModels,
        maxClipsPerJob: adminMaxClips,
        chunkDurationSeconds: adminChunkSeconds,
      });
      await Promise.all([reloadAdminAiSettings(), refreshJobs()]);
      showToast({
        variant: 'success',
        title: 'Admin AI Configuration Saved',
        message: 'Updated global models and job limits.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Admin Save Failed',
        message: err instanceof Error ? err.message : 'Unable to save admin AI settings.',
      });
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return;
    setDeleteError(null);
    setDeletingAccount(true);
    try {
      await deleteAccount();
      navigate('/');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete account.');
      setDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
          Settings
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Manage your profile, connected accounts, default clipping preferences, storage usage, and app installation.
        </p>
      </div>

      {/* User Profile & Security */}
      <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
        <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
          Profile & Account Security
        </h2>
        <p className="mt-1 text-xs text-[#94A3B8]">
          Synced with Firebase Authentication and your private Firestore user profile.
        </p>

        <form onSubmit={handleSaveProfile} className="mt-5 max-w-xl space-y-4">
          {profileError && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              {profileError}
            </div>
          )}

          <div>
            <label htmlFor="settings-email" className="block text-xs font-medium text-[#94A3B8]">
              Email Address
            </label>
            <input
              id="settings-email"
              type="email"
              disabled
              value={user?.email || ''}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#0B0D17]/60 px-3.5 py-2.5 text-sm text-[#94A3B8]"
            />
          </div>

          <div>
            <label htmlFor="settings-name" className="block text-xs font-medium text-[#94A3B8]">
              Display Name
            </label>
            <input
              id="settings-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="settings-avatar" className="block text-xs font-medium text-[#94A3B8]">
              Profile Image URL (Optional)
            </label>
            <input
              id="settings-avatar"
              type="url"
              value={profileImage}
              onChange={(e) => setProfileImage(e.target.value)}
              placeholder="https://..."
              maxLength={1000}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer"
            >
              {savingProfile ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save Profile
            </button>

            <button
              type="button"
              disabled={sendingReset || !user?.email}
              onClick={() => void handleSendPasswordReset()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-white/15 bg-[#0B0D17] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#38BDF8]/60 disabled:opacity-50 cursor-pointer"
            >
              {sendingReset ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5 text-[#38BDF8]" />
              )}
              Send Password Reset Email
            </button>
          </div>
        </form>

        {/* Connected Accounts */}
        <div className="mt-6 border-t border-white/10 pt-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Link2 className="mt-0.5 h-5 w-5 shrink-0 text-[#38BDF8]" />
            <div>
              <p className="text-sm font-semibold text-[#F8FAFC]">Connected Google Account</p>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                {googleConnected
                  ? 'Google Sign-In is linked to this account.'
                  : 'Link a Google account for faster one-click sign-in.'}
              </p>
            </div>
          </div>

          {googleConnected ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              Connected
            </span>
          ) : (
            <button
              type="button"
              disabled={linkingGoogle}
              onClick={() => void handleLinkGoogle()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-[#0B0D17] px-4 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#8B5CF6] disabled:opacity-50 cursor-pointer"
            >
              {linkingGoogle && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Connect Google Account
            </button>
          )}
        </div>
      </section>

      {/* Default Clip & Export Preferences */}
      <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
        <div className="flex items-center gap-2.5">
          <Sliders className="h-5 w-5 text-[#38BDF8]" />
          <div>
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Default Clip & Export Preferences
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Automatically prefilled when uploading a new video or exporting from the Editor.
            </p>
          </div>
        </div>

        <form onSubmit={handleSavePreferences} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 max-w-3xl">
          <div>
            <label htmlFor="pref-duration" className="block text-xs font-medium text-[#94A3B8]">
              Default Clip Duration
            </label>
            <select
              id="pref-duration"
              value={defaultDuration}
              onChange={(e) => setDefaultDuration(Number(e.target.value))}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
            >
              {CLIP_DURATION_PRESETS.map((s) => (
                <option key={s} value={s}>
                  {s} seconds
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pref-export" className="block text-xs font-medium text-[#94A3B8]">
              Default Export Format
            </label>
            <select
              id="pref-export"
              value={defaultExportFormat}
              onChange={(e) => setDefaultExportFormat(e.target.value as ExportPreset)}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
            >
              {EXPORT_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pref-cap-lang" className="block text-xs font-medium text-[#94A3B8]">
              Default Caption Language
            </label>
            <select
              id="pref-cap-lang"
              value={defaultCaptionLanguage}
              onChange={(e) => setDefaultCaptionLanguage(e.target.value as CaptionLanguage)}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
            >
              {CAPTION_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pref-cap-style" className="block text-xs font-medium text-[#94A3B8]">
              Default Caption Template
            </label>
            <select
              id="pref-cap-style"
              value={defaultCaptionStyle}
              onChange={(e) => setDefaultCaptionStyle(e.target.value as CaptionStyle)}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
            >
              {CAPTION_STYLES.map((style) => (
                <option key={style} value={style}>
                  {style}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2 pt-1">
            <button
              type="submit"
              disabled={savingPrefs}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer"
            >
              {savingPrefs ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save Default Preferences
            </button>
          </div>
        </form>
      </section>

      {/* AI Engine & Admin Configuration */}
      <section className="rounded-xl border border-white/10 bg-[#121626] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-[#8B5CF6]" />
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              AI Video Engine & FFmpeg Pipeline
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void refreshJobs()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Status
          </button>
        </div>

        {phase2Engine ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
              <p className="text-xs text-[#94A3B8]">Server Gemini Key</p>
              <p
                className={`mt-1 text-base font-semibold ${
                  phase2Engine.aiEngineConfigured ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {phase2Engine.aiEngineConfigured ? 'Configured' : 'Missing Secret'}
              </p>
              <p className="mt-1 text-[11px] text-[#94A3B8]">
                Managed via server environment
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
              <p className="text-xs text-[#94A3B8]">Active Default Model</p>
              <p className="mt-1 truncate font-mono-tabular text-base font-semibold text-[#F8FAFC]">
                {phase2Engine.geminiModel}
              </p>
              <p className="mt-1 truncate text-[11px] text-[#94A3B8]">
                Transcribe: {phase2Engine.transcribeModel}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
              <p className="text-xs text-[#94A3B8]">FFmpeg Cutter & LibASS</p>
              <p className="mt-1 text-base font-semibold text-[#38BDF8]">
                {phase2Engine.ffmpegWorkerConfigured ? 'Ready' : 'Checking'}
              </p>
              <p className="mt-1 text-[11px] text-[#94A3B8]">
                Supports English, Malayalam, Hindi
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
              <p className="text-xs text-[#94A3B8]">Job Worker Mode</p>
              <p className="mt-1 text-base font-semibold text-[#F8FAFC]">
                {phase2Engine.processingMode === 'cloud_tasks'
                  ? 'Cloud Tasks Queue'
                  : 'Local Async Worker'}
              </p>
              <p className="mt-1 text-[11px] text-[#94A3B8]">
                Non-blocking analysis & export queue
              </p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[#94A3B8]">Loading AI engine status...</p>
        )}

        {/* Admin-Only Model & Quota Controls */}
        {isAdmin && (
          <form
            onSubmit={handleSaveAdminSettings}
            className="border-t border-white/10 pt-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[#38BDF8]">
              <ShieldCheck className="h-4 w-4" />
              <span>Admin AI Configuration ({user?.email})</span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="admin-default-model" className="block text-xs text-[#94A3B8]">
                  Default Analysis Model
                </label>
                <select
                  id="admin-default-model"
                  value={adminDefaultModel}
                  onChange={(e) => setAdminDefaultModel(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs text-[#F8FAFC]"
                >
                  {SUPPORTED_GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="admin-transcribe-model" className="block text-xs text-[#94A3B8]">
                  Transcription Model
                </label>
                <select
                  id="admin-transcribe-model"
                  value={adminTranscribeModel}
                  onChange={(e) => setAdminTranscribeModel(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs text-[#F8FAFC]"
                >
                  {SUPPORTED_GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="admin-max-clips" className="block text-xs text-[#94A3B8]">
                  Max Clips Per Job (1–20)
                </label>
                <input
                  id="admin-max-clips"
                  type="number"
                  min={1}
                  max={20}
                  value={adminMaxClips}
                  onChange={(e) => setAdminMaxClips(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 font-mono-tabular text-xs text-[#F8FAFC]"
                />
              </div>

              <div>
                <label htmlFor="admin-chunk-sec" className="block text-xs text-[#94A3B8]">
                  Chunk Length (120–1200s)
                </label>
                <input
                  id="admin-chunk-sec"
                  type="number"
                  min={120}
                  max={1200}
                  step={60}
                  value={adminChunkSeconds}
                  onChange={(e) => setAdminChunkSeconds(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 font-mono-tabular text-xs text-[#F8FAFC]"
                />
              </div>
            </div>

            <div>
              <p className="text-xs text-[#94A3B8]">Enabled Models</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {SUPPORTED_GEMINI_MODELS.map((m) => {
                  const checked = adminEnabledModels.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleToggleAdminModel(m.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        checked
                          ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                          : 'border-white/10 bg-[#0B0D17] text-[#94A3B8]'
                      }`}
                    >
                      {m.id}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingAdmin}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer"
            >
              {savingAdmin ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save Admin AI Configuration
            </button>
          </form>
        )}
      </section>

      {/* Workspace Storage Usage & Cloud Limits */}
      <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <HardDrive className="h-5 w-5 text-[#38BDF8]" />
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Workspace Storage & Upload Limits
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void reloadUploadConfig()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
            <p className="text-xs text-[#94A3B8]">Your Storage Usage</p>
            <p className="mt-1 font-mono-tabular text-lg font-semibold text-[#F8FAFC]">
              {formatFileSize(totalStorageUsedBytes)}
            </p>
            <p className="mt-1 text-[11px] text-[#94A3B8]">
              Across {projects.length} uploaded video{projects.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
            <p className="text-xs text-[#94A3B8]">Max Upload Size</p>
            <p className="mt-1 font-mono-tabular text-lg font-semibold text-[#F8FAFC]">
              {uploadConfig ? formatFileSize(uploadConfig.maxUploadSizeBytes) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-[#94A3B8]">Per source video file</p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
            <p className="text-xs text-[#94A3B8]">Resumable Chunk Size</p>
            <p className="mt-1 font-mono-tabular text-lg font-semibold text-[#F8FAFC]">
              {uploadConfig ? formatFileSize(uploadConfig.chunkSizeBytes) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-[#94A3B8]">Streams directly without RAM load</p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
            <p className="text-xs text-[#94A3B8]">Active Provider</p>
            <p className="mt-1 text-lg font-semibold text-[#38BDF8]">
              {uploadConfig?.storage.configured
                ? uploadConfig.storage.provider === 'gcs'
                  ? 'Google Cloud Storage'
                  : 'Firebase Storage'
                : 'Unconfigured'}
            </p>
            <p className="mt-1 truncate text-[11px] text-[#94A3B8]">
              {uploadConfig?.storage.bucketName || 'No bucket set'}
            </p>
          </div>
        </div>
      </section>

      {/* PWA Install Card */}
      <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[#8B5CF6]" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                Install ClipPilot AI App
              </h2>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Install as a Progressive Web App on Android, iOS, or desktop for quick standalone launch.
              </p>
            </div>
          </div>
          <PWAInstallButton variant="card" />
        </div>
      </section>

      {/* Danger Zone: Delete Account */}
      <section className="rounded-xl border border-rose-500/30 bg-[#121626] p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-rose-300">
              Delete Account
            </h2>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Permanently remove your ClipPilot AI account, all projects, clips, exports, and stored artifacts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDeleteConfirmText('');
              setDeleteError(null);
              setShowDeleteModal(true);
            }}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            Delete My Account
          </button>
        </div>
      </section>

      {/* Account Deletion Confirmation Modal */}
      {showDeleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-[#121626] p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
              <div>
                <h2 id="delete-account-title" className="font-display text-base font-semibold text-[#F8FAFC]">
                  Permanently Delete Account?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                  This deletes all your Firestore records, clips, exports, and server media files, then removes your Firebase user account. Type{' '}
                  <span className="font-mono-tabular font-bold text-rose-300">DELETE</span> to confirm.
                </p>
              </div>
            </div>

            {deleteError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {deleteError}
              </div>
            )}

            <input
              type="text"
              aria-label="Type DELETE to confirm account deletion"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Type DELETE"
              className="w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2 text-sm text-[#F8FAFC] focus:border-rose-500 focus:outline-none"
            />

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="min-h-[40px] rounded-lg border border-white/15 bg-[#0B0D17] px-4 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'DELETE'
                }
                onClick={() => void handleConfirmDeleteAccount()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40 cursor-pointer"
              >
                {deletingAccount && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Delete Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
