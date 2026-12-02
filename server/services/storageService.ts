import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getStorage as getFirebaseAdminStorage } from 'firebase-admin/storage';
import { isValidEntityId } from '../../src/utils/validation.ts';
import { checkCloudStorageStatus, getGcsClient } from '../config/uploadConfig.ts';

export type ArtifactCategory = 'audio' | 'thumbnails' | 'transcripts' | 'clips' | 'subtitles' | 'exports';

const ALLOWED_CATEGORIES: ArtifactCategory[] = [
  'audio',
  'thumbnails',
  'transcripts',
  'clips',
  'subtitles',
  'exports',
];

const ARTIFACT_ROOT = path.resolve('/tmp', 'clippilot-artifacts');
const SIGNING_SECRET =
  process.env.ARTIFACT_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

function getFirebaseProjectConfig(): { projectId?: string; storageBucket?: string } {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return {};
    return JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
      projectId?: string;
      storageBucket?: string;
    };
  } catch {
    return {};
  }
}

export function isValidArtifactCategory(category: string): category is ArtifactCategory {
  return (ALLOWED_CATEGORIES as string[]).includes(category);
}

export function isSafeFileName(fileName: string): boolean {
  return (
    typeof fileName === 'string' &&
    fileName.length >= 1 &&
    fileName.length <= 160 &&
    /^[a-zA-Z0-9_.\-]+$/.test(fileName) &&
    !fileName.includes('..')
  );
}

export function resolveArtifactFilePath(
  uid: string,
  projectId: string,
  category: ArtifactCategory,
  fileName: string
): string {
  if (!isValidEntityId(uid) || !isValidEntityId(projectId) || !isSafeFileName(fileName)) {
    throw new Error('Invalid artifact path parameters.');
  }
  const targetDir = path.resolve(ARTIFACT_ROOT, uid, projectId, category);
  const resolved = path.resolve(targetDir, fileName);
  if (!resolved.startsWith(ARTIFACT_ROOT + path.sep)) {
    throw new Error('Artifact path escapes confinement directory.');
  }
  return resolved;
}

export function signArtifactAccessUrl(params: {
  uid: string;
  projectId: string;
  category: ArtifactCategory;
  fileName: string;
  expiresInSeconds?: number;
}): string {
  const exp = Math.floor(Date.now() / 1000) + (params.expiresInSeconds ?? 86400 * 7);
  const payload = `${params.uid}:${params.projectId}:${params.category}:${params.fileName}:${exp}`;
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('hex');
  return `/api/artifacts/${encodeURIComponent(params.projectId)}/${encodeURIComponent(params.category)}/${encodeURIComponent(params.fileName)}?uid=${encodeURIComponent(params.uid)}&exp=${exp}&sig=${sig}`;
}

