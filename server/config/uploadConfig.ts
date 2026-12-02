import fs from 'node:fs';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';
import {
  ALLOWED_VIDEO_EXTENSIONS,
  ALLOWED_VIDEO_MIME_TYPES,
  type StorageHealthStatus,
  type UploadConfigResponse,
} from '../../src/types/models.ts';

interface FirebaseAppletConfig {
  projectId?: string;
  storageBucket?: string;
  firestoreDatabaseId?: string;
}

function readFirebaseConfig(): FirebaseAppletConfig {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return {};
    const raw = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return {};
  }
}

export function getMaxUploadSizeMb(): number {
  const raw = process.env.MAX_UPLOAD_SIZE_MB;
  const parsed = raw ? Number(raw) : 2048;
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 20480) {
    return 2048;
  }
  return Math.floor(parsed);
}

export function getChunkSizeBytes(): number {
  const raw = process.env.UPLOAD_CHUNK_SIZE_MB;
  const parsed = raw ? Number(raw) : 8;
  const mb = Number.isFinite(parsed) && parsed >= 1 && parsed <= 64 ? Math.floor(parsed) : 8;
  return mb * 1024 * 1024;
}

let gcsClient: Storage | null = null;
export function getGcsClient(): Storage {
  if (!gcsClient) {
    gcsClient = new Storage();
  }
  return gcsClient;
}

export async function checkCloudStorageStatus(): Promise<StorageHealthStatus> {
  const gcsBucketName = (process.env.GCS_BUCKET_NAME || '').trim();
  const firebaseConfig = readFirebaseConfig();
  const firebaseBucket = (firebaseConfig.storageBucket || '').trim();

  if (gcsBucketName) {
    try {
      const storage = getGcsClient();
      const [exists] = await storage.bucket(gcsBucketName).exists();
      if (exists) {
        return {
          configured: true,
          provider: 'gcs',
          bucketName: gcsBucketName,
          directGcsEnabled: true,
          message: `Google Cloud Storage resumable uploads ready (${gcsBucketName}).`,
        };
      }
      return {
        configured: false,
        provider: 'unconfigured',
        bucketName: gcsBucketName,
        directGcsEnabled: false,
        message: `Configured GCS bucket "${gcsBucketName}" was not found or is not accessible to the server service account.`,
      };
    } catch (error) {
      return {
        configured: false,
        provider: 'unconfigured',
        bucketName: gcsBucketName,
        directGcsEnabled: false,
        message:
          error instanceof Error
            ? `GCS verification failed: ${error.message}`
            : 'Unable to verify Google Cloud Storage bucket access.',
      };
    }
  }

  if (firebaseBucket && !firebaseBucket.includes('remixed')) {
    return {
      configured: true,
      provider: 'firebase_storage',
      bucketName: firebaseBucket,
      directGcsEnabled: false,
      message: `Firebase Storage resumable uploads configured (${firebaseBucket}). Ensure Firebase Storage is enabled and CORS is configured in your Firebase Console.`,
    };
  }

  return {
    configured: false,
    provider: 'unconfigured',
    bucketName: '',
    directGcsEnabled: false,
    message:
      'Cloud storage is not configured. Set GCS_BUCKET_NAME on the server or provision Firebase Storage in your Firebase Console.',
  };
}

export async function getUploadConfig(): Promise<UploadConfigResponse> {
  const maxUploadSizeMb = getMaxUploadSizeMb();
  const storage = await checkCloudStorageStatus();

  return {
    maxUploadSizeMb,
    maxUploadSizeBytes: maxUploadSizeMb * 1024 * 1024,
    chunkSizeBytes: getChunkSizeBytes(),
    allowedExtensions: [...ALLOWED_VIDEO_EXTENSIONS],
    allowedMimeTypes: [...ALLOWED_VIDEO_MIME_TYPES],
    storage,
  };
}
