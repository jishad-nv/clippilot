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
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authentication required.',
      code: 'AUTH_MISSING_TOKEN',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      error: 'Authentication token is empty.',
      code: 'AUTH_EMPTY_TOKEN',
    });
    return;
  }

  try {
    const auth = getAdminAuth();
    const decoded = await auth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({
        error: 'Email verification is required before accessing project processing endpoints.',
        code: 'AUTH_EMAIL_UNVERIFIED',
      });
      return;
    }
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({
      error: 'Invalid or expired authentication token.',
      code: 'AUTH_INVALID_TOKEN',
    });
  }
}
