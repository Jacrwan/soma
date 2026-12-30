import { PanelLeft, LayoutDashboard, CalendarClock, ListTodo, GraduationCap, FileText, Calendar, Sparkles, Lock, ChartColumn, Flag, Trophy, Map as MapIcon, Users, Cat, DoorOpen, MessageSquare, Settings as SettingsIcon, LogOut } from 'lucide-react';
import { useState, useEffect, useRef, Component, type ReactNode, type ErrorInfo } from 'react';
import { Routes, Route, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import { passwordLink, supabase } from './lib/supabase';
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
import { storage, type SomaSettings } from './lib/storage';
import { finishConnectFlow, hasLinkToFinish } from './lib/googleCalendarConnections';
import { localDate } from './components/DashboardV2/liveData';
import { useSubscription, useShownSubscription, refreshSubscription, hasAIAccess } from './lib/subscription';
import { forgetLastSeen } from './lib/lastSeen';
import { TimerProvider } from './contexts/TimerContext';
import { clearMirror } from './lib/activeTimerMirror';
import { useSchoolColors } from './lib/useSchoolColors';
import { startCanvasBridge } from './lib/canvasExtension';
import { checkCourseSites } from './lib/courseSites';
import { checkCanvasLink } from './lib/canvas';
import TimerOverlay from './components/Timer/TimerOverlay';
import LandingPage from './components/Landing/LandingPage';
import LegalPage from './components/Legal/LegalPage';
import ConnectApproval, { connectReturnPath } from './components/Connect/ConnectApproval';
import PricingPage from './components/Pricing/PricingPage';
import TeamPage from './components/Team/TeamPage';
import LeaderboardPage from './components/Leaderboard/LeaderboardPage';
import { features } from './lib/features';
import MapPage from './components/SchoolMap/MapPage';
import FriendsPage from './components/Friends/FriendsPage';
import MessagesPage from './components/Messages/MessagesPage';
import CharacterPage from './components/Character/CharacterPage';
import RoomsPage from './components/Rooms/RoomsPage';
import { keepLink, useFriends } from './lib/friends';
import { unreadIn, useChats } from './lib/messages';
import { useRooms } from './lib/rooms';
import { lastTeam, myTeam, schoolName, type Membership } from './lib/schoolTeam';
import { SkeletonBlock } from './components/UI/Skeleton';
import OnboardingFlow, { onboardingInProgress, type SetupSoFar } from './components/Onboarding/OnboardingFlow';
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
  useSchoolColors();
  return (
    <div className={styles.app}>
      <nav className={styles.sidebar}>
        <div className={styles.brand}>soma<em className={styles.beta}>Beta</em><span>study with intention</span></div>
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
  useSchoolColors();
  const location = useLocation();
  const navigate = useNavigate();
  const subscription = useSubscription(), plan = useShownSubscription();
  // Not when billing couldn't be checked: that may be someone who pays.
  const aiLocked = plan.status !== 'loading' && plan.status !== 'unavailable' && !hasAIAccess(plan.status);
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
  const trialEndIso = plan.status === 'trialing' ? plan.trialEndsAt
    : plan.status === 'trial_extended' ? plan.extensionEndsAt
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

  // The school-team waitlist: an invitation, then the team's name (schoolTeam.ts).
  const [team, setTeam] = useState<Membership | null | undefined>(lastTeam), [noTeams, setNoTeams] = useState(false);
  const teamUser = user?.id;
  useEffect(() => {
    if (!teamUser) return;
    let live = true;
    setTeam(lastTeam());
    void myTeam(teamUser).then(t => { if (!live) return; if (t !== undefined) setTeam(t); setNoTeams(t === undefined && lastTeam() === undefined); });
    return () => { live = false; };
  }, [teamUser]);

  // The number is what waits for an answer.
  const friends = useFriends(teamUser ?? '');
  const waiting = typeof friends === 'object' ? friends.home.asks.length + friends.home.invited.length : 0;

  const chats = useChats(teamUser ?? ''), unread = unreadIn(chats);

  // An invite to a study room shows in the sidebar, wherever they are in Soma.
  const rooms = useRooms(features.rooms ? teamUser ?? '' : '');
  const roomInvites = typeof rooms === 'object' ? rooms.home.invites.length : 0;

  // Until it's known whether they joined, neither: the same item, so the list doesn't grow as the page loads.
  const teamLabel = team ? `${schoolName(team.school)} team` : team === null ? 'Join your school’s team' : 'School team';

  const [showSemesterModal, setShowSemesterModal] = useState(false);
  useEffect(() => {
    const key = getSemesterKey();
    if (!key) return;
    if (localStorage.getItem('soma_semester_archive_prompted') === key) return;
    const hasActiveCanvas = storage.getSubjects().some(s => s.source === 'canvas' && !s.archived);
    if (hasActiveCanvas) setShowSemesterModal(true);
  }, []);

  const p = location.pathname;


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
      '/leaderboard': 'Leaderboard | Soma',
      '/map':       'School map | Soma',
      '/friends':   'Friends | Soma',
      '/messages':  'Messages | Soma',
      '/character': 'Your character | Soma',
      '/rooms':     'Study rooms | Soma',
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
      {p !== '/dashboard' && <TimerOverlay pill={p !== '/rooms'} />}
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
          <div className={styles.brand}>soma<em className={styles.beta}>Beta</em><span>study with intention</span></div>
          <button
            className={styles.navToggle}
            onClick={toggleNav}
            aria-label={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!navCollapsed}
            title={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <PanelLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.navItems}>
          <button className={nav('/dashboard')} onClick={() => navigate('/dashboard')} title="Dashboard">
            <LayoutDashboard size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.navLabel}>Dashboard</span>
          </button>
          {/* Day View is retired from the sidebar; the Dashboard is the planning
              surface. The /day-view route below still works if you open it
              directly, so this nav entry can be restored by uncommenting it. */}

          <button className={nav('/deadlines', '/canvas')} onClick={() => navigate('/deadlines')} title="Deadlines" data-tour="nav-deadlines">
            <CalendarClock size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.navLabel}>Deadlines</span>
          </button>

          <button className={nav('/tasks')} onClick={() => navigate('/tasks')} title="Tasks" data-tour="nav-tasks">
            <ListTodo size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.navLabel}>Tasks</span>
          </button>

          <button className={nav('/grades')} onClick={() => navigate('/grades')} title="Grades" data-tour="nav-grades">
            <GraduationCap size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.navLabel}>Grades</span>
          </button>

          <button className={nav('/documents')} onClick={() => navigate('/documents')} title="Documents" data-tour="nav-documents">
            <FileText size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.navLabel}>Documents</span>
          </button>

          <button className={nav('/calendar')} onClick={() => navigate('/calendar')} title="Calendar" data-tour="nav-calendar">
            <Calendar size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.navLabel}>Calendar</span>
          </button>

          <button className={nav('/ai')} onClick={() => navigate('/ai')} title="AI" data-tour="nav-ai">
            <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.navLabel}>AI</span>
            {aiLocked && (
              <Lock className={styles.navLock} size={12} strokeWidth={1.75} aria-label="Premium" />
            )}
          </button>

          <button className={nav('/insights')} onClick={() => navigate('/insights')} title="Insights" data-tour="nav-insights">
            <ChartColumn size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.navLabel}>Insights</span>
          </button>

          {/* The pages with other people in them, under their own heading. */}
          {teamUser && (
            <div className={styles.navGroup} role="group" aria-labelledby="nav-together">
              <p id="nav-together">Together</p>
              {features.school_race && (
                <button className={nav('/leaderboard')} onClick={() => navigate('/leaderboard')} title="Leaderboard">
                  <Trophy size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span className={styles.navLabel}>Leaderboard</span>
                </button>
              )}

              {features.school_race && (
                <button className={nav('/map')} onClick={() => navigate('/map')} title="Map">
                  <MapIcon size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span className={styles.navLabel}>Map</span>
                </button>
              )}

              {friends !== 'closed' && (
                <button className={nav('/friends')} onClick={() => navigate('/friends')} title="Friends" aria-label={waiting > 0 ? `Friends, ${waiting} waiting for you` : undefined}>
                  <Users size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span className={styles.navLabel}>Friends</span>
                  {waiting > 0 && <span className={styles.navCount} aria-label={`${waiting} waiting for you`}>{waiting}</span>}
                </button>
              )}

              {chats !== 'closed' && (
                <button className={nav('/messages')} onClick={() => navigate('/messages')} title="Messages" aria-label={unread > 0 ? `Messages, ${unread} new` : undefined}>
                  <MessageSquare size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span className={styles.navLabel}>Messages</span>
                  {unread > 0 && <span className={styles.navCount} aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
                </button>
              )}

              {features.rooms && (
                <button className={nav('/rooms')} onClick={() => navigate('/rooms')} title="Study rooms" aria-label={roomInvites > 0 ? `Study rooms, ${roomInvites} ${roomInvites === 1 ? 'invite' : 'invites'}` : undefined}>
                  <DoorOpen size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span className={styles.navLabel}>Study rooms</span>
                  {roomInvites > 0 && <span className={styles.navCount} aria-hidden="true">{roomInvites}</span>}
                </button>
              )}

              {features.rooms && (
                <button className={nav('/character')} onClick={() => navigate('/character')} title="Your character">
                  <Cat size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span className={styles.navLabel}>Your character</span>
                </button>
              )}

              {!noTeams && (
                <button className={styles.navItem} onClick={() => navigate('/team')} title={teamLabel}>
                  <Flag size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span className={styles.navLabel}>{teamLabel}</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className={styles.sidebarBottom}>
          <button className={nav('/settings')} onClick={() => navigate('/settings')} title="Settings" data-tour="nav-settings">
            <SettingsIcon size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.navLabel}>Settings</span>
          </button>
          <button className={styles.navItem} onClick={onLogout} title="Log out">
            <LogOut size={16} strokeWidth={1.75} aria-hidden="true" />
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
                ? 'Your trial ends today. Your card is charged at the end of the day.'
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
/** Accounts made since then finish setup before the dashboard, whenever they come back to it. */
const SETUP_SINCE = Date.parse('2026-11-01T00:00:00Z');

export default function App() {
  const [user, setUser]             = useState<User | null>(null);
  const [authReady, setAuthReady]   = useState(false);
  // true only when Supabase actually responded — false if the fallback timeout fired
  const [sessionResolved, setSessionResolved] = useState(false);
  const [showOnboarding, setShowOnboarding]   = useState(false);
  const [setupSoFar, setSetupSoFar] = useState<SetupSoFar>();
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
  const lastUid = useRef('');
  const onboardingChecked = useRef(false);
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const navigate = useNavigate();

  // Back from Google with a calendar to link: finished here, by whoever is signed in, before anything else.
  const [linking] = useState(hasLinkToFinish);
  useEffect(() => {
    if (linking) void finishConnectFlow().then(to => window.location.replace(to));
  }, [linking]);
  useEffect(() => {
    applyTheme(storage.getSomaSettings().theme ?? 'light');
    // An invite link (?ref=) is kept for the sign-up that follows (referrals.ts).
    captureRef();
  }, []);

  // The free trial is offered once, during sign-up (OnboardingFlow), not on
  // every visit; after that it lives on Pricing and Settings → Subscription.

  async function checkOnboarding(u: User) {
    try {
      // Read here, not through getSettings, which answers a failed read with
      // defaults: a finished student would be sent back to setup.
      const { data, error } = await supabase.from('settings').select('data').eq('user_id', u.id).maybeSingle();
      if (error) return;
      const s = (data?.data ?? {}) as Partial<SomaSettings>;
      if (s.onboardingCompleted) return;
      // Setup waits until it's finished, however long ago it was started. It
      // used to give up five minutes after the account was made: of 17 accounts
      // since November, 10 left partway and would never have seen it again.
      if (Date.parse(u.created_at) < SETUP_SINCE && !onboardingInProgress()) {
        // From before setup was tracked this way: done, silently.
        storage.saveSettings({ onboardingCompleted: true }).catch(() => {});
        return;
      }
      setSetupSoFar({ step: s.setupStep, birthYear: s.birthYear, education: s.educationLevel, university: s.university });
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
      // Signed out: nothing of theirs is shown to whoever opens Soma here next.
      else forgetLastSeen();
      // Another account in the same tab: its own calendar and course sites, not the last one's.
      if (u && lastUid.current && lastUid.current !== u.id) storage.loadTokens().catch(() => {});
      if (u) lastUid.current = u.id;
      setUser(u);
      // A new account counts for the friend whose invite link brought it here.
      if (u && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) setTimeout(() => {
        void claimPendingRef(session).then(code => {
          // Someone who has an account already opened a friend's link: Friends asks if they want to add them.
          if (!code || window.location.pathname.startsWith('/oauth/')) return;
          keepLink(code);
          navigate('/friends');
        });
      }, 0);

      // From the emailed link: straight to the box for the new password.
      if (u && passwordLink.opened) { passwordLink.opened = false; navigate('/settings?password', { replace: true }); }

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

  // The Canvas calendar link is read again every two hours while Soma is open,
  // and right away on a device that hasn't read it yet (canvas.ts).
  useEffect(() => {
    if (!userId) return;
    const check = () => { if (document.visibilityState === 'visible') void checkCanvasLink().catch(err => console.error('[canvasLink]', err instanceof Error ? err.message : 'failed')); };
    void storage.whenTokensLoaded().then(check);
    const id = window.setInterval(check, 10 * 60_000);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', check); };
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
    const publicRoutes = ['/', '/login', '/signup', '/pricing', '/team'];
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

      {/* The school-team waitlist, signed in or not */}
      <Route path="/team" element={<TeamPage user={user} />} />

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
        <Route path="/leaderboard" element={features.school_race && user ? <LeaderboardPage key={user.id} userId={user.id} /> : <Navigate to={user ? '/dashboard' : '/login'} replace />} />
        <Route path="/map" element={features.school_race && user ? <MapPage key={user.id} userId={user.id} /> : <Navigate to={user ? '/dashboard' : '/login'} replace />} />
        <Route path="/friends" element={user ? <FriendsPage key={user.id} userId={user.id} accountName={user.user_metadata?.full_name ?? user.user_metadata?.name ?? ''} /> : <Navigate to="/login" replace />} />
        <Route path="/messages" element={user ? <MessagesPage key={user.id} userId={user.id} /> : <Navigate to="/login" replace />} />
        <Route path="/rooms" element={features.rooms && user ? <RoomsPage key={user.id} userId={user.id} accountName={user.user_metadata?.full_name ?? user.user_metadata?.name ?? ''} /> : <Navigate to={user ? '/dashboard' : '/login'} replace />} />
        <Route path="/character" element={features.rooms && user ? <CharacterPage key={user.id} /> : <Navigate to={user ? '/dashboard' : '/login'} replace />} />
        <Route path="/settings" element={<SettingsTab user={user} />} />
        {/* Unknown app routes → dashboard */}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
    {showOnboarding && user && !['/','/login','/signup','/pricing','/team'].includes(window.location.pathname) && (
      <OnboardingFlow
        resume={setupSoFar}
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
