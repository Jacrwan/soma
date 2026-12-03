/**
 * Whether a sign-in carried by the address (an email link, Google) may be
 * taken. Not over somebody else's: a link must not swap the account this
 * browser is signed in to. They sign out first.
 */
export function mayUseUrlSession(params: Record<string, string>, storedSession: string | null): boolean {
  if (!params.access_token) return Boolean(params.error_description);
  if (!storedSession) return true;
  let here: unknown;
  try { here = JSON.parse(storedSession)?.user?.id; } catch { return true; }
  if (!here) return true;
  try {
    return JSON.parse(atob(params.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub === here;
  } catch { return false; }
}
