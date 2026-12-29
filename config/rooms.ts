/**
 * Study rooms, and the characters students make for them. On in development
 * and on previews; on somastudy.app only once ROOMS is "on" in Vercel (then
 * redeploy). ROOMS "off" turns them off anywhere, without touching the rest.
 */
export function roomsEnabled(env: Record<string, string | undefined>): boolean {
  if (env.ROOMS === 'on') return true;
  return env.ROOMS !== 'off' && env.VERCEL_ENV !== 'production';
}
