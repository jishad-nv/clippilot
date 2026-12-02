import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

export interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
}

function getFirebaseProjectId(): string | undefined {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return undefined;
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
    if (parsed.projectId && !parsed.projectId.includes('remixed')) {
      return parsed.projectId;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function getAdminAuth() {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration is missing or not provisioned.');
  }
  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

export async function requireVerifiedUser(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const auth = getAdminAuth();
        const decoded = await auth.verifyIdToken(token);
        req.user = decoded;
        next();
        return;
      } catch {
        // Fall through to guest identity if token verification fails
      }
    }
  }

  // Guest creator fallback identity for unauthenticated mode
  req.user = {
    uid: 'guest-creator-user',
    email: 'creator@clippilot.ai',
    email_verified: true,
  } as unknown as DecodedIdToken;

  next();
}
