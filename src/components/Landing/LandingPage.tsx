import { useEffect } from 'react';
import { Star } from 'lucide-react';
import { MONTHLY_PRICE, SEMESTER_PER_MONTH, SEMESTER_PRICE, TRIAL_DAYS } from '../../lib/pricing';
import { UNIVERSITY_LOGOS } from './universityWall';
import { FAQ } from './faq';
import { READ_ON, REVIEWS } from './reviews';
import Magnet from './Magnet';
import { Crop, HeroWindow, Story } from './stage/Stage';
import './Landing.css';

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
      <header className="ln-nav">
        <a href="/" className="ln-word">soma</a>
        <nav aria-label="Page"><a href="#how">How it works</a><a href="#others">Other planners</a><a href="/pricing">Pricing</a><a href="#faq">Questions</a></nav>
        <div><a href="/login" className="ln-login">Log in</a><Magnet href="/signup" className="ln-small" pull={0.18}>Get started</Magnet></div>
      </header>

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
          <HeroWindow />
        </section>

        <section className="ln-wall" aria-label="Universities whose students use Soma">
          <p>Students at these schools are using Soma already, in open beta</p>
          <div className="ln-marquee"><div className="ln-track">
            {[0, 1, 2, 3, 4, 5].map(n => <div className="ln-set" aria-hidden={n > 0} key={n}>
              {UNIVERSITY_LOGOS.map(u => <span className={`ln-logo is-${u.shape}`} key={u.name}><img src={u.src} alt={n === 0 ? `${u.name} logo` : ''} loading="lazy" /></span>)}
            </div>)}
          </div></div>
        </section>

        <Story />

        <section className="ln-others" id="others">
          <div className="ln-others-head">
            <h2>We read the bad reviews</h2>
            <p>Of other planners, so this one wouldn’t earn them. Here is some of what people wrote, word for word, and what Soma does instead.</p>
          </div>
          <ol className="ln-reviews">
            {REVIEWS.map(r => <li key={r.quote}>
              <figure className="ln-quote">
                <blockquote>“{r.quote}”</blockquote>
                <figcaption>
                  <span className="ln-stars" role="img" aria-label={`${r.stars} of 5 stars`}>{[1, 2, 3, 4, 5].map(n => <Star key={n} size={14} fill={n <= r.stars ? 'currentColor' : 'none'} aria-hidden="true" />)}</span>
                  <span><a href={r.where} target="_blank" rel="noopener noreferrer">{r.app} on the App Store</a>, {r.date}</span>
                </figcaption>
              </figure>
              <div className="ln-answer">
                <Crop scene={r.scene} on={r.on} over={r.over} height={r.height} />
                <h3>{r.title}</h3>
                <p>{r.answer}</p>
              </div>
            </li>)}
          </ol>
          <p className="ln-fine ln-others-note">Quoted word for word from public App Store reviews read on {READ_ON}; some are parts of a longer sentence. Each is one person’s experience, apps change, and plenty of people like these ones. Names belong to their owners, who have nothing to do with Soma.</p>
        </section>

        <section className="ln-price" id="pricing">
          <h2>Free, and {MONTHLY_PRICE} if you want the AI</h2>
          <div className="ln-price-rows">
            <div><h3>Free</h3><p>Your plan, Canvas sync, work that schedules itself, calendar, Focus timer, documents, grades and insights.</p></div>
            <div><h3>{MONTHLY_PRICE} a month</h3><p>Everything in Free, and Ask Soma. {TRIAL_DAYS} days free first. Or {SEMESTER_PRICE} for four months, which is {SEMESTER_PER_MONTH} a month.</p></div>
          </div>
          <a href="/pricing" className="ln-quiet">All the details</a>
        </section>

        <section className="ln-faq" id="faq">
          <h2>Questions students ask</h2>
          <div>{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
        </section>

        <section className="ln-end">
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
