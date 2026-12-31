/**
 * You and Settings for the iPhone app: who you are, your courses, study hours,
 * calendars, memory, invites and help. Every save merges into the account the
 * way the website's Settings does. Matched by ios/SomaKit/Sources/SomaKit/You.swift.
 */
import { supabase } from '../lib/supabase';
import { storage } from '../lib/storage';
import { checkCanvasLink } from '../lib/canvas';
import { checkCourseSites } from '../lib/courseSites';
import { CANVAS_CHANGED, startCanvasBridge } from '../lib/canvasExtension';
import { friendlyError, passwordError } from '../lib/errors';
import { fetchAiBudget } from '../lib/aiBudget';
import { requestMemory, type MemoryMutation } from '../lib/aiMemory';
import { getEmailOptIn, setEmailOptIn } from '../lib/emailPreferences';
import { disconnectConnection, listCalendarsForConnection, listConnections, updateSelectedCalendars } from '../lib/googleCalendarConnections';
import { outsideHours } from '../lib/hoursChange';
import { moveInside } from '../lib/hoursMove';
import { pinnedKeys } from '../lib/pinnedBlocks';
import { FRIENDS_NEEDED, inviteLink, loadReferralStatus, ReferralsNotSetUpError } from '../lib/referrals';
import { rescheduleTasks } from '../lib/reschedule';
import { HEARD_FROM, saveHeardFrom, SETUP_SINCE } from '../lib/signupAnswers';
import { nextUnusedColor, SUBJECT_COLORS } from '../lib/subjectColors';
import { getGoogleCalendarLimit, type SubscriptionStatus } from '../lib/subscription';
import { loadThread, markRead, sendAsStudent, unreadReplies } from '../lib/support';
import { DEFAULT_SCHEDULE, type SchedulePrefs } from '../lib/taskScheduler';
import { browserCountry, countryName, loadUniversities, searchUniversities } from '../lib/universities';
import { dateAt, localDate, readPlan } from '../components/DashboardV2/liveData';
import type { GoogleCalendarInfo, Subject, SubjectColor } from '../types';
import { account, expose, say, tell, today } from './bridge';
import { host } from './host';

const demo = import.meta.env.MODE === 'demo';
const OFFLINE = 'Couldn’t reach Soma. Check your connection and try again.';
async function token() { const { data: { session } } = await supabase.auth.getSession(); if (!session) throw new Error('signed_out'); return session.access_token; }
async function stripe<T>(body: Record<string, unknown>): Promise<T | null> {
  const res = await fetch('/api/stripe', { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) }).catch(() => null);
  return res?.ok ? await res.json() as T : null;
}

