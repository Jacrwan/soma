/// <reference types="node" />
import { createClient } from '@supabase/supabase-js';
import { isRateLimited } from './_rateLimit';
import { isConnectedAppToken } from './_delegated';

/**
 * Connect the Soma for Canvas extension (2026-12-05). A signed-in Soma tab
 * asks for a one-time sign-in code for its own account; bridge.js hands it to
 * the extension, which exchanges it with Supabase for a session of its own
 * (extension/soma-api.js). The code is the hashed token of a magic link that
 * is never emailed. It is single-use and expires with Supabase's OTP expiry.
 *
 * Who: only the account the caller's verified token belongs to. Nothing in
 * the request names a user. Connected-app tokens are refused, as on every
 * other route. Served by api/memory.ts (?route=extension-session) to stay
 * within the 12-function cap; vercel.json maps /api/extension-session to it.
 */

type Deps = {
  authenticate?: (token: string) => Promise<{ id: string; email: string | null }>;
  mint?: (email: string) => Promise<string>;
  limited?: (req: unknown) => boolean;
};

function admin() {
  const url = process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('not configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (u, init) => fetch(u, { ...init, signal: AbortSignal.timeout(5000) }) } });
}

export function createExtensionSessionHandler(deps: Deps = {}) {
  return async (req: any, res: any) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
    const header = req.headers.authorization;
    const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return res.status(401).json({ error: 'auth_required' });
    if ((deps.limited ?? (r => isRateLimited(r, 'extension-session', { max: 5 })))(req)) return res.status(429).json({ error: 'rate_limit' });
    let user: { id: string; email: string | null };
    try {
      user = await (deps.authenticate ?? (async (t: string) => {
        const { data: { user: u }, error } = await admin().auth.getUser(t);
        if (error || !u) throw new Error('auth');
        return { id: u.id, email: u.email ?? null };
      }))(token);
    } catch { return res.status(401).json({ error: 'auth_required' }); }
    if (isConnectedAppToken(token)) return res.status(403).json({ error: 'not_for_connected_apps' });
    if (!user.email) return res.status(400).json({ error: 'no_email' });
    try {
      const tokenHash = await (deps.mint ?? (async (email: string) => {
        const { data, error } = await admin().auth.admin.generateLink({ type: 'magiclink', email });
        const hash = data?.properties?.hashed_token;
        if (error || !hash) throw new Error('mint');
        return hash;
      }))(user.email);
      return res.status(200).json({ tokenHash });
    } catch {
      console.error(JSON.stringify({ event: 'extension_session_failed' }));
      return res.status(503).json({ error: 'unavailable' });
    }
  };
}

export default createExtensionSessionHandler();