export function verifyArtifactSignature(params: {
  uid: string;
  projectId: string;
  category: ArtifactCategory;
  fileName: string;
  exp: string;
  sig: string;
}): boolean {
  if (
    !isValidEntityId(params.uid) ||
    !isValidEntityId(params.projectId) ||
    !isValidArtifactCategory(params.category) ||
    !isSafeFileName(params.fileName)
  ) {
    return false;
  }
  const expNum = Number(params.exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${params.uid}:${params.projectId}:${params.category}:${params.fileName}:${expNum}`;
  const expected = crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('hex');
  const sigBuf = Buffer.from(params.sig || '', 'utf-8');
  const expBuf = Buffer.from(expected, 'utf-8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function isAllowedRemoteMediaUrl(urlString: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  return (
    host === 'firebasestorage.googleapis.com' ||
    host === 'storage.googleapis.com' ||
    host.endsWith('.firebasestorage.app') ||
    host.endsWith('.storage.googleapis.com')
  );
}

export async function downloadSourceVideoToDisk(params: {
  uid: string;
  projectId: string;
  storageProvider: 'gcs' | 'firebase_storage';
  storagePath: string;
  originalVideoUrl: string;
  destPath: string;
}): Promise<void> {
  const { storageProvider, storagePath, originalVideoUrl, destPath } = params;
  await fsp.mkdir(path.dirname(destPath), { recursive: true });

  const normalizedStoragePath = storagePath.replace(/^\/+/, '');
  const expectedProjectPrefix = `users/${params.uid}/projects/${params.projectId}/`;
  const expectedAuthorizedPrefix = `authorized_source/${params.uid}/${params.projectId}/`;
  const isUserScopedObject =
    normalizedStoragePath.startsWith(expectedProjectPrefix) ||
    normalizedStoragePath.startsWith(expectedAuthorizedPrefix) ||
    normalizedStoragePath.startsWith(`users/${params.uid}/`);
  const isCrossTenantUserPath =
    normalizedStoragePath.startsWith('users/') &&
    !normalizedStoragePath.startsWith(`users/${params.uid}/`);

  if (isCrossTenantUserPath || normalizedStoragePath.includes('..')) {
    throw new Error('Unauthorized storage path access attempted.');
  }

  // Try GCS direct streaming download first if configured
  const status = await checkCloudStorageStatus();
  if (storageProvider === 'gcs' && status.provider === 'gcs' && status.bucketName) {
    const bucket = getGcsClient().bucket(status.bucketName);
    await bucket.file(normalizedStoragePath).download({ destination: destPath });
    return;
  }

  if (!isUserScopedObject && !isAllowedRemoteMediaUrl(originalVideoUrl)) {
    throw new Error('Unauthorized storage path access attempted.');
  }

  if (!isAllowedRemoteMediaUrl(originalVideoUrl)) {
    throw new Error(
      'Source video URL is not on an allowlisted Cloud Storage host. Re-upload or verify the video before analyzing.'
    );
  }

  // Also prevent cross-tenant URL path access if URL embeds a /users/<otherUid>/ segment
  const parsedUrl = new URL(originalVideoUrl);
  const decodedPath = decodeURIComponent(parsedUrl.pathname).replace(/^\/+/, '');
  const usersIdx = decodedPath.indexOf('users/');
  if (usersIdx >= 0) {
    const remainder = decodedPath.slice(usersIdx + 'users/'.length);
    const pathUid = remainder.split('/')[0] || '';
    if (pathUid && pathUid !== params.uid) {
      throw new Error('Unauthorized source video access attempted.');
    }
  }

  const response = await fetch(originalVideoUrl, { redirect: 'error' });
  if (!response.ok || !response.body) {
    throw new Error(
      `Failed to stream source video from Cloud Storage (HTTP ${response.status}). Ensure the file is readable.`
    );
  }

  const nodeStream = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);
  await pipeline(nodeStream, fs.createWriteStream(destPath));
}

export async function persistArtifact(params: {
  uid: string;
  projectId: string;
  category: ArtifactCategory;
  fileName: string;
  localSourcePath: string;
  contentType: string;
}): Promise<{ url: string; cloudStoragePath: string; storedInCloud: boolean }> {
  const { uid, projectId, category, fileName, localSourcePath, contentType } = params;
  const cloudStoragePath = `users/${uid}/projects/${projectId}/${category}/${fileName}`;

  // 1. Always keep a local authenticated artifact cache for fast range streaming & fallback
  const localCachePath = resolveArtifactFilePath(uid, projectId, category, fileName);
  await fsp.mkdir(path.dirname(localCachePath), { recursive: true });
  await fsp.copyFile(localSourcePath, localCachePath);

  // 2. Upload to GCS if GCS_BUCKET_NAME is configured & writable
  const status = await checkCloudStorageStatus();
  if (status.provider === 'gcs' && status.bucketName) {
    try {
      const bucket = getGcsClient().bucket(status.bucketName);
      await bucket.upload(localSourcePath, {
        destination: cloudStoragePath,
        metadata: { contentType },
      });
      const [signedUrl] = await bucket.file(cloudStoragePath).getSignedUrl({
        action: 'read',
        expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
      });
      return { url: signedUrl, cloudStoragePath, storedInCloud: true };
    } catch {
      // Fallback to authenticated backend artifact URL below
    }
  }

  // 3. Try Firebase Admin Storage bucket upload if service account has IAM
  const fbConfig = getFirebaseProjectConfig();
  if (fbConfig.projectId && fbConfig.storageBucket && !fbConfig.storageBucket.includes('remixed')) {
    try {
      const app =
        getApps().length > 0
          ? getApp()
          : initializeApp({ projectId: fbConfig.projectId, storageBucket: fbConfig.storageBucket });
      const bucket = getFirebaseAdminStorage(app).bucket(fbConfig.storageBucket);
      const token = crypto.randomUUID();
      await bucket.upload(localSourcePath, {
        destination: cloudStoragePath,
        metadata: {
          contentType,
          metadata: {
            firebaseStorageDownloadTokens: token,
          },
        },
      });
      const encodedPath = encodeURIComponent(cloudStoragePath);
      const url = `https://firebasestorage.googleapis.com/v0/b/${fbConfig.storageBucket}/o/${encodedPath}?alt=media&token=${token}`;
      return { url, cloudStoragePath, storedInCloud: true };
    } catch {
      // Starter Tier preview service accounts do not have IAM write access to bucket; serve via signed backend artifact URL
    }
  }

  return {
    url: signArtifactAccessUrl({ uid, projectId, category, fileName }),
    cloudStoragePath,
    storedInCloud: false,
  };
}