// ── Who you are ─────────────────────────────────────────────────────────────
type AuthUser = { email?: string; created_at?: string; app_metadata?: { provider?: string }; user_metadata?: Record<string, unknown>; identities?: { provider: string }[] | null };
/** The account as the sign-in service has it. The app holds only a session, so this asks. */
async function authUser(method: 'GET' | 'PUT' = 'GET', body?: unknown): Promise<AuthUser> {
  if (demo) return { email: 'maya.chen@berkeley.edu', app_metadata: { provider: 'google' }, user_metadata: { full_name: 'Maya Chen' }, identities: [{ provider: 'google' }] };
  const { url, key } = host.config();
  const res = await fetch(`${url}/auth/v1/user`, { method, headers: { apikey: key, Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }).catch(() => { throw new Error('offline'); });
  const out = await res.json().catch(() => ({})) as AuthUser & { error_code?: string; code?: string };
  if (!res.ok) throw out.error_code === 'reauthentication_needed' ? say('One more step, to be sure it’s you: log out, choose Forgot your password, and set it from the email.') : say(passwordError(out.error_code) ?? friendlyError('general'));
  return out;
}
async function me() {
  const userId = await account(), [u, s, emails] = await Promise.all([authUser(), storage.getSettings(), getEmailOptIn(userId)]);
  return {
    email: u.email ?? '', name: String(u.user_metadata?.full_name ?? u.user_metadata?.name ?? ''), education: s.educationLevel ?? null,
    university: s.university ? { ...s.university, place: countryName(s.university.country) } : null, emails: emails ?? null,
    google: u.app_metadata?.provider === 'google' || !!u.identities?.some(i => i.provider === 'google'),
    password: u.app_metadata?.provider === 'email' || !!u.identities?.some(i => i.provider === 'email') || u.user_metadata?.password_set === true,
  };
}
const universities = async (typed: string) => searchUniversities(await loadUniversities(), typed, browserCountry(), 12).map(u => ({ ...u, place: countryName(u.country) }));
const LEVELS = ['middle', 'high', 'college', 'grad', 'other'];
async function saveMe(education: string | null, university: { name: string; country: string } | null) {
  await account();
  if (education && !LEVELS.includes(education)) throw say('Pick one of the options.');
  // A university only means something for college and grad students.
  const keep = education === 'college' || education === 'grad' ? university : null;
  await saveBoth({ educationLevel: education ?? undefined, university: keep ? { name: keep.name, country: keep.country } : undefined });
}
type Saved = Parameters<typeof storage.saveSettings>[0];
/** The account's copy, merged, then this phone's: what decides where work goes reads the second. */
async function saveBoth(patch: Saved) { await storage.saveSettings(patch); storage.setSomaSettings({ ...storage.getSomaSettings(), ...patch }); }
async function savePassword(password: string) {
  if (password.length < 6) throw say(passwordError('weak_password')!);
  await authUser('PUT', { password, data: { password_set: true } });
}
async function saveEmails(on: boolean) { if (!await setEmailOptIn(await account(), on)) throw new Error('offline'); }
async function saveClock(clock24: boolean) { await account(); await saveBoth({ timeFormat: clock24 ? '24h' : '12h' }); }
/** Everything goes: the server cancels the plan, then removes the account and all of its rows and files. */
async function deleteAccount() {
  if (demo) return;
  const res = await fetch('/api/delete-account', { method: 'POST', headers: { Authorization: `Bearer ${await token()}` } }).catch(() => null);
  if (!res?.ok) throw say('Your account couldn’t be deleted just now. Nothing was removed. Please try again.');
}

// ── Study hours and placing work ────────────────────────────────────────────
type Hours = { start: string; end: string; off?: boolean };
function hoursNow() {
  const s = storage.getSomaSettings(), p = { ...DEFAULT_SCHEDULE, ...(s.schedule ?? {}) };
  return {
    start: s.studyWindow.start, end: s.studyWindow.end, off: !!s.studyWindow.off, late: !!s.invadePersonalTime,
    days: Array.from({ length: 7 }, (_, d) => { const w = p.days?.[String(d)] as Hours | undefined; return w ? { start: w.start, end: w.end, off: !!w.off } : null; }),
    early: p.finishEarly, spread: p.spread, most: p.maxPerDay, imported: p.autoImported,
  };
}
const hours = async () => { await account(); return hoursNow(); };
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Saves them, then says which planned blocks the new hours leave outside: they move only if the student says so. */
async function saveHours(h: ReturnType<typeof hoursNow>) {
  const userId = await account(), was = storage.getSomaSettings();
  if (!HM.test(h.start) || !HM.test(h.end) || (!h.off && h.start === h.end)) throw say('The earliest start and latest end can’t be the same time.');
  const days: NonNullable<SchedulePrefs['days']> = {};
  h.days.forEach((w, d) => { if (w && HM.test(w.start) && HM.test(w.end)) days[String(d)] = w.off ? { start: w.start, end: w.end, off: true } : { start: w.start, end: w.end }; });
  await saveBoth({ studyWindow: { start: h.start, end: h.end, off: h.off }, invadePersonalTime: h.late, schedule: { ...(was.schedule ?? {}), days, finishEarly: h.early, spread: h.spread, maxPerDay: h.most, autoImported: h.imported } });
  await rescheduleTasks(userId, 'plan');
  if (was.studyWindow.start === h.start && was.studyWindow.end === h.end && !!was.studyWindow.off === h.off) return [];
  const now = new Date(), snapshot = await readPlan(userId, today(), 0, 7);
  if (snapshot.calendarError) return [];
  return outsideHours(snapshot, { start: h.start, end: h.end, off: h.off }, today(), now, pinnedKeys(userId, snapshot.sessions)).map(o => {
    const at = dateAt(today(), o.block.day), [hh, mm] = o.block.time.split('–')[0].split(':').map(Number); at.setHours(hh, mm);
    return { id: String(o.block.id), title: o.block.title, start: at.toISOString(), pinned: o.pinned };
  });
}
async function moveIn(ids: string[]) {
  const { moves, left } = await moveInside(await account(), new Set(ids));
  return `Moved ${moves.length} ${moves.length === 1 ? 'block' : 'blocks'} inside your study hours.${left.length ? ` There’s no room this week for ${left.map(b => `“${b.title}”`).join(', ')}, so ${left.length === 1 ? 'it stays' : 'they stay'} put.` : ''}`;
}

// ── Courses ─────────────────────────────────────────────────────────────────
async function courses() {
  await account();
  const [list, todos] = await Promise.all([storage.fetchSubjects(), storage.fetchAllTodos()]), day = localDate(new Date());
  storage.setSubjects(list);
  return { colors: SUBJECT_COLORS, courses: list.filter(s => s.name !== 'Personal commitments').map(s => ({ id: s.id, name: s.name, color: s.color, archived: !!s.archived, canvas: s.source === 'canvas', due: todos.filter(t => t.subjectId === s.id && t.dueDate && t.dueDate.slice(0, 10) >= day && t.status !== 'done').length })) };
}
type CourseAct = { do: 'add' | 'save' | 'archive' | 'restore' | 'delete'; id?: string; name?: string; color?: string };
async function courseAct(a: CourseAct) {
  await account();
  const list = await storage.fetchSubjects(), it = list.find(s => s.id === a.id), name = (a.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (a.do !== 'add' && !it) throw new Error('changed_elsewhere');
  if (a.do === 'add' || a.do === 'save') {
    if (!name) throw say('Give the course a name.');
    if (list.some(s => !s.archived && s.id !== a.id && s.name.toLowerCase() === name.toLowerCase())) throw say('You already have a course with that name.');
  }
  const color = SUBJECT_COLORS.find(c => c === a.color) as SubjectColor | undefined;
  if (a.do === 'add') await storage.saveSubject({ id: crypto.randomUUID(), name, color: color ?? nextUnusedColor(list.filter(s => !s.archived)), totalTimeToday: 0, archived: false, source: 'manual' } as Subject);
  if (a.do === 'save') await storage.saveSubject({ ...it!, name, color: color ?? it!.color });
  if (a.do === 'archive') await storage.saveSubject({ ...it!, archived: true });
  if (a.do === 'restore') await storage.saveSubject({ ...it!, archived: false });
  if (a.do === 'delete') await storage.deleteSubject(it!.id);
  const out = await courses();
  window.dispatchEvent(new Event('soma_subjects_changed'));
  return out;
}

// ── Google Calendar ─────────────────────────────────────────────────────────
const status = async () => {
  const [s, b] = await Promise.all([stripe<{ status?: SubscriptionStatus }>({ action: 'get-subscription' }), fetchAiBudget().catch(() => null)]);
  return b && 'unlimited' in b ? 'active' : s?.status ?? 'unavailable';
};
async function calendars() {
  await account();
  const [list, plan] = await Promise.all([listConnections().catch(() => { throw new Error('offline'); }), status()]);
  // One just connected shows nothing until some are picked: its main one, as on the website.
  const all = await Promise.all(list.map(async c => {
    const every = await listCalendarsForConnection(c.id).catch(() => null);
    let picked = c.selectedCalendars;
    const main = (every ?? []).filter(x => x.primary);
    if (!picked.length && main.length && !seen.has(c.id)) { seen.add(c.id); await updateSelectedCalendars(c.id, main); picked = main; fresh(); }
    return { id: c.id, email: c.googleEmail, failed: !every, calendars: (every ?? c.selectedCalendars).map(x => ({ id: x.id, name: x.summary, color: x.backgroundColor ?? null, main: !!x.primary, on: picked.some(p => p.id === x.id) })) };
  }));
  return { limit: getGoogleCalendarLimit(plan), accounts: all };
}
/** Looked at once already: someone who then turns every calendar off meant it. */
const seen = new Set<string>();
const fresh = () => { storage.setGoogleCacheTimestamp(0); window.dispatchEvent(new CustomEvent('soma_gcal_updated')); };
async function calendarPick(connection: string, id: string, on: boolean) {
  await account(); seen.add(connection);
  const [every, list] = await Promise.all([listCalendarsForConnection(connection), listConnections()]), now = list.find(c => c.id === connection)?.selectedCalendars ?? [];
  const next: GoogleCalendarInfo[] = on ? [...now.filter(c => c.id !== id), ...every.filter(c => c.id === id)] : now.filter(c => c.id !== id);
  await updateSelectedCalendars(connection, next); fresh();
}
async function calendarOff(connection: string) { await account(); await disconnectConnection(connection); fresh(); return calendars(); }
const CALLBACK = () => `${location.origin}/api/google-calendar-oauth-callback`;
let asked = '';
/** Google's page for allowing it. `state` starts with "app." so the answer comes back here (api/_googleCallback.ts), and only an answer to this very question is taken. */
async function calendarAsk() {
  await account();
  const { google } = await (await fetch('/open.json', { cache: 'no-cache' })).json().catch(() => ({})) as { google?: string };
  if (!google) throw say('Google Calendar can’t be connected from the app just yet.');
  asked = `app.${crypto.randomUUID()}${crypto.randomUUID()}`;
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: google, redirect_uri: CALLBACK(), response_type: 'code', scope: 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/userinfo.email', access_type: 'offline', prompt: 'consent select_account', state: asked })}`;
}
async function calendarDone(code: string, state: string) {
  if (!asked || state !== asked) throw say('That sign-in didn’t start here. Try connecting again.');
  asked = '';
  const res = await fetch('/api/google-calendar-connections', { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'connect', code, redirectUri: CALLBACK() }) }).catch(() => { throw new Error('offline'); });
  const out = await res.json().catch(() => ({})) as { error?: string };
  if (!res.ok) throw say(out.error?.startsWith('limit_reached') ? `You’ve connected as many Google accounts as your plan allows (${out.error.split('_').pop()}).` : 'Google didn’t connect. Please try again.');
  fresh();
  return calendars();
}

