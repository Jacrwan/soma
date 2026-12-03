import { examBlockLabel } from '../../lib/legacyExamBlocks';
import { useState, type CSSProperties, type DragEvent } from 'react';
import { CalendarPlus, Check, ChevronRight, Flag, Play, Plus } from 'lucide-react';
import { clockLabel } from './progress';
import { formatClock, formatClockRange, type TimeFormat } from '../../lib/timeFormat';
import type { PlanBlock } from './PlanEditor';
import styles from './DashboardV2.module.css';

/**
 * The dashboard's smaller widgets (WidgetGrid.tsx): Up next, Due soon, Last 7
 * days and Next 7 days. Each only shows what the dashboard already has;
 * none of them reads or saves anything itself.
 */

/** `task`: a course-site task Soma is scheduling (id is its todo id), not a Canvas assignment. */
export type DueItem = { id: number | string; day: number; subject: string; color: string; title: string; dueAt: string; task?: boolean };

const minutesOf = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const span = (time: string): [number, number] | null => {
  const [a, b] = time.split('–');
  if (!a || !b) return null;
  const start = minutesOf(a); let end = minutesOf(b);
  if (end <= start) end += 24 * 60;
  return [start, end];
};
const hm = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m} min`;
const dateAt = (origin: Date, day: number) => { const d = new Date(origin); d.setDate(d.getDate() + day); return d; };

/** The block on now, else the next one today. Focus is offered on study blocks. */
export function UpNext({ blocks, now, timeFormat, canFocus, onFocus }: {
  blocks: PlanBlock[]; now: Date; timeFormat: TimeFormat; canFocus: boolean; onFocus: (id: string | number) => void;
}) {
  const at = now.getHours() * 60 + now.getMinutes();
  const today = blocks
    .filter(b => b.day === 0 && b.time && b.state !== 'Completed' && b.state !== 'Proposal')
    .map(b => ({ b, s: span(b.time) }))
    .filter((x): x is { b: PlanBlock; s: [number, number] } => !!x.s && x.s[1] > at)
    .sort((x, y) => x.s[0] - y.s[0]);
  const next = today[0];
  const later = today.slice(1, 3);
  const away = next ? next.s[0] - at : 0;
  return (
    <section className={styles.widgetCard} aria-labelledby="w-next">
      <div className={styles.sectionHeading}><h2 id="w-next">Up next</h2>{next && <span>{away <= 0 ? `Until ${formatClock(clockLabel(next.s[1] % 1440), timeFormat)}` : away < 60 ? `In ${away} min` : `In ${hm(away)}`}</span>}</div>
      {!next ? <p className={styles.description}>Nothing else planned today.</p> : <>
        <div className={`${styles.nextBlock} ${styles[next.b.color] ?? ''}`}>
          <i aria-hidden="true"/>
          <div><strong>{next.b.step ?? examBlockLabel(next.b)}</strong><small>{formatClockRange(next.b.time, timeFormat)}</small></div>
          {!next.b.external && canFocus && <button type="button" className={styles.nextGo} aria-label={`Start focus: ${next.b.title}`} onClick={() => onFocus(next.b.id)}><Play size={13}/> Focus</button>}
        </div>
        {later.length > 0 && <ul className={styles.widgetList}>{later.map(({ b }) => <li key={b.id}><span>{formatClock(b.time.split('–')[0], timeFormat)}</span><em>{b.step ?? examBlockLabel(b)}</em></li>)}</ul>}
      </>}
    </section>
  );
}

/** Canvas work due in the days on screen, soonest first. */
export function DueSoon({ items, origin, timeFormat, onPlan }: {
  items: DueItem[]; origin: Date; timeFormat: TimeFormat; onPlan?: (item: DueItem) => void;
}) {
  const soon = items.filter(x => x.day >= 0).sort((a, b) => a.dueAt.localeCompare(b.dueAt)).slice(0, 8);
  const when = (x: DueItem) => {
    const d = new Date(x.dueAt);
    const clock = formatClock(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, timeFormat);
    return x.day === 0 ? `Today, ${clock}` : x.day === 1 ? `Tomorrow, ${clock}` : `${dateAt(origin, x.day).toLocaleDateString(undefined, { weekday: 'short' })}, ${clock}`;
  };
  return (
    <section className={styles.widgetCard} aria-labelledby="w-due">
      <div className={styles.sectionHeading}><h2 id="w-due">Due soon</h2>{soon.length > 0 && <span>{soon.length}</span>}</div>
      {!soon.length ? <p className={styles.description}>Nothing due in these days.</p> : <ul className={styles.dueList}>
        {soon.map(x => <li key={x.id} className={styles[x.color as PlanBlock['color']] ?? ''}>
          <span><strong>{x.title}</strong><small>{when(x)} · {x.subject}</small></span>
          {onPlan && !x.task && <button type="button" aria-label={`Plan it: ${x.title}`} title="Plan it" onClick={() => onPlan(x)}><CalendarPlus size={15}/></button>}
        </li>)}
      </ul>}
    </section>
  );
}

/** Focus minutes for the last seven days, today last. */
export function StudyWeek({ days, origin }: { days: number[]; origin: Date }) {
  const minutes = days.map(s => Math.round(s / 60));
  const most = Math.max(60, ...minutes);
  const total = minutes.reduce((n, m) => n + m, 0);
  return (
    <section className={styles.widgetCard} aria-labelledby="w-stats">
      <div className={styles.sectionHeading}><h2 id="w-stats">Last 7 days</h2><span>{hm(total)}</span></div>
      <div className={styles.studyBars} role="img" aria-label={`Focus time, last seven days: ${minutes.map((m, i) => `${dateAt(origin, i - 6).toLocaleDateString(undefined, { weekday: 'short' })} ${hm(m)}`).join(', ')}.`}>
        {minutes.map((m, i) => <div key={i} className={i === 6 ? styles.studyToday : undefined} title={`${dateAt(origin, i - 6).toLocaleDateString(undefined, { weekday: 'long' })}: ${hm(m)}`}>
          <em>{m >= 60 ? `${Math.round(m / 6) / 10}h` : m ? `${m}m` : ''}</em>
          <b><span style={{ height: `${Math.round((m / most) * 100)}%` } as CSSProperties}/></b>
          <small>{i === 6 ? 'Today' : dateAt(origin, i - 6).toLocaleDateString(undefined, { weekday: 'short' })}</small>
        </div>)}
      </div>
    </section>
  );
}

/** What's carried is the block itself, a little tilted, as if picked up. */
function tilted(e: DragEvent<HTMLElement>) {
  const el = e.currentTarget, r = el.getBoundingClientRect(), pad = 24;
  if (!e.dataTransfer.setDragImage) return;
  const box = document.createElement('div'), copy = el.cloneNode(true) as HTMLElement;
  box.style.cssText = `position:fixed;left:-2000px;top:0;padding:${pad}px;width:${r.width + pad * 2}px;box-sizing:border-box;pointer-events:none`;
  Object.assign(copy.style, { width: `${r.width}px`, transform: 'rotate(-2deg)', boxShadow: '0 14px 30px oklch(20% .02 265 / .22)', opacity: '1' });
  // Inside the page's styles, out of sight, until the browser has drawn it.
  box.append(copy); el.closest('main')?.append(box);
  e.dataTransfer.setDragImage(box, e.clientX - r.left + pad, e.clientY - r.top + pad);
  window.setTimeout(() => box.remove(), 0);
}

/**
 * The seven days on screen, side by side: each day's planned work in order,
 * its classes and events quieter between, and what's due that day on top.
 * Nothing is drawn to the hour, so a short block is as readable as a long one.
 * A day's name opens it in Today's plan; a block opens its panel; a study
 * block can be dragged to another day, at the same time (its panel's date
 * does the same from the keyboard); + adds one. Narrow, the days are a list.
 */
export function WeekGlance({ blocks, due, origin, rangeStart, day, now, timeFormat, onPick, onOpen, onAdd, onMove, canOpen }: {
  blocks: PlanBlock[]; due: DueItem[]; origin: Date; rangeStart: number; day: number; now: Date; timeFormat: TimeFormat;
  onPick: (day: number) => void; onOpen?: (b: PlanBlock) => void; onAdd?: (day: number) => void; onMove?: (b: PlanBlock, day: number) => void; canOpen?: (b: PlanBlock) => boolean;
}) {
  const [drag, setDrag] = useState<{ id: PlanBlock['id']; over: number | null } | null>(null);
  const [past, setPast] = useState(false);
  // A phone shows today and tomorrow; the rest open when pressed.
  const [opened, setOpened] = useState<Set<number>>(() => new Set([rangeStart, rangeStart + 1]));
  const days = Array.from({ length: 7 }, (_, k) => rangeStart + k);
  const shown = blocks.filter(b => days.includes(b.day) && b.changeKind !== 'remove');
  const nowAt = now.getHours() * 60 + now.getMinutes();
  const hhmm = (iso: string) => { const d = new Date(iso); return formatClock(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, timeFormat); };
  const startOf = (b: PlanBlock) => b.time ? span(b.time)?.[0] ?? 0 : 1e6;   // no time: last
  return (
    <section className={`${styles.widgetCard} ${styles.weekBoard}`} aria-labelledby="w-week">
      <div className={styles.sectionHeading}><h2 id="w-week">{rangeStart === 0 ? 'Next 7 days' : 'Week'}</h2><a href="/calendar">Open calendar</a></div>
      <div className={styles.weekDays}>
        {days.map(i => {
          const d = dateAt(origin, i);
          const items = shown.filter(b => b.day === i).sort((a, b) => startOf(a) - startOf(b));
          const study = items.filter(b => !b.external && b.state !== 'Proposal');
          // Today, what is done or over is folded, and no longer counts as ahead.
          const isOver = (b: PlanBlock) => i === 0 && b.state !== 'Proposal' && (b.time ? (span(b.time)?.[1] ?? 1e6) <= nowAt : b.state === 'Completed');
          const earlier = items.filter(isOver), rest = items.filter(b => !isOver(b));
          const did = earlier.filter(b => !b.external && b.state === 'Completed').length, missed = earlier.filter(b => !b.external).length - did;
          const left = study.filter(b => b.state !== 'Completed' && !isOver(b)).reduce((n, b) => n + b.minutes, 0);
          const dueHere = due.filter(x => x.day === i).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
          const name = d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
          const dropping = drag && drag.over === i && shown.find(b => b.id === drag.id)?.day !== i;
          return <div key={i} className={styles.weekDay} data-today={i === 0 || undefined} data-picked={day === i || undefined} data-drop={dropping || undefined} data-open={opened.has(i) || undefined}
            onDragOver={e => { if (!drag || i < 0) return; e.preventDefault(); if (drag.over !== i) setDrag({ ...drag, over: i }); }}
            onDrop={e => { e.preventDefault(); const b = shown.find(x => x.id === drag?.id); setDrag(null); if (b && b.day !== i) onMove?.(b, i); }}>
            <div className={styles.weekHead}>
              <button type="button" className={styles.weekName} aria-pressed={day === i} onClick={() => { if (window.matchMedia('(max-width:600px)').matches) setOpened(o => { const n = new Set(o); if (!n.delete(i)) n.add(i); return n; }); onPick(i); }}
                aria-label={`${name}: ${items.length} ${items.length === 1 ? 'block' : 'blocks'}${dueHere.length ? `, ${dueHere.length} due` : ''}`}>
                <span>{i === 0 ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' })}</span><strong>{d.getDate()}</strong>
                <small>{left ? hm(left) : study.length ? 'Done' : ''}</small>
              </button>
              {onAdd && i >= 0 && <button type="button" className={styles.weekAdd} aria-label={`Add a block on ${name}`} title="Add a block" onClick={() => onAdd(i)}><Plus size={14}/></button>}
            </div>
            <ul>
              {dueHere.map(x => <li key={`due-${x.id}`} data-soon={i <= 0 || undefined} className={`${styles.weekDue} ${styles[x.color as PlanBlock['color']] ?? ''}`}><Flag size={12} aria-hidden="true"/><span><b>{x.title}</b><small>Due {hhmm(x.dueAt)}</small></span></li>)}
              {earlier.length > 0 && <li><button type="button" className={styles.weekEarlier} aria-expanded={past} onClick={() => setPast(v => !v)}><ChevronRight size={13} aria-hidden="true"/>Earlier{did || missed ? `: ${[did && `${did} done`, missed && `${missed} incomplete`].filter(Boolean).join(', ')}` : ''}</button></li>}
              {(past ? items : rest).map(b => {
                const label = b.step ?? examBlockLabel(b), done = b.state === 'Completed', over = isOver(b);
                const when = b.time ? formatClockRange(b.time, timeFormat) : 'Any time';
                if (b.external) return <li key={b.id} className={styles.weekEvent} data-over={over || undefined} title={`${label}, ${when}`}><time>{b.time ? formatClock(b.time.split('–')[0], timeFormat) : ''}</time><span>{label.split(' · ')[0]}</span></li>;
                const inside = <><b>{done && <Check size={12} aria-label="Completed"/>}{label}</b><small>{b.time ? formatClock(b.time.split('–')[0], timeFormat) : 'Any time'}{over && !done ? ' · Not done' : b.minutes ? ` · ${hm(b.minutes)}` : ''}</small></>;
                const cls = `${styles.weekStudy} ${styles[b.color] ?? ''}`;
                const can = !!onOpen && (canOpen?.(b) ?? true);
                return <li key={b.id}>{can
                  ? <button type="button" className={cls} data-done={done || undefined} data-dragging={drag?.id === b.id || undefined} draggable={!!onMove && !done} data-over={over || undefined} aria-label={`Edit: ${label}, ${when}`} title={onMove && !done ? `${label}, ${when}. Drag to another day.` : `${label}, ${when}`}
                      onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(b.id)); tilted(e); setDrag({ id: b.id, over: null }); }} onDragEnd={() => setDrag(null)}
                      onClick={() => onOpen!(b)}>{inside}</button>
                  : <div className={cls} data-done={done || undefined} data-proposal={b.state === 'Proposal' || undefined}>{inside}</div>}</li>;
              })}
              {!items.length && !dueHere.length && <li className={styles.weekNone}>Nothing planned</li>}
            </ul>
          </div>;
        })}
      </div>
    </section>
  );
}
