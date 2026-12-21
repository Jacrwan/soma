import { supabase } from './supabase';
import { GoogleCalendarConnection, GoogleCalendarEvent, GoogleCalendarInfo } from '../types';

export class GoogleCalendarError extends Error {}

async function getSupabaseToken(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? '';
}

async function post<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const token = await getSupabaseToken();
  const res = await fetch('/api/google-calendar-connections', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ action, ...body }),
  });
  if (res.status === 401) {
    const errBody = await res.json().catch(() => ({})) as { error?: string };
    if (errBody.error === 'google_token_expired') throw new GoogleCalendarError('google_token_expired');
    throw new GoogleCalendarError('auth_required');
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({})) as { error?: string };
    throw new GoogleCalendarError(errBody.error || 'request_failed');
  }
  return res.json() as Promise<T>;
}

export async function listConnections(): Promise<GoogleCalendarConnection[]> {
  const { connections } = await post<{ connections: GoogleCalendarConnection[] }>('list');
  return connections;
}

export async function listCalendarsForConnection(connectionId: string): Promise<GoogleCalendarInfo[]> {
  const { calendars } = await post<{ calendars: GoogleCalendarInfo[] }>('list_calendars', { connectionId });
  return calendars;
}

export async function updateSelectedCalendars(connectionId: string, calendars: GoogleCalendarInfo[]): Promise<void> {
  await post('update_selected', { connectionId, calendars });
}

export async function disconnectConnection(connectionId: string): Promise<void> {
  await post('disconnect', { connectionId });
}

const LINK_KEY = 'soma_gcal_link';
/** Back from Google with a code, at /settings#gcal_code=…: whether there is one to finish. */
export const hasLinkToFinish = () => window.location.hash.startsWith('#gcal_code=');

/** Finishes a link this browser started, for whoever is signed in. Resolves to where Settings says how it went. */
export async function finishConnectFlow(): Promise<string> {
  const back = new URLSearchParams(window.location.hash.slice(1));
  window.history.replaceState(null, '', window.location.pathname);
  let started: { state?: string; redirectUri?: string } = {};
  try { started = JSON.parse(sessionStorage.getItem(LINK_KEY) ?? '{}') as typeof started; sessionStorage.removeItem(LINK_KEY); } catch { /* nothing to match */ }
  if (!started.state || started.state !== back.get('gcal_state')) return '/settings?gcal_error=invalid_state';
  try {
    const { email } = await post<{ email: string }>('connect', { code: back.get('gcal_code') ?? '', redirectUri: started.redirectUri });
    return `/settings?gcal_connected=${encodeURIComponent(email)}`;
  } catch (e) {
    return `/settings?gcal_error=${encodeURIComponent(e instanceof GoogleCalendarError ? e.message : 'request_failed')}`;
  }
}

// Kicks off the OAuth flow for adding a Google account. Redirects the whole
// page (standard OAuth redirect flow) — nothing to await, the browser leaves.
export async function startConnectFlow(): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return;

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  if (!clientId) {
    console.error('[soma] VITE_GOOGLE_CLIENT_ID is not set — cannot initiate Calendar OAuth');
    return;
  }

  const scopes = [
    'https://www.googleapis.com/auth/calendar.readonly',
    'https://www.googleapis.com/auth/userinfo.email',
  ].join(' ');

  const redirectUri = `${window.location.origin}/api/google-calendar-oauth-callback`;
  const state = `${crypto.randomUUID()}${crypto.randomUUID()}`;

  const params = new URLSearchParams({
    client_id:     clientId,
    redirect_uri:  redirectUri,
    response_type: 'code',
    scope:         scopes,
    access_type:   'offline',
    prompt:        'consent select_account', // force account chooser so adding a 2nd account doesn't silently reuse the 1st
    // Only this browser knows it, and it's checked when Google sends the student back.
    state,
  });
  try { sessionStorage.setItem(LINK_KEY, JSON.stringify({ state, redirectUri })); } catch { return; }

  window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/**
 * Events from every selected calendar, and how many connected accounts have
 * calendars selected (`connected`: 0 = none connected, so no events doesn't
 * mean a free week; null = this server didn't say).
 */
export async function fetchCalendar(timeMin: string, timeMax: string, requireComplete = false): Promise<{ events: GoogleCalendarEvent[]; connected: number | null }> {
  const token = await getSupabaseToken();
  if (!token) return { events: [], connected: null };
  const res = await fetch('/api/google-calendar-events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ timeMin, timeMax }),
  });
  if (!res.ok) throw new GoogleCalendarError('fetch_failed');
  const data = await res.json() as { events: GoogleCalendarEvent[]; incomplete?: boolean; connected?: number };
  if (requireComplete && data.incomplete) throw new GoogleCalendarError('incomplete_calendar');
  return { events: data.events, connected: typeof data.connected === 'number' ? data.connected : null };
}
export async function fetchAggregatedEvents(timeMin: string, timeMax: string, requireComplete = false): Promise<GoogleCalendarEvent[]> {
  return (await fetchCalendar(timeMin, timeMax, requireComplete)).events;
}
