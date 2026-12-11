import { useEffect, useState } from 'react';
import { applyRecommendation, cachedForecast, FORECAST_CHANGED, loadForecast } from '../../lib/forecastData';
import { summaryDuration, summaryRange } from '../../lib/estimator';
import type { ForecastRecommendation, RiskLevel, TaskForecast, WorkloadForecast as Forecast } from '../../lib/forecast';
import styles from './WorkloadForecast.module.css';

/**
 * This week's workload (src/lib/forecast.ts). Presentation only: every
 * number, risk and suggestion comes from the shared forecast, so the
 * dashboard widget, Insights and the Canvas card always agree. Viewing
 * writes nothing; a suggested change is written only when the student
 * presses Apply, after the plan is checked again (forecastData.ts).
 */

export const hm = (min: number) => {
  const m = Math.max(0, Math.round(min)), h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`;
};
const range = (lo: number, hi: number) => (Math.round(lo) === Math.round(hi) ? hm(lo) : `${hm(lo)}–${hm(hi)}`);
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' });
const dateLabel = (ymd: string) => dayFmt.format(new Date(`${ymd}T12:00:00Z`));
const timeFmt = (iso: string, tz: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(iso));
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const clock = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${ap}`; };

export const STATUS_TEXT: Record<Forecast['status'], string> = {
  'empty': 'Nothing due this week.',
  'on-track': 'Fits in your study time.',
  'deadline-risk': 'Some work may not fit before it’s due.',
  'over-capacity': 'More work than open study time.',
  'incomplete': 'Based on partial information.',
};
export const LEVEL_TEXT: Record<RiskLevel, string> = {
  'fits': 'Fits',
  'fits-if-quicker': 'Fits only if it goes quicker',
  'at-risk': 'Can’t fit, even if quick',
  'overdue': 'Overdue',
  'needs-review': 'Check its length',
  'self-planned': 'You plan this one',
  'not-planned': 'Not on Soma’s plan',
  'unknown': 'Unknown: calendar unread',
};

export function recommendationText(r: ForecastRecommendation, tz: string): string {
  const task = r.taskTitle ?? 'this task';
  switch (r.kind) {
    case 'start-today': return r.slot ? `Start “${task}” today, ${timeFmt(r.slot.start, tz)}–${timeFmt(r.slot.end, tz)}` : `Start “${task}” today`;
    case 'split': return `Let Soma choose how many sittings “${task}” gets`;
    case 'start-earlier': return `Let “${task}” start before its set start day`;
    case 'more-hours': return r.weekday !== undefined && r.hours ? `Study ${WEEKDAYS[r.weekday]}s ${clock(r.hours.start)}–${clock(r.hours.end)}${r.previousHours ? ` (now ${clock(r.previousHours.start)}–${clock(r.previousHours.end)})` : ''}` : 'Add an hour of study time';
  }
}

export function dataNotes(f: Forecast): string[] {
  const d = f.dataStatus, out: string[] = [];
  if (d.canvas.state === 'partial') out.push('Some Canvas courses couldn’t be fully read.');
  if (d.canvas.state === 'stale') out.push('Canvas hasn’t synced in a while; open Canvas to refresh.');
  if (d.calendar === 'failed') out.push('Your calendar couldn’t be read, so open time may be less than shown.');
  if (d.calendar === 'stale') out.push('Your calendar couldn’t be read just now; its last read is used.');
  if (d.calendar === 'none') out.push('No calendar connected: events outside Soma aren’t included.');
  if (d.availabilitySource === 'device') out.push('Using this device’s study hours; your account couldn’t be reached.');
  if (d.availability === 'assumed') out.push('Study hours aren’t set; Soma’s default hours are assumed.');
  if (d.tasks === 'partial' || d.history === 'partial') out.push('Not every task or past session could be read.');
  if (d.undated.count) out.push(`${d.undated.count} task${d.undated.count === 1 ? ' has' : 's have'} no due date (${range(d.undated.lowerMinutes, d.undated.upperMinutes)}), not counted.`);
  if (d.needsReview) out.push(`${d.needsReview} task${d.needsReview === 1 ? ' has' : 's have'} more time logged than planned; check ${d.needsReview === 1 ? 'its' : 'their'} length.`);
  if (d.overdue.actionable) out.push(`${d.overdue.actionable} overdue (${range(d.overdue.lowerMinutes, d.overdue.upperMinutes)}) Soma doesn’t plan, not in this week’s total${d.overdue.ambiguous ? `; ${d.overdue.ambiguous} may be closed on Canvas` : ''}.`);
  if (d.pendingChanges.carry) out.push('Unfinished work from earlier blocks is included; Soma plans it again when the app next opens.');
  if (d.beyondHorizon) out.push(`${d.beyondHorizon} due more than 60 days out, not counted.`);
  return out;
}

