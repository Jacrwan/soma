import { createClient } from '@supabase/supabase-js'
import { mayUseUrlSession } from './urlSession'
import { createDemoClient } from '../demo/client'

/** Here from an emailed password link. Noted as the address is read: Supabase says it only once, often before the app listens. */
export const passwordLink = { opened: false }

// `npm run demo` (and the lighter `npm run promo`) swaps in seeded, in-memory
// data for screen recordings.
export const supabase = import.meta.env.MODE === 'demo' || import.meta.env.MODE === 'promo'
  ? createDemoClient()
  : createClient(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_ANON_KEY,
    {
      auth: {
        detectSessionInUrl: (_url: URL, params: Record<string, string>) => {
          let stored: string | null = null
          try { stored = localStorage.getItem(`sb-${new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`) } catch { /* storage blocked */ }
          const may = mayUseUrlSession(params, stored)
          if (!may && params.access_token) {
            history.replaceState(null, '', location.pathname)
            setTimeout(() => window.alert('That link is for another Soma account. Log out first, then open it again.'), 0)
          }
          if (may && params.type === 'recovery') passwordLink.opened = true
          return may
        },
      },
    }
  )
