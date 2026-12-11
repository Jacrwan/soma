import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { isOwner } from '../../lib/widgetRequests';
import { storage, SomaSettings } from '../../lib/storage';
import SemesterEndModal from '../shared/SemesterEndModal';
import UniversityPicker from '../shared/UniversityPicker';
import { countryName, type University } from '../../lib/universities';
import { EDUCATION_OPTIONS, EDUCATION_LABELS, type EducationId } from '../Onboarding/OnboardingFlow';
import { applyTheme } from '../../App';
import AiBudgetMeter from '../UI/AiBudgetMeter';
import { useAiBudget } from '../../lib/aiBudget';
import { applyTimeFormat, formatClock } from '../../lib/timeFormat';
import { requestMemory, type MemoryState, type MemoryMutation } from '../../lib/aiMemory';
import CourseSiteImport from './CourseSiteImport';
import CanvasDeepSyncRow from './CanvasDeepSyncRow';
import { forgetDeepSync } from '../../lib/canvasExtension';
import { supabase } from '../../lib/supabase';
import { friendlyError } from '../../lib/errors';
import { getEmailOptIn, setEmailOptIn } from '../../lib/emailPreferences';
import { useSubscription, openBillingPortal, refreshSubscription, hasAIAccess, getGoogleCalendarLimit, GOOGLE_CALENDAR_LIMIT_PREMIUM } from '../../lib/subscription';
import {
  listConnections, listCalendarsForConnection, updateSelectedCalendars, disconnectConnection, startConnectFlow,
} from '../../lib/googleCalendarConnections';
import { SUBJECT_COLORS, nextUnusedColor } from '../../lib/subjectColors';
import { DEFAULT_SCHEDULE, availabilityFrom, sameAvailability, type Availability, type SchedulePrefs } from '../../lib/taskScheduler';
import { AVAILABILITY_CHANGED, readMeta, resolveConflict, saveAvailability } from '../../lib/availability';
import type { GoogleCalendarConnection, GoogleCalendarInfo, Subject, SubjectColor } from '../../types';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import styles from './SettingsTab.module.css';
import InviteFriends from './InviteFriends';
import HoursChangePrompt from './HoursChangePrompt';
import { MONTHLY_PRICE, TRIAL_DAYS } from '../../lib/pricing';

type Section = 'profile' | 'subscription' | 'appearance' | 'scheduling' | 'memory' | 'integrations' | 'courses' | 'legal';

// Moved here from the app-wide footer (2026-10-29). The landing footer, the
// sign-up consent line and the Pricing page still link these publicly.
const LEGAL_LINKS: [string, string, string][] = [
  ['/privacy',       'Privacy Policy',  'What Soma collects and how it is used'],
  ['/terms',         'Terms of Service', 'The agreement for using Soma'],
  ['/billing',       'Billing',          'How subscriptions, trials and renewals work'],
  ['/refund',        'Refunds',          'When and how you can get a refund'],
  ['/data-deletion', 'Data Deletion',    'What deleting your account removes'],
  ['/ai-disclaimer', 'AI Disclaimer',    'Limits of AI suggestions'],
  ['/contact',       'Contact',          'Reach the Soma team'],
];

