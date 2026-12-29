/**
 * The leaderboard and the Rivalry week widget. On in development and on
 * previews; on somastudy.app only once SCHOOL_RACE is "on" in Vercel (then
 * redeploy). SCHOOL_RACE "off" turns it off anywhere.
 */
export function schoolRaceEnabled(env: Record<string, string | undefined>): boolean {
  if (env.SCHOOL_RACE === 'on') return true;
  return env.SCHOOL_RACE !== 'off' && env.VERCEL_ENV !== 'production';
}
