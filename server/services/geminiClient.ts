import { GoogleGenAI } from '@google/genai';
import { DEFAULT_GEMINI_MODEL, isValidGeminiModelName } from '../../src/utils/validation.ts';

let sharedClient: GoogleGenAI | null = null;
let sharedClientKey: string | null = null;

export function getGeminiApiKey(): string {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return '';
  }
  return key;
}

export function isGeminiConfigured(): boolean {
  return getGeminiApiKey().length > 0;
}

export function resolveGeminiModel(requestedModel?: string): string {
  const candidate = (requestedModel || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
  if (!isValidGeminiModelName(candidate)) {
    throw new Error(
      `Unsupported or deprecated Gemini model "${candidate}". Select a valid model such as "${DEFAULT_GEMINI_MODEL}".`
    );
  }
  return candidate;
}

export function resolveTranscribeModel(): string {
  const candidate = (process.env.GEMINI_TRANSCRIBE_MODEL || 'gemini-3.5-transcribe').trim();
  if (!isValidGeminiModelName(candidate)) {
    return 'gemini-3.5-transcribe';
  }
  return candidate;
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets and restart the server.'
    );
  }
  if (!sharedClient || sharedClientKey !== apiKey) {
    sharedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    sharedClientKey = apiKey;
  }
  return sharedClient;
}

export function formatGeminiError(error: unknown, modelName: string): Error {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('400')) {
    if (lower.includes('api key')) {
      return new Error(
        'Gemini API rejected the configured GEMINI_API_KEY (400 API_KEY_INVALID). Check your key in Settings > Secrets.'
      );
    }
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return new Error(
      `Gemini API denied access for model "${modelName}" (403 PERMISSION_DENIED). Verify your API key permissions in Settings > Secrets.`
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new Error(
      `Gemini API quota exceeded for model "${modelName}" (429 RESOURCE_EXHAUSTED). Switch to "${DEFAULT_GEMINI_MODEL}" or check your billing quota in Settings > Secrets.`
    );
  }
  if (lower.includes('not_found') || lower.includes('404') || lower.includes('not found')) {
    return new Error(
      `Configured Gemini model "${modelName}" is unavailable (404 NOT_FOUND). Select another supported model such as "gemini-4-hydrogen" or "gemini-3.1-flash-lite".`
    );
  }

  return new Error(`Gemini AI error (${modelName}): ${rawMessage}`);
}

export async function withGeminiRetry<T>(
  operation: () => Promise<T>,
  modelName: string,
  maxAttempts = 3
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      const nonRetryable =
        msg.includes('api_key_invalid') ||
        msg.includes('permission_denied') ||
        msg.includes('403') ||
        msg.includes('not_found') ||
        msg.includes('404');
      if (nonRetryable || attempt === maxAttempts) {
        throw formatGeminiError(error, modelName);
      }
      const delayMs = Math.min(4000, 600 * Math.pow(2, attempt - 1));
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw formatGeminiError(lastError, modelName);
}
