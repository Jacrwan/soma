import { createClient, type User } from '@supabase/supabase-js';
import { host } from './host';

/**
 * lib/supabase.ts inside the iPhone app (ios/core/vite.config.ts swaps this
 * in). The app owns the sign-in: its session is in the Keychain, and this asks
 * for a fresh token before each request. Nothing here is ever stored.
 */
const { url, key } = host.config();
export const supabase = createClient(url, key, { accessToken: () => host.token() });

// supabase-js refuses `auth` when the token comes from outside. The shared code
// only ever asks who is signed in.
const session = async () => {
  const token = await host.token(), { userId, email } = host.config();
  return token && userId ? { access_token: token, user: { id: userId, email } as User } : null;
};
Object.assign(supabase, {
  auth: {
    getSession: async () => ({ data: { session: await session() }, error: null }),
    getUser: async () => { const s = await session(); return { data: { user: s?.user ?? null }, error: s ? null : new Error('auth_required') }; },
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() { /* the app starts a new core per account */ } } } }),
  },
});