// ── Your plan, memory, invites and help ─────────────────────────────────────
type Sub = { status?: SubscriptionStatus; plan?: string; trialEndsAt?: string | null; extensionEndsAt?: string | null; currentPeriodEnd?: string | null; cancelAtPeriodEnd?: boolean };
const iso = (t: string | null | undefined) => t && !Number.isNaN(+new Date(t)) ? new Date(t).toISOString() : null;
/** What they have and until when. Words only: Apple doesn't want an app pointing at paying somewhere else. */
async function plan() {
  await account();
  const [s, b] = await Promise.all([stripe<Sub>({ action: 'get-subscription' }), fetchAiBudget().catch(() => null)]);
  return { status: b && 'unlimited' in b ? 'active' : s?.status ?? 'unavailable', until: iso(s?.status === 'trialing' ? s.trialEndsAt : s?.status === 'trial_extended' ? s.extensionEndsAt : s?.status === 'active' ? s.currentPeriodEnd : null), ending: !!s?.cancelAtPeriodEnd, used: b && 'percent' in b ? b.percent : null, resets: iso(b && 'resetsAt' in b ? b.resetsAt : null) };
}
async function memory(action: MemoryMutation | null) {
  await account();
  const m = await requestMemory(await token(), action ?? undefined);
  return { on: m.enabled, notes: (m.notes ?? []).map(n => ({ id: n.id, title: n.title, note: n.note, at: n.updatedAt })), facts: m.entries.map(e => ({ key: e.key, words: e.content, learned: e.source === 'auto' })) };
}
async function invites() {
  await account();
  try { const s = await loadReferralStatus(); return { link: inviteLink(s.code), counted: s.counted, needed: s.needed, wait: iso(s.waitUntil), joined: s.totalFriends, weeks: s.rewards.length }; }
  catch (e) { if (demo) return { link: inviteLink('maya2k4x'), counted: 2, needed: FRIENDS_NEEDED, wait: null, joined: 3, weeks: 0 }; if (e instanceof ReferralsNotSetUpError) return null; throw e; }
}
const said = (list: Awaited<ReturnType<typeof loadThread>>) => list.map(m => ({ id: m.id, mine: m.sender === 'user', text: m.body, at: iso(m.createdAt) ?? new Date().toISOString() }));
async function help() {
  const userId = await account(), list = await loadThread(userId).catch(e => { if (demo) return []; throw e; });
  if (list.some(m => m.sender === 'owner' && !m.readAt)) await markRead(userId);
  return said(list);
}
async function helpSend(text: string) { await account(); await sendAsStudent(text.trim(), 'iPhone app'); return help(); }
const helpUnread = async () => demo ? 0 : (await unreadReplies(await account())).count;

