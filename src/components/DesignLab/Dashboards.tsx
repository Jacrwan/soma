import { type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Check, Send } from 'lucide-react';
import { LIVE, NOW, PLAN, clock, num, online, span, subject, total, type Block } from './fixtures';
import { useLab } from './lab';
import { Badges, Frame, FriendRow, Pull, StartStop, StreakRow, Title, hms, tone, useGap } from './parts';
import MapView from './map/MapView';
import s from './Lab.module.css';
import d from './Dashboards.module.css';

const DATE = 'Thursday, February 25';
const useTo = () => { const { search } = useLocation(); return (id: string) => `/design-lab/${id}${search}`; };
const running = (b: Block, id: string | null) => !!id && b.subject === id && b.from <= NOW && b.to > NOW;

function Clock({ big = false }: { big?: boolean }) {
  const lab = useLab(), on = lab.subjects.find(x => x.id === lab.running);
  return (
    <div className={d.clock} data-big={big || undefined}>
      <p style={tone(on?.color ?? 'var(--text-muted)')}><i className={s.dot} />{on ? on.name : 'Nothing running'}</p>
      <strong className={s.num} role="timer" aria-label={on ? `${on.name} timer` : 'Timer'}>{hms(lab.seconds)}</strong>
      <div>
        {on ? <><StartStop id={on.id} label="Start" /><button className={s.ghost} onClick={lab.finish}><Check size={15} aria-hidden="true" />Finish</button></> : <StartStop id="cs" label="Start CS 61B" />}
      </div>
    </div>
  );
}

function PlanRow({ b }: { b: Block }) {
  const lab = useLab(), sub = b.subject ? subject(b.subject) : null, now = running(b, lab.running);
  return (
    <li className={d.row} data-now={now || undefined} data-over={b.to < NOW || undefined}>
      <time className={s.num}>{now ? <b>Now</b> : clock(b.from)}</time>
      <i className={s.dot} style={{ ...tone(sub?.color ?? 'transparent'), outline: sub ? undefined : '1.5px solid var(--text-muted)', outlineOffset: -1 }} />
      <span><strong>{b.title}</strong><small>{sub?.name ?? 'Class'}, {span((b.to - b.from) * 60)}</small></span>
      {b.done ? <Check size={18} aria-label="Done" /> : sub && b.to > NOW ? <StartStop id={b.subject!} /> : null}
    </li>
  );
}

export function DashboardA() {
  const lab = useLab(), gap = useGap(), to = useTo();
  return (
    <Frame page="Dashboard">
      <Title side={<span className={`${s.quiet} ${s.num}`}>3:12 PM PST</span>}>{DATE}</Title>
      <div className={d.gridA}>
        <section className={`${d.card} ${d.planA}`} aria-label="Today’s plan">
          <p className={s.quiet}><b className={s.num}>{span(lab.today)}</b> studied of 6h planned</p>
          <div className={d.rail}>{lab.subjects.map(x => <i key={x.id} style={{ ...tone(x.color), flexGrow: x.minutes + (lab.running === x.id ? lab.seconds / 60 : 0) }} />)}<i style={{ flexGrow: Math.max(0, 360 - lab.today) }} /></div>
          <ul className={d.legend}>{lab.subjects.map(x => <li key={x.id} style={tone(x.color)}><i className={s.dot} />{x.name} <b className={s.num}>{span(x.minutes + (lab.running === x.id ? lab.seconds / 60 : 0))}</b></li>)}</ul>
          <div className={d.weekA}>{['Mon', 'Tue', 'Wed', 'Today', 'Fri', 'Sat', 'Sun'].map((w, i) => <span key={w} data-on={i === 3 || undefined}>{w}<b className={s.num}>{[22, 23, 24, 25, 26, 27, 28][i]}</b><small>{[4, 5, 3, 5, 4, 2, 3][i]}<span> blocks</span></small></span>)}</div>
          <h2>Today’s plan</h2>
          <ul>{PLAN.map(b => <PlanRow key={b.id} b={b} />)}</ul>
        </section>
        <section className={d.card} aria-label="Focus timer"><h2>Focus</h2><Clock /></section>
        <section className={d.card} aria-label="Rivalry week">
          <header><h2>Rivalry week 6</h2><Link to={to('leaderboard')}>Leaderboard</Link></header>
          <Pull />
          <p className={d.line}>{gap}. 3 days left.</p>
          <p className={s.quiet}>You added <b className={s.num}>{span(lab.mineWeek * 60)}</b> this week.</p>
        </section>
        <section className={d.card} aria-label="Friends online">
          <header><h2>Friends online</h2><Link to={to('friends')}>Add</Link></header>
          {online.slice(0, 3).map(x => <FriendRow key={x.id} friend={x}><Link className={s.ghost} to={to('rooms-1')}>Join</Link></FriendRow>)}
        </section>
        <section className={`${d.card} ${d.askA}`} aria-label="Ask Soma">
          <h2>Ask Soma</h2>
          <form onSubmit={e => e.preventDefault()}><input aria-label="Tell Soma what’s on your mind" placeholder="I have a lab report, a quiz Friday, and…" /><button className={s.btn} aria-label="Send (not part of this mockup)" disabled><Send size={15} aria-hidden="true" /></button></form>
        </section>
      </div>
    </Frame>
  );
}