export default function SettingsTab() {
  // The owner can open the update card again.
  const [owner, setOwner] = useState(false);
  useEffect(() => { let gone = false; void isOwner().then(yes => { if (!gone) setOwner(yes); }); return () => { gone = true; }; }, []);
  const navigate = useNavigate();
  const [settings, setSettings] = useState<SomaSettings>(() => storage.getSomaSettings());
  const aiBudget = useAiBudget();
  // ?section=invite opens Subscription, where Invite friends is since 2026-12-03.
  // ?section=integrations, or coming back from connecting Google, opens Integrations.
  const [activeSection, setActiveSection] = useState<Section>(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('section') === 'invite') return 'subscription';
    if (q.get('section') === 'integrations' || q.has('gcal_connected') || q.has('gcal_error')) return 'integrations';
    return 'profile';
  });
  const subscription = useSubscription();
  const [subLoading, setSubLoading] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);

  // Profile state
  const [profileEmail, setProfileEmail]       = useState('');
  const [profileName, setProfileName]         = useState('');
  const [isEmailProvider, setIsEmailProvider] = useState(false);
  // Study tips by email (emailPreferences.ts): undefined hides the row (table not there or unread).
  const [profileUid, setProfileUid]           = useState('');
  const [emailOptIn, setEmailOptInState]      = useState<boolean | null | undefined>(undefined);
  const [emailOptInError, setEmailOptInError] = useState<string | null>(null);
  const [newPassword, setNewPassword]         = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError]     = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [deleteLoading, setDeleteLoading]     = useState(false);
  const [deleteError, setDeleteError]         = useState<string | null>(null);

  // Education level
  const [educationLevel, setEducationLevel]   = useState<string>(() => storage.getSomaSettings().educationLevel || '');
  const [editingEducation, setEditingEducation] = useState(false);
  const [pendingEducation, setPendingEducation] = useState<EducationId | ''>('');
  const [eduSaving, setEduSaving]             = useState(false);

  // University — only asked of college and grad students
  const [university, setUniversity]           = useState<University | null>(() => storage.getSomaSettings().university ?? null);
  const [editingUniversity, setEditingUniversity] = useState(false);
  const [pendingUniversity, setPendingUniversity] = useState<University | null>(null);
  const [uniSaving, setUniSaving]             = useState(false);
  const asksUniversity = educationLevel === 'college' || educationLevel === 'grad';

  // Local data state
  const [clearDataLoading, setClearDataLoading] = useState(false);

  // Supabase settings save
  const [savedSection, setSavedSection] = useState<string | null>(null);
  const [supabaseSaving, setSupabaseSaving] = useState(false);

  async function saveToSupabase(section: string, nextSettings?: SomaSettings) {
    setSupabaseSaving(true);
    try {
      // Only what this page edits: the browser's copy lacks server-only
      // settings (the Canvas feed link), and once overwrote them.
      const next = nextSettings ?? settings;
      await storage.saveSettings({ theme: next.theme, timeFormat: next.timeFormat });
      // Study hours go through availability.ts (stamped, so other devices know they're newer).
      const a = availabilityFrom(next);
      if (section === 'scheduling' && a && !(await sendHours(a))) return;
      setSavedSection(section);
      setTimeout(() => setSavedSection(s => s === section ? null : s), 2000);
    } catch { /* silent */ } finally {
      setSupabaseSaving(false);
    }
  }

  // Semester archive
  const [showSemesterModal, setShowSemesterModal] = useState(false);
  const [archiveDone, setArchiveDone] = useState(false);
  const [subjects, setSubjectsState] = useState<Subject[]>(() => storage.getSubjects());
  const activeSubjects = subjects.filter(s => !s.archived);
  const archivedSubjects = subjects.filter(s => s.archived);

  // Memory: what Soma has learned, reviewable and deletable here because it is
  // saved automatically without asking.
  const [memory, setMemory] = useState<MemoryState | null>(null);
  const [memoryError, setMemoryError] = useState('');
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  // The conversation note being edited in Settings → Memory.
  const [editingNote, setEditingNote] = useState<{ id: string; title: string; note: string } | null>(null);
  async function memoryCall(action?: MemoryMutation) {
    setMemoryBusy(true);
    setMemoryError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sign in again to manage your memories.');
      setMemory(await requestMemory(session.access_token, action));
    } catch (e) {
      setMemoryError(e instanceof Error ? e.message : 'Memory is not available right now.');
    } finally {
      setMemoryBusy(false);
    }
  }

  useEffect(() => {
    if (activeSection === 'memory' && !memory && !memoryBusy) void memoryCall();
  }, [activeSection]); // eslint-disable-line react-hooks/exhaustive-deps

  // Upcoming deadlines per course, and which course just received an import —
  // so an import visibly lands in the course it was meant for.
  const [deadlineCounts, setDeadlineCounts] = useState<Record<string, number>>({});
  const [justImported, setJustImported] = useState<string | null>(null);
  useEffect(() => {
    if (activeSection !== 'courses') return;
    const refresh = () => {
      const d = new Date();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const counts: Record<string, number> = {};
      for (const t of storage.getTodos()) {
        if (t.subjectId && t.dueDate && t.dueDate.slice(0, 10) >= today && t.status !== 'done') counts[t.subjectId] = (counts[t.subjectId] ?? 0) + 1;
      }
      setDeadlineCounts(counts);
    };
    void storage.fetchAllTodos().then(refresh, refresh);
    window.addEventListener('soma_todos_changed', refresh);
    return () => window.removeEventListener('soma_todos_changed', refresh);
  }, [activeSection]);

  // Course editing state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [paletteId, setPaletteId] = useState<string | null>(null);
  const [addingCourse, setAddingCourse] = useState(false);
  const [newCourseName, setNewCourseName] = useState('');
  const [newCourseColor, setNewCourseColor] = useState<SubjectColor>(SUBJECT_COLORS[0]);
  const [courseError, setCourseError] = useState('');

  // Courses live in Supabase, so pick up the loaded list and any change made
  // elsewhere (Canvas sync, the dashboard's block editor).
  useEffect(() => {
    const sync = () => setSubjectsState(storage.getSubjects());
    void storage.loadSubjects().then(sync).catch(sync);
    window.addEventListener('soma_subjects_changed', sync);
    return () => window.removeEventListener('soma_subjects_changed', sync);
  }, []);

  function commitSubjects(next: Subject[]) {
    storage.setSubjects(next);
    setSubjectsState(next);
    window.dispatchEvent(new Event('soma_subjects_changed'));
  }

  function archiveCanvasCourses() {
    commitSubjects(storage.getSubjects().map(s => s.source === 'canvas' ? { ...s, archived: true } : s));
    setShowSemesterModal(false);
    setArchiveDone(true);
  }

  function restoreSubject(id: string) {
    commitSubjects(storage.getSubjects().map(s => s.id === id ? { ...s, archived: false } : s));
  }

  function deleteArchivedSubject(id: string) {
    commitSubjects(storage.getSubjects().filter(s => s.id !== id));
  }

  function archiveSubject(id: string) {
    commitSubjects(storage.getSubjects().map(s => s.id === id ? { ...s, archived: true } : s));
  }

  function recolorSubject(id: string, color: SubjectColor) {
    commitSubjects(storage.getSubjects().map(s => s.id === id ? { ...s, color } : s));
    setPaletteId(null);
  }

  function saveRename(id: string) {
    const name = renameDraft.trim();
    if (!name) { setRenamingId(null); return; }
    commitSubjects(storage.getSubjects().map(s => s.id === id ? { ...s, name } : s));
    setRenamingId(null);
  }

  function addCourse() {
    const name = newCourseName.trim();
    if (!name) return;
    const current = storage.getSubjects();
    if (current.some(s => !s.archived && s.name.toLowerCase() === name.toLowerCase())) {
      setCourseError('You already have a course with that name.');
      return;
    }
    commitSubjects([...current, {
      id: crypto.randomUUID(), name, color: newCourseColor,
      totalTimeToday: 0, archived: false, source: 'manual',
    }]);
    setNewCourseName('');
    setCourseError('');
    setAddingCourse(false);
  }

  // Google Calendar integration state — multiple connected accounts, each
  // with its own set of calendars to sync.
  const [gcalConnections, setGcalConnections] = useState<GoogleCalendarConnection[]>([]);
  const [gcalConnectMsg, setGcalConnectMsg] = useState('');
  const [gcalActionError, setGcalActionError] = useState('');
  const [availableCalendars, setAvailableCalendars] = useState<Record<string, GoogleCalendarInfo[]>>({});
  const calendarsRequested = useRef(new Set<string>());

  const gcalLimit = getGoogleCalendarLimit(subscription.status);
  const gcalAtLimit = gcalConnections.length >= gcalLimit;

  const loadGcalConnections = () => { void listConnections().then(setGcalConnections).catch(() => {}); };

  // Students didn't know to open an account and tick calendars: just after
  // connecting, an account with none ticked gets its primary calendar
  // (as onboarding does), and every account's calendars stay listed.
  async function selectPrimaryIfNone(connections: GoogleCalendarConnection[], email: string) {
    const connection = connections.find(c => c.googleEmail === email && c.selectedCalendars.length === 0);
    if (!connection) return;
    calendarsRequested.current.add(connection.id);
    try {
      const calendars = await listCalendarsForConnection(connection.id);
      setAvailableCalendars(prev => ({ ...prev, [connection.id]: calendars }));
      const primary = calendars.filter(cal => cal.primary);
      if (!primary.length) return;
      await updateSelectedCalendars(connection.id, primary);
      setGcalConnections(prev => prev.map(c => c.id === connection.id ? { ...c, selectedCalendars: primary } : c));
      storage.setGoogleCacheTimestamp(0);
      window.dispatchEvent(new CustomEvent('soma_gcal_updated'));
    } catch { /* the list below still lets the student pick */ }
  }

  useEffect(() => {
    for (const connection of gcalConnections) {
      if (calendarsRequested.current.has(connection.id)) continue;
      calendarsRequested.current.add(connection.id);
      void listCalendarsForConnection(connection.id)
        .then(calendars => setAvailableCalendars(prev => ({ ...prev, [connection.id]: calendars })))
        .catch(() => {
          setAvailableCalendars(prev => ({ ...prev, [connection.id]: [] }));
          setGcalActionError('Could not load calendars for that account. Reconnect it and try again.');
        });
    }
  }, [gcalConnections]);

  // On mount (including right after the OAuth redirect back from the connect
  // flow, which lands here via /api/google-calendar-oauth-callback), load
  // the current connections and surface any ?gcal_connected / ?gcal_error param.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get('gcal_connected');
    void listConnections().then(connections => {
      setGcalConnections(connections);
      if (connected) void selectPrimaryIfNone(connections, connected);
    }).catch(() => {});
    const error = params.get('gcal_error');
    if (connected) setGcalConnectMsg(`Connected ${connected}`);
    if (error?.startsWith('limit_reached_')) {
      const limit = error.slice('limit_reached_'.length);
      setGcalActionError(`You've reached your limit of ${limit} connected Google accounts.`);
    } else if (error) {
      setGcalActionError(`Couldn't connect Google Calendar (${error}). Try again.`);
    }
    if (connected || error) {
      const url = new URL(window.location.href);
      url.searchParams.delete('gcal_connected');
      url.searchParams.delete('gcal_error');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  async function toggleCalendarSelected(connection: GoogleCalendarConnection, cal: GoogleCalendarInfo) {
    const isSelected = connection.selectedCalendars.some(c => c.id === cal.id);
    const nextSelected = isSelected
      ? connection.selectedCalendars.filter(c => c.id !== cal.id)
      : [...connection.selectedCalendars, cal];

    setGcalConnections(prev => prev.map(c => c.id === connection.id ? { ...c, selectedCalendars: nextSelected } : c));
    try {
      await updateSelectedCalendars(connection.id, nextSelected);
      storage.setGoogleCacheTimestamp(0); // force Calendar tab to refetch with the new selection
      window.dispatchEvent(new CustomEvent('soma_gcal_updated'));
    } catch {
      setGcalConnections(prev => prev.map(c => c.id === connection.id ? connection : c));
      setGcalActionError("Couldn't update that calendar's selection. Try again.");
    }
  }

  async function handleDisconnectGcal(connection: GoogleCalendarConnection) {
    setGcalConnections(prev => prev.filter(c => c.id !== connection.id));
    try {
      await disconnectConnection(connection.id);
      storage.setGoogleCacheTimestamp(0);
      window.dispatchEvent(new CustomEvent('soma_gcal_updated'));
    } catch {
      loadGcalConnections();
      setGcalActionError("Couldn't disconnect that account. Try again.");
    }
  }

  // Load profile info
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      const u = data.user;
      if (!u) return;
      // Google-provider sessions don't always populate top-level `email`
      // immediately after OAuth; fall back to metadata/identity so this
      // field doesn't render blank for a genuinely signed-in user.
      const email = u.email
        || (u.user_metadata?.email as string | undefined)
        || u.identities?.find(i => i.identity_data?.email)?.identity_data?.email
        || '';
      setProfileEmail(email);
      setProfileName(u.user_metadata?.full_name ?? u.user_metadata?.name ?? '');
      setIsEmailProvider(u.app_metadata?.provider === 'email');
      setProfileUid(u.id);
      void getEmailOptIn(u.id).then(setEmailOptInState);
    });
  }, []);

  async function handleEmailOptIn(next: boolean) {
    const before = emailOptIn;
    setEmailOptInState(next);
    setEmailOptInError(null);
    if (!(await setEmailOptIn(profileUid, next))) {
      setEmailOptInState(before);
      setEmailOptInError('Couldn’t save that. Please try again.');
    }
  }

  // Load education level from Supabase (cross-device)
  useEffect(() => {
    storage.getSettings().then(s => {
      if (s.educationLevel) setEducationLevel(s.educationLevel);
      setUniversity(s.university ?? null);
    });
  }, []);

  // Study hours and the Scheduling choices go to the account as they change
  // (availability.ts): every planner, here and in the extension, reads them
  // from there. Offline: kept on this device and sent on the next sync.
  const [hoursSync, setHoursSync] = useState<'idle' | 'saving' | 'saved' | 'pending' | 'conflict'>(() => readMeta()?.conflict ? 'conflict' : readMeta()?.pending ? 'pending' : 'idle');
  async function sendHours(a: Availability) {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id;
    if (!id) return false;
    setHoursSync('saving');
    const r = await saveAvailability(id, a);
    setHoursSync(r.synced ? 'saved' : readMeta()?.conflict ? 'conflict' : 'pending');
    if (r.synced) window.dispatchEvent(new Event('soma_todos_changed'));
    return r.synced;
  }
  async function chooseHours(keep: 'device' | 'account') {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id;
    if (!id) return;
    const r = await resolveConflict(id, keep);
    setSettings(storage.getSomaSettings());
    setHoursSync(r.synced ? 'saved' : readMeta()?.conflict ? 'conflict' : 'pending');
    window.dispatchEvent(new Event('soma_todos_changed'));
  }
  useEffect(() => {
    // The account's hours arrived (another device changed them): show them.
    const fresh = () => { setSettings(storage.getSomaSettings()); setHoursSync(readMeta()?.conflict ? 'conflict' : readMeta()?.pending ? 'pending' : 'idle'); };
    window.addEventListener(AVAILABILITY_CHANGED, fresh);
    return () => window.removeEventListener(AVAILABILITY_CHANGED, fresh);
  }, []);
  function save(next: SomaSettings) {
    const before = availabilityFrom(settings), after = availabilityFrom(next);
    setSettings(next);
    storage.setSomaSettings(next);
    if (after && !sameAvailability(before, after)) void sendHours(after);
  }
  // Study hours are typed into time boxes: saved when the box is left, not on
  // every keystroke (a half-typed time was briefly the real window), and then
  // Soma asks about blocks now outside them (2026-11-21).
  const [hoursDraft, setHoursDraft] = useState<{ start?: string; end?: string }>({});
  const [hoursPrompt, setHoursPrompt] = useState(false);
  function commitHours(field: 'start' | 'end') {
    const value = hoursDraft[field];
    setHoursDraft(d => ({ ...d, [field]: undefined }));
    if (!value || value === settings.studyWindow[field]) return;
    save({ ...settings, studyWindow: { ...settings.studyWindow, [field]: value } });
    setHoursPrompt(true);
  }

  async function handleSaveEducation() {
    if (!pendingEducation) return;
    setEduSaving(true);
    try {
      // A university only means something for college and grad students.
      const keepsUniversity = pendingEducation === 'college' || pendingEducation === 'grad';
      const nextUniversity = keepsUniversity ? university ?? undefined : undefined;
      const remote = await storage.getSettings();
      await storage.saveSettings({ ...remote, educationLevel: pendingEducation, university: nextUniversity });
      const local = storage.getSomaSettings();
      storage.setSomaSettings({ ...local, educationLevel: pendingEducation, university: nextUniversity });
      setEducationLevel(pendingEducation);
      setUniversity(nextUniversity ?? null);
      setEditingEducation(false);
    } catch { /* fail silently */ }
    setEduSaving(false);
  }

  async function handleSaveUniversity(next: University | null) {
    setUniSaving(true);
    try {
      const remote = await storage.getSettings();
      await storage.saveSettings({ ...remote, university: next ?? undefined });
      const local = storage.getSomaSettings();
      storage.setSomaSettings({ ...local, university: next ?? undefined });
      setUniversity(next);
      setEditingUniversity(false);
    } catch { /* fail silently */ }
    setUniSaving(false);
  }

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }
    setPasswordLoading(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setPasswordError(friendlyError('auth'));
    } else {
      setPasswordSuccess('Password updated.');
      setNewPassword('');
      setConfirmPassword('');
    }
    setPasswordLoading(false);
  }

  async function handleDeleteAccount() {
    if (!window.confirm('Are you sure? This will permanently delete your account and all your data.')) return;
    setDeleteLoading(true);
    setDeleteError(null);
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) { setDeleteLoading(false); return; }
    try {
      const res = await fetch('/api/delete-account', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setDeleteError(friendlyError('data'));
        setDeleteLoading(false);
        return;
      }
      await supabase.auth.signOut();
      window.location.href = '/';
    } catch {
      setDeleteError(friendlyError('general'));
      setDeleteLoading(false);
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    window.location.href = '/login';
  }

  async function handleClearLocalData() {
    if (!window.confirm('This will remove all synced Canvas data and grades, Google events, access tokens, and app preferences from this browser. This cannot be undone. Continue?')) return;
    setClearDataLoading(true);
    try {
      // Grades and the rest of what the extension synced also live in the account
      // and the extension; left there, they would come straight back on reload.
      await forgetDeepSync();
      storage.clearLocalData();
      // Reload so the app re-initialises from a clean state
      window.location.reload();
    } catch (e) {
      setClearDataLoading(false);
      window.alert(e instanceof Error ? e.message : 'Could not clear your data. Please retry.');
    }
  }

  const navItems: [Section, string][] = [
    ['profile',       'Profile'],
    ['subscription',  'Subscription'],
    ['appearance',    'Appearance'],
    ['scheduling',    'Scheduling'],
    ['memory',        'Memory'],
    ['integrations',  'Integrations'],
    ['courses',       'Courses'],
    ['legal',         'Legal'],
  ];

  return (
    <>
    <div className={frame.frame}>
    <PageHeader title="Settings" description="Your account, schedule and connections."/>
    <div className={styles.settingsLayout}>
      <nav className={styles.settingsNav} data-tour="settings-nav">
        {navItems.map(([key, label]) => (
          <button
            key={key}
            className={`${styles.settingsNavItem}${activeSection === key ? ` ${styles.settingsNavItemActive}` : ''}`}
            aria-current={activeSection === key ? 'page' : undefined}
            onClick={() => setActiveSection(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className={styles.settingsContent}>

        {activeSection === 'profile' && (
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>Profile</h2>

            {/* Signed in as */}
            <div className={styles.profileBlock}>
              <span className={styles.profileLabel}>Signed in as</span>
              {profileName && <span className={styles.profileName}>{profileName}</span>}
              <span className={styles.profileEmail}>{profileEmail}</span>
            </div>

            <div className={styles.profileSep} />

            {/* Education level */}
            <div className={styles.profileBlock}>
              <span className={styles.profileLabel}>Education level</span>
              {!editingEducation ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className={styles.profileName} style={{ fontWeight: 500 }}>
                    {educationLevel
                      ? EDUCATION_LABELS[educationLevel as EducationId]
                      : <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: 13 }}>Not set</span>}
                  </span>
                  <button
                    className={styles.restoreBtn}
                    onClick={() => {
                      setPendingEducation((educationLevel as EducationId) || '');
                      setEditingEducation(true);
                    }}
                  >
                    Edit
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                    {EDUCATION_OPTIONS.map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => setPendingEducation(opt.id)}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 4,
                          padding: '10px 6px',
                          borderRadius: 10,
                          border: `1.5px solid ${pendingEducation === opt.id ? 'var(--accent)' : 'var(--border)'}`,
                          background: pendingEducation === opt.id ? 'color-mix(in oklch, var(--accent) 8%, transparent)' : 'var(--bg-secondary)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          transition: 'border-color 0.15s, background 0.15s',
                          ...(opt.id === 'other' ? { gridColumn: '1 / -1' } : {}),
                        }}
                      >
                        <span style={{ fontSize: 15 }}>{opt.icon}</span>
                        <span style={{ fontSize: 11, fontWeight: 500, textAlign: 'center' }}>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className={styles.profilePassBtn}
                      onClick={handleSaveEducation}
                      disabled={!pendingEducation || eduSaving}
                    >
                      {eduSaving ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      className={styles.profileGoogleNote as unknown as string}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, color: 'var(--text-muted)', padding: '7px 4px' }}
                      onClick={() => setEditingEducation(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>

            {asksUniversity && (
              <>
                <div className={styles.profileSep} />

                {/* University */}
                <div className={styles.profileBlock}>
                  <span className={styles.profileLabel}>University</span>
                  {!editingUniversity ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className={styles.profileName} style={{ fontWeight: 500 }}>
                        {university
                          ? <>{university.name} <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: 13 }}>· {countryName(university.country)}</span></>
                          : <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: 13 }}>Not set</span>}
                      </span>
                      <button
                        className={styles.restoreBtn}
                        onClick={() => {
                          setPendingUniversity(university);
                          setEditingUniversity(true);
                        }}
                      >
                        {university ? 'Edit' : 'Add'}
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <UniversityPicker value={pendingUniversity} onChange={setPendingUniversity} autoFocus />
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          className={styles.profilePassBtn}
                          onClick={() => handleSaveUniversity(pendingUniversity)}
                          disabled={!pendingUniversity || uniSaving}
                        >
                          {uniSaving ? 'Saving…' : 'Save'}
                        </button>
                        {university && (
                          <button
                            style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, color: 'var(--text-muted)', padding: '7px 4px' }}
                            onClick={() => handleSaveUniversity(null)}
                            disabled={uniSaving}
                          >
                            Remove
                          </button>
                        )}
                        <button
                          style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, color: 'var(--text-muted)', padding: '7px 4px' }}
                          onClick={() => setEditingUniversity(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            <div className={styles.profileSep} />

            {/* Change password */}
            <div className={styles.profileBlock}>
              <span className={styles.profileLabel}>Change password</span>
              {isEmailProvider ? (
                <form onSubmit={handlePasswordChange} className={styles.profilePassForm}>
                  <input
                    className={styles.profilePassInput}
                    type="password"
                    placeholder="New password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    required
                  />
                  <input
                    className={styles.profilePassInput}
                    type="password"
                    placeholder="Confirm password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    required
                  />
                  {passwordError   && <p className={styles.profileMsgError}>{passwordError}</p>}
                  {passwordSuccess && <p className={styles.profileMsgOk}>{passwordSuccess}</p>}
                  <button className={styles.profilePassBtn} type="submit" disabled={passwordLoading}>
                    {passwordLoading ? 'Updating…' : 'Update password'}
                  </button>
                </form>
              ) : (
                <span className={styles.profileGoogleNote}>Password is managed by Google.</span>
              )}
            </div>

            <div className={styles.profileSep} />

            {emailOptIn !== undefined && (
              <>
                <div className={styles.profileBlock}>
                  <span className={styles.profileLabel}>Emails</span>
                  <label className={styles.emailOptIn}>
                    <input type="checkbox" checked={!!emailOptIn} onChange={e => void handleEmailOptIn(e.target.checked)} />
                    <span>Study tips, new features and perks</span>
                  </label>
                  {emailOptInError && <p className={styles.profileMsgError}>{emailOptInError}</p>}
                </div>

                <div className={styles.profileSep} />
              </>
            )}

            {/* Sign out */}
            <div className={styles.profileBlock}>
              <span className={styles.profileLabel}>This browser</span>
              <div>
                <button className={styles.profileSignOutBtn} onClick={handleSignOut}>
                  Sign out
                </button>
              </div>
            </div>

            <div className={styles.profileSep} />

            {/* Danger zone */}
            <div className={styles.profileBlock}>
              <span className={styles.profileLabel}>Your data</span>
              <div className={styles.dangerZoneActions}>
                <div className={styles.dangerZoneItem}>
                  <div className={styles.dangerZoneText}>
                    <span className={styles.dangerZoneName}>Clear local Soma data</span>
                    <span className={styles.dangerZoneDesc}>Removes synced Canvas data and grades (here, in your account and in the extension), Google events, tokens, and preferences from this browser</span>
                  </div>
                  <button
                    className={styles.profileDeleteBtn}
                    onClick={handleClearLocalData}
                    disabled={clearDataLoading}
                  >
                    {clearDataLoading ? 'Clearing…' : 'Clear data'}
                  </button>
                </div>
                <div className={styles.dangerZoneItem}>
                  <div className={styles.dangerZoneText}>
                    <span className={styles.dangerZoneName}>Delete account</span>
                    <span className={styles.dangerZoneDesc}>Deletes your account and everything in it. This can’t be undone.</span>
                  </div>
                  {deleteError && <p className={styles.profileMsgError}>{deleteError}</p>}
                  <button
                    className={styles.profileDeleteBtn}
                    onClick={handleDeleteAccount}
                    disabled={deleteLoading}
                  >
                    {deleteLoading ? 'Deleting…' : 'Delete account'}
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {activeSection === 'subscription' && (
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>Subscription</h2>

            <div className={styles.subBlock}>
              <div className={styles.subRow}>
                <span className={styles.subLabel}>Plan</span>
                <span className={`${styles.subBadge} ${
                  subscription.status === 'trialing'                 ? styles.subBadgeTrial :
                  subscription.status === 'trial_extended'           ? styles.subBadgeTrial :
                  subscription.status === 'active'                   ? styles.subBadgeActive :
                  subscription.status === 'loading'                  ? styles.subBadgeLoading :
                  styles.subBadgeFree
                }`}>
                  {subscription.status === 'loading'                  ? '—' :
                   subscription.status === 'trialing'                 ? 'Free trial' :
                   subscription.status === 'trial_expired'            ? 'Trial ended' :
                   subscription.status === 'trial_extended'           ? 'Free trial' :
                   subscription.status === 'trial_extension_expired'  ? 'Trial ended' :
                   subscription.status === 'active'                   ? 'Premium' :
                   subscription.status === 'canceled'                 ? 'Canceled' :
                   subscription.status === 'past_due'                 ? 'Past due' :
                   subscription.status === 'unavailable'              ? 'Not checked' :
                   'Free'}
                </span>
              </div>

              {(subscription.status === 'active' || subscription.status === 'trialing') && (
                <div className={styles.subRow} style={{ display: 'block' }}>
                  <span className={styles.subLabel}>Soma usage</span>
                  <AiBudgetMeter budget={aiBudget} returnPath="/settings" offerAlways />
                </div>
              )}

              {subscription.status === 'trialing' && subscription.trialEndsAt && (
                <div className={styles.subRow}>
                  <span className={styles.subLabel}>Trial ends</span>
                  <span className={styles.subValue}>
                    {new Date(subscription.trialEndsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                  </span>
                </div>
              )}

              {subscription.status === 'trial_extended' && subscription.extensionEndsAt && (
                <div className={styles.subRow}>
                  <span className={styles.subLabel}>Trial ends</span>
                  <span className={styles.subValue}>
                    {new Date(subscription.extensionEndsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                  </span>
                </div>
              )}

              {subscription.status === 'active' && subscription.currentPeriodEnd && (
                <div className={styles.subRow}>
                  <span className={styles.subLabel}>
                    {subscription.cancelAtPeriodEnd ? 'Access ends' : 'Renews'}
                  </span>
                  <span className={styles.subValue}>
                    {new Date(subscription.currentPeriodEnd).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                  </span>
                </div>
              )}

              {subscription.cancelAtPeriodEnd && (
                <p className={styles.subNote}>Your subscription is set to cancel at the end of the billing period.</p>
              )}

              {subscription.status === 'unavailable' && (
                <p className={styles.subNote}>We couldn't reach billing just now. Nothing about your plan has changed.</p>
              )}

              {subError && <p className={styles.subError}>{subError}</p>}
            </div>

            <div className={styles.subActions}>
              {subscription.status === 'unavailable' && (
                <button className={styles.subBtn} onClick={() => void refreshSubscription()}>
                  Try again
                </button>
              )}

              {subscription.status === 'free' && (
                <button className={styles.subBtnPrimary} onClick={() => navigate('/pricing')}>
                  Start free {TRIAL_DAYS}-day trial
                </button>
              )}

              {(subscription.status === 'trial_expired' || subscription.status === 'trial_extension_expired') && (
                <button className={styles.subBtnPrimary} onClick={() => navigate('/pricing')}>
                  Subscribe, {MONTHLY_PRICE}/mo
                </button>
              )}

              {(subscription.status === 'trialing' || subscription.status === 'trial_extended' || subscription.status === 'active') && (
                <button
                  className={styles.subBtn}
                  disabled={subLoading}
                  onClick={async () => {
                    setSubLoading(true);
                    setSubError(null);
                    try { await openBillingPortal(); }
                    catch (err) { setSubError(err instanceof Error ? err.message : 'Could not open billing portal.'); setSubLoading(false); }
                  }}
                >
                  {subLoading ? 'Loading…' : 'Manage subscription'}
                </button>
              )}
            </div>
            <h3 className={`${styles.subsectionTitle} ${styles.groupTitle}`}>Invite friends</h3>
            <InviteFriends />
          </section>
        )}

        {activeSection === 'appearance' && (
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>Appearance</h2>
            <div className={styles.prefGrid}>
              <div className={styles.prefRow}>
                <label className={styles.prefLabel}>Theme</label>
                <div className={styles.themeToggle}>
                  <button
                    className={`${styles.themeBtn}${(settings.theme ?? 'dark') === 'light' ? ` ${styles.themeBtnActive}` : ''}`}
                    onClick={() => {
                      const next = { ...settings, theme: 'light' as const };
                      save(next);
                      applyTheme('light');
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
                      <circle cx="7" cy="7" r="2.5"/>
                      <path d="M7 1v1.5M7 11.5V13M1 7h1.5M11.5 7H13M3.05 3.05l1.06 1.06M9.89 9.89l1.06 1.06M10.95 3.05l-1.06 1.06M4.11 9.89l-1.06 1.06"/>
                    </svg>
                    Light
                  </button>
                  <button
                    className={`${styles.themeBtn}${(settings.theme ?? 'dark') === 'dark' ? ` ${styles.themeBtnActive}` : ''}`}
                    onClick={() => {
                      const next = { ...settings, theme: 'dark' as const };
                      save(next);
                      applyTheme('dark');
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
                      <path d="M11.5 9A5.5 5.5 0 0 1 5 2.5a5.5 5.5 0 1 0 6.5 6.5Z"/>
                    </svg>
                    Dark
                  </button>
                </div>
              </div>

              <div className={styles.prefRow}>
                <label className={styles.prefLabel}>Time format</label>
                <div className={styles.themeToggle}>
                  <button
                    className={`${styles.themeBtn}${(settings.timeFormat ?? '12h') === '12h' ? ` ${styles.themeBtnActive}` : ''}`}
                    aria-pressed={(settings.timeFormat ?? '12h') === '12h'}
                    onClick={() => {
                      const next = { ...settings, timeFormat: '12h' as const };
                      save(next);
                      applyTimeFormat('12h');
                    }}
                  >12-hour <span className={styles.prefHint}>1:30 PM</span></button>
                  <button
                    className={`${styles.themeBtn}${(settings.timeFormat ?? '12h') === '24h' ? ` ${styles.themeBtnActive}` : ''}`}
                    aria-pressed={(settings.timeFormat ?? '12h') === '24h'}
                    onClick={() => {
                      const next = { ...settings, timeFormat: '24h' as const };
                      save(next);
                      applyTimeFormat('24h');
                    }}
                  >24-hour <span className={styles.prefHint}>13:30</span></button>
                </div>
              </div>

              <div className={styles.prefRow}>
                <label className={styles.prefLabel}>Tour of Soma</label>
                <button className={styles.neutralBtn} onClick={() => navigate('/dashboard?walkthrough')}>
                  Replay tour
                </button>
              </div>

              {owner && (
                <div className={styles.prefRow}>
                  <label className={styles.prefLabel}>Update card</label>
                  <button className={styles.neutralBtn} onClick={() => navigate('/dashboard?updates')}>
                    Open update card
                  </button>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Study hours and Scheduling, one page since 2026-12-03. */}
        {activeSection === 'scheduling' && (() => {
          const sched = { ...DEFAULT_SCHEDULE, ...(settings.schedule ?? {}) };
          const setSched = (patch: Partial<SchedulePrefs>) => save({ ...settings, schedule: { ...(settings.schedule ?? {}), ...patch } });
          const setDay = (d: number, w: { start: string; end: string; off?: boolean } | undefined) => {
            const days = { ...(sched.days ?? {}) };
            if (w) days[String(d)] = w; else delete days[String(d)];
            setSched({ days });
          };
          const seg = <T extends string | number | boolean>(label: string, id: string, value: T, options: [T, string][], on: (v: T) => void) => (
            <div className={styles.prefRow}>
              <span className={styles.prefLabel} id={id}>{label}</span>
              <div className={styles.themeToggle} role="group" aria-labelledby={id}>
                {options.map(([v, text]) => <button key={String(v)} className={`${styles.themeBtn}${value === v ? ` ${styles.themeBtnActive}` : ''}`} aria-pressed={value === v} onClick={() => on(v)}>{text}</button>)}
              </div>
            </div>
          );
          return (
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>Scheduling</h2>
            <h3 className={styles.subsectionTitle}>Study hours</h3>
            <p className={styles.subsectionHint}>
              {settings.studyWindow.off
                ? 'Off: Soma can schedule study at any hour, day or night, around your calendar and existing plan.'
                : 'Soma only schedules study inside these hours, around your calendar and existing plan.'}
            </p>
            <div className={styles.prefGrid}>
              <div className={styles.prefRow}>
                <span className={styles.prefLabel} id="study-hours-limit">Limit to study hours</span>
                <div className={styles.themeToggle} role="group" aria-labelledby="study-hours-limit">
                  <button
                    className={`${styles.themeBtn}${!settings.studyWindow.off ? ` ${styles.themeBtnActive}` : ''}`}
                    aria-pressed={!settings.studyWindow.off}
                    onClick={() => save({ ...settings, studyWindow: { ...settings.studyWindow, off: false } })}
                  >On</button>
                  <button
                    className={`${styles.themeBtn}${settings.studyWindow.off ? ` ${styles.themeBtnActive}` : ''}`}
                    aria-pressed={!!settings.studyWindow.off}
                    onClick={() => save({ ...settings, studyWindow: { ...settings.studyWindow, off: true } })}
                  >Off</button>
                </div>
              </div>
              {!settings.studyWindow.off && <>
              <div className={styles.prefRow}>
                <label className={styles.prefLabel} htmlFor="study-window-start">Earliest start</label>
                <input
                  id="study-window-start"
                  type="time"
                  className={styles.timeInput}
                  value={hoursDraft.start ?? settings.studyWindow.start}
                  onChange={e => setHoursDraft(d => ({ ...d, start: e.target.value }))}
                  onBlur={() => commitHours('start')}
                  onKeyDown={e => { if (e.key === 'Enter') commitHours('start'); }}
                />
              </div>
              <div className={styles.prefRow}>
                <label className={styles.prefLabel} htmlFor="study-window-end">Latest end</label>
                <input
                  id="study-window-end"
                  type="time"
                  className={styles.timeInput}
                  value={hoursDraft.end ?? settings.studyWindow.end}
                  onChange={e => setHoursDraft(d => ({ ...d, end: e.target.value }))}
                  onBlur={() => commitHours('end')}
                  onKeyDown={e => { if (e.key === 'Enter') commitHours('end'); }}
                />
              </div>
              </>}
            </div>
            {!settings.studyWindow.off && (
              <div className={`${styles.prefRow} ${styles.looseRow}`}>
                <span className={styles.prefLabel} id="invade-personal">If the day runs long</span>
                <div className={styles.themeToggle} role="group" aria-labelledby="invade-personal">
                  <button
                    className={`${styles.themeBtn}${!settings.invadePersonalTime ? ` ${styles.themeBtnActive}` : ''}`}
                    aria-pressed={!settings.invadePersonalTime}
                    onClick={() => save({ ...settings, invadePersonalTime: false })}
                  >Stop at study hours</button>
                  <button
                    className={`${styles.themeBtn}${settings.invadePersonalTime ? ` ${styles.themeBtnActive}` : ''}`}
                    aria-pressed={!!settings.invadePersonalTime}
                    onClick={() => save({ ...settings, invadePersonalTime: true })}
                  >Use personal time</button>
                </div>
              </div>
            )}
            {!settings.studyWindow.off && (
              <p className={styles.subsectionHint}>
                {settings.invadePersonalTime
                  ? 'A missed study block can move into the evening, past your latest end.'
                  : 'A missed study block stays inside these hours. What does not fit waits in loose ends.'}
              </p>
            )}
            {settings.studyWindow.off ? null : settings.studyWindow.end === settings.studyWindow.start ? (
              <p role="alert" className={styles.subsectionHint}>Earliest start and latest end can’t be the same time.</p>
            ) : settings.studyWindow.end < settings.studyWindow.start && (
              <p className={styles.subsectionHint}>Runs past midnight: you study until {formatClock(settings.studyWindow.end)} the next morning.</p>
            )}
            {!settings.studyWindow.off && <>
              <h3 className={`${styles.subsectionTitle} ${styles.groupTitle}`}>Hours by day</h3>
              <p className={styles.subsectionHint}>Days you don't change use your study hours ({formatClock(settings.studyWindow.start)}–{formatClock(settings.studyWindow.end)}).</p>
              <div className={styles.prefGrid}>
                {[1, 2, 3, 4, 5, 6, 0].map(d => {
                  const w = sched.days?.[String(d)];
                  const name = new Date(2026, 10, 15 + d).toLocaleDateString(undefined, { weekday: 'long' });
                  const shown = w ?? settings.studyWindow;
                  return (
                    <div key={d} className={styles.prefRow}>
                      <label className={styles.prefLabel}>
                        <input type="checkbox" checked={!w?.off} onChange={e => setDay(d, e.target.checked ? (w && (w.start !== settings.studyWindow.start || w.end !== settings.studyWindow.end) ? { start: w.start, end: w.end } : undefined) : { start: shown.start, end: shown.end, off: true })} aria-label={`Study on ${name}`} /> {name}
                      </label>
                      {w?.off ? <span className={styles.subsectionHint}>No study</span> : <span className={styles.hoursPair} data-own={!!w || undefined}>
                        <input type="time" className={styles.timeInput} aria-label={`${name} start`} value={shown.start} onChange={e => e.target.value && setDay(d, { start: e.target.value, end: shown.end })} />
                        <span aria-hidden="true">–</span>
                        <input type="time" className={styles.timeInput} aria-label={`${name} end`} value={shown.end} onChange={e => e.target.value && setDay(d, { start: shown.start, end: e.target.value })} />
                        {w && <button type="button" className={styles.subBtn} onClick={() => setDay(d, undefined)}>Reset</button>}
                      </span>}
                    </div>
                  );
                })}
              </div>
            </>}
            <h3 className={`${styles.subsectionTitle} ${styles.groupTitle}`}>Placing your work</h3>
            <p className={styles.subsectionHint}>
              How early Soma schedules work that has a due date. It never moves calendar events, pinned blocks, or anything you've started.
            </p>
            <div className={styles.prefGrid}>
              {seg('Finish', 'sched-finish', sched.finishEarly, [[0, 'On the due day'], [1, '1 day early'], [2, '2 days early']], v => setSched({ finishEarly: v }))}
              {seg('Start working', 'sched-spread', sched.spread, [['even', 'A few days before'], ['early', 'As soon as there’s time'], ['late', 'As late as safe']], v => setSched({ spread: v }))}
              <div className={styles.prefRow}>
                <label className={styles.prefLabel} htmlFor="sched-max">Most study in a day</label>
                <select id="sched-max" className={styles.prefSelect} value={sched.maxPerDay} onChange={e => setSched({ maxPerDay: Number(e.target.value) })}>
                  {[0, 120, 180, 240, 300, 360, 480].map(m => <option key={m} value={m}>{m ? `${m / 60} hours` : 'No limit'}</option>)}
                </select>
              </div>
              {seg('Schedule imported assignments', 'sched-imported', sched.autoImported, [[true, 'On'], [false, 'Off']], v => setSched({ autoImported: v }))}
            </div>
            <p className={styles.subsectionHint}>
              {sched.spread === 'even' ? 'Work starts about two days per block before it’s due (2 to 14 days), so something due in three weeks doesn’t land on today. ' : sched.spread === 'early' ? 'Work starts on the first open time, however far off it’s due. ' : 'One sitting a day, ending on the finish day. '}{sched.autoImported ? 'Canvas and course-site work due in the next three weeks gets sittings without asking. Drag it down on Tasks if it matters less.' : 'Imported work waits on Tasks until you press Schedule.'}
            </p>
            <div className={styles.saveRow}>
              <button
                className={styles.saveBtn}
                disabled={supabaseSaving || (!settings.studyWindow.off && settings.studyWindow.end === settings.studyWindow.start)}
                onClick={() => void saveToSupabase('scheduling')}
              >
                {savedSection === 'scheduling' ? 'Saved ✓' : 'Save'}
              </button>
            </div>
            {hoursSync === 'pending' && <p className={styles.subsectionHint} role="status">Saved on this device. Soma will sync it to your account when it can reach it.</p>}
            {hoursSync === 'conflict' && (
              <div className={styles.subsectionHint} role="status">
                <p>Your study hours were changed on another device while this one had different changes. Soma is using the newer hours from your account.</p>
                <div className={styles.saveRow}>
                  <button className={styles.saveBtn} onClick={() => void chooseHours('account')}>Keep the account’s hours</button>
                  <button className={styles.saveBtn} onClick={() => void chooseHours('device')}>Use this device’s hours</button>
                </div>
              </div>
            )}
            {hoursPrompt && <HoursChangePrompt onDone={() => setHoursPrompt(false)} />}
          </section>
          );
        })()}

        {activeSection === 'integrations' && (
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>Integrations</h2>
            <div className={styles.integrationList}>

              <CanvasDeepSyncRow />

              <div className={`${styles.integrationRow} ${styles.gcalSection}`}>
                <div className={styles.gcalSectionHeader}>
                  <div className={styles.integrationInfo}>
                    <span className={styles.integrationLabel}>Google Calendar</span>
                    <span className={styles.integrationDescription}>
                      See your events alongside your schedule. Connect up to {gcalLimit} Google account{gcalLimit === 1 ? '' : 's'}
                      {!hasAIAccess(subscription.status) && ` (${GOOGLE_CALENDAR_LIMIT_PREMIUM} for premium)`}
                    </span>
                  </div>
                  <div className={styles.integrationActions}>
                    <button
                      className={styles.connectBtn}
                      onClick={() => void startConnectFlow()}
                      disabled={gcalAtLimit}
                      title={gcalAtLimit ? `You've reached your limit of ${gcalLimit} connected accounts` : undefined}
                    >+ Add Google account</button>
                  </div>
                </div>

                {gcalConnectMsg && <span className={styles.integrationHint}>{gcalConnectMsg}</span>}
                {gcalActionError && <span className={styles.integrationErrorText}>{gcalActionError}</span>}

                {gcalConnections.length > 0 && (
                  <span className={styles.integrationHint}>Tick the calendars Soma should show on your calendar and dashboard.</span>
                )}
                {gcalConnections.length > 0 && (
                  <div className={styles.gcalConnectionList}>
                    {gcalConnections.map(connection => (
                      <div key={connection.id} className={styles.gcalConnectionItem}>
                        <div className={styles.gcalConnectionHeader}>
                          <div className={styles.gcalConnectionToggle}>
                            {connection.googleEmail}
                            <span className={styles.gcalConnectionCount}>
                              {connection.selectedCalendars.length === 0
                                ? 'No calendars synced'
                                : `${connection.selectedCalendars.length} calendar${connection.selectedCalendars.length === 1 ? '' : 's'} synced`}
                            </span>
                          </div>
                          <button className={styles.disconnectBtn} onClick={() => void handleDisconnectGcal(connection)}>Disconnect</button>
                        </div>
                        <div className={styles.gcalCalendarPicker} role="group" aria-label={`Calendars to show from ${connection.googleEmail}`}>
                          {!availableCalendars[connection.id] ? (
                            <span className={styles.integrationHint}>Loading calendars…</span>
                          ) : (availableCalendars[connection.id] ?? []).length === 0 ? (
                            <span className={styles.integrationHint}>No calendars found on this account.</span>
                          ) : (
                            (availableCalendars[connection.id] ?? []).map(cal => {
                              const checked = connection.selectedCalendars.some(c => c.id === cal.id);
                              return (
                                <label key={cal.id} className={styles.gcalCalendarOption}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => void toggleCalendarSelected(connection, cal)}
                                  />
                                  {cal.backgroundColor && (
                                    <span className={styles.gcalCalendarDot} style={{ background: cal.backgroundColor }} />
                                  )}
                                  {cal.summary}{cal.primary ? ' (primary)' : ''}
                                </label>
                              );
                            })
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className={styles.integrationRow}>
                <div className={styles.integrationInfo}>
                  <span className={styles.integrationLabel}>Study material</span>
                  <span className={styles.integrationDescription}>
                    Syllabi, readings, and guides now live on the <a href="/documents">Documents</a> page, organized per subject.
                  </span>
                </div>
              </div>
            </div>
          </section>
        )}

        {activeSection === 'memory' && (
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>Memory</h2>
            <p className={styles.sectionDescription}>
              Soma keeps a short note of each conversation (what you discussed, decided and planned) and
              brings one back when you ask about the same thing later. It also remembers lasting things about
              you, like how you like to study. Everything is listed here, and you can edit or delete any of it.
            </p>

            {memoryError && <p className={styles.courseError} role="alert">{memoryError}</p>}

            {memory && (
              <>
                <div className={styles.prefRow}>
                  <label className={styles.prefLabel}>Remember things I tell Soma</label>
                  <div className={styles.themeToggle}>
                    <button
                      className={`${styles.themeBtn}${memory.enabled ? ` ${styles.themeBtnActive}` : ''}`}
                      aria-pressed={memory.enabled}
                      disabled={memoryBusy}
                      onClick={() => void memoryCall({ action: 'set_enabled', enabled: true })}
                    >On</button>
                    <button
                      className={`${styles.themeBtn}${!memory.enabled ? ` ${styles.themeBtnActive}` : ''}`}
                      aria-pressed={!memory.enabled}
                      disabled={memoryBusy}
                      onClick={() => void memoryCall({ action: 'set_enabled', enabled: false })}
                    >Off</button>
                  </div>
                </div>
                {!memory.enabled && (
                  <p className={styles.archivedEmpty}>Paused. Soma won't learn anything new or use what it has saved until you turn this back on.</p>
                )}

                <h3 className={styles.memoryHeading}>Conversations</h3>
                <div className={styles.courseList} aria-label="Conversation notes">
                  {(memory.notes ?? []).length === 0 ? (
                    <p className={styles.archivedEmpty}>No notes yet. After you plan something with Soma, a short note of it shows up here.</p>
                  ) : (memory.notes ?? []).map(n => editingNote?.id === n.id ? (
                    <div key={n.id} className={styles.noteRow}>
                      <input className={styles.noteTitleInput} aria-label="Note title" maxLength={80} value={editingNote.title} onChange={e => setEditingNote({ ...editingNote, title: e.target.value })} />
                      <textarea className={styles.noteTextInput} aria-label="Note" maxLength={1500} rows={4} value={editingNote.note} onChange={e => setEditingNote({ ...editingNote, note: e.target.value })} />
                      <div className={styles.courseActions}>
                        <button className={styles.restoreBtn} onClick={() => setEditingNote(null)}>Cancel</button>
                        <button className={styles.neutralBtn} disabled={memoryBusy || !editingNote.title.trim() || !editingNote.note.trim()} onClick={() => { const e = editingNote; setEditingNote(null); void memoryCall({ action: 'edit_note', id: e.id, title: e.title.trim(), note: e.note.trim() }); }}>Save</button>
                      </div>
                    </div>
                  ) : (
                    <div key={n.id} className={styles.noteRow}>
                      <div className={styles.noteHead}>
                        <span className={styles.courseName}>{n.title}</span>
                        <span className={styles.courseSource}>{new Date(n.updatedAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                      </div>
                      <p className={styles.noteText}>{n.note}</p>
                      <div className={styles.courseActions}>
                        <button className={styles.restoreBtn} disabled={memoryBusy} aria-label={`Edit note: ${n.title}`} onClick={() => setEditingNote({ id: n.id, title: n.title, note: n.note })}>Edit</button>
                        <button className={styles.deleteSubjectBtn} disabled={memoryBusy} aria-label={`Delete note: ${n.title}`} onClick={() => void memoryCall({ action: 'forget_note', id: n.id })}>Delete</button>
                      </div>
                    </div>
                  ))}
                </div>

                <h3 className={styles.memoryHeading}>About you</h3>
                <div className={styles.courseList} aria-label="Saved memories">
                  {memory.entries.length === 0 ? (
                    <p className={styles.archivedEmpty}>Nothing remembered yet. Mention your routines or preferences in a chat and they'll show up here.</p>
                  ) : memory.entries.map(entry => (
                    <div key={entry.key} className={styles.courseRow}>
                      <span className={styles.courseName}>{entry.content}</span>
                      <div className={styles.courseActions}>
                        <span className={styles.courseSource}>{entry.source === 'auto' ? 'Learned' : 'Saved by you'}</span>
                        <button
                          className={styles.deleteSubjectBtn}
                          disabled={memoryBusy}
                          aria-label={`Forget: ${entry.content}`}
                          onClick={() => void memoryCall({ action: 'forget', key: entry.key })}
                        >Forget</button>
                      </div>
                    </div>
                  ))}
                </div>

                {(memory.entries.length > 0 || (memory.notes ?? []).length > 0) && (
                  confirmClear ? (
                    <div className={styles.courseActions}>
                      <span className={styles.archivedEmpty}>Forget everything Soma has remembered, notes included?</span>
                      <button className={styles.deleteSubjectBtn} disabled={memoryBusy} onClick={() => { setConfirmClear(false); void memoryCall({ action: 'clear' }); }}>Forget all</button>
                      <button className={styles.restoreBtn} onClick={() => setConfirmClear(false)}>Cancel</button>
                    </div>
                  ) : (
                    <button className={styles.neutralBtn} onClick={() => setConfirmClear(true)}>Forget everything</button>
                  )
                )}
              </>
            )}
            {!memory && !memoryError && <p className={styles.archivedEmpty}>Loading…</p>}
          </section>
        )}

        {activeSection === 'courses' && (
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>Courses</h2>
            <p className={styles.sectionDescription}>
              Your courses and their colours. Archived courses are hidden from your plan, the AI,
              and Canvas, but your study history in Insights is preserved.
            </p>

            <div className={styles.courseList}>
              {activeSubjects.length === 0 ? (
                <p className={styles.archivedEmpty}>No courses yet. Add one below, or sync them from Canvas.</p>
              ) : activeSubjects.map(s => (
                <div key={s.id} className={`${styles.courseRow}${justImported === s.id ? ` ${styles.courseRowFlash}` : ''}`}>
                  <button
                    className={styles.courseDot}
                    style={{ background: s.color }}
                    aria-label={`Change colour for ${s.name}`}
                    onClick={() => setPaletteId(paletteId === s.id ? null : s.id)}
                  />
                  {renamingId === s.id ? (
                    <input
                      className={styles.courseNameInput}
                      autoFocus
                      value={renameDraft}
                      aria-label={`Course name for ${s.name}`}
                      onChange={e => setRenameDraft(e.target.value)}
                      onBlur={() => saveRename(s.id)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') saveRename(s.id);
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                    />
                  ) : (
                    <span className={styles.courseName}>
                      {s.name}
                      {deadlineCounts[s.id] ? <span className={styles.courseDeadlines}> · {deadlineCounts[s.id]} upcoming {deadlineCounts[s.id] === 1 ? 'deadline' : 'deadlines'}</span> : null}
                    </span>
                  )}
                  <div className={styles.courseActions}>
                    {s.source === 'canvas' && <span className={styles.courseSource}>Canvas</span>}
                    <button
                      className={styles.restoreBtn}
                      onClick={() => { setRenamingId(s.id); setRenameDraft(s.name); }}
                    >Rename</button>
                    <button
                      className={styles.deleteSubjectBtn}
                      onClick={() => archiveSubject(s.id)}
                    >Archive</button>
                  </div>
                  {paletteId === s.id && (
                    <div className={styles.coursePalette} role="group" aria-label={`Colours for ${s.name}`}>
                      {SUBJECT_COLORS.map(c => (
                        <button
                          key={c}
                          className={`${styles.colorSwatch}${s.color === c ? ` ${styles.colorSwatchSelected}` : ''}`}
                          style={{ background: c }}
                          aria-label={`Colour ${c}`}
                          aria-pressed={s.color === c}
                          onClick={() => recolorSubject(s.id, c)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {addingCourse ? (
              <div className={styles.addCourseForm}>
                <input
                  className={styles.courseNameInput}
                  autoFocus
                  placeholder="Course name"
                  aria-label="New course name"
                  value={newCourseName}
                  onChange={e => { setNewCourseName(e.target.value); setCourseError(''); }}
                  onKeyDown={e => { if (e.key === 'Enter') addCourse(); if (e.key === 'Escape') setAddingCourse(false); }}
                />
                <div className={styles.coursePalette} role="group" aria-label="New course colour">
                  {SUBJECT_COLORS.map(c => (
                    <button
                      key={c}
                      className={`${styles.colorSwatch}${newCourseColor === c ? ` ${styles.colorSwatchSelected}` : ''}`}
                      style={{ background: c }}
                      aria-label={`Colour ${c}`}
                      aria-pressed={newCourseColor === c}
                      onClick={() => setNewCourseColor(c)}
                    />
                  ))}
                </div>
                <div className={styles.courseActions}>
                  <button className={styles.restoreBtn} disabled={!newCourseName.trim()} onClick={addCourse}>Add</button>
                  <button className={styles.deleteSubjectBtn} onClick={() => { setAddingCourse(false); setCourseError(''); }}>Cancel</button>
                </div>
                {courseError && <p className={styles.courseError} role="alert">{courseError}</p>}
              </div>
            ) : (
              <button
                className={styles.neutralBtn}
                onClick={() => { setAddingCourse(true); setNewCourseColor(nextUnusedColor(subjects)); }}
              >+ Add a course</button>
            )}

            <CourseSiteImport
              onImported={id => { setJustImported(id); window.setTimeout(() => setJustImported(v => (v === id ? null : v)), 2600); }}
              courses={activeSubjects}
              createCourse={name => {
                const current = storage.getSubjects();
                const existing = current.find(s => !s.archived && s.name.toLowerCase() === name.toLowerCase());
                if (existing) return existing;
                const subject: Subject = { id: crypto.randomUUID(), name, color: nextUnusedColor(current), totalTimeToday: 0, archived: false, source: 'manual' };
                commitSubjects([...current, subject]);
                return subject;
              }}
            />

            <div className={styles.endOfSemester}>
              <h3 className={styles.archivedTitle}>End of semester</h3>
              {archiveDone ? (
                <p className={styles.archivedEmpty}>
                  Courses archived. You can restore them below.
                </p>
              ) : (
                <>
                  <p className={styles.archivedEmpty}>
                    Archive every Canvas course at once when the term ends.
                  </p>
                  <button
                    className={styles.neutralBtn}
                    onClick={() => setShowSemesterModal(true)}
                  >
                    Archive current courses
                  </button>
                </>
              )}
            </div>

            <div className={styles.archivedSection}>
              <h3 className={styles.archivedTitle}>Archived Courses</h3>
              {archivedSubjects.length === 0 ? (
                <p className={styles.archivedEmpty}>No archived courses yet.</p>
              ) : (
                <div className={styles.archivedList}>
                  {archivedSubjects.map(s => (
                    <div key={s.id} className={styles.archivedRow}>
                      <span className={styles.archivedDot} style={{ background: s.color }} />
                      <span className={styles.archivedName}>{s.name}</span>
                      <div className={styles.archivedActions}>
                        <button className={styles.restoreBtn} onClick={() => restoreSubject(s.id)}>Restore</button>
                        <button className={styles.deleteSubjectBtn} onClick={() => deleteArchivedSubject(s.id)}>Delete</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {activeSection === 'legal' && (
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}>Legal</h2>
            <ul className={styles.legalList}>
              {LEGAL_LINKS.map(([to, name, desc]) => (
                <li key={to}>
                  <Link to={to} className={styles.legalLink}>
                    <span className={styles.legalName}>{name}</span>
                    <span className={styles.legalDesc}>{desc}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className={styles.legalNotice}>
              © 2026 Soma. Not affiliated with Canvas, Instructure, Google, or any school.
            </p>
          </section>
        )}

      </div>
    </div>
    </div>

    {showSemesterModal && (
      <SemesterEndModal
        onConfirm={archiveCanvasCourses}
        onDismiss={() => setShowSemesterModal(false)}
      />
    )}

</>
  );
}
