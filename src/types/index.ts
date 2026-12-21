import type { PlanBlock } from '../components/DashboardV2/PlanEditor';
export type SubjectColor =
  | '#ef5350' | '#42a5f5' | '#66bb6a' | '#ab47bc'
  | '#ffa726' | '#26c6da' | '#ec407a' | '#8d6e63';

export interface Subject {
  id: string;
  name: string;
  color: SubjectColor;
  totalTimeToday: number; // seconds
  archived?: boolean;
  order?: number;
  source?: 'manual' | 'canvas';
  canvasCourseId?: number;
}

export type DocumentType = 'syllabus' | 'reading' | 'guide' | 'notes' | 'assignment' | 'slides' | 'other';

export type ExtractionStatus = 'pending' | 'processing' | 'done' | 'failed' | 'unsupported';

export interface SomaDocument {
  id: string;
  subjectId: string | null;
  fileName: string;
  storagePath: string;
  fileType: string;
  sizeBytes: number;
  docType: DocumentType;
  createdAt: string;
  extractionStatus: ExtractionStatus;
  extractedText: string | null;
}

export interface TimeBlock {
  id: string;
  subjectId: string;
  task: string;
  startTime: string;   // ISO
  endTime: string;     // ISO
  source: 'manual' | 'ai' | 'canvas';
  timerSessionId?: string;
}

export interface TimerSession {
  id: string;
  subjectId: string;
  task: string;
  startTime: string;
  endTime: string;
  durationSeconds: number;
  linkedBlockId?: string;
  pauseDurationSeconds?: number;
  /** When the timer was paused, as [from, to] seconds after startTime. The
   *  calendar draws these faint: inside the session, but not counted. */
  pauses?: [number, number][];
  /** The Soma task it was for, when the timer knew it (else matched on save by subject + title). */
  todoId?: string;
}

export interface TodoSession {
  id: string;
  todoId: string;
  date: string;         // YYYY-MM-DD
  startTime?: string;   // ISO timestamptz
  endTime?: string;     // ISO timestamptz
  todoText?: string;    // joined from todos.text
  subjectId?: string;   // joined from todos.subject_id
  /** One sitting of a scheduled task checked off (task_scheduler_migration.sql). */
  doneAt?: string;
  /** Placed or pinned by the student: the scheduler never moves it. */
  pinned?: boolean;
  /** The task step this sitting is for (task_details_migration.sql). */
  stepId?: string;
}

export interface CanvasAssignment {
  id: number;
  name: string;
  courseId: number;
  courseName: string;
  dueAt: string;
  htmlUrl: string;
  status: 'not_started' | 'in_progress' | 'done';
  description?: string;
  submittedAt?: string | null;
  score?: number | null;
  pointsPossible?: number | null;
  /** From deep sync (src/lib/canvasDeepSync.ts); the calendar feed has none of these. */
  /** The Canvas site it's from (Stage 4E H2): ids repeat across sites. */
  host?: string;
  groupName?: string;
  /** Percent of the course grade this assignment's group is worth, when the course weights groups. */
  groupWeight?: number;
  missing?: boolean;
  late?: boolean;
  deepSynced?: boolean;
  /** Handed in on Gradescope or WebAssign rather than Canvas. */
  platform?: 'gradescope' | 'webassign';
  /** How far along it is, where the platform says ("12 of 23 parts answered"). */
  progress?: string;
  /** The last moment Gradescope still takes it, when it allows late work. */
  lateDueAt?: string;
}

export interface CanvasCourse {
  id: number;
  name: string;
  courseCode: string;
}

export interface CanvasAnnouncement {
  id: number;
  title: string;
  message: string;
  postedAt: string;
  htmlUrl: string;
  courseId: number;
}

export interface CanvasModule {
  id: number;
  name: string;
  position: number;
  courseId: number;
}

export interface CanvasGrade {
  courseId: number;
  courseName: string;
  courseCode: string;
  currentScore: number | null;
  currentGrade: string | null;
  finalScore: number | null;
  finalGrade: string | null;
}

/**
 * What a task is, as the course-site import classifies it. Only some of these
 * are work that gets handed in; the rest are how you prepare for it.
 */
export type TodoKind =
  | 'homework' | 'lab' | 'project' | 'exam' | 'quiz'
  | 'reading' | 'discussion' | 'other';