export function DashboardB() {
  const lab = useLab(), gap = useGap(), to = useTo();
  const on = lab.subjects.find(x => x.id === lab.running);
  const next = PLAN.filter(b => b.from > NOW);
  return (
    <Frame page="Dashboard" nav="top">
      <div className={d.pageB}>
        <div>
          <header className={d.totalB}>
            <h1>{on ? `Studying ${on.name}` : 'Pick a subject to start'}</h1>
            <strong className={s.num} role="timer">{hms(lab.today * 60)}</strong>
            <p>studied today, {DATE}{on && <>. This session <b className={s.num}>{hms(lab.seconds)}</b> <button className={d.link} onClick={lab.finish}>Finish it</button></>}</p>
          </header>
          <ul className={d.subjectsB}>{lab.subjects.map(x => {
            const live = lab.running === x.id, m = x.minutes + (live ? lab.seconds / 60 : 0);
            return (
              <li key={x.id} data-on={live || undefined} style={tone(x.color)}>
                <button onClick={() => live ? lab.pause() : lab.start(x.id)} aria-label={`${live ? 'Pause' : 'Start'} ${x.name}`}>
                  <span className={d.discB}>{live ? <svg viewBox="0 0 24 24"><path d="M8 5h3v14H8zM13 5h3v14h-3z" /></svg> : <svg viewBox="0 0 24 24"><path d="M8 5l12 7-12 7z" /></svg>}</span>
                  <span className={d.nameB}><strong>{x.name}</strong><small>{span(x.week + (live ? lab.seconds / 60 : 0))} this week</small></span>
                  <span className={d.barB}><i style={{ transform: `scaleX(${Math.min(1, m / 150)})` }} /></span>
                  <b className={s.num}>{live ? hms(m * 60) : m ? span(m) : '0m'}</b>
                </button>
              </li>
            );
          })}</ul>
        </div>
        <aside className={d.asideB}>
          <section><h2>{gap}</h2><Pull /><p className={s.quiet}>Your {span(lab.mineWeek * 60)} count. Ends Sunday. <Link to={to('map')}>See the map</Link></p></section>
          <section><h2>Next today</h2><ul className={d.nextB}>{next.map(b => <li key={b.id}><time className={s.num}>{clock(b.from)}</time><span>{b.title}</span></li>)}</ul></section>
          <section><h2>{online.length} friends studying</h2>{online.map(x => <FriendRow key={x.id} friend={x} />)}</section>
        </aside>
      </div>
    </Frame>
  );
}

