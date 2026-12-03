import { useState, useEffect, useRef, Component, type ReactNode, type ErrorInfo } from 'react';
import { Routes, Route, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import AuthScreen from './components/Auth/AuthScreen';
import DayView from './components/DayView/DayView';
import LiveDashboard from './components/DashboardV2/LiveDashboard';
import DeadlinesTab from './components/Deadlines/DeadlinesTab';
import TasksTab from './components/Tasks/TasksTab';
import GradesTab from './components/Grades/GradesTab';
import DocumentsTab from './components/Documents/DocumentsTab';
import AITab from './components/AI/AITab';
import CalendarTab from './components/Calendar/CalendarTab';
import InsightsTab from './components/Insights/InsightsTab';
import SettingsTab from './components/Settings/SettingsTab';
import { storage } from './lib/storage';
import { localDate } from './components/DashboardV2/liveData';
import { useSubscription, refreshSubscription, hasAIAccess } from './lib/subscription';
import { TimerProvider } from './contexts/TimerContext';
import { clearMirror } from './lib/activeTimerMirror';
import { startCanvasBridge } from './lib/canvasExtension';
import { checkCourseSites } from './lib/courseSites';
import TimerOverlay from './components/Timer/TimerOverlay';
import LandingPage from './components/Landing/LandingPage';
import LegalPage from './components/Legal/LegalPage';
import ConnectApproval, { connectReturnPath } from './components/Connect/ConnectApproval';
import PricingPage from './components/Pricing/PricingPage';
import { SkeletonBlock } from './components/UI/Skeleton';
import OnboardingFlow, { onboardingInProgress } from './components/Onboarding/OnboardingFlow';
import Walkthrough from './components/Onboarding/Walkthrough';
import PaywallScreen from './components/Paywall/PaywallScreen';
import SemesterEndModal from './components/shared/SemesterEndModal';
import SupportChat from './components/Support/SupportChat';
import InviteNudge from './components/shared/InviteNudge';
import UpdateCard from './components/shared/UpdateCard';
import { captureRef, claimPendingRef } from './lib/referrals';
import styles from './App.module.css';

function getSemesterKey(): string | null {
  const now = new Date();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const y = now.getFullYear();
  if ((m === 5 && d >= 15) || (m === 6 && d <= 15)) return `${y}-spring`;
  if ((m === 12 && d >= 10) || (m === 1 && d <= 5)) return `${m === 1 ? y - 1 : y}-fall`;
  return null;
}

function archiveCanvasCourses() {
  const updated = storage.getSubjects().map(s =>
    s.source === 'canvas' ? { ...s, archived: true } : s,
  );
  storage.setSubjects(updated);
}

// ── Error boundary ────────────────────────────────────────────────────────
class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100dvh',
          gap: 12,
          fontFamily: 'system-ui, -apple-system, sans-serif',
          textAlign: 'center',
          padding: '0 24px',
          background: '#0f0f0f',
          color: '#c9c9c5',
        }}>
          <p style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Something went wrong.</p>
          <p style={{ fontSize: 14, margin: 0, opacity: 0.6 }}>Please refresh the page to continue.</p>
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: 8,
              padding: '8px 20px',
              border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 8,
              background: 'transparent',
              color: '#c9c9c5',
              cursor: 'pointer',
              fontSize: 14,
            }}
          >
            Refresh
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Auth loading skeleton ─────────────────────────────────────────────────
function AppSkeleton() {
  return (
    <div className={styles.app}>
      <nav className={styles.sidebar}>
        <div className={styles.brand}>soma<em className={styles.beta}>Open beta</em><span>study with intention</span></div>
        <div className={styles.navItems}>
          {[100, 80, 90, 50, 85].map((w, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, height: 40, padding: '0 20px' }}>
              <SkeletonBlock width={15} height={15} borderRadius={4} />
              <SkeletonBlock width={w} height={13} />
            </div>
          ))}
        </div>
      </nav>
      <div className={styles.contentCol}>
        <main className={styles.main} style={{ padding: '32px 40px', display: 'flex', flexDirection: 'column', gap: 20 }}>
          <SkeletonBlock width={200} height={22} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {[320, 280, 300, 250, 290].map((w, i) => (
              <SkeletonBlock key={i} width={w} height={14} />
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}

// ── App shell layout (sidebar + footer + outlet) ─────────────────────────
function AppShell({ user, sessionResolved, onLogout }: {
  user: User | null;
  sessionResolved: boolean;
  onLogout: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const subscription = useSubscription();
  // Not when billing couldn't be checked: that may be someone who pays.
  const aiLocked = subscription.status !== 'loading' && subscription.status !== 'unavailable' && !hasAIAccess(subscription.status);
  // Collapsed sidebar is a per-device preference, like the theme.
  const [navCollapsed, setNavCollapsed] = useState(() => {
    try { return localStorage.getItem('soma_nav_collapsed') === '1'; } catch { return false; }
  });
  function toggleNav() {
    setNavCollapsed(v => {
      const next = !v;
      try { localStorage.setItem('soma_nav_collapsed', next ? '1' : '0'); } catch { /* non-fatal */ }
      return next;
    });
  }

  // Paywall: block the app for past_due / unpaid / canceled
  const paywallStatus = (
    subscription.status === 'past_due' ||
    subscription.status === 'unpaid' ||
    subscription.status === 'canceled'
  ) ? subscription.status as 'past_due' | 'unpaid' | 'canceled' : null;

  // Days left in an active trial (for the countdown banner).
  const trialEndIso = subscription.status === 'trialing' ? subscription.trialEndsAt
    : subscription.status === 'trial_extended' ? subscription.extensionEndsAt
    : null;
  const trialDaysLeft = trialEndIso
    ? Math.max(0, Math.ceil((new Date(trialEndIso).getTime() - Date.now()) / 86_400_000))
    : null;
  const [trialBannerDismissed, setTrialBannerDismissed] = useState(
    () => localStorage.getItem('soma_trial_banner_dismissed') === new Date().toDateString(),
  );
  function dismissTrialBanner() {
    localStorage.setItem('soma_trial_banner_dismissed', new Date().toDateString());
    setTrialBannerDismissed(true);
  }

  const [showSemesterModal, setShowSemesterModal] = useState(false);
  useEffect(() => {
    const key = getSemesterKey();
    if (!key) return;
    if (localStorage.getItem('soma_semester_archive_prompted') === key) return;
    const hasActiveCanvas = storage.getSubjects().some(s => s.source === 'canvas' && !s.archived);
    if (hasActiveCanvas) setShowSemesterModal(true);
  }, []);

  const p = location.pathname;

  // Hooks must run before every conditional return.
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash || !hash.includes('access_token')) return;
    const params = new URLSearchParams(hash.slice(1));
    const token = params.get('access_token');
    if (!token) return;
    storage.setGoogleToken(token);
    storage.setGoogleCacheTimestamp(0);
    if (window.opener) {
      window.opener.postMessage({ type: 'soma_google_auth', token }, window.location.origin);
      window.close();
    } else {
      window.history.replaceState(null, '', p);
      window.dispatchEvent(new CustomEvent('soma_google_auth', { detail: { token } }));
      navigate('/calendar');
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Document title
  useEffect(() => {
    const titles: Record<string, string> = {
      '/dashboard': 'Dashboard | Soma',
      '/day-view':  'Day View | Soma',
      '/deadlines': 'Deadlines | Soma',
      '/tasks':     'Tasks | Soma',
      '/canvas':    'Deadlines | Soma',
      '/grades':    'Grades | Soma',
      '/documents': 'Documents | Soma',
      '/ai':        'AI | Soma',
      '/calendar':  'Calendar | Soma',
      '/insights':  'Insights | Soma',
      '/settings':  'Settings | Soma',
    };
    document.title = titles[p] ?? 'Soma';
  }, [p]);

  // Only redirect to login when we definitively know there is no session.
  if (!user && sessionResolved) return <Navigate to="/login" replace />;

  // Full-screen paywall for expired/failed subscriptions
  if (paywallStatus && subscription.status !== 'loading') {
    return (
      <PaywallScreen
        status={paywallStatus}
        onResubscribe={() => navigate('/pricing')}
      />
    );
  }

  function nav(path: string, ...alsoActiveOn: string[]) {
    const active = p === path || alsoActiveOn.includes(p);
    return `${styles.navItem}${active ? ` ${styles.navItemActive}` : ''}`;
  }


  return (
    <TimerProvider key={user?.id} userId={user?.id ?? null}>
    <div className={styles.app}>
      {p !== '/dashboard' && <TimerOverlay />}
      {showSemesterModal && (
        <SemesterEndModal
          onConfirm={() => {
            archiveCanvasCourses();
            const key = getSemesterKey();
            if (key) localStorage.setItem('soma_semester_archive_prompted', key);
            setShowSemesterModal(false);
          }}
          onDismiss={() => {
            const key = getSemesterKey();
            if (key) localStorage.setItem('soma_semester_archive_prompted', key);
            setShowSemesterModal(false);
          }}
        />
      )}
      <nav className={`${styles.sidebar}${navCollapsed ? ` ${styles.sidebarCollapsed}` : ''}`}>
        <div className={styles.brandRow}>
          <div className={styles.brand}>soma<em className={styles.beta}>Open beta</em><span>study with intention</span></div>
          <button
            className={styles.navToggle}
            onClick={toggleNav}
            aria-label={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!navCollapsed}
            title={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <rect x="1" y="2" width="12" height="10" rx="1.5"/>
              <path d="M5.5 2v10"/>
            </svg>
          </button>
        </div>

        <div className={styles.navItems}>
          <button className={nav('/dashboard')} onClick={() => navigate('/dashboard')} title="Dashboard">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <rect x="1.5" y="1.5" width="4.5" height="5.5" rx="1"/>
              <rect x="8" y="1.5" width="4.5" height="3" rx="1"/>
              <rect x="1.5" y="9" width="4.5" height="3.5" rx="1"/>
              <rect x="8" y="6.5" width="4.5" height="6" rx="1"/>
            </svg>
            <span className={styles.navLabel}>Dashboard</span>
          </button>
          {/* Day View is retired from the sidebar; the Dashboard is the planning
              surface. The /day-view route below still works if you open it
              directly, so this nav entry can be restored by uncommenting it. */}

          <button className={nav('/deadlines', '/canvas')} onClick={() => navigate('/deadlines')} data-tour="nav-deadlines">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
              <rect x="2" y="1" width="10" height="12" rx="1.5"/>
              <path d="M4.5 5h5M4.5 7.5h5M4.5 10h3"/>
            </svg>
            <span className={styles.navLabel}>Deadlines</span>
          </button>

          <button className={nav('/tasks')} onClick={() => navigate('/tasks')} data-tour="nav-tasks">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M1.5 3.5l1 1 2-2M1.5 8l1 1 2-2"/>
              <path d="M6.5 3.5h6M6.5 8h6M6.5 12h6"/>
            </svg>
            <span className={styles.navLabel}>Tasks</span>
          </button>

          <button className={nav('/grades')} onClick={() => navigate('/grades')} data-tour="nav-grades">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 12V7M5.5 12V2.5M9 12V5M12.5 12V8.5"/>
            </svg>
            <span className={styles.navLabel}>Grades</span>
          </button>

          <button className={nav('/documents')} onClick={() => navigate('/documents')} data-tour="nav-documents">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 1.5h5L11 4v8.5a.5.5 0 0 1-.5.5h-6a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5Z"/>
              <path d="M8.5 1.5V4H11"/>
              <path d="M4.5 6.5h4M4.5 8.5h4M4.5 10.5h2.5"/>
            </svg>
            <span className={styles.navLabel}>Documents</span>
          </button>

          <button className={nav('/calendar')} onClick={() => navigate('/calendar')} data-tour="nav-calendar">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
              <rect x="1" y="2" width="12" height="11" rx="1.5"/>
              <path d="M1 5.5h12M5 5.5v7.5M9 5.5v7.5"/>
              <path d="M4.5 1v2M9.5 1v2"/>
            </svg>
            <span className={styles.navLabel}>Calendar</span>
          </button>

          <button className={nav('/ai')} onClick={() => navigate('/ai')} data-tour="nav-ai">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 1L8.1 5.9L13 7L8.1 8.1L7 13L5.9 8.1L1 7L5.9 5.9Z"/>
            </svg>
            <span className={styles.navLabel}>AI</span>
            {aiLocked && (
              <svg className={styles.navLock} width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-label="Premium">
                <rect x="3" y="6.5" width="8" height="6" rx="1"/>
                <path d="M4.5 6.5V4.5a2.5 2.5 0 0 1 5 0v2"/>
              </svg>
            )}
          </button>

          <button className={nav('/insights')} onClick={() => navigate('/insights')} data-tour="nav-insights">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 10.5l3-3.5 2.5 2 3-4 1.5 2"/>
              <path d="M1 13h12"/>
            </svg>
            <span className={styles.navLabel}>Insights</span>
          </button>
        </div>

        <div className={styles.sidebarBottom}>
          <button className={nav('/settings')} onClick={() => navigate('/settings')} data-tour="nav-settings">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="7" cy="7" r="1.8"/>
              <path d="M7 1.5v1M7 11.5v1M1.5 7h1M11.5 7h1M3.2 3.2l.7.7M10.1 10.1l.7.7M10.1 3.2l-.7.7M3.2 10.1l.7.7"/>
            </svg>
            <span className={styles.navLabel}>Settings</span>
          </button>
          <button className={styles.navItem} onClick={onLogout} title="Log out">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 2H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h3"/>
              <path d="M9.5 10l3-3-3-3"/>
              <path d="M12.5 7H5"/>
            </svg>
            <span className={styles.navLabel}>Log out</span>
          </button>
        </div>
      </nav>

      <div className={styles.contentCol}>
        {subscription.error && (
          <div role="alert" className={styles.trialBanner}>
            <span>{subscription.error}</span>
            <button onClick={() => void refreshSubscription()}>Retry</button>
          </div>
        )}
        {trialDaysLeft !== null && !trialBannerDismissed && (
          <div className={styles.trialBanner}>
            <span className={styles.trialBannerText}>
              {trialDaysLeft === 0
                ? 'Your trial ends today — your card will be charged at end of day.'
                : `${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} left in your free trial.`}
            </span>
            <button className={styles.trialBannerClose} onClick={dismissTrialBanner} aria-label="Dismiss">×</button>
          </div>
        )}
        <main className={styles.main}>
          <Outlet />
        </main>
      </div>
      {user && <SupportChat userId={user.id} />}

    </div>
    </TimerProvider>
  );
}

// ── Theme helpers ─────────────────────────────────────────────────────────
export function applyTheme(theme: 'dark' | 'light') {
  document.documentElement.dataset.theme = theme;
}

// ── Root component ────────────────────────────────────────────────────────
export default function App() {
  const [user, setUser]             = useState<User | null>(null);
  const [authReady, setAuthReady]   = useState(false);
  // true only when Supabase actually responded — false if the fallback timeout fired
  const [sessionResolved, setSessionResolved] = useState(false);
  const [showOnboarding, setShowOnboarding]   = useState(false);
  // `?walkthrough` replays the app tour on demand (Settings links to it).
  const [showWalkthrough, setShowWalkthrough] = useState(false);
  // The update card has had its turn (shown and closed, or nothing to show): one popup at a time.
  const [updateDone, setUpdateDone] = useState('');
  // `?updates` opens it again for the owner (UpdateCard.tsx).
  const [replayUpdates, setReplayUpdates] = useState(0);
  const userId = user?.id;
  const location = useLocation();
  useEffect(() => {
    const asked = new URLSearchParams(location.search);
    if (asked.has('walkthrough')) setShowWalkthrough(true);
    if (asked.has('updates')) setReplayUpdates(n => n + 1);
  }, [location.search]);
  const onboardingChecked = useRef(false);
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const navigate = useNavigate();

  useEffect(() => {
    applyTheme(storage.getSomaSettings().theme ?? 'light');
    // An invite link (?ref=) is kept for the sign-up that follows (referrals.ts).
    captureRef();
  }, []);

  // The free trial is offered once, during sign-up (OnboardingFlow), not on
  // every visit; after that it lives on Pricing and Settings → Subscription.

  async function checkOnboarding(u: User) {
    try {
      const s = await storage.getSettings();
      if (s.onboardingCompleted) return;
      // Only show onboarding for accounts created in the last 5 minutes (new signups).
      // Existing users who signed up before onboarding was added skip it silently.
      const createdAt = new Date(u.created_at).getTime();
      const fiveMinAgo = Date.now() - 5 * 60 * 1000;
      if (createdAt < fiveMinAgo && !onboardingInProgress()) {
        // Existing account — mark onboarding as done silently
        storage.saveSettings({ ...s, onboardingCompleted: true }).catch(() => {});
        return;
      }
      setShowOnboarding(true);
    } catch { /* fail silently */ }
  }

  useEffect(() => {

    // Fallback: if INITIAL_SESSION never fires (very unusual), unblock the
    // skeleton after 5 s but leave sessionResolved=false so AppShell does NOT
    // redirect to login — the app sits in a neutral state until Supabase responds.
    const forceReady = setTimeout(() => {
      console.warn('[App] auth timeout — unblocking skeleton without redirecting');
      setAuthReady(true);
      // sessionResolved intentionally stays false
    }, 5000);

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      const u = session?.user ?? null;
      // Before anything renders for this account: no other account's Canvas or Google cache.
      if (u) storage.claimLocalCache(u.id);
      setUser(u);
      // A new account counts for the friend whose invite link brought it here.
      if (u && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) setTimeout(() => { void claimPendingRef(session); }, 0);

      if (event === 'INITIAL_SESSION') {
        if (u) {
          storage.loadTokens().catch(() => {});
          if (!onboardingChecked.current) {
            onboardingChecked.current = true;
            checkOnboarding(u);
          }
        } else {
        }
        clearTimeout(forceReady);
        setSessionResolved(true);
        setAuthReady(true);
      }

      if (event === 'SIGNED_IN' && u) {
        if (!onboardingChecked.current) {
          onboardingChecked.current = true;
          checkOnboarding(u);
        }
        const path = window.location.pathname;
        if (path === '/' || path === '/login' || path === '/signup') {
          navigate('/dashboard', { replace: true });
        }
      }
    });

    return () => {
      clearTimeout(forceReady);
      subscription.unsubscribe();
    };
  }, []);

  // The Soma for Canvas extension hands its sync to whichever Soma tab is open.
  useEffect(() => {
    if (!userId) return;
    return startCanvasBridge(userId);
  }, [userId]);

  // Course websites imported by address are reread every couple of hours
  // while Soma is open, the way the Canvas feed stays current (courseSites.ts).
  useEffect(() => {
    if (!userId) return;
    const check = () => { if (document.visibilityState === 'visible') void checkCourseSites().catch(err => console.error('[courseSites]', err)); };
    const first = window.setTimeout(check, 60_000);
    const id = window.setInterval(check, 10 * 60_000);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearTimeout(first); window.clearInterval(id); document.removeEventListener('visibilitychange', check); };
  }, [userId]);

  // Signing in with Google from the Claude connector's approval page comes
  // back to /dashboard; return to the approval that was waiting.
  useEffect(() => {
    if (!userId) return;
    const back = connectReturnPath();
    if (back && window.location.pathname !== '/oauth/consent') navigate(back, { replace: true });
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  function finishWalkthrough() {
    setShowWalkthrough(false);
    storage.getSettings()
      .then(s => storage.saveSettings({ ...s, walkthroughCompleted: true }))
      .catch(() => { /* the tour only runs after onboarding, so a lost flag is harmless */ });
  }

  async function handleLogout() {
    // The mirrored timer is device-local, so it must not outlive the session.
    clearMirror();
    await supabase.auth.signOut();
    navigate('/');
  }

  if (!authReady) {
    const publicRoutes = ['/', '/login', '/signup', '/pricing'];
    const isPublic = publicRoutes.includes(window.location.pathname) ||
      window.location.pathname.startsWith('/privacy') ||
      window.location.pathname.startsWith('/terms') ||
      window.location.pathname.startsWith('/billing') ||
      window.location.pathname.startsWith('/refund') ||
      window.location.pathname.startsWith('/data-deletion') ||
      window.location.pathname.startsWith('/contact') ||
      window.location.pathname.startsWith('/ai-disclaimer') ||
      window.location.pathname.startsWith('/oauth/');
    if (isPublic) return null;
    return <AppSkeleton />;
  }

  const shell = (
    <AppShell user={user} sessionResolved={sessionResolved} onLogout={handleLogout} />
  );

  return (
    <ErrorBoundary>
    <>
    <Routes>
      {/* Landing page */}
      <Route path="/" element={<LandingPage />} />

      {/* Auth routes */}
      <Route path="/login"  element={user ? <Navigate to="/dashboard" replace /> : <AuthScreen initialMode="login"  />} />
      <Route path="/signup" element={user ? <Navigate to="/dashboard" replace /> : <AuthScreen initialMode="signup" />} />

      {/* Pricing */}
      <Route path="/pricing" element={<PricingPage />} />

      {/* Legal routes — publicly accessible, no auth required */}
      <Route path="/privacy"       element={<LegalPage type="privacy"       />} />
      <Route path="/terms"         element={<LegalPage type="terms"         />} />
      <Route path="/billing"       element={<LegalPage type="billing"       />} />
      <Route path="/refund"        element={<LegalPage type="refund"        />} />
      <Route path="/data-deletion" element={<LegalPage type="data-deletion" />} />
      <Route path="/contact"       element={<LegalPage type="contact"       />} />
      <Route path="/ai-disclaimer"  element={<LegalPage type="ai"            />} />

      {/* Claude connector: the student approves the connection here (api/_mcp.ts) */}
      <Route path="/oauth/consent" element={<ConnectApproval user={user} />} />

      {/* Protected app routes inside shell */}
      <Route element={shell}>
        <Route path="/dashboard" element={user ? <LiveDashboard key={user.id} userId={user.id}/> : <Navigate to="/login" replace/>} />
        {/* Kept as a backup: unlinked from the UI, still reachable at /day-view. */}
        <Route path="/day-view"  element={<DayView selectedDate={selectedDate} onSelectDate={setSelectedDate} />} />
        {/* Renamed to Deadlines once it covered more than Canvas; the old
            path still works so existing links and bookmarks do not break. */}
        <Route path="/deadlines" element={<DeadlinesTab />} />
        <Route path="/tasks"     element={user ? <TasksTab key={user.id} userId={user.id}/> : <Navigate to="/login" replace/>} />
        <Route path="/canvas"    element={<DeadlinesTab />} />
        <Route path="/grades"    element={<GradesTab />} />
        <Route path="/documents" element={<DocumentsTab />} />
        <Route path="/calendar"  element={
          <CalendarTab
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onOpenDay={date => navigate('/dashboard', { state: { day: localDate(date) } })}
          />
        } />
        <Route path="/ai"       element={<AITab />} />
        <Route path="/insights" element={<InsightsTab userId={user?.id ?? null} />} />
        <Route path="/settings" element={<SettingsTab />} />
        {/* Unknown app routes → dashboard */}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
    {showOnboarding && user && !['/','/login','/signup','/pricing'].includes(window.location.pathname) && (
      <OnboardingFlow
        userName={
          user.user_metadata?.full_name ??
          user.user_metadata?.name ??
          user.email ??
          ''
        }
        onComplete={() => {
          setShowOnboarding(false);
          // Connecting Google Calendar comes back on Settings; the tour starts on the dashboard.
          if (location.pathname !== '/dashboard') navigate('/dashboard');
          setShowWalkthrough(true);
        }}
      />
    )}
    {showWalkthrough && user && !showOnboarding && (
      <Walkthrough onDone={finishWalkthrough} />
    )}
    {/* Daily invite popup for students who aren't paying (InviteNudge.tsx). */}
    {/* What's new, once after an update (UpdateCard.tsx); the invite popup waits for it. */}
    {user && !showOnboarding && !showWalkthrough && ['/dashboard','/day-view','/deadlines','/tasks','/canvas','/grades','/documents','/calendar','/ai','/insights','/settings'].includes(location.pathname) && sessionResolved && (
      replayUpdates ? <UpdateCard key={`replay-${replayUpdates}`} user={user} replay onDone={() => { setReplayUpdates(0); setUpdateDone(user.id); navigate(location.pathname, { replace: true }); }} />
      : updateDone === user.id ? <InviteNudge user={user} /> : <UpdateCard key={user.id} user={user} onDone={() => setUpdateDone(user.id)} />
    )}
    </>
    </ErrorBoundary>
  );
}
