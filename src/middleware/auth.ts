import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { eq, and } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { shareLinks } from '../db/schema.ts';
import { getOrCreateUser } from '../db/users.ts';

export type WorkspaceRole = 'owner' | 'member' | 'shared_user';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: {
    id: number;
    uid: string;
    email: string;
    displayName: string | null;
    role: string;
  };
  workspaceRole?: WorkspaceRole;
  actorUid?: string;
  actorLabel?: string;
}

export async function resolveAuthFromRequest(
  req: AuthRequest
): Promise<boolean> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      const decodedToken = await adminAuth.verifyIdToken(token);
      req.user = decodedToken;
      const email = decodedToken.email || `${decodedToken.uid}@unknown.local`;
      const dbUser = await getOrCreateUser(
        decodedToken.uid,
        email,
        decodedToken.name || null
      );
      req.dbUser = dbUser;
      req.workspaceRole = dbUser.role === 'owner' ? 'owner' : 'member';
      req.actorUid = dbUser.uid;
      req.actorLabel = dbUser.displayName || dbUser.email;
      return true;
    }
  }
  return false;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authenticated = await resolveAuthFromRequest(req);
    if (!authenticated) {
      return res
        .status(401)
        .json({ error: 'Unauthorized: Valid authentication token required.' });
    }
    next();
  } catch (error) {
    console.error('Authentication verification failed:', error);
    return res
      .status(401)
      .json({ error: 'Unauthorized: Invalid or expired authentication token.' });
  }
};

export const requireOwner = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authenticated = await resolveAuthFromRequest(req);
    if (!authenticated || !req.dbUser) {
      return res
        .status(401)
        .json({ error: 'Unauthorized: Application owner sign-in required.' });
    }
    if (req.dbUser.role !== 'owner') {
      return res.status(403).json({
        error:
          'Forbidden: Document management and administrative actions are restricted to the authenticated application owner.',
      });
    }
    next();
  } catch (error) {
    console.error('Owner authorization check failed:', error);
    return res
      .status(401)
      .json({ error: 'Unauthorized: Invalid authentication credentials.' });
  }
};

export const requireWorkspaceAccess = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    // First check Firebase Auth Bearer token
    if (req.headers.authorization?.startsWith('Bearer ')) {
      try {
        const authenticated = await resolveAuthFromRequest(req);
        if (authenticated) {
          return next();
        }
      } catch {
        return res
          .status(401)
          .json({ error: 'Unauthorized: Invalid or expired sign-in token.' });
      }
    }

    // Second check Shared Link Token via header or query param
    const rawShareToken =
      (req.headers['x-share-token'] as string | undefined) ||
      (typeof req.query.share === 'string' ? req.query.share : undefined);

    if (rawShareToken && rawShareToken.trim().length >= 16) {
      const shareToken = rawShareToken.trim();
      const rows = await db
        .select()
        .from(shareLinks)
        .where(
          and(eq(shareLinks.token, shareToken), eq(shareLinks.isActive, true))
        )
        .limit(1);

      if (rows.length > 0) {
        req.workspaceRole = 'shared_user';
        req.actorUid = `shared:${shareToken.slice(0, 12)}`;
        req.actorLabel = 'Shared-Link R&D User';
        return next();
      }
    }

    return res.status(401).json({
      error:
        'Access required: Sign in with Google or open a valid Scitra R&D shared link.',
    });
  } catch (error) {
    console.error('Workspace access check failed:', error);
    return res
      .status(500)
      .json({ error: 'Failed to verify workspace authorization.' });
  }
};
