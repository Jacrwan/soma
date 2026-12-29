import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { storage } from '../../lib/storage';
import { CANVAS_CHANGED, deepSyncStatus } from '../../lib/canvasExtension';
import { listCalendarsForConnection, listConnections, startConnectFlow, updateSelectedCalendars } from '../../lib/googleCalendarConnections';
import { useSubscription } from '../../lib/subscription';
import { TRIAL_DAYS } from '../../lib/pricing';
import { TrialPlanForm } from '../Trial/TrialSetupModal';
import CanvasSetup from './CanvasSetup';
import { getFeed } from '../../lib/canvasFeed';
import type { University } from '../../lib/universities';
import UniversityPicker from '../shared/UniversityPicker';
import InviteLink from '../shared/InviteLink';
import { FRIENDS_NEEDED } from '../../lib/referrals';
import { EMAIL_OPT_IN_DEFAULT, HEARD_FROM, saveHeardFrom } from '../../lib/signupAnswers';
import { setEmailOptIn } from '../../lib/emailPreferences';
import { supabase } from '../../lib/supabase';
import styles from './OnboardingFlow.module.css';

export const EDUCATION_OPTIONS = [
  { id: 'middle',  icon: '🏫', label: 'Middle School' },
  { id: 'high',    icon: '🎒', label: 'High School' },
  { id: 'college', icon: '🎓', label: 'College / University' },
  { id: 'grad',    icon: '📚', label: 'Graduate / Post-grad' },
  { id: 'other',   icon: '💼', label: 'Other' },
] as const;

export type EducationId = typeof EDUCATION_OPTIONS[number]['id'];

export const EDUCATION_LABELS: Record<EducationId, string> = {
  middle:  'Middle School',
  high:    'High School',
  college: 'College / University',
  grad:    'Graduate / Post-grad',
  other:   'Other',
};

const PROGRESS_KEY = 'soma_ob_progress';
// Step ids stay put (a tab mid-setup keeps its step across a deploy); the order
// is ORDER. 7, "How did you hear about Soma?", comes after education (2026-12-05).
type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7;
const ORDER: Step[] = [1, 2, 7, 3, 4, 5];
type Progress = { step?: Step; birthday?: string; education?: EducationId | ''; university?: University | null; calendarTried?: boolean };
function readProgress(): Progress {
  try { return JSON.parse(sessionStorage.getItem(PROGRESS_KEY) ?? '{}') as Progress; } catch { return {}; }
}

/** What the account already holds from a setup left halfway, on any device. */
export type SetupSoFar = { step?: number; birthYear?: number; education?: string; university?: University };

/** Whether this tab is partway through sign-up: Google Calendar leaves for Google and comes back. */
export function onboardingInProgress(): boolean {
  return !!readProgress().step;
}

interface Props {
  userName: string;
  /** Where they left off, if they did. */
  resume?: SetupSoFar;
  onComplete: () => void;
}