// ── Setup, for a new account ────────────────────────────────────────────────
/** Where setup stands. The birth year is all that's kept of a birthday. */
async function setup() {
  const userId = await account(), { data, error } = await supabase.from('settings').select('data').eq('user_id', userId).maybeSingle();
  if (error) throw say(OFFLINE);
  const s = (data?.data ?? {}) as Partial<Awaited<ReturnType<typeof storage.getSettings>>>;
  // From before setup was tracked: done, silently, as on the website.
  if (!s.onboardingCompleted && !s.setupStep && Date.parse((await authUser()).created_at ?? '') < SETUP_SINCE) { await saveBoth({ onboardingCompleted: true }); s.onboardingCompleted = true; }
  return { done: !!s.onboardingCompleted, step: s.setupStep ?? 1, birthYear: s.birthYear ?? null, education: s.educationLevel ?? null, university: s.university ? { ...s.university, place: countryName(s.university.country) } : null, heard: HEARD_FROM.map(h => ({ value: h.value, name: h.label })) };
}
/** Saved as each step is reached, so setup picks up where it was on any device. The website's step numbers. */
async function setupStep(step: number, birthYear: number | null, education: string | null, university: { name: string; country: string } | null) {
  await account();
  const keep = education === 'college' || education === 'grad' ? university : null;
  await saveBoth({ setupStep: step, ...(birthYear ? { birthYear } : {}), ...(education ? { educationLevel: education, university: keep ? { name: keep.name, country: keep.country } : undefined } : {}) });
}
async function setupHeard(heard: string | null, other: string, emails: boolean) { const id = await account(); await Promise.all([heard ? saveHeardFrom(id, heard, other) : null, setEmailOptIn(id, emails, 'onboarding')]); }
async function setupDone() { await account(); await saveBoth({ onboardingCompleted: true, setupStep: undefined }); }

