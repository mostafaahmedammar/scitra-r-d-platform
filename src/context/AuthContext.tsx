import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { AuthState } from '../types';

interface AuthContextValue extends AuthState {
  firebaseUser: User | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  setShareTokenAccess: (tokenOrUrl: string) => Promise<boolean>;
  authFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  authError: string | null;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function extractShareToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const token = url.searchParams.get('share');
      return token ? token.trim() : null;
    }
  } catch {
    // treat as raw token
  }
  return trimmed;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const shareTokenRef = useRef<string | null>(null);
  const [state, setState] = useState<AuthState>({
    loading: true,
    authenticated: false,
    role: null,
    isOwner: false,
    isSharedLink: false,
    email: null,
    displayName: null,
    shareToken: null,
  });

  const refreshServerSession = useCallback(
    async (user: User | null, shareToken: string | null) => {
      try {
        const headers: Record<string, string> = {};
        if (user) {
          const idToken = await user.getIdToken();
          headers['Authorization'] = `Bearer ${idToken}`;
        } else if (shareToken) {
          headers['X-Share-Token'] = shareToken;
        }

        const res = await fetch('/api/auth/me', { headers });
        const data = await res.json();

        if (!res.ok || !data.authenticated) {
          setState({
            loading: false,
            authenticated: false,
            role: null,
            isOwner: false,
            isSharedLink: false,
            email: null,
            displayName: null,
            shareToken: null,
          });
          return false;
        }

        setState({
          loading: false,
          authenticated: true,
          role: data.role,
          isOwner: Boolean(data.isOwner),
          isSharedLink: Boolean(data.isSharedLink),
          email: data.email || null,
          displayName: data.displayName || null,
          shareToken: data.isSharedLink ? shareToken : null,
        });
        return true;
      } catch (err) {
        console.error('Session verification error:', err);
        setState((prev) => ({ ...prev, loading: false, authenticated: false }));
        return false;
      }
    },
    []
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlShare = params.get('share');
    if (urlShare) {
      shareTokenRef.current = urlShare.trim();
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await refreshServerSession(user, shareTokenRef.current);
    });

    return () => unsubscribe();
  }, [refreshServerSession]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      await refreshServerSession(cred.user, null);
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Google Sign-In failed.';
      setAuthError(msg);
    }
  }, [refreshServerSession]);

  const signOut = useCallback(async () => {
    setAuthError(null);
    shareTokenRef.current = null;
    if (window.location.search.includes('share=')) {
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    }
    await firebaseSignOut(auth);
    setState({
      loading: false,
      authenticated: false,
      role: null,
      isOwner: false,
      isSharedLink: false,
      email: null,
      displayName: null,
      shareToken: null,
    });
  }, []);

  const setShareTokenAccess = useCallback(
    async (tokenOrUrl: string): Promise<boolean> => {
      setAuthError(null);
      const token = extractShareToken(tokenOrUrl);
      if (!token || token.length < 16) {
        setAuthError('Please enter a valid Scitra R&D shared access link or token.');
        return false;
      }
      shareTokenRef.current = token;
      const ok = await refreshServerSession(null, token);
      if (!ok) {
        shareTokenRef.current = null;
        setAuthError('Shared link is invalid, expired, or has been revoked by the owner.');
      }
      return ok;
    },
    [refreshServerSession]
  );

  const authFetch = useCallback(
    async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken();
        headers.set('Authorization', `Bearer ${token}`);
      } else if (shareTokenRef.current) {
        headers.set('X-Share-Token', shareTokenRef.current);
      }
      return fetch(input, { ...init, headers });
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        ...state,
        firebaseUser,
        signInWithGoogle,
        signOut,
        setShareTokenAccess,
        authFetch,
        authError,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