function Bar({ f }: { f: Forecast }) {
  const total = Math.max(f.availableMinutes, f.planningMinutes, 1);
  const planned = Math.min(f.scheduledMinutes, total), short = f.unallocatedMinutes;
  return (
    <div className={styles.bar} role="img" aria-label={`${hm(f.scheduledMinutes)} planned of ${hm(f.availableMinutes)} open${short ? `, ${hm(short)} can’t be planned before it’s due` : ''}`}>
      <span className={styles.planned} style={{ width: `${(planned / total) * 100}%` }} />
      {short > 0 && <span className={styles.short} style={{ width: `${Math.min(short / total, 1) * 100}%` }} />}
    </div>
  );
}

/**
 * Stage 5B (approved E4): open study time and planned work per day, on one scale. Labels use the summary
 * rounding; each day's exact minutes are in its tooltip and the chart's accessible name.
 */
function DayChart({ f }: { f: Forecast }) {
  const days = f.dailyBreakdown;
  const max = Math.max(60, ...days.map(d => Math.max(d.availableMinutes, d.scheduledMinutes)));
  const said = (d: Forecast['dailyBreakdown'][number]) =>
    `${shortDay.format(new Date(`${d.date}T12:00:00Z`))}: ${hm(d.availableMinutes)} open, ${hm(d.scheduledMinutes)} planned${d.dueCount ? `, ${d.dueCount} due` : ''}`;
  return (
    <figure className={styles.dayChart}>
      <h3 className={styles.chartTitle}>By day</h3>
      <div className={styles.days} role="img" aria-label={`Open study time and planned work by day. ${days.map(said).join('. ')}.`}>
        {days.map(d => (
          <div key={d.date} className={styles.dayCol} title={said(d)}>
            <span className={styles.dayValue} aria-hidden="true">{d.availableMinutes ? summaryDuration(d.availableMinutes) : ''}</span>
            <span className={styles.dayTrack} aria-hidden="true">
              <span className={styles.dayOpen} style={{ height: `${(d.availableMinutes / max) * 100}%` }} />
              <span className={styles.dayPlanned} style={{ height: `${(Math.min(d.scheduledMinutes, max) / max) * 100}%` }} />
            </span>
            <span className={styles.dayLabel} aria-hidden="true">{shortDay.format(new Date(`${d.date}T12:00:00Z`))}</span>
            <span className={styles.dayDue} aria-hidden="true">{d.dueCount ? `${d.dueCount} due` : ''}</span>
          </div>
        ))}
      </div>
      <figcaption className={styles.legend}><i className={styles.keyOpen} aria-hidden="true" />Open study time <i className={styles.keyPlanned} aria-hidden="true" />Planned work</figcaption>
    </figure>
  );
}

/** Each course's likely range as a band, and the length Soma plans this week as a mark (E4). */
function CourseBands({ f }: { f: Forecast }) {
  const rows = f.courseBreakdown.filter(c => c.upperMinutes > 0);
  if (!rows.length) return null;
  const max = Math.max(30, ...rows.map(c => Math.max(c.upperMinutes, c.windowMinutes)));
  const pct = (m: number) => `${(Math.min(m, max) / max) * 100}%`;
  return (
    <figure className={styles.courses}>
      <h3 className={styles.chartTitle}>By course</h3>
      <ul aria-label="Work by course">
        {rows.map(c => {
          const name = c.courseName ?? 'No course';
          const said = `${name}: likely ${range(c.lowerMinutes, c.upperMinutes)}, Soma plans ${hm(c.windowMinutes)}${c.unallocatedMinutes ? `, ${hm(c.unallocatedMinutes)} can’t be planned before due` : ''}`;
          return (
            <li key={c.courseKey ?? 'none'} className={styles.courseRow} title={said} aria-label={said}>
              <span className={styles.courseName} aria-hidden="true">{name}</span>
              <span className={styles.courseTrack} aria-hidden="true">
                <span className={styles.courseBand} style={{ left: pct(c.lowerMinutes), width: `calc(${pct(c.upperMinutes)} - ${pct(c.lowerMinutes)})` }} />
                <span className={`${styles.courseMark}${c.unallocatedMinutes ? ` ${styles.courseShort}` : ''}`} style={{ left: pct(c.windowMinutes) }} />
              </span>
              <span className={styles.courseRange} aria-hidden="true">{summaryRange(c.lowerMinutes, c.upperMinutes)}</span>
            </li>
          );
        })}
      </ul>
      <figcaption className={styles.legend}>Band: likely range · Mark: what Soma plans this week</figcaption>
    </figure>
  );
}

