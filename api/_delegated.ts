/**
 * A token from an app the student connected (Claude, through Supabase's OAuth
 * server) names that app in `client_id`; Soma's own sign-in doesn't. Those
 * tokens are for the connector's tools only (_mcp.ts): the rest of Soma's
 * routes refuse them (2026-12-03). Read from a token Supabase has verified.
 */
export function isConnectedAppToken(token: string): boolean {
  try {
    const part = token.split('.')[1];
    if (!part) return false;
    const claims = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as Record<string, unknown>;
    return typeof claims.client_id === 'string' && claims.client_id.length > 0;
  } catch { return false; }
}