// ── While the app is open ───────────────────────────────────────────────────
let since = '', stop: (() => void) | undefined;
/** What the website does by itself while a page is open: Canvas and course sites read again every two hours. The app is told when something new came in. */
async function keepCurrent() {
  const userId = await account();
  if (since === userId) return;
  since = userId; stop?.();
  if (demo) return;
  await storage.whenTokensLoaded();
  const changed = () => tell('changed');
  const canvas = () => void checkCanvasLink().catch(() => undefined), sites = () => void checkCourseSites().catch(() => undefined);
  const off = startCanvasBridge(userId), a = window.setInterval(canvas, 10 * 60_000), b = window.setInterval(sites, 10 * 60_000), c = window.setTimeout(sites, 60_000);
  window.addEventListener(CANVAS_CHANGED, changed); window.addEventListener('soma_rescheduled', changed);
  stop = () => { off(); clearInterval(a); clearInterval(b); clearTimeout(c); window.removeEventListener(CANVAS_CHANGED, changed); window.removeEventListener('soma_rescheduled', changed); };
  canvas();
}

expose({ me, universities, saveMe, savePassword, saveEmails, saveClock, deleteAccount, hours, saveHours, moveIn, courses, courseAct, calendars, calendarPick, calendarOff, calendarAsk, calendarDone, accountPlan: plan, memory, invites, help, helpSend, helpUnread, setup, setupStep, setupHeard, setupDone, keepCurrent });
