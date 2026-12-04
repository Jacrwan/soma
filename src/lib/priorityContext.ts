import { storage } from './storage';
import { buildGrades } from './grades';
import { autoLead, type AutoPriority } from './priority';
import { dueMoment } from './taskScheduler';
import { deadlineOf } from './taskDetails';
import type { CanvasAssignment, Todo, TodoSession } from '../types';

/** What Soma knows that moves a task's automatic priority (priority.ts): from Canvas, the grade books and the plan. */
type History = { date: string; task_text: string; subject_id: string; duration_seconds: number };

/** About how much of the grade one assignment is: its group's weight, split by points over the group. */
function shareOf(a: CanvasAssignment, all: CanvasAssignment[]): number | undefined {
  if (!a.groupWeight || !a.pointsPossible) return undefined;
  const total = all.filter(x => x.courseId === a.courseId && x.groupName === a.groupName).reduce((n, x) => n + (x.pointsPossible ?? 0), 0);
  return total ? a.groupWeight * a.pointsPossible / total : undefined;
}
function gradesBySubject(): Map<string, number> {
  const out = new Map<string, number>();
  try {
    for (const c of buildGrades()) {
      const percent = c.weighted?.percent ?? c.percent ?? c.points?.percent;
      if (c.subjectId && !c.archived && percent != null) out.set(c.subjectId, percent);
    }
  } catch { /* no grades: nothing changes */ }
  return out;
}
const daysLeft = (due: string | undefined, now: Date) => due ? (dueMoment(due).getTime() - now.getTime()) / 86_400_000 : undefined;

/** Each open task with what moves its priority. */
export function withAuto(todos: Todo[], sessions: TodoSession[], history: History[], now = new Date()): Todo[] {
  const assignments = storage.getCachedAssignments(), byId = new Map(assignments.map(a => [a.id, a])), grades = gradesBySubject();
  const logged = (t: Todo, date: string) => history.filter(h => h.date === date && h.task_text === t.text && (!t.subjectId || h.subject_id === t.subjectId)).reduce((n, h) => n + Math.max(0, h.duration_seconds || 0), 0);
  return todos.map(t => {
    if (t.status === 'done') return t;
    const a = t.assignmentId !== undefined ? byId.get(t.assignmentId) : undefined;
    const missed = sessions.some(s => s.todoId === t.id && !s.doneAt && s.endTime && +new Date(s.endTime) < +now && +now - +new Date(s.endTime) < 7 * 86_400_000 && logged(t, s.date) < 300);
    return { ...t, auto: autoLead({ share: a && shareOf(a, assignments), grade: t.subjectId ? grades.get(t.subjectId) : undefined, minutes: t.estimatedMinutes, daysLeft: daysLeft(deadlineOf(t) ?? undefined, now), missed }) };
  });
}
/** The same for Canvas work with no task yet. */
export function autoOfAssignment(id: number | string, subjectId?: string, now = new Date()): AutoPriority | undefined {
  const all = storage.getCachedAssignments(), a = all.find(x => x.id === id);
  return a && autoLead({ share: shareOf(a, all), grade: subjectId ? gradesBySubject().get(subjectId) : undefined, daysLeft: daysLeft(a.dueAt, now) });
}