const FROM = 8, TO = 22, at = (h: number) => `${(h - FROM) / (TO - FROM) * 100}%`;
export function DashboardC() {
  const lab = useLab(), gap = useGap(), to = useTo(), on = lab.subjects.find(x => x.id === lab.running);
  return (
    <Frame page="Dashboard" nav="rail">
      <div className={d.stripC}>
        <span><i className={s.dot} style={tone('var(--home-ink)')} /><b className={s.num}>{LIVE[lab.home.id]}</b> studying at {lab.home.name}</span>
        <span><i className={s.dot} style={tone('var(--away-ink)')} /><b className={s.num}>{LIVE[lab.away.id]}</b> at {lab.away.name}</span>
        <Link to={to('leaderboard')}>{gap} <ArrowRight size={14} aria-hidden="true" /></Link>
      </div>
      <header className={d.headC}>
        <div><h1>{DATE}</h1><p className={s.quiet}><b className={s.num}>{span(lab.today)}</b> done, {span(PLAN.filter(b => b.subject && b.from > NOW).reduce((n, b) => n + (b.to - b.from) * 60, 0))} still planned</p></div>
        <Clock />
      </header>
      <section className={d.dayC} aria-label="Your day">
        <div className={d.axisC} aria-hidden="true">{[8, 10, 12, 14, 16, 18, 20, 22].map(h => <span key={h} style={{ '--at': at(h) } as CSSProperties}>{h % 12 || 12} {h < 12 ? 'AM' : 'PM'}</span>)}</div>
        <ul className={d.laneC}>{PLAN.map(b => {
          const sub = b.subject ? subject(b.subject) : null, now = running(b, lab.running);
          return (
            <li key={b.id} data-kind={!sub ? 'class' : b.done ? 'done' : now ? 'now' : 'plan'} style={{ ...tone(sub?.color ?? 'var(--text-muted)'), '--at': at(b.from), '--w': `${(b.to - b.from) / (TO - FROM) * 100}%`, '--h': `${(b.to - b.from) * 62}px`, '--y': `${(b.from - FROM) * 62}px`, '--p': `${(NOW - b.from) / (b.to - b.from) * 100}%` } as CSSProperties}>
              <strong>{b.title}</strong><small>{clock(b.from)}, {sub?.name ?? 'class'}</small>
            </li>
          );
        })}</ul>
        <div className={d.nowC} style={{ '--at': at(NOW), '--y': `${(NOW - FROM) * 62}px` } as CSSProperties}><span className={s.num}>{on ? hms(lab.seconds) : '3:12 PM'}</span></div>
        <ul className={d.friendsC}>{online.map(x => <li key={x.id}><b>{x.name}</b><div>{x.day.map(([a, z]) => <i key={a} data-live={z === NOW || undefined} data-side={x.school === lab.home.id ? 'home' : 'away'} style={{ left: at(a), width: `${(z - a) / (TO - FROM) * 100}%` }} />)}</div><small>{x.subject}</small></li>)}</ul>
      </section>
      <section className={d.lowC}>
        <div className={d.phoneC}><h2>{online.length} friends studying</h2>{online.map(x => <FriendRow key={x.id} friend={x} />)}</div>
        <div><h2>Subjects</h2><ul className={d.subsC}>{lab.subjects.map(x => <li key={x.id} style={tone(x.color)}><i className={s.dot} /><strong>{x.name}</strong><span className={s.num}>{span(x.minutes + (lab.running === x.id ? lab.seconds / 60 : 0))}</span><StartStop id={x.id} /></li>)}</ul></div>
        <div><h2>Your streak</h2><StreakRow /><div className={d.gapC}><Badges n={4} /></div></div>
      </section>
    </Frame>
  );
}

const EVENTS = [['3:08', 'Ana', 'passed 90 minutes of Organic Chem'], ['2:51', 'Stanford', 'passed 1,400 hours this week'], ['2:30', 'Mina', 'started Statistics']];
export function DashboardD() {
  const lab = useLab(), gap = useGap(), to = useTo();
  return (
    <Frame page="Dashboard" nav="rail">
      <div className={d.splitD}>
        <div className={d.deskD}>
          <p className={s.quiet}>{DATE}</p>
          <Clock big />
          <ul className={d.subsC}>{lab.subjects.map(x => <li key={x.id} style={tone(x.color)}><i className={s.dot} /><strong>{x.name}</strong><span className={s.num}>{span(x.minutes + (lab.running === x.id ? lab.seconds / 60 : 0))}</span><StartStop id={x.id} /></li>)}</ul>
          <h2>Next</h2>
          <ul className={d.nextB}>{PLAN.filter(b => b.from > NOW).map(b => <li key={b.id}><time className={s.num}>{clock(b.from)}</time><span>{b.title}</span></li>)}</ul>
        </div>
        <div className={d.fieldD}>
          <div className={d.mapD}><MapView still week={5} view="california" /></div>
          <section className={d.scoreD}>
            <header><h2>Week 6: {gap}</h2><span className={s.quiet}>Ends Sunday</span></header>
            <Pull />
            <p>Your <b className={s.num}>{span(lab.mineWeek * 60)}</b> this week. Season: {lab.home.name} <b className={s.num}>{num(total(lab.home.id))}h</b>, {lab.away.name} <b className={s.num}>{num(total(lab.away.id))}h</b>.</p>
          </section>
          <section className={d.moreD}>
            <div><h2>Streak</h2><StreakRow /><div className={d.gapC}><Badges n={4} /></div></div>
            <div><h2>Just now</h2><ul className={d.nextB}>{EVENTS.map(([t, who, what]) => <li key={t}><time className={s.num}>{t}</time><span><b>{who}</b> {what}</span></li>)}</ul><Link className={d.linkD} to={to('map')}>Open the map <ArrowRight size={14} aria-hidden="true" /></Link></div>
          </section>
        </div>
      </div>
    </Frame>
  );
}
