/** What the iPhone app gives the shared code: where to talk to, who is signed in, and a fresh token when asked. */
export type HostConfig = { url: string; key: string; userId: string; email: string };
type Handler = { postMessage: (body: unknown) => Promise<unknown> };
type HostWindow = Window & { __SOMA_HOST__?: HostConfig; webkit?: { messageHandlers?: Record<string, Handler | undefined> } };

const w = window as HostWindow;
export const host = {
  config: (): HostConfig => w.__SOMA_HOST__ ?? { url: 'https://invalid.supabase.co', key: 'none', userId: '', email: '' },
  /** Null when signed out. The app refreshes it when it's about to expire. */
  token: async (): Promise<string | null> => {
    const t = await w.webkit?.messageHandlers?.somaToken?.postMessage(null);
    return typeof t === 'string' && t ? t : null;
  },
};