function RiskList({ tasks, limit }: { tasks: TaskForecast[]; limit?: number }) {
  const shown = limit ? tasks.slice(0, limit) : tasks;
  return (
    <ul className={styles.risks}>
      {shown.map(t => (
        <li key={t.id}>
          <span className={styles.riskTitle}>{t.url ? <a href={t.url} target="_blank" rel="noreferrer">{t.title}</a> : t.title}</span>
          <span className={styles.riskMeta}>
            {t.courseName ? `${t.courseName} · ` : ''}due {dateLabel(t.dueDate)} · {range(t.remainingRange.lowerMinutes, t.remainingRange.upperMinutes)} left
          </span>
          <span className={styles.level} data-level={t.level}>
            {LEVEL_TEXT[t.level]}{t.unallocatedMinutes > 0 && (t.level === 'at-risk' || t.level === 'fits-if-quicker') ? `: ${hm(t.unallocatedMinutes)} short` : ''}
          </span>
        </li>
      ))}
      {limit && tasks.length > limit && <li className={styles.more}>+{tasks.length - limit} more</li>}
    </ul>
  );
}

function Recommendation({ rec, f, onApply, busy }: { rec: ForecastRecommendation; f: Forecast; onApply: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const id = `rec-${rec.id.replace(/[^a-z0-9-]/gi, '')}`;
  return (
    <li className={styles.rec}>
      <div className={styles.recHead}>
        <span>{recommendationText(rec, f.timezone)}</span>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(v => !v)}>{open ? 'Hide' : 'Preview'}</button>
      </div>
      {open && (
        <div id={id} className={styles.preview}>
          <p>
            Work that can’t be planned before it’s due: <strong>{hm(rec.unallocatedBefore)}</strong> → <strong>{hm(rec.unallocatedAfter)}</strong>
            {rec.resolves.length > 0 && <> · {rec.resolves.length} task{rec.resolves.length === 1 ? '' : 's'} would fit</>}
          </p>
          {rec.applicable
            ? <button type="button" className={styles.apply} disabled={busy} onClick={onApply}>{busy ? 'Applying…' : 'Apply'}</button>
            : <p className={styles.muted}>Add this assignment to Soma first, then this change can be made.</p>}
        </div>
      )}
    </li>
  );
}

