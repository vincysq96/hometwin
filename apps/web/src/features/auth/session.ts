import { logout as apiLogout, session as apiSession, type SessionInfo } from '@hometwin/api-client';
import { useQuery } from '@tanstack/react-query';
import { setCsrfToken, unwrap } from '../../lib/api';

export const sessionQueryKey = ['session'] as const;

export type SignedInSession = SessionInfo & { user: NonNullable<SessionInfo['user']> };

/** Returns the session, or null when the visitor is not signed in. */
export async function fetchSession(): Promise<SignedInSession | null> {
  const info = unwrap(await apiSession());
  setCsrfToken(info.authenticated ? (info.csrfToken ?? null) : null);
  return info.authenticated && info.user ? (info as SignedInSession) : null;
}

export function useSession() {
  return useQuery({ queryKey: sessionQueryKey, queryFn: fetchSession, staleTime: 60_000 });
}

/** Full-page navigation: the OIDC flow is handled by the API (BFF), never by JavaScript. */
export function loginUrl(returnTo: string): string {
  return `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
}

export async function logout(navigate: (url: string) => void): Promise<void> {
  const result = unwrap(await apiLogout());
  setCsrfToken(null);
  navigate(result.logoutUrl ?? '/');
}