export async function deleteProjectStoredArtifacts(uid: string, projectId: string): Promise<void> {
  if (!isValidEntityId(uid) || !isValidEntityId(projectId)) return;

  const projectLocalDir = path.resolve(ARTIFACT_ROOT, uid, projectId);
  if (projectLocalDir.startsWith(ARTIFACT_ROOT + path.sep)) {
    await fsp.rm(projectLocalDir, { recursive: true, force: true }).catch(() => {});
  }

  const prefix = `users/${uid}/projects/${projectId}/`;
  const status = await checkCloudStorageStatus();
  if (status.provider === 'gcs' && status.bucketName) {
    try {
      await getGcsClient().bucket(status.bucketName).deleteFiles({ prefix, force: true });
    } catch {
      // Best-effort cloud cleanup
    }
  }

  const fbConfig = getFirebaseProjectConfig();
  if (fbConfig.projectId && fbConfig.storageBucket && !fbConfig.storageBucket.includes('remixed')) {
    try {
      const app =
        getApps().length > 0
          ? getApp()
          : initializeApp({ projectId: fbConfig.projectId, storageBucket: fbConfig.storageBucket });
      await getFirebaseAdminStorage(app)
        .bucket(fbConfig.storageBucket)
        .deleteFiles({ prefix, force: true });
    } catch {
      // Starter Tier preview accounts may lack bucket IAM delete; ignore cleanly
    }
  }
}

export async function deleteAllUserStoredArtifacts(uid: string): Promise<void> {
  if (!isValidEntityId(uid)) return;

  const userLocalDir = path.resolve(ARTIFACT_ROOT, uid);
  if (userLocalDir.startsWith(ARTIFACT_ROOT + path.sep)) {
    await fsp.rm(userLocalDir, { recursive: true, force: true }).catch(() => {});
  }

  const prefix = `users/${uid}/`;
  const status = await checkCloudStorageStatus();
  if (status.provider === 'gcs' && status.bucketName) {
    try {
      await getGcsClient().bucket(status.bucketName).deleteFiles({ prefix, force: true });
    } catch {
      // Best-effort cloud cleanup
    }
  }

  const fbConfig = getFirebaseProjectConfig();
  if (fbConfig.projectId && fbConfig.storageBucket && !fbConfig.storageBucket.includes('remixed')) {
    try {
      const app =
        getApps().length > 0
          ? getApp()
          : initializeApp({ projectId: fbConfig.projectId, storageBucket: fbConfig.storageBucket });
      await getFirebaseAdminStorage(app)
        .bucket(fbConfig.storageBucket)
        .deleteFiles({ prefix, force: true });
    } catch {
      // Starter Tier preview accounts may lack bucket IAM delete; ignore cleanly
    }
  }
}
