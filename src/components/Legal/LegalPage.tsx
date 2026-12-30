import { useEffect, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import styles from './LegalPage.module.css';
import { MONTHLY_PRICE, SEMESTER_PRICE, SEMESTER_PER_MONTH, SEMESTER_SAVINGS, TRIAL_DAYS, TOPUP_PRICE } from '../../lib/pricing';

export type LegalType =
  | 'privacy'
  | 'terms'
  | 'billing'
  | 'refund'
  | 'data-deletion'
  | 'contact'
  | 'ai';

// Per page, so an edit to one policy doesn't restamp the others. The static
// /privacy.html and /terms.html carry the same dates.
const UPDATED: Partial<Record<LegalType, string>> = { privacy: 'December 30, 2026', 'data-deletion': 'December 29, 2026', ai: 'November 15, 2026', terms: 'December 29, 2026' };
const UPDATED_DEFAULT = 'September 24, 2026';

function Privacy() {
  return (
    <div className={styles.body}>
      <div className={styles.section}>
        <p>
          This Privacy Policy explains what information Soma collects, how it is used, who it is
          shared with, and your rights. By using Soma you agree to this policy.
        </p>
      </div>

      <div className={styles.divider} />

      <div className={styles.section}>
        <h2>1. Who we are</h2>
        <p>
          Soma is an independent study-productivity application. For privacy inquiries, visit our{' '}
          <Link to="/contact">Contact</Link> page.
        </p>
      </div>

      <div className={styles.section}>
        <h2>2. Information we collect</h2>
        <ul>
          <li>
            <strong>Account data</strong> — your email address and password (salted and hashed by
            Supabase Auth, never visible to us), or your Google account identifier if you sign in
            with Google.
          </li>
          <li>
            <strong>Profile details</strong> — your birth year, used to confirm you are at least
            13; your education level; and, only if you choose to add it, the university you attend,
            picked from a list.
          </li>
          <li>
            <strong>App data stored on our servers</strong> — your courses, reading lists and
            progress, grades you enter and how each course is graded, tasks and the details you set on them (your own deadlines, steps, and scheduling choices), your brain dump list, planned study sessions, timed study sessions, app settings, saved AI chats, and AI memory. These are
            linked to your account and stored in Supabase.
          </li>
          <li>
            <strong>Documents you upload</strong> — files you add to Documents are stored in
            Supabase, together with the text extracted from them so Soma's AI can use them when you
            ask it to.
          </li>
          <li>
            <strong>Canvas calendar link</strong> — if you paste your Canvas calendar link, Soma
            saves it to your account and our server uses it to read your Canvas feeds: your course
            names, assignments with their due dates and instructions, and recent announcements. It
            reads them again every two hours while Soma is open. The link carries no grades, no
            record of what you handed in, and no password, and Soma can't change anything in Canvas
            with it. What it brings in is kept in your browser, where Soma's AI can use it when you
            ask it something; your courses, and tasks made from your assignments, are saved to your
            account. Disconnect it any time in Settings →
            Integrations.
          </li>
          <li>
            <strong>Soma for Canvas extension</strong> — if you install it, the extension reads
            Canvas inside your own browser, with your own sign-in: your active courses, assignment
            groups and weights, assignments with their descriptions and your submission status,
            recent announcements, and (unless you turn it off) your scores and current grades. No
            password, cookie or token leaves your browser. While Chrome is open it checks Canvas
            again every two hours and when you open Soma, so Soma stays current; you can turn
            that off in the extension. It also keeps a two-week list of what changed between
            syncs (new work, moved due dates, grades posted, announcements), built from the same
            details. The extension hands these details to
            your open Soma tab, which saves them to your account so the AI and your other devices
            can use them. You can remove them any time in Settings → Integrations. Soma uses what
            the extension sends only to run Soma's own features for you. It does not sell it, share
            it with anyone else, or use it for advertising, and its use of this information follows
            the Chrome Web Store User Data Policy, including the Limited Use requirements.
          </li>
          <li>
            <strong>Course websites you import</strong> — when you paste a course site's schedule
            page, its text is sent to Anthropic to pick out the dated work. Only the items you choose
            to add are saved, as tasks.
          </li>
          <li>
            <strong>Google account data</strong> — Soma uses Google in two ways: signing in with
            Google, and connecting Google Calendar. Connecting a calendar requests read-only access
            to your calendar (<code>calendar.readonly</code>) and your Google email address
            (<code>userinfo.email</code>), so Soma can show your events around your study plan and
            tell connected accounts apart. Soma never creates, edits, or deletes calendar events.
            Google Calendar access and refresh tokens are stored server-side and are reachable only
            by our serverless functions. Section 5 explains how Google user data is used and
            Section 6 explains how it is protected.
          </li>
          <li>
            <strong>AI chats and memory</strong> — when you use AI features, your messages and the
            relevant context (courses, tasks, schedule, calendar events, Canvas assignments, and the
            text of documents you have uploaded) are sent to Anthropic to generate a response. Chats
            in the AI tab are saved to your account so you can come back to them, and you can delete
            them. Soma also keeps a short memory of lasting facts it learns from your messages, such
            as when you prefer to study, and a short note of each conversation (what was
            discussed, decided and planned) so it can recall them in later chats; you can
            review, edit and delete both in Settings → Memory. For each AI
            response, Soma records how many tokens it used and what it cost, but not what was said,
            so we can keep the service affordable.
          </li>
          <li>
            <strong>Voice input</strong> — dictation uses your browser's built-in speech
            recognition, and Soma receives only the resulting text. Depending on your browser, the
            audio may be processed by the browser's maker (for example, Google for Chrome) under that
            company's terms.
          </li>
          <li>
            <strong>Usage analytics</strong> — Soma uses Vercel Web Analytics to count page views.
            It records the page's path (never the rest of the address), the referring site, and your
            browser, operating system, device type, and country. It sets no cookies and does not
            identify you or link visits to your account.
          </li>
          <li>
            <strong>How you found Soma</strong> — your answer to "How did you hear about Soma?"
            during setup, if you give one, and the friend whose invite link you used, if there was
            one. It is kept with your account and deleted with it. Next to it, Soma keeps the date you first connected Canvas, first had a study block planned and first
            saved a study session, so we can see where new students get stuck. Those are dates only.
          </li>
          <li>
            <strong>School-team waitlist</strong> — if you join it, your school email, the school it
            belongs to, whether you have a Soma account, the code of a friend's invite link if one
            brought you, and when you joined. We email you a code to check the address, and use it only for the
            school competition. You don't need an account to join; to leave the list, contact us. When the
            competition runs, the time you study with Soma's timer is added to your school's total.
            Other people see only each school's total, once at least 5 people have joined it, and never
            your own time.
          </li>
          <li>
            <strong>Friends</strong> — if you use it, the username and name you pick, your friends,
            requests and anyone you blocked. Friends see your name, username, school team, and while your
            timer runs, the subject and for how long. They never see your tasks, grades, calendar or
            email, and you can stop sharing when you study at any time. Someone who types your whole
            username, or has your invite link, sees your name. Contacts you pick to invite stay on your
            device: Soma never receives them.
          </li>
          <li>
            <strong>Messages</strong> — if you use them, what you write to a friend and when. Only the two
            of you see it in Soma. Messages are stored on our servers and protected in transit and at rest,
            but not end-to-end encrypted. We don't read them, use them for ads, or give them to the AI. The
            exception is a message someone reports: we get a copy of it, with who wrote it and who reported it. Chat in a study room can be read by everyone who joins the room, and is
            deleted after the room empties.
          </li>
          <li>
            <strong>Study rooms</strong> — if you use them, people in the same room see your username,
            name, school and character, and your subject and study time if you share them. Your voice is
            sent only while your mic is on. If you turn your camera on, your face is read on your own
            device to move your character, and Soma also looks there for a phone, a book or a laptop, so your
            character does what you do. The room sees when you're on your phone. The picture and the
            measurements of your face stay on your device: only a few numbers saying how the character
            moves and which of those it is using are sent. The real picture is sent only if
            you choose to show it, and stops when you switch back, turn the camera off or leave. On another
            page of Soma, nobody in the room hears or sees you; if you come back to the room within two
            minutes, your mic and camera are on again as you left them. We don't
            record or keep voices, pictures or movements, but others in the room could record their own
            screen. If someone reports a person in a room, we keep who, the room's name, the reason and
            what was written, and we see who reported it.
          </li>
          <li>
            <strong>Email preference</strong> — whether you want study tips, new features and perks
            by email, and when you said yes or no. You choose during setup and can change it any time
            in Settings → Profile → Emails.
          </li>
          <li>
            <strong>Payment data</strong> — handled by Stripe. Starting a free trial requires a
            card, entered on Stripe's checkout page. Soma stores your subscription status and plan,
            never your card number.
          </li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>3. How we use your information</h2>
        <ul>
          <li>To provide, operate, and improve the Soma service.</li>
          <li>To process subscription payments and manage your account.</li>
          <li>To send transactional emails (account confirmation, waitlist codes, billing receipts).</li>
          <li>To email study tips, new features and perks, only if you opted in. Every such email will let you unsubscribe, and you can stop them in Settings.</li>
          <li>To provide AI-powered features by sending context to Anthropic.</li>
          <li>To respond to support and privacy requests.</li>
        </ul>
        <p>We do not sell your personal data to third parties.</p>
      </div>

      <div className={styles.section}>
        <h2>4. Third-party services</h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Service</th>
                <th>Purpose</th>
                <th>Data shared</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Supabase</td>
                <td>Authentication, database, and file storage</td>
                <td>Account credentials, profile details, app data, uploaded documents</td>
              </tr>
              <tr>
                <td>Anthropic</td>
                <td>AI responses and course-site import</td>
                <td>Chat messages, tasks, schedule and calendar context, uploaded document text, imported course pages</td>
              </tr>
              <tr>
                <td>Google</td>
                <td>Sign in with Google, Google Calendar (read-only)</td>
                <td>Google account identifier and email address, calendar events</td>
              </tr>
              <tr>
                <td>Vercel</td>
                <td>Hosting, API proxy, and page-view analytics</td>
                <td>Request data routed through serverless functions; page paths, referrer, browser, device type, and country</td>
              </tr>
              <tr>
                <td>Cloudflare</td>
                <td>Carrying voice, what characters do, and real cameras in study rooms</td>
                <td>Your voice, how your character moves and what it's using, and your camera picture, while you have them on, and your IP address. Not recorded.</td>
              </tr>
              <tr>
                <td>Resend</td>
                <td>Sending waitlist codes by email</td>
                <td>The school email you entered and the code</td>
              </tr>
              <tr>
                <td>Stripe</td>
                <td>Payment processing</td>
                <td>Name, email, billing details</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          Each of these providers has their own privacy policy. We encourage you to review them.
        </p>
      </div>

      <div className={styles.section}>
        <h2>5. Google user data and Limited Use</h2>
        <p>
          Soma connects to Google only after you explicitly grant permission, and only for the
          features described below. You can disconnect Google at any time in Settings, or revoke
          Soma's access from your{' '}
          <a
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noopener noreferrer"
          >
            Google Account permissions page
          </a>
          .
        </p>

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Scope requested</th>
                <th>Why Soma needs it</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>calendar.readonly</td>
                <td>
                  Read your existing calendar events so study blocks are placed around commitments
                  you already have. Soma never creates, edits, or deletes calendar events.
                </td>
              </tr>
              <tr>
                <td>userinfo.email</td>
                <td>
                  Know which Google account a calendar belongs to, so you can connect more than one
                  and disconnect each separately.
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3>Limited Use commitment</h3>
        <p>
          Soma's use and transfer of information received from Google APIs to any other app will
          adhere to the{' '}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noopener noreferrer"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. The use of raw or derived user data received
          from Google Workspace APIs will adhere to the Google User Data Policy, including the
          Limited Use requirements.
        </p>

        <h3>Artificial intelligence and machine learning</h3>
        <p>
          We do not use, transfer, or sell Google user data, whether raw, aggregated, or derived, to
          develop, train, improve, or personalize foundational or generalized artificial
          intelligence or machine learning models. This restriction applies to Soma and to every
          service provider we work with.
        </p>
        <p>
          When you ask Soma's AI to plan your time, your calendar events may be included as context
          so the plan works around them. They are sent to Anthropic's API for the sole purpose of
          producing the response you asked for. Under Anthropic's commercial terms, inputs and
          outputs submitted through its API are not used to train Anthropic's models. Soma does not
          send Google user data to any AI provider except in response to an action you take.
        </p>

        <h3>Human access</h3>
        <p>
          No Soma employee or contractor reads your Google user data. The only exceptions are the
          narrow cases permitted by the Limited Use requirements: where we have your explicit
          consent for a specific issue, where it is necessary for security purposes such as
          investigating abuse, or where we are required to do so by law.
        </p>

        <h3>No sale or advertising</h3>
        <p>
          We do not sell Google user data, and we do not use it for advertising, ad targeting,
          profiling, or credit assessment. We do not transfer it to data brokers, information
          resellers, or any other third party except the service providers listed in Section 4 that
          are strictly necessary to operate the features you use.
        </p>
      </div>

      <div className={styles.section}>
        <h2>6. How we protect your data</h2>
        <p>
          We apply the following technical and organizational safeguards to all personal data,
          including sensitive data obtained through Google APIs:
        </p>
        <ul>
          <li>
            <strong>Encryption in transit.</strong> All traffic between your browser, Soma, and
            every third-party API is encrypted using HTTPS with TLS 1.2 or higher. Soma is served
            strictly over HTTPS.
          </li>
          <li>
            <strong>Encryption at rest.</strong> Account and application data is stored with our
            infrastructure providers (Supabase and Vercel), which encrypt stored data and backups at
            rest using AES-256.
          </li>
          <li>
            <strong>OAuth token handling.</strong> Google Calendar refresh tokens are held
            server-side only. They are never sent to the browser, never written to local storage,
            and are accessible only to our serverless functions using a privileged key that is not
            present in client code.
          </li>
          <li>
            <strong>Access control.</strong> User data tables enforce row-level security, so a
            signed-in user can read and write only their own rows. Administrative credentials are
            restricted to server-side functions and are not shared.
          </li>
          <li>
            <strong>Least privilege on scopes.</strong> We request the narrowest Google scopes that
            support the features you use: read-only calendar access and your email address, nothing
            else.
          </li>
          <li>
            <strong>Authentication.</strong> Accounts are authenticated through Supabase Auth.
            Passwords are salted and hashed by the provider and are never stored or visible to us in
            plain text.
          </li>
          <li>
            <strong>Segregation and minimization.</strong> We collect only the data needed to
            deliver the feature you requested, and we do not combine Google user data with data from
            other sources to build profiles.
          </li>
          <li>
            <strong>Deletion on request.</strong> Disconnecting a Google Calendar removes its stored
            tokens.
            Deleting your account removes associated server-side data on the timeline described in
            Section 7.
          </li>
          <li>
            <strong>Incident response.</strong> If we become aware of a breach affecting your
            personal data, we will investigate promptly and notify affected users and any applicable
            regulator as required by law.
          </li>
        </ul>
        <p>
          No method of transmission or storage is completely secure, and we cannot guarantee
          absolute security. If you believe your account has been compromised, contact us
          immediately using the details on our{' '}
          <Link to="/contact">Contact page</Link>.
        </p>
      </div>

      <div className={styles.section}>
        <h2>7. Data retention</h2>
        <ul>
          <li>Account and server-side app data is retained until you delete your account.</li>
          <li>
            Messages to friends are kept until you delete them or either of you deletes their account.
            Deleting a message deletes it for both of you. We may keep the copy of a message that was reported,
            and reports about people in study rooms.
          </li>
          <li>
            Data cached in your browser (Canvas assignments, calendar events, local preferences) is
            kept until you clear your browser storage or use Settings → Clear local Soma data. So pages
            open at once, your browser also keeps what some of them showed last (your friends, team and
            plan, and who you wrote with, not what was written). Signing out clears that.
          </li>
          <li>
            After account deletion, server-side data is removed within 30 days. Backups may
            retain data for up to 90 days.
          </li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>8. Your rights</h2>
        <p>
          Depending on where you live, you may have the following rights regarding your personal
          data:
        </p>
        <ul>
          <li>
            <strong>Access</strong> — request a copy of the personal data we hold about you.
          </li>
          <li>
            <strong>Erasure</strong> — request deletion of your account and associated data. You
            can do this directly from Settings → Delete Account, or by contacting us.
          </li>
          <li>
            <strong>Portability</strong> — request your data in a portable format.
          </li>
          <li>
            <strong>Correction</strong> — request that inaccurate data be corrected.
          </li>
          <li>
            <strong>Opt-out of AI data processing</strong> — you can stop using AI features at any
            time to prevent further data being sent to Anthropic.
          </li>
        </ul>
        <p>
          California residents have additional rights under the CCPA, including the right to know
          what personal information is collected and the right to non-discrimination for exercising
          privacy rights. We do not sell personal information.
        </p>
        <p>
          To exercise any of these rights, contact us via the{' '}
          <Link to="/contact">Contact</Link> page.
        </p>
      </div>

      <div className={styles.section}>
        <h2>9. Children</h2>
        <p>
          Soma is not directed to children under the age of 13. We do not knowingly collect
          personal information from children under 13. If you believe a child under 13 has
          provided us personal information, please contact us and we will promptly delete it.
        </p>
      </div>

      <div className={styles.section}>
        <h2>10. Cookies and local storage</h2>
        <p>
          Soma uses your browser's local storage to keep you signed in (your Supabase session) and
          to cache your settings, courses, and imported Canvas and Google Calendar data so pages
          load quickly. Soma uses no advertising or tracking cookies.
        </p>
      </div>

      <div className={styles.section}>
        <h2>11. Changes to this policy</h2>
        <p>
          We may update this policy from time to time. If we make material changes, we will update
          the "Last updated" date and, where appropriate, notify you by email or in-app. Continued
          use of Soma after changes take effect constitutes acceptance of the revised policy.
        </p>
      </div>
    </div>
  );
}

function Terms() {
  return (
    <div className={styles.body}>
      <div className={styles.section}>
        <p>
          These Terms of Service ("Terms") govern your use of Soma. By creating an account or
          using Soma, you agree to these Terms. If you do not agree, do not use Soma.
        </p>
      </div>

      <div className={styles.divider} />

      <div className={styles.section}>
        <h2>1. Eligibility</h2>
        <p>
          You must be at least 13 years old to use Soma. By using Soma, you represent that you
          meet this requirement and that you are using only accounts and credentials you are
          authorized to access.
        </p>
      </div>

      <div className={styles.section}>
        <h2>2. Your account</h2>
        <ul>
          <li>You are responsible for keeping your credentials secure.</li>
          <li>You are responsible for all activity that occurs under your account.</li>
          <li>
            Contact us right away through the <Link to="/contact">Contact</Link> page if you
            believe your account has been compromised.
          </li>
          <li>
            You may not share your account with others or create accounts on behalf of third
            parties without their consent.
          </li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>3. Free tier and Soma Premium</h2>
        <p>
          Soma has a free tier that includes the dashboard, Canvas sync, the calendar, documents,
          insights, tasks and automatic scheduling (which follows your settings and uses no AI),
          and the focus timer. AI features require <strong>Soma Premium</strong>,
          available at <strong>{MONTHLY_PRICE} USD per month</strong> or{' '}
          <strong>{SEMESTER_PRICE} USD every 4 months</strong> ({SEMESTER_PER_MONTH}/mo).
          Soma Premium begins with a <strong>{TRIAL_DAYS}-day free trial</strong>. Starting the trial
          requires a payment method, and each account can have one free trial. If you cancel before
          the trial ends you are not charged; otherwise your first payment is taken when the trial
          ends, and your subscription renews automatically on your chosen billing cycle until you
          cancel. Soma Premium includes a monthly amount of AI use that resets on your billing
          date, and the trial includes a smaller amount; when it is used up, AI features pause
          until the reset, and subscribers can buy a one-time top-up ({TOPUP_PRICE} USD) that
          adds more until then. See our <Link to="/billing">Billing & Subscription</Link> page for full details.
          Showing your real camera in a study room may be free or part of Soma Premium; Soma tells
          you which before your camera is shown.
        </p>
      </div>

      <div className={styles.section}>
        <h2>4. Refunds</h2>
        <p>
          See our <Link to="/refund">Refund Policy</Link> for eligibility and how to request a
          refund.
        </p>
      </div>

      <div className={styles.section}>
        <h2>5. Price changes</h2>
        <p>
          We will give you at least 30 days' notice before any price increase, via the email
          address on your account. If you do not cancel before the price change takes effect,
          you agree to the new price.
        </p>
      </div>

      <div className={styles.section}>
        <h2>6. Acceptable use</h2>
        <p>You agree not to:</p>
        <ul>
          <li>Use Soma for any unlawful purpose or in violation of any applicable laws.</li>
          <li>
            Access Canvas, Google, or any other service through Soma using credentials you are
            not authorized to use.
          </li>
          <li>
            Reverse-engineer, decompile, or attempt to extract the source code of Soma (beyond
            what is publicly available on GitHub under its license).
          </li>
          <li>
            Interfere with or disrupt Soma's infrastructure, servers, or networks.
          </li>
          <li>
            Use automated means (scrapers, bots) to access or interact with Soma without
            permission.
          </li>
          <li>
            Bully, threaten or harass anyone, or send them sexual, hateful or illegal content, spam or
            scams, in messages, study rooms (by voice and camera too) or your username.
          </li>
          <li>
            Record or share other people's voice or camera from a study room without their permission.
          </li>
        </ul>
        <p>
          You can report a message or block someone from the message itself. In a study room you can report
          or block anyone from the People tab, and remove people from a room you opened. We may remove messages and
          suspend accounts that break these rules.
        </p>
      </div>

      <div className={styles.section}>
        <h2>7. Intellectual property</h2>
        <p>
          Soma and its original content, features, and design are owned by or licensed to the
          Soma project. Your data — tasks, schedules, notes — remains yours. You grant Soma a
          limited license to store and process your data solely for the purpose of providing the
          service.
        </p>
      </div>

      <div className={styles.section}>
        <h2>8. Third-party services</h2>
        <p>
          Soma integrates with Canvas (through your calendar link or the Soma for Canvas extension), Google (sign-in and Google Calendar),
          Anthropic (AI), Supabase, Vercel, Cloudflare (study rooms), and Stripe. Use of those services is subject to their
          own terms. Soma is not responsible for the availability, accuracy, or actions of
          third-party services.
        </p>
        <p>
          Soma's use and transfer of information received from Google APIs to any other app will
          adhere to the{' '}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noopener noreferrer"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. The use of raw or derived user data received
          from Google Workspace APIs will adhere to the Google User Data Policy, including the
          Limited Use requirements. We do not use Google user data to train or improve generalized
          or foundational AI or machine learning models. See Section 5 of our{' '}
          <Link to="/privacy">Privacy Policy</Link> for full details.
        </p>
      </div>

      <div className={styles.section}>
        <h2>9. Disclaimer of warranties</h2>
        <div className={styles.highlight}>
          Soma is provided "as is" and "as available" without warranties of any kind, either
          express or implied, including but not limited to warranties of merchantability, fitness
          for a particular purpose, or non-infringement. Soma does not warrant that the service
          will be uninterrupted, error-free, or that AI-generated content or automatically
          scheduled study times will be accurate, complete, or current. You are solely responsible for verifying academic deadlines,
          grades, and requirements in your school's official systems.
        </div>
      </div>

      <div className={styles.section}>
        <h2>10. Limitation of liability</h2>
        <div className={styles.highlight}>
          To the maximum extent permitted by applicable law, Soma and its owners, contributors,
          and service providers shall not be liable for any indirect, incidental, special,
          consequential, or punitive damages — including but not limited to missed academic
          deadlines, lost data, or reliance on AI-generated output — even if advised of the
          possibility of such damages. In no event shall Soma's total liability to you for all
          claims exceed the greater of (a) the amount you paid to Soma in the 12 months preceding
          the claim, or (b) $10 USD.
        </div>
      </div>

      <div className={styles.section}>
        <h2>11. Indemnification</h2>
        <p>
          You agree to indemnify and hold harmless Soma and its contributors from any claims,
          damages, or expenses (including reasonable legal fees) arising from your use of the
          service, your violation of these Terms, or your violation of any third party's rights.
        </p>
      </div>

      <div className={styles.section}>
        <h2>12. Account termination</h2>
        <p>
          You may delete your account at any time from Settings → Delete Account. We reserve the
          right to suspend or terminate accounts that violate these Terms, with or without notice.
          Upon termination, your access ends and your data is deleted in accordance with our{' '}
          <Link to="/privacy">Privacy Policy</Link>.
        </p>
      </div>

      <div className={styles.section}>
        <h2>13. Changes to these Terms</h2>
        <p>
          We may update these Terms from time to time. We will notify you of material changes via
          the email on your account at least 14 days before the changes take effect. Continued use
          after that date constitutes acceptance of the revised Terms.
        </p>
      </div>

      <div className={styles.section}>
        <h2>14. Governing law</h2>
        <p>
          These Terms are governed by and construed in accordance with the laws of the State of
          California, without regard to its conflict of law provisions. Any disputes arising under
          these Terms shall be resolved in the courts of California.
        </p>
      </div>

      <div className={styles.section}>
        <h2>15. Severability</h2>
        <p>
          If any provision of these Terms is found to be unenforceable, the remaining provisions
          will remain in full force and effect.
        </p>
      </div>
    </div>
  );
}

function Billing() {
  return (
    <div className={styles.body}>
      <div className={styles.section}>
        <p>
          Everything you need to know about how Soma billing works, what you're charged for, and
          how to manage your subscription.
        </p>
      </div>

      <div className={styles.divider} />

      <div className={styles.section}>
        <h2>Free tier and Soma Premium</h2>
        <p>
          Soma has a <strong>free tier</strong> that includes the dashboard, Canvas sync, the
          calendar, documents, insights, tasks and automatic scheduling (which follows your
          settings and uses no AI), and the focus timer.{' '}
          <strong>AI features</strong> (Ask Soma, AI planning, AI task generation, and importing
          deadlines from a course site) require <strong>Soma Premium</strong>. Showing your real
          camera in a study room may be free or part of Soma Premium; Soma tells you which before
          your camera is shown.
        </p>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Plan</th>
                <th>Price</th>
                <th>Equivalent</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Monthly</td>
                <td>{MONTHLY_PRICE} / month</td>
                <td>—</td>
              </tr>
              <tr>
                <td>4 months</td>
                <td>{SEMESTER_PRICE} / 4 months</td>
                <td>{SEMESTER_PER_MONTH} / month (save {SEMESTER_SAVINGS})</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className={styles.section}>
        <h2>Free trial</h2>
        <p>
          Soma Premium begins with a <strong>{TRIAL_DAYS}-day free trial</strong>. You will not be charged
          during the trial period. A valid payment method is required to start the trial. If you
          cancel before the trial ends, you will not be charged. Otherwise your first payment is
          taken automatically when the trial ends. Each account is eligible for one free trial.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Billing cycle and auto-renewal</h2>
        <p>
          Your subscription begins on the day your free trial ends and renews automatically at
          the end of each billing period — monthly or every 4 months,
          depending on the plan you chose at checkout. You will be charged to the payment method
          on file at the start of each renewal period.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Monthly AI use and top-ups</h2>
        <p>
          Each Soma Premium month includes an amount of AI use, shown in the app as a percentage
          under the chat box and in <strong>Settings → Subscription</strong>. It resets every
          month on your billing date (on the 4-month plan, on the same day each month). The free
          trial includes a smaller amount for its 7 days. When it is used up, asking Soma pauses
          until the reset; your plan, timer, calendar and everything else keep working.
        </p>
        <p>
          Subscribers can buy a one-time top-up for <strong>{TOPUP_PRICE} USD</strong>, which adds
          more AI use until your next reset. Top-ups are charged once, do not renew, and do not
          carry over past the reset.
        </p>
      </div>

      <div className={styles.section}>
        <h2>How to cancel</h2>
        <p>
          You can cancel at any time from <strong>Settings → Subscription → Manage
          subscription</strong>, including during your free trial. Cancelling during the trial
          means you are never charged. Otherwise cancellation takes effect at the end of your
          current billing period, and you keep AI access until then. No partial refunds are issued for unused time in a billing
          period unless you qualify under our <Link to="/refund">Refund Policy</Link>.
        </p>
      </div>

      <div className={styles.section}>
        <h2>What happens when you cancel</h2>
        <ul>
          <li>Your access to AI features continues until the end of the paid period.</li>
          <li>
            After that, your account reverts to the free tier. Your data (todos, schedule, settings)
            is fully retained — you keep access to all free features.
          </li>
          <li>You can resubscribe at any time to restore AI access.</li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>Failed payments</h2>
        <ul>
          <li>If a payment fails, Stripe retries it automatically over the following days.</li>
          <li>
            You will receive an email asking you to update your payment method.
          </li>
          <li>
            While a payment is overdue, access is suspended until you update your payment method
            from <strong>Settings → Subscription</strong>.
          </li>
        </ul>
      </div>

      <div className={styles.section}>
        <h2>Price changes</h2>
        <p>
          If we change the subscription price, we will notify you by email at least 30 days in
          advance. You can cancel before the new price takes effect if you do not wish to continue
          at the new rate.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Taxes</h2>
        <p>
          Prices are shown in US dollars. Soma does not currently add sales tax or VAT at checkout.
          If your bank converts the charge to another currency, it may add its own fees.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Payment processor</h2>
        <p>
          Payments are processed by <strong>Stripe</strong>. Soma does not store your card
          number, CVV, or full billing details. Stripe's privacy policy governs how your payment
          data is handled.
        </p>
      </div>
    </div>
  );
}

function Refund() {
  return (
    <div className={styles.body}>
      <div className={styles.section}>
        <p>
          We want you to feel confident trying Soma. This policy explains when and how refunds are
          issued.
        </p>
      </div>

      <div className={styles.divider} />

      <div className={styles.section}>
        <h2>7-day refund for new subscribers</h2>
        <p>
          If you subscribe and decide Soma isn't right for you, you can request a full refund
          within <strong>7 days of your first payment</strong>. This applies to your first
          subscription payment only.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Top-ups</h2>
        <p>
          If you bought a top-up by mistake, contact us within 7 days of the purchase and we will
          refund it as long as none of the added AI use has been used.
        </p>
      </div>

      <div className={styles.section}>
        <h2>How to request a refund</h2>
        <p>
          Contact us via the <Link to="/contact">Contact</Link> page with the subject "Refund
          Request" and include the email address on your account and the date of the charge. We
          will process eligible refunds within 5 business days.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Renewals</h2>
        <p>
          Refunds are not issued for subsequent billing renewals (monthly or 4-month). If you no
          longer want to be charged, cancel your subscription before your next billing date from{' '}
          <strong>Settings → Subscription</strong>.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Exceptions</h2>
        <p>
          If you were charged due to a technical error on our end (e.g., you were billed after
          cancelling), contact us and we will make it right regardless of the 7-day window.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Chargebacks</h2>
        <p>
          We encourage you to contact us before filing a chargeback with your bank. Filing a
          chargeback without contacting us first may result in immediate account suspension while
          the dispute is resolved.
        </p>
      </div>
    </div>
  );
}

function DataDeletion() {
  return (
    <div className={styles.body}>
      <div className={styles.section}>
        <p>
          You can remove your data from Soma at any time. There are two types of data: local data
          stored in your browser, and server-side data stored in our database.
        </p>
      </div>

      <div className={styles.divider} />

      <div className={styles.section}>
        <h2>Delete local browser data</h2>
        <p>
          Go to <strong>Settings → Clear local Soma data</strong>. This removes:
        </p>
        <ul>
          <li>Cached Canvas assignments and your Canvas feed link</li>
          <li>Canvas details the Soma for Canvas extension synced to this browser</li>
          <li>Cached Google Calendar events</li>
          <li>Local app preferences and theme settings</li>
          <li>
            Courses that came from Canvas. These are removed from your account too, not just this
            browser; courses you added yourself are kept.
          </li>
        </ul>
        <p>This cannot be undone.</p>
      </div>

      <div className={styles.section}>
        <h2>Delete your account and server-side data</h2>
        <p>
          Go to <strong>Settings → Delete Account</strong>. This permanently deletes:
        </p>
        <ul>
          <li>Your Soma account (email, authentication credentials) and profile details</li>
          <li>Your courses, reading lists and progress, grades you entered, tasks and their details, your brain dump list, planned sessions, and study time records</li>
          <li>Saved AI chats, AI memory, and AI usage records</li>
          <li>Documents you uploaded, including the files themselves</li>
          <li>Google Calendar connections and their stored tokens</li>
          <li>Your Canvas calendar link, and Canvas details synced by the Soma for Canvas extension</li>
          <li>App settings and preferences stored on our servers</li>
          <li>Your invite link, the friends who joined with it, free weeks earned, and messages you sent the developer</li>
          <li>How you found Soma (your setup answer), the dates you first used Canvas, a plan and the timer, and your email preference</li>
          <li>Your place on the school-team waitlist, if you joined it</li>
          <li>Your username, friends, friend requests and blocks</li>
          <li>Your conversations with friends, for both of you, and what you wrote in study rooms</li>
          <li>Which study room you are in, your room invites, rooms you were removed from, and reports about you</li>
        </ul>
        <p>
          If you have an active subscription or free trial, it is cancelled first, so you are not
          charged again.
        </p>
        <p>
          Deletion is processed immediately. Server-side records are removed within 30 days.
          Database backups may retain data for up to 90 days before they are overwritten.
        </p>
      </div>

      <div className={styles.section}>
        <h2>What is not deleted</h2>
        <p>
          Deleting your Soma account does not remove your data from Canvas, Google, or your school,
          and Stripe keeps its own records of past payments as the law requires. To revoke Soma's
          access to Google Calendar, visit your{' '}
          <a
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noopener noreferrer"
          >
            Google account permissions
          </a>{' '}
          and remove Soma. To stop Canvas syncing, disconnect your Canvas link and each Canvas
          site in Settings → Integrations, and remove the Soma for Canvas extension in Chrome.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Request deletion by contact</h2>
        <p>
          If you cannot access the app to delete your account, contact us via the{' '}
          <Link to="/contact">Contact</Link> page with your account email address. We will process
          the request within 30 days.
        </p>
      </div>
    </div>
  );
}

function Contact() {
  return (
    <div className={styles.body}>
      <div className={styles.section}>
        <p>For any questions, support requests, or feedback, reach us at:</p>
        <p><a href="mailto:somastudyapp@gmail.com">somastudyapp@gmail.com</a></p>
      </div>
    </div>
  );
}

function AiDisclaimer() {
  return (
    <div className={styles.body}>
      <div className={styles.section}>
        <p>
          Soma's AI features are powered by <strong>Anthropic's Claude</strong>. This page
          explains what data is sent to Anthropic and the limitations of AI-generated content.
        </p>
      </div>

      <div className={styles.divider} />

      <div className={styles.section}>
        <h2>What data is sent to Anthropic</h2>
        <p>When you use Ask Soma or the AI tab, Soma may include the following as context:</p>
        <ul>
          <li>Your chat messages (typed or dictated)</li>
          <li>Your courses, tasks, planned study sessions, and reading-list progress</li>
          <li>Your Google Calendar events, if you have connected a calendar</li>
          <li>Canvas assignments and due dates</li>
          <li>The text of documents you have uploaded to Documents</li>
          <li>Your availability settings (school, work, and personal hours)</li>
          <li>What Soma remembers about how you work (AI memory)</li>
        </ul>
        <p>
          When you import deadlines from a course site, the text of the page you paste is sent too,
          so the AI can pick out the dated work.
        </p>
        <p>
          This context is sent to Anthropic's API to generate a response. Anthropic's use of this
          data is governed by{' '}
          <a href="https://www.anthropic.com/privacy" target="_blank" rel="noopener noreferrer">
            Anthropic's Privacy Policy
          </a>
          .
        </p>
      </div>

      <div className={styles.section}>
        <h2>Limitations of AI output</h2>
        <div className={styles.highlight}>
          AI-generated content may be inaccurate, incomplete, or outdated. Do not rely on Soma's
          AI as the sole source for academic deadlines, grades, assignment requirements, or
          official school communications. Always verify critical information in Canvas, Google
          Calendar, or your school's official systems.
        </div>
      </div>

      <div className={styles.section}>
        <h2>Opting out</h2>
        <p>
          AI features are optional. If you prefer not to send data to Anthropic, don't use Ask Soma,
          the AI tab, or course-site import. Every other Soma feature works without them.
          Automatic task scheduling (the Tasks page, and study sittings Soma places and moves for
          work that is due) follows fixed rules and your Scheduling settings. It uses no AI and
          sends nothing to Anthropic. You can
          review or delete what Soma remembers about you in Settings.
        </p>
      </div>

      <div className={styles.section}>
        <h2>Voice input</h2>
        <p>
          When you use voice input, your speech is converted to text by your browser's built-in
          speech recognition. Soma and Anthropic never receive the audio, only the resulting text,
          which is sent like a typed message. Depending on your browser, the audio may be processed
          by the browser's maker (for example, Google for Chrome). AI responses may be read aloud
          by your browser's built-in text-to-speech.
        </p>
      </div>

      <div className={styles.section}>
        <h2>AI model</h2>
        <p>
          Soma uses Claude Sonnet and Claude Haiku via the Anthropic API, depending on the
          task. The models may change as newer versions become available.
        </p>
      </div>
    </div>
  );
}

const CONFIG: Record<
  LegalType,
  { title: string; component: () => ReactElement }
> = {
  privacy:       { title: 'Privacy Policy',          component: Privacy       },
  terms:         { title: 'Terms of Service',         component: Terms         },
  billing:       { title: 'Billing & Subscription',   component: Billing       },
  refund:        { title: 'Refund Policy',            component: Refund        },
  'data-deletion': { title: 'Data Deletion',          component: DataDeletion  },
  contact:       { title: 'Contact',                  component: Contact       },
  ai:            { title: 'AI Disclaimer',            component: AiDisclaimer  },
};

export default function LegalPage({ type }: { type: LegalType }) {
  const config = CONFIG[type];
  const [backTo, setBackTo] = useState('/');

  useEffect(() => {
    const prev = document.title;
    document.title = `${config.title} | Soma`;
    return () => { document.title = prev; };
  }, [config.title]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setBackTo('/dashboard');
    });
  }, []);

  const Content = config.component;

  return (
    <div className={styles.wrap}>
      <div className={styles.topbar}>
        <Link to={backTo} className={styles.wordmark}>Soma</Link>
        <Link to={backTo} className={styles.back}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 2L4 7l5 5" />
          </svg>
          Back
        </Link>
      </div>
      <div className={styles.page}>
        <div className={styles.header}>
          <h1 className={styles.title}>{config.title}</h1>
          <p className={styles.updated}>Last updated: {UPDATED[type] ?? UPDATED_DEFAULT}</p>
        </div>
        <Content />
      </div>
    </div>
  );
}
