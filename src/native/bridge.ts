import { Typo } from '../lib/typo';
import { supabase } from '../lib/supabase';
import { dateAt } from '../components/DashboardV2/liveData';

/** What the parts of the iPhone app's core share: who is signed in, and how answers and news reach the app. */
export async function account(): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('signed_out');
  return user.id;
}
export const today = () => dateAt(new Date(), 0);

/**
 * Words written for the student come back as themselves ("say:" in front, so
 * the app shows them). Anything else is ours, and the app says its own line.
 */
export const say = (words: string) => new Error(`say:${words}`);
const TECHNICAL = /violates|constraint|duplicate key|PGRST|relation |column |syntax error|JWT|undefined|null|is not |\.sql|JSON|fetch|network|load failed|aborted|timed? ?out|_/i;
/** The shared code's own sentence, when it reads like one: starts with a capital, ends like a sentence, nothing technical in it. */
const spoken = (m: string) => /^[A-Z“"].{6,300}[.?!”"]$/s.test(m) && !TECHNICAL.test(m);

export const answer = <A extends unknown[]>(run: (...args: A) => unknown) => async (...args: A) => {
  try { return JSON.stringify({ ok: (await run(...args)) ?? null }); }
  catch (e) {
    const m = e instanceof Error ? e.message : 'failed';
    // What they typed is wrong: the app shakes the field as well as saying so.
    if (e instanceof Typo) return JSON.stringify({ error: `typo:${m}` });
    return JSON.stringify({ error: m.startsWith('say:') || !spoken(m) ? m : `say:${m}` });
  }
};
const calls: Record<string, unknown> = {};
/** Puts functions within the app's reach, as window.soma.<name>. */
export function expose(list: Record<string, (...args: never[]) => unknown>) {
  for (const [name, run] of Object.entries(list)) calls[name] = answer(run as (...args: unknown[]) => unknown);
  Object.assign(window, { soma: calls });
}

type Handlers = Record<string, { postMessage: (body: unknown) => unknown } | undefined>;
/** Tells the app something happened without being asked: words arriving from Soma, a Canvas read that finished. */
export function tell(what: string, value: unknown = null) {
  try { (window as Window & { webkit?: { messageHandlers?: Handlers } }).webkit?.messageHandlers?.somaNews?.postMessage(JSON.stringify({ what, value })); } catch { /* the app is closing */ }
}
