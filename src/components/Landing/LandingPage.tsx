import { useEffect } from 'react';
import { Check } from 'lucide-react';
import { MONTHLY_PRICE, SEMESTER_PER_MONTH, SEMESTER_PRICE, SEMESTER_SAVINGS, TRIAL_DAYS } from '../../lib/pricing';
import { UNIVERSITY_LOGOS } from './universityWall';
import { FAQ } from './faq';
import { READ_ON } from './reviews';
import Magnet from './Magnet';
import { Reviews, Story } from './stage/Stage';
import Nav from './Nav';
import TeamBand from './TeamBand';
import './Landing.css';

const AI = ['Everything in Free', 'Ask Soma, the AI that plans with you', 'Deadlines from any course website', 'Reading guides read into checklists'];
const PLANS: { name: string; price: string; per: string; note: string; has: string[]; act: string; save?: string; className?: string }[] = [
  { name: 'Free', price: '$0', per: 'for as long as you like', note: 'No card to sign up.', has: ['Work that schedules itself', 'Canvas sync', 'Google Calendar', 'Focus timer and insights', 'Documents and grades'], act: 'Get started for free' },
  { name: 'Premium, monthly', price: MONTHLY_PRICE, per: 'a month', note: `${TRIAL_DAYS} days free first. Cancel anytime.`, has: AI, act: `Try ${TRIAL_DAYS} days free` },
  { name: 'Premium, by the semester', price: SEMESTER_PRICE, per: 'a semester', note: `Every 4 months, which is ${SEMESTER_PER_MONTH} a month. ${TRIAL_DAYS} days free first.`, has: AI, act: `Try ${TRIAL_DAYS} days free`, save: `Save ${SEMESTER_SAVINGS}`, className: 'is-best' },
];

/**
 * The landing page (2026-12-04). It shows Soma itself: every picture is the
 * app's own markup and styles (scripts/landing-snap.mjs), played by a cursor
 * as the page scrolls (stage/). No drawings of it, no abstract shapes.
 */
export default function LandingPage() {
  useEffect(() => {
    const prev = document.title;
    document.title = 'Study Planner for Canvas Students | Soma';
    return () => { document.title = prev; };
  }, []);
  // The landing page is light-only; force it regardless of the app's saved theme.
  useEffect(() => {
    const html = document.documentElement, theme = html.dataset.theme, bg = html.style.background;
    html.dataset.theme = 'light'; html.style.background = 'oklch(98.5% .004 265)';
    return () => { if (theme) html.dataset.theme = theme; else delete html.dataset.theme; html.style.background = bg; };
  }, []);

  return (
    <div className="ln">
      <a href="#main" className="ln-skip">Skip to the page</a>
      <Nav />

      <main id="main">
        <section className="ln-hero">
          <div className="ln-hero-words">
            <h1>Your week,<br />already planned.</h1>
            <div>
              <p>Soma reads your classes, gives every assignment a time, and replans when you don’t get to it.</p>
              <div className="ln-acts"><Magnet href="/signup">Get started for free</Magnet><a href="#how" className="ln-quiet">Watch it work</a></div>
              <p className="ln-fine">Open beta. Free to use, no card to sign up.</p>
            </div>
          </div>
        </section>

        <section className="ln-wall" aria-label="Universities whose students use Soma">
          <p>Students at these schools are using Soma already, in open beta</p>
          <div className="ln-marquee"><div className="ln-track">
            {[0, 1, 2, 3, 4, 5].map(n => <div className="ln-set" aria-hidden={n > 0} key={n}>
              {UNIVERSITY_LOGOS.map(u => <span className={`ln-logo is-${u.shape}`} key={u.name}><img src={u.src} alt={n === 0 ? `${u.name} logo` : ''} loading="lazy" /></span>)}
            </div>)}
          </div></div>
        </section>

        <TeamBand />

        <Story />

        <section className="ln-others" id="others">
          <div className="ln-others-head">
            <h2>We read the bad reviews</h2>
            <p>Of other planners, so this one wouldn’t earn them. Here is some of what people wrote, word for word, and what Soma does instead.</p>
          </div>
          <Reviews />
          <p className="ln-fine ln-others-note">Quoted word for word from public App Store reviews read on {READ_ON}; some are parts of a longer sentence. Each is one person’s experience, apps change, and plenty of people like these ones. Names belong to their owners, who have nothing to do with Soma.</p>
        </section>

        <section className="ln-price" id="pricing">
          <h2>Free to plan. Pay only for the AI.</h2>
          <div className="ln-plans">
            {PLANS.map(p => <div className={`ln-plan ${p.className ?? ''}`} key={p.name}>
              <h3>{p.name}{p.save && <small>{p.save}</small>}</h3>
              <p className="ln-plan-price"><b>{p.price}</b> {p.per}</p>
              <p className="ln-plan-note">{p.note}</p>
              <ul>{p.has.map(f => <li key={f}><Check size={17} aria-hidden="true" />{f}</li>)}</ul>
              <Magnet href="/signup" className={p.className === 'is-best' ? 'ln-on-color' : ''}>{p.act}</Magnet>
            </div>)}
          </div>
        </section>

        <section className="ln-faq" id="faq">
          <h2>Questions students ask</h2>
          <div>{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
        </section>

        <section className="ln-end" data-field="">
          <h2>Sit down and start.</h2>
          <p>Connect Canvas once. The plan is there every day after.</p>
          <Magnet href="/signup" className="ln-on-color" pull={0.34}>Get started for free</Magnet>
        </section>
      </main>

      <footer className="ln-foot">
        <a href="/" className="ln-word">soma</a>
        <nav aria-label="Footer">
          <div><a href="#how">How it works</a><a href="/pricing">Pricing</a><a href="#faq">Questions</a><a href="/blog">Blog</a></div>
          <div><a href="/privacy">Privacy Policy</a><a href="/terms">Terms &amp; Conditions</a><a href="/billing">Billing</a><a href="/refund">Refunds</a></div>
          <div><a href="/contact">Contact Us</a><a href="/ai-disclaimer">AI Disclaimer</a><a href="/data-deletion">Data Deletion</a><a href="/login">Log in</a></div>
        </nav>
        <p>© 2026 Soma. Not affiliated with Canvas, Instructure, Google, or any school or app named here.</p>
      </footer>
    </div>
  );
}