export const TODO_KINDS: TodoKind[] =
  ['homework', 'lab', 'project', 'exam', 'quiz', 'reading', 'discussion', 'other'];

/** The kinds that have to be submitted, and so belong on Deadlines. */
export const SUBMITTABLE_KINDS: TodoKind[] = ['homework', 'lab', 'project', 'exam', 'quiz'];

export const isSubmittable = (kind?: TodoKind | null): boolean =>
  !!kind && (SUBMITTABLE_KINDS as string[]).includes(kind);

/** Anything the import did not classify, or that was written by hand. */
export const asTodoKind = (value: unknown): TodoKind | undefined =>
  typeof value === 'string' && (TODO_KINDS as string[]).includes(value) ? value as TodoKind : undefined;

export interface Todo {
  id: string;
  text: string;
  status: 'nothing' | 'in_progress' | 'done';
  subjectId?: string;
  dueDate?: string;
  /** Unset for tasks written by hand, and for rows older than the column. */
  kind?: TodoKind;
  /** The kind the student picked (Task details), when the name doesn't say. Not `kind`, which imports default to homework. */
  chosenKind?: string | null;
  assignmentId?: number;
  date: string; // YYYY-MM-DD
  estimatedMinutes?: number;
  notes?: string;
  order?: number;
  /** Place in the priority list, lower first; unset = Soma's guess (lib/taskScheduler.ts). */
  rank?: number | null;
  /** What the student set; unset or null = automatic. */
  priority?: 'high' | 'medium' | 'low' | null;
  /** What moves its automatic priority (lib/priorityContext.ts). Worked out on reading, never saved. */
  auto?: { lead: number; why: string[] };
  /** true: Soma schedules its sittings; false: turned off; unset: the default for its kind. */
  autoSchedule?: boolean;
  /** Task details (lib/taskDetails.ts). null clears one when saving. */
  myDue?: string | null;
  workFrom?: string | null;
  workUntil?: string | null;
  sittingCount?: number | null;
  steps?: import('../lib/taskDetails').TaskStep[] | null;
  /** Canvas site of assignmentId ("school.instructure.com"): ids repeat across sites. */
  canvasHost?: string;
  canvasCourseId?: number;
  /** The estimate first made for it, kept apart from estimatedMinutes (lib/estimationRecords.ts). Read-only here. */
  originalEstimate?: import('../lib/estimationRecords').OriginalEstimate;
  /** What the student said is left (Stage 4C, remaining_effort_migration.sql). Read-only here: storage.setRemaining writes it. */
  remaining?: { minutes: number; basis: number; at: string };
  /** The "how much is left" question the student answered Later to (a revision key). */
  remainingDeferred?: string;
  /**
   * Stage 4E D4: deleted by the student while linked to a Canvas assignment.
   * The row stays (a tombstone) so adoption and sync never recreate it; it is
   * not completion. storage.getTodos() leaves these out.
   */
  dismissedAt?: string;
}

export interface GoogleCalendarEvent {
  id: string;
  summary?: string;
  htmlLink?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  // Which connected account + calendar this came from — populated by the
  // multi-calendar aggregator so events from different calendars can be
  // told apart in the UI. Absent for events from the legacy single-token path.
  source?: {
    connectionId: string;
    googleEmail: string;
    calendarId: string;
    calendarSummary: string;
    color?: string;
  };
}

export interface GoogleCalendarInfo {
  id: string;
  summary: string;
  backgroundColor?: string;
  primary?: boolean;
}

export interface GoogleCalendarConnection {
  id: string;
  googleEmail: string;
  selectedCalendars: GoogleCalendarInfo[];
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** What the model actually returned (its JSON answer), sent back as history
   *  so it sees its own earlier proposals; `content` is what the student sees. */
  modelContent?: string;
  /** Soma's proposals from this reply, as they were made. */
  proposals?: PlanBlock[];
  /** Emails and calendar events Soma got ready for the student to send or add themselves. */
  actions?: import('../lib/agentActions').AgentAction[];
  /** What the student did with each proposal, by id. */
  proposalStatus?: Record<string, 'accepted' | 'dismissed'>;
  /** When it was sent (ISO), so a chat picked up the next day reads in time. */
  at?: string;
}

export interface ChatSession {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  messages: ChatMessage[];
  createdAt: string; // ISO
  subjectKey?: string; // 'general' | 'subject_<id>' — undefined treated as 'general'
}
