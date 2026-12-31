import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { joinWithCode, lastTeam, loadCounts, myTeam, rememberedTeam, rememberTeam, RIVALS, schoolName, sendCode, sideOf, type SchoolCount } from '../../lib/schoolTeam';
import { remember } from '../../lib/lastSeen';
import { shake, Typo } from '../../lib/typo';
import { Burst, Doing, DrawnCheck, Roll } from '../shared/Motion';
import styles from './TeamPage.module.css';

const RESEND_AFTER = 60;
/** On the page each side fills with its own colour. */
const PAPER: Record<string, string[]> = { 'berkeley.edu': ['oklch(98% .006 265)', 'oklch(80% .15 82)', 'oklch(72% .1 250)'], 'stanford.edu': ['oklch(98% .006 265)', 'oklch(74% .13 22)', 'oklch(86% .04 75)'] };
const PLAIN = ['oklch(98% .006 265)', 'oklch(76% .11 262)', 'oklch(86% .06 262)'];

/**
 * Join your school's team (2026-12-28): a school email, then the code sent to
 * it. The page is half Berkeley's colour and half Stanford's until an address
 * says which; then that side takes the whole page.
 */
export default function TeamPage({ user }: { user: User | null }) {
  const [email, setEmail] = useState('');
  // What this browser knows already, so the page opens on it; read again below.
  const [known] = useState(() => user ? lastTeam() : rememberedTeam());
  const [sentTo, setSentTo] = useState(known?.email ?? '');
  const [code, setCode] = useState('');
  const [school, setSchool] = useState(known?.school ?? '');
  // Until we know whether this person has joined already, neither the form nor the answer.
  const [checking, setChecking] = useState(known === undefined);
  const [counts, setCounts] = useState<SchoolCount[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0);
  const codeBox = useRef<HTMLInputElement>(null), emailBox = useRef<HTMLInputElement>(null), done = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const prev = document.title, html = document.documentElement, theme = html.dataset.theme;
    document.title = 'Join your school’s team | Soma';
    // Its own colours, in light and dark alike.
    html.dataset.theme = 'light';
    void loadCounts().then(setCounts);
    return () => { document.title = prev; if (theme) html.dataset.theme = theme; else delete html.dataset.theme; };
  }, []);
  const userId = user?.id;
  useEffect(() => {
    let live = true;
    void (userId ? myTeam(userId) : Promise.resolve(rememberedTeam())).then(t => {
      if (!live) return;
      if (t) { setSchool(t.school); setSentTo(t.email ?? ''); }
      else if (t === null && known) { setSchool(''); setSentTo(''); }
      setChecking(false);
    });
    return () => { live = false; };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!wait) return;
    const id = window.setTimeout(() => setWait(w => w - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);
  // Read out on joining; not to someone who only came back to the page.
  const [justJoined, setJustJoined] = useState(false), [drawn, setDrawn] = useState(false);
  useEffect(() => { if (school && justJoined) { done.current?.focus(); setDrawn(true); } }, [school, justJoined]);
  useEffect(() => { if (sentTo && !school) codeBox.current?.focus(); }, [sentTo, school]);

  const side = school ? (school in RIVALS ? school : 'other') : sideOf(sentTo || email);

  async function send(address: string) {
    if (busy) return;
    setBusy(true); setError('');
    try { setSentTo(await sendCode(address)); setCode(''); setWait(RESEND_AFTER); }
    catch (e) { setError((e as Error).message); if (e instanceof Typo) shake(emailBox.current); if (!sentTo) emailBox.current?.focus(); }
    finally { setBusy(false); }
  }
  async function join(digits: string) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const joined = await joinWithCode(sentTo, digits);
      setJustJoined(true);
      setSchool(joined);
      if (user) remember(user.id, 'team', { school: joined, email: sentTo }); else rememberTeam(joined);
      void loadCounts().then(setCounts);
    } catch (e) { setError((e as Error).message); if (e instanceof Typo) shake(codeBox.current); codeBox.current?.select(); }
    finally { setBusy(false); }
  }
  const type = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 6);
    setCode(digits); setError('');
    // The last digit sends it; nobody should have to find a button.
    if (digits.length === 6 && digits !== code) void join(digits);
  };
  const people = counts.find(c => c.school === school)?.people;

  return (
    <div className={styles.page} data-side={side ?? undefined} data-step={school ? 'joined' : sentTo ? 'code' : 'email'}>
      <div className={styles.blue} aria-hidden="true" /><div className={styles.plain} aria-hidden="true" />
      <header className={styles.top}>
        <a href={user ? '/dashboard' : '/'} className={styles.word}>soma</a>
        {user ? <a href="/dashboard">Back to Soma</a> : <a href="/login">Log in</a>}
      </header>
      <main className={styles.main}>
        <section className={styles.pitch}>
          <h1>Who studies more, Berkeley or Stanford?</h1>
          <p>Soma is starting a competition between schools. Every hour you study with Soma’s timer counts for yours. It opens early 2027.</p>
          {counts.length > 0 && <ul className={styles.counts} aria-label="People on each team">
            {counts.slice(0, 5).map(c => <li key={c.school}><b><Roll>{c.people.toLocaleString('en-US')}</Roll></b> {schoolName(c.school)}</li>)}
          </ul>}
        </section>

        <section className={styles.join} aria-live="polite">
          {checking ? null : school ? <>
            <span className={styles.badge} data-new={justJoined || undefined}><DrawnCheck on={drawn || !justJoined} size={28} />{justJoined && <Burst colors={PAPER[school] ?? PLAIN} />}</span>
            <h2 ref={done} tabIndex={-1}>You’re on the {schoolName(school)} team.</h2>
            <p>You’ve joined, and there’s nothing else to do. {people ? `You’re one of ${people.toLocaleString('en-US')}. ` : ''}We’ll email {sentTo || 'you'} when it opens.</p>
            {user ? <a className={styles.button} href="/dashboard">Back to Soma</a> : <>
              <p>Soma plans your week from your classes. It’s free, and your team’s hours will come from its timer.</p>
              <a className={styles.button} href="/signup">Make a free account</a>
            </>}
            <div className={styles.small}><button type="button" onClick={() => { setJustJoined(false); setDrawn(false); setSchool(''); setSentTo(''); setEmail(''); setCode(''); setWait(0); }}>Join with another email</button></div>
          </> : sentTo ? <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (code.length === 6) void join(code); else { setError('The code is 6 digits.'); shake(codeBox.current); } }} noValidate>
            <h2>Check your email</h2>
            <p>We sent a 6-digit code to <strong>{sentTo}</strong>. It works for 10 minutes.</p>
            <label htmlFor="team-code">Code</label>
            <input ref={codeBox} id="team-code" className={styles.code} value={code} onChange={e => type(e.target.value)} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" aria-invalid={!!error} aria-describedby={error ? 'team-error' : undefined} />
            {error && <p id="team-error" role="alert" className={styles.error}>{error}</p>}
            <button className={styles.button} disabled={busy}><Doing busy={busy} working="Joining…">Join the team</Doing></button>
            <div className={styles.small}>
              <button type="button" disabled={busy || wait > 0} onClick={() => void send(sentTo)}>{wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}</button>
              <button type="button" onClick={() => { setSentTo(''); setCode(''); setError(''); setWait(0); }}>Use another email</button>
            </div>
          </form> : <form onSubmit={(e: FormEvent) => { e.preventDefault(); void send(email); }} noValidate>
            <h2>Join your school’s team</h2>
            <label htmlFor="team-email">School email</label>
            <input ref={emailBox} id="team-email" type="email" value={email} onChange={e => { setEmail(e.target.value); setError(''); }} autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="you@berkeley.edu" aria-invalid={!!error} aria-describedby={error ? 'team-error' : 'team-note'} />
            {error && <p id="team-error" role="alert" className={styles.error}>{error}</p>}
            <button className={styles.button} disabled={busy}><Doing busy={busy} working="Sending…">Email me a code</Doing></button>
            <p id="team-note" className={styles.note}>At another school? Join with its email. The schools with the most people get added first. We use your email for this competition only. <a href="/privacy">Privacy</a></p>
          </form>}
        </section>
      </main>
    </div>
  );
}
