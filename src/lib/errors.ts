const MESSAGES = {
  ai:       "Sorry, I'm having trouble responding right now. Please try again in a moment.",
  canvas:   "Couldn't connect to Canvas. Check your URL and token in Settings.",
  calendar: "Google Calendar is unavailable right now. Try reconnecting in Settings.",
  auth:     "Something went wrong with your account. Please try signing in again.",
  data:     "Your data couldn't be loaded. Please refresh the page.",
  general:  "Something went wrong. Please try again.",
} as const;

export function friendlyError(context: keyof typeof MESSAGES): string {
  return MESSAGES[context];
}

/** What to tell the student when a password or an auth email is refused, by Supabase's code. */
export function passwordError(code: string | undefined): string | null {
  if (code === 'over_email_send_rate_limit') return 'Too many emails were sent just now. Please wait a few minutes and try again, or continue with Google.';
  if (code === 'email_address_invalid') return 'That email address can’t receive mail. Please check it.';
  if (code === 'weak_password') return 'Please choose a stronger password (at least 6 characters).';
  if (code === 'same_password') return 'That’s the password you have already. Pick a different one.';
  if (code === 'user_already_exists' || code === 'email_exists') return TAKEN;
  return null;
}
export const TAKEN = 'That email already has an account. Log in instead, with Google if that’s how you made it, or reset your password.';