export default function WorkloadForecast({ userId, variant = 'widget' }: { userId: string | null; variant?: 'widget' | 'full' }) {
  const [entry, setEntry] = useState(() => cachedForecast(userId));
  const [loading, setLoading] = useState(!entry);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [details, setDetails] = useState(variant === 'full');

  useEffect(() => {
    let gone = false;
    const load = () => { setLoading(true); loadForecast(userId).then(e => { if (!gone) { setEntry(e); setLoading(false); } }); };
    load();
    // Stage 5B (B2): open study time runs from "now", so a forecast left open goes out of date as the
    // clock moves. Coming back to the tab or window asks again: loadForecast answers from its 2-minute
    // cache when that is still fresh (no requests), and works it out anew when it isn't.
    const back = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener(FORECAST_CHANGED, load);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => { gone = true; window.removeEventListener(FORECAST_CHANGED, load); document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back); };
  }, [userId]);

  // A link to /insights#workload (the Canvas card, the weekly notice): scroll here once it has drawn.
  const ready = !!entry;
  useEffect(() => {
    if (variant === 'full' && ready && window.location.hash === '#workload') document.getElementById('workload')?.scrollIntoView({ block: 'start' });
  }, [variant, ready]);

  async function apply(seen: Forecast, rec: ForecastRecommendation) {
    if (!userId || busy) return;
    setBusy(true); setNotice(null);
    const res = await applyRecommendation(userId, seen, rec);
    setBusy(false);
    if (res.ok) setNotice({ tone: 'ok', text: 'Done. Your plan and this forecast are updated.' });
    else setNotice({ tone: 'warn', text: res.message });
    const latest = cachedForecast(userId);
    if (latest) setEntry(latest);
  }

  const heading = <h2 id={`w-forecast-${variant}`}>This week’s workload</h2>;
  const wrap = (body: React.ReactNode, sub?: string) => (
    <section className={`${styles.card} ${variant === 'full' ? styles.full : ''}`} aria-labelledby={`w-forecast-${variant}`} data-forecast={variant} id={variant === 'full' ? 'workload' : undefined} aria-busy={loading}>
      <div className={styles.head}>{heading}{sub && <span className={styles.range}>{sub}</span>}</div>
      {body}
    </section>
  );

  if (!userId) return null;
  if (!entry) return wrap(<p className={styles.muted}>{loading ? 'Working out your week…' : 'Sign in to see your week.'}</p>);
  const f = entry.forecast;
  if (!f) return wrap(<p className={styles.muted}>Couldn’t work out your week. <button type="button" className={styles.link} onClick={() => loadForecast(userId, { fresh: true }).then(setEntry)}>Try again</button></p>);

  const sub = `${dateLabel(f.startDate)} – ${dateLabel(f.endDate)}`;
  const notes = dataNotes(f);
  const warn = f.status === 'over-capacity' || f.status === 'deadline-risk';
  return wrap(<>
    <p className={styles.status} data-status={f.status}>{STATUS_TEXT[f.status]}</p>
    {f.status !== 'empty' && <>
      <dl className={styles.figures}>
        <div><dt>Work</dt><dd>about {summaryRange(f.workloadRange.lowerMinutes, f.workloadRange.upperMinutes)}</dd></div>
        <div><dt>Open study time</dt><dd>{summaryDuration(f.availableMinutes)}</dd></div>
        {f.unallocatedMinutes > 0 && <div><dt>Can’t be planned before due</dt><dd className={styles.warnText}>{summaryDuration(f.unallocatedMinutes)}</dd></div>}
      </dl>
      {variant === 'widget' && <Bar f={f} />}
    </>}
    {variant === 'full' && f.status !== 'empty' && <div className={styles.charts}><DayChart f={f} /><CourseBands f={f} /></div>}
    {variant === 'full' && f.dataStatus.overdue.actionable > 0 && (
      <p className={styles.backlog}>
        {f.dataStatus.overdue.actionable} overdue item{f.dataStatus.overdue.actionable === 1 ? '' : 's'} {f.dataStatus.overdue.actionable === 1 ? 'isn’t' : 'aren’t'} in this week’s total. <a href="/tasks">Review in Tasks</a>
      </p>
    )}
    {notes.length > 0 && !f.dataStatus.complete && <p className={styles.note}>Some data is missing, so this may be off.</p>}
    {notice && <p className={styles.notice} data-tone={notice.tone} role="status">{notice.text}</p>}

    {variant === 'widget' && (
      <>
        {f.taskRisks.length > 0 && <RiskList tasks={f.taskRisks} limit={2} />}
        {f.laterRisks > 0 && <p className={styles.muted}>{f.laterRisks} due later may not fit either.</p>}
        <a className={styles.more} href="/insights#workload">{warn && f.recommendations.length ? 'See changes that could help' : 'Details'}</a>
      </>
    )}

    {variant === 'full' && <>
      <button type="button" className={styles.toggle} aria-expanded={details} onClick={() => setDetails(v => !v)}>{details ? 'Hide details' : 'Show details'}</button>
      {details && <div className={styles.details}>
        {f.taskRisks.length > 0 && <><h3>May not fit</h3><RiskList tasks={f.taskRisks} /></>}
        {f.laterRisks > 0 && <p className={styles.muted}>{f.laterRisks} task{f.laterRisks === 1 ? '' : 's'} due after this week may not fit before {f.laterRisks === 1 ? 'its' : 'their'} deadline.</p>}
        {f.recommendations.length > 0 && <>
          <h3>Changes that could help</h3>
          <ul className={styles.recs}>{f.recommendations.map(r => <Recommendation key={r.id} rec={r} f={f} busy={busy} onApply={() => void apply(f, r)} />)}</ul>
        </>}
        {notes.length > 0 && <><h3>About this data</h3><ul className={styles.notes}>{notes.map(n => <li key={n}>{n}</li>)}</ul></>}
        <p className={styles.fine}>Worked out from your plan, study hours, calendar and how long similar work took you. No AI. Ranges show how long work usually takes; planning uses one length.</p>
      </div>}
    </>}
  </>, sub);
}
