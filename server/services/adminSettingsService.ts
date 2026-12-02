import fsp from 'node:fs/promises';
import path from 'node:path';
import { SUPPORTED_GEMINI_MODELS, type AdminAiSettings } from '../../src/types/models.ts';
import { DEFAULT_GEMINI_MODEL, isValidGeminiModelName } from '../../src/utils/validation.ts';

const JOBS_DIR = path.resolve('/tmp', 'clippilot-jobs');
const ADMIN_CONFIG_PATH = path.resolve(JOBS_DIR, 'admin-ai-config.json');

const BUILTIN_ADMIN_EMAILS = ['json73412@gmail.com'];

export function isAdminEmail(email?: string | null, emailVerified?: boolean): boolean {
  if (!email || !emailVerified) return false;
  const normalized = email.trim().toLowerCase();
  const extraAdmins = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return BUILTIN_ADMIN_EMAILS.includes(normalized) || extraAdmins.includes(normalized);
}

export function getDefaultAdminAiSettings(): AdminAiSettings {
  const envModel = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
  const envTranscribe = (process.env.GEMINI_TRANSCRIBE_MODEL || 'gemini-3.5-transcribe').trim();
  return {
    defaultModel: isValidGeminiModelName(envModel) ? envModel : DEFAULT_GEMINI_MODEL,
    transcribeModel: isValidGeminiModelName(envTranscribe) ? envTranscribe : 'gemini-3.5-transcribe',
    enabledModels: SUPPORTED_GEMINI_MODELS.map((m) => m.id),
    maxClipsPerJob: 15,
    chunkDurationSeconds: 300,
    updatedAtIso: new Date().toISOString(),
  };
}

export async function getAdminAiSettings(): Promise<AdminAiSettings> {
  try {
    const raw = await fsp.readFile(ADMIN_CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AdminAiSettings>;
    const defaults = getDefaultAdminAiSettings();
    const enabledModels = Array.isArray(parsed.enabledModels)
      ? parsed.enabledModels.filter((m): m is string => typeof m === 'string' && isValidGeminiModelName(m))
      : defaults.enabledModels;

    return {
      defaultModel:
        typeof parsed.defaultModel === 'string' && isValidGeminiModelName(parsed.defaultModel)
          ? parsed.defaultModel
          : defaults.defaultModel,
      transcribeModel:
        typeof parsed.transcribeModel === 'string' && isValidGeminiModelName(parsed.transcribeModel)
          ? parsed.transcribeModel
          : defaults.transcribeModel,
      enabledModels: enabledModels.length > 0 ? enabledModels : defaults.enabledModels,
      maxClipsPerJob:
        typeof parsed.maxClipsPerJob === 'number' && Number.isFinite(parsed.maxClipsPerJob)
          ? Math.max(1, Math.min(25, Math.round(parsed.maxClipsPerJob)))
          : defaults.maxClipsPerJob,
      chunkDurationSeconds:
        typeof parsed.chunkDurationSeconds === 'number' && Number.isFinite(parsed.chunkDurationSeconds)
          ? Math.max(60, Math.min(600, Math.round(parsed.chunkDurationSeconds)))
          : defaults.chunkDurationSeconds,
      updatedAtIso:
        typeof parsed.updatedAtIso === 'string' ? parsed.updatedAtIso : defaults.updatedAtIso,
      updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : undefined,
    };
  } catch {
    return getDefaultAdminAiSettings();
  }
}

export async function updateAdminAiSettings(params: {
  adminEmail: string;
  updates: Partial<AdminAiSettings>;
}): Promise<AdminAiSettings> {
  const current = await getAdminAiSettings();
  const { updates, adminEmail } = params;

  const nextDefaultModel =
    typeof updates.defaultModel === 'string' ? updates.defaultModel.trim() : current.defaultModel;
  if (!isValidGeminiModelName(nextDefaultModel)) {
    throw new Error(`Invalid or unsupported Gemini model ID: "${nextDefaultModel}".`);
  }

  const nextTranscribeModel =
    typeof updates.transcribeModel === 'string'
      ? updates.transcribeModel.trim()
      : current.transcribeModel;
  if (!isValidGeminiModelName(nextTranscribeModel)) {
    throw new Error(`Invalid or unsupported transcription model ID: "${nextTranscribeModel}".`);
  }

  let nextEnabledModels = current.enabledModels;
  if (Array.isArray(updates.enabledModels)) {
    const valid = Array.from(
      new Set(
        updates.enabledModels
          .map((m) => (typeof m === 'string' ? m.trim() : ''))
          .filter((m) => m.length > 0 && isValidGeminiModelName(m))
      )
    );
    if (valid.length === 0) {
      throw new Error('At least one valid Gemini model ID must remain enabled.');
    }
    if (!valid.includes(nextDefaultModel)) {
      valid.unshift(nextDefaultModel);
    }
    nextEnabledModels = valid;
  }

  const nextMaxClips =
    typeof updates.maxClipsPerJob === 'number' && Number.isFinite(updates.maxClipsPerJob)
      ? Math.max(1, Math.min(25, Math.round(updates.maxClipsPerJob)))
      : current.maxClipsPerJob;

  const nextChunkDuration =
    typeof updates.chunkDurationSeconds === 'number' && Number.isFinite(updates.chunkDurationSeconds)
      ? Math.max(60, Math.min(600, Math.round(updates.chunkDurationSeconds)))
      : current.chunkDurationSeconds;

  const saved: AdminAiSettings = {
    defaultModel: nextDefaultModel,
    transcribeModel: nextTranscribeModel,
    enabledModels: nextEnabledModels,
    maxClipsPerJob: nextMaxClips,
    chunkDurationSeconds: nextChunkDuration,
    updatedAtIso: new Date().toISOString(),
    updatedBy: adminEmail,
  };

  await fsp.mkdir(JOBS_DIR, { recursive: true });
  const tmpPath = `${ADMIN_CONFIG_PATH}.tmp-${process.pid}`;
  await fsp.writeFile(tmpPath, JSON.stringify(saved, null, 2), 'utf-8');
  await fsp.rename(tmpPath, ADMIN_CONFIG_PATH);
  return saved;
}
