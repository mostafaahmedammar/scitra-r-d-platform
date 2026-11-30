import { db } from './index.ts';
import { users } from './schema.ts';
import { eq } from 'drizzle-orm';

const INITIAL_OWNER_EMAIL = (
  process.env.OWNER_EMAIL || 'mostafa.ammar.ehc@gmail.com'
).trim().toLowerCase();

export function isConfiguredOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === INITIAL_OWNER_EMAIL;
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null
) {
  try {
    const resolvedRole = isConfiguredOwnerEmail(email) ? 'owner' : 'member';
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName || null,
        role: resolvedRole,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName || null,
          role: resolvedRole,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}

export async function getUserByUid(uid: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Database query failed in getUserByUid:', error);
    throw new Error('Failed to fetch user profile.', { cause: error });
  }
}