export default function OnboardingFlow({ userName, resume, onComplete }: Props) {
  // Back from Google this tab knows the most; otherwise the account does.
  const [saved] = useState((): Progress => {
    const here = readProgress();
    if (here.step) return here;
    return {
      step: resume?.birthYear && [...ORDER, 6].includes(resume.step as Step) ? resume.step as Step : undefined,
      education: EDUCATION_OPTIONS.find(o => o.id === resume?.education)?.id,
      university: resume?.university,
    };
  });
  const [step, setStep] = useState<Step>(saved.step ?? 1);
  // Said once, on the step they come back to.
  const [returned] = useState(() => !readProgress().step && saved.step && saved.step !== 6 ? saved.step : null);

  // Step 1 — age
  const [birthday, setBirthday] = useState(saved.birthday ?? '');
  const [ageBlocked, setAgeBlocked] = useState(false);

  // Step 2 — education
  const [education, setEducation] = useState<EducationId | ''>(saved.education ?? '');
  const [university, setUniversity] = useState<University | null>(saved.university ?? null);
  const asksUniversity = education === 'college' || education === 'grad';

  // The birth year is all that's kept of the birthday, so a returning student isn't asked again.
  const birthYear = birthday ? new Date(birthday).getFullYear() : resume?.birthYear;

  // Every step is saved on the account as it's reached: leave, come back a day
  // later or on another device, and setup is where it was. One save at a time,
  // and setup never waits on it.
  const saves = useRef<Promise<void>>(Promise.resolve());
  function goTo(next: Step) {
    setStep(next);
    saves.current = saves.current.then(() => storage.saveSettings({
      setupStep: next, birthYear, educationLevel: education || undefined,
      university: asksUniversity && university ? university : undefined,
    })).catch(() => { /* offline: they start this step again */ });
  }

  // Step 7 — how they heard about Soma (optional) and the email list, its own
  // checkbox apart from the Terms (signupAnswers.ts, emailPreferences.ts).
  const [heardFrom, setHeardFrom] = useState('');
  const [heardOther, setHeardOther] = useState('');
  const [emailOptIn, setEmailOptInChoice] = useState(EMAIL_OPT_IN_DEFAULT);
  function handleHeardNext() {
    goTo(3);
    // Saved in the background: setup never waits on it.
    void supabase.auth.getUser().then(({ data }) => {
      const uid = data.user?.id;
      if (!uid) return;
      void saveHeardFrom(uid, heardFrom, heardOther);
      void setEmailOptIn(uid, emailOptIn, 'onboarding');
    });
  }

  // Step 3 — Canvas, by its calendar link (or an extension already connected).
  const canvasIn = () => deepSyncStatus().length > 0 || !!getFeed();
  const [synced, setSynced] = useState(canvasIn);
  useEffect(() => {
    const refresh = () => setSynced(canvasIn());
    window.addEventListener(CANVAS_CHANGED, refresh);
    return () => window.removeEventListener(CANVAS_CHANGED, refresh);
  }, []);
  const keepProgress = (extra: Partial<Progress>) => {
    try { sessionStorage.setItem(PROGRESS_KEY, JSON.stringify({ birthday, education, university, ...extra })); } catch { /* blocked: they answer again */ }
  };

  // Step 4 — Google Calendar. Connecting leaves for Google and comes back to
  // Settings, where this flow opens again on this step.
  const [calendars, setCalendars] = useState<string[] | null>(null);
  useEffect(() => {
    if (step !== 4) return;
    let live = true;
    (async () => {
      const connections = await listConnections();
      if (live) setCalendars(connections.map(c => c.googleEmail));
      // A new connection shows no calendars until some are picked. Soma picks
      // the main one; Settings → Integrations changes it.
      const unpicked = connections.filter(c => c.selectedCalendars.length === 0);
      for (const c of unpicked) {
        const primary = (await listCalendarsForConnection(c.id)).filter(cal => cal.primary);
        if (primary.length) await updateSelectedCalendars(c.id, primary);
      }
      if (unpicked.length) window.dispatchEvent(new CustomEvent('soma_gcal_updated'));
    })().catch(() => { if (live) setCalendars(c => c ?? []); });
    return () => { live = false; };
  }, [step]);
  const calendarFailed = !!saved.calendarTried && calendars !== null && calendars.length === 0;
  function connectCalendar() {
    keepProgress({ step: 4, calendarTried: true });
    void startConnectFlow();
  }

  // Step 5 — the free trial, only for an account that has never had one.
  const subscription = useSubscription();
  const offersTrial = subscription.status === 'free' && !subscription.trialStart && !subscription.error;
  const trialUnknown = subscription.status === 'loading';
  useEffect(() => {
    if (step === 5 && !trialUnknown && !offersTrial) goTo(6);
  }, [step, trialUnknown, offersTrial]);

  // Final save
  const [saving, setSaving] = useState(false);

  const firstName = userName.split(' ')[0] || 'there';

  // ── Step 1 ────────────────────────────────────────────────────────────────

  function handleAgeNext() {
    if (!birthday) return;
    const dob = new Date(birthday);
    const today = new Date();
    const age = today.getFullYear() - dob.getFullYear()
      - (today < new Date(today.getFullYear(), dob.getMonth(), dob.getDate()) ? 1 : 0);
    if (age < 13) { setAgeBlocked(true); return; }
    setAgeBlocked(false);
    goTo(2);
  }

  // ── Completion ────────────────────────────────────────────────────────────

  async function saveAnswers() {
    try {
      await saves.current;
      const remoteSettings = await storage.getSettings();
      await storage.saveSettings({
        ...remoteSettings,
        onboardingCompleted: true,
        setupStep: undefined,
        educationLevel: education || undefined,
        university: asksUniversity && university ? university : undefined,
        birthYear,
      });
      const localSettings = storage.getSomaSettings();
      storage.setSomaSettings({
        ...localSettings,
        onboardingCompleted: true,
        educationLevel: education || undefined,
        university: asksUniversity && university ? university : undefined,
        birthYear,
      });
    } catch { /* fail silently */ }
    localStorage.removeItem('soma_ob_edu');
    try { sessionStorage.removeItem(PROGRESS_KEY); } catch { /* nothing kept */ }
  }

  async function handleComplete() {
    setSaving(true);
    await saveAnswers();
    setSaving(false);
    onComplete();
  }

  // ── Consent line (shared across steps) ───────────────────────────────────

  const consent = (
    <p className={styles.consent}>
      By using Soma you agree to our{' '}
      <Link to="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</Link>
      {' '}and{' '}
      <Link to="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>.
      {' '}Your data may be used to improve Soma.
    </p>
  );

  return (
    <div className={styles.overlay}>
      <div className={styles.card}>

        {/* Logo */}
        <div className={styles.logo}>
          <svg className={styles.logoMark} width="18" height="18" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 1L8.1 5.9L13 7L8.1 8.1L7 13L5.9 8.1L1 7L5.9 5.9Z"/>
          </svg>
          <span className={styles.logoName}>Soma</span>
        </div>

        {/* Progress dots (every step but the welcome) */}
        {step !== 6 && (
          <div className={styles.progress} aria-label={`Step ${ORDER.indexOf(step) + 1} of ${ORDER.length}`}>
            {ORDER.map((n, i) => (
              <div key={n} className={`${styles.dot}${ORDER.indexOf(step) >= i ? ` ${styles.dotFilled}` : ''}`} />
            ))}
          </div>
        )}

        {returned === step && <p className={styles.returned} role="status">Welcome back. Your answers are saved, so you can pick up here.</p>}

        {/* ── STEP 1 — Age ──────────────────────────────────────────────── */}
        {step === 1 && (
          <div className={styles.step}>
            <h1 className={styles.heading}>First, confirm your age</h1>
            <p className={styles.sub}>Required for compliance. We only store your birth year.</p>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="ob-dob">Date of birth</label>
              <input
                id="ob-dob"
                className={styles.input}
                type="date"
                value={birthday}
                max={new Date().toISOString().split('T')[0]}
                onChange={e => { setBirthday(e.target.value); setAgeBlocked(false); }}
              />
            </div>

            {ageBlocked && (
              <div className={styles.ageBlock}>
                Soma is not available for users under 13. If you believe this is an error,{' '}
                <a href="mailto:support@somastudy.app">contact support</a>.
              </div>
            )}

            <div className={styles.actions}>
              <button
                className={styles.primaryBtn}
                onClick={handleAgeNext}
                disabled={!birthday || ageBlocked}
              >
                Continue
              </button>
            </div>

            {consent}
          </div>
        )}

        {/* ── STEP 2 — Education ────────────────────────────────────────── */}
        {step === 2 && (
          <div className={styles.step}>
            <h1 className={styles.heading}>What best describes you?</h1>

            <div className={styles.educationGrid}>
              {EDUCATION_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  className={[
                    styles.educationCard,
                    education === opt.id ? styles.educationCardActive : '',
                    opt.id === 'other' ? styles.educationCardFull : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => setEducation(opt.id)}
                >
                  <span className={styles.educationIcon}>{opt.icon}</span>
                  <span className={styles.educationLabel}>{opt.label}</span>
                </button>
              ))}
            </div>

            {asksUniversity && (
              <div className={styles.universityBlock}>
                <label className={styles.universityLabel}>
                  Which university? <span className={styles.optional}>Optional</span>
                </label>
                <UniversityPicker value={university} onChange={setUniversity} />
              </div>
            )}

            <div className={styles.actions}>
              {birthday && <button className={styles.backBtn} onClick={() => setStep(1)}>Back</button>}
              <button
                className={styles.primaryBtn}
                disabled={!education}
                onClick={() => {
                  if (education) localStorage.setItem('soma_ob_edu', education);
                  goTo(7);
                }}
              >
                Continue
              </button>
            </div>

            {consent}
          </div>
        )}

        {/* ── STEP 7 — How they heard about Soma, and the email list ────── */}
        {step === 7 && (
          <div className={styles.step}>
            <h1 className={styles.heading}>How did you hear about Soma?</h1>
            <p className={styles.sub}>Optional. It helps us find more students like you.</p>

            <div className={styles.educationGrid} role="radiogroup" aria-label="How did you hear about Soma?">
              {HEARD_FROM.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={heardFrom === opt.value}
                  className={[
                    styles.educationCard,
                    styles.heardCard,
                    heardFrom === opt.value ? styles.educationCardActive : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => setHeardFrom(heardFrom === opt.value ? '' : opt.value)}
                >
                  <span className={styles.educationLabel}>{opt.label}</span>
                </button>
              ))}
            </div>

            {heardFrom === 'other' && (
              <input
                className={styles.input}
                type="text"
                placeholder="Where? (optional)"
                aria-label="Where you heard about Soma"
                maxLength={100}
                value={heardOther}
                onChange={e => setHeardOther(e.target.value)}
              />
            )}

            <label className={styles.optIn}>
              <input type="checkbox" checked={emailOptIn} onChange={e => setEmailOptInChoice(e.target.checked)} />
              <span>Email me study tips, new features and perks. Unsubscribe anytime in Settings.</span>
            </label>

            <div className={styles.actions}>
              <button className={styles.backBtn} onClick={() => setStep(2)}>Back</button>
              <button className={styles.primaryBtn} onClick={handleHeardNext}>Continue</button>
            </div>

            {consent}
          </div>
        )}

        {/* ── STEP 3 — Canvas: the calendar link ───────────────────────── */}
        {step === 3 && (
          <div className={styles.step}>
            <h1 className={styles.heading}>Bring in Canvas</h1>
            <p className={styles.sub}>One link brings in your courses and everything due, and Soma plans your weeks around it.</p>

            {/* No extension here: the link does it, on any device. Grades and handed-in work are in Settings. */}
            <CanvasSetup university={asksUniversity ? university?.name : undefined} extension={false} />

            <div className={styles.actions}>
              <button className={styles.backBtn} onClick={() => setStep(7)}>Back</button>
              <div className={styles.actionsRight}>
                {synced
                  ? <button className={styles.primaryBtn} onClick={() => goTo(4)}>Continue</button>
                  : <button className={styles.skipBtn} onClick={() => goTo(4)}>Skip for now</button>}
              </div>
            </div>

            {consent}
          </div>
        )}

        {/* ── STEP 4 — Google Calendar ─────────────────────────────────── */}
        {step === 4 && (
          <div className={styles.step}>
            <h1 className={styles.heading}>Add your Google Calendar</h1>
            <p className={styles.sub}>Soma plans study time around your classes, work and plans, so nothing lands on top of them. It only reads your calendar and never changes it.</p>

            {calendars === null ? (
              <span className={styles.integDesc}>Checking…</span>
            ) : calendars.length > 0 ? (
              <div className={styles.integBlock}>
                {calendars.map(email => (
                  <div key={email} className={styles.integHeader}>
                    <span className={styles.integTitle}>{email}</span>
                    <span className={styles.integBadge}>Connected</span>
                  </div>
                ))}
                <span className={styles.integDesc}>Your main calendar shows in Soma. Add others, or another account, in Settings → Integrations.</span>
              </div>
            ) : (
              <div>
                <button className={styles.primaryBtn} onClick={connectCalendar}>Connect Google Calendar</button>
                {calendarFailed && (
                  <p className={styles.integError}>Google didn’t connect. Try again, or skip and connect it later in Settings.</p>
                )}
              </div>
            )}

            <div className={styles.actions}>
              <button className={styles.backBtn} onClick={() => setStep(3)}>Back</button>
              <div className={styles.actionsRight}>
                {calendars && calendars.length > 0
                  ? <button className={styles.primaryBtn} onClick={() => goTo(5)}>Continue</button>
                  : <button className={styles.skipBtn} onClick={() => goTo(5)}>Skip for now</button>}
              </div>
            </div>

            {consent}
          </div>
        )}

        {/* ── STEP 5 — Free trial ───────────────────────────────────────── */}
        {step === 5 && (
          <div className={styles.step}>
            <h1 className={styles.heading}>Try everything free for {TRIAL_DAYS} days</h1>
            <p className={styles.sub}>The trial adds the AI: it plans your week around what’s due, answers questions about your documents and courses, and reshuffles your day when plans change.</p>

            {trialUnknown ? (
              <span className={styles.integDesc}>Checking…</span>
            ) : (
              // Answers are saved first: Stripe comes back to the dashboard, not here.
              <TrialPlanForm from="onboarding" onBeforeCheckout={saveAnswers} />
            )}

            <div className={styles.actions}>
              <button className={styles.backBtn} onClick={() => setStep(4)}>Back</button>
              <button className={styles.skipBtn} onClick={() => goTo(6)}>Not now</button>
            </div>

            {consent}
          </div>
        )}

        {/* ── STEP 6 — Welcome ──────────────────────────────────────────── */}
        {step === 6 && (
          <div className={`${styles.step} ${styles.welcome}`}>
            <div className={styles.welcomeCheck} aria-hidden="true">✓</div>
            <h1 className={styles.heading}>You're all set, {firstName}!</h1>
            <p className={styles.sub}>Your study workspace is ready. Let's get to work.</p>
            {/* Invite friends (api/_referrals.ts): shown here once, then daily to non-payers (InviteNudge). */}
            <div className={styles.invite}>
              <p className={styles.inviteText}>Studying with friends? When {FRIENDS_NEEDED} of them sign up with your link, you get a <strong>free week</strong>.</p>
              <InviteLink />
            </div>
            <button
              className={styles.primaryBtn}
              onClick={handleComplete}
              disabled={saving}
            >
              {saving ? 'Setting up…' : 'Start using Soma'}
            </button>
          </div>
        )}

      </div>
    </div>
  );
}
