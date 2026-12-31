import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { friendlyError, passwordError, TAKEN } from '../../lib/errors';
import { pendingCode } from '../../lib/referrals';
import { shake } from '../../lib/typo';
import { Doing, useMoment } from '../shared/Motion';
import styles from './AuthScreen.module.css';

/** The address itself is what's wrong: another one can work. */
const WRONG_EMAIL = new Set(['email_address_invalid', 'validation_failed', 'user_already_exists', 'email_exists']);

export default function AuthScreen({ initialMode = 'login' }: { initialMode?: 'login' | 'signup' }) {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // An email that may need its confirmation link sent again (sign-up, or a log-in before confirming).
  const [resendTo, setResendTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false), [resent, sayResent] = useMoment();
  const fields = useRef<HTMLDivElement>(null), emailBox = useRef<HTMLInputElement>(null);

  async function handleGoogleAuth() {
    setGoogleLoading(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) {
      setError(friendlyError('auth'));
      setGoogleLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    if (mode === 'reset') {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/settings`,
      });
      if (error) { setError(passwordError(error.code) ?? friendlyError('auth')); if (WRONG_EMAIL.has(error.code ?? '')) shake(emailBox.current); }
      else setNotice('Check your email for a link to set your password.');
    } else if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error?.code === 'email_not_confirmed') {
        setError('Confirm your email first: open the link we sent you.');
        setResendTo(email);
      } else if (error?.code === 'invalid_credentials') { shake(fields.current); setError('That email and password don’t match. If you signed up with Google, use the button above, or set a password with the link here.'); }
      else if (error) setError(friendlyError('general'));
    } else {
      // The confirmation link comes back to this site (not Supabase's Site URL),
      // carrying the invite code, so a friend who confirms on another device or
      // in their mail app's browser still counts (referrals.ts).
      const ref = pendingCode();
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/dashboard${ref ? `?ref=${ref}` : ''}`,
          data: ref ? { ref } : undefined,
        },
      });
      if (error) { setError(passwordError(error.code) ?? friendlyError('auth')); if (WRONG_EMAIL.has(error.code ?? '')) shake(emailBox.current); }
      // With email confirmation on, an address that already has an account comes
      // back as a user with no identities, and no email is sent.
      else if (data.user && data.user.identities?.length === 0) { setError(TAKEN); shake(emailBox.current); }
      else if (!data.session) {
        setNotice(`We sent a confirmation link to ${email}. Open it to finish signing up (check spam too).`);
        setResendTo(email);
      }
    }

    setLoading(false);
  }

  async function resend() {
    if (!resendTo) return;
    setResending(true);
    setError(null);
    const ref = pendingCode();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: resendTo,
      options: { emailRedirectTo: `${window.location.origin}/dashboard${ref ? `?ref=${ref}` : ''}` },
    });
    if (error) setError(passwordError(error.code) ?? 'Couldn’t send the email. Please try again in a minute.');
    else { setNotice(`Sent again to ${resendTo}. It can take a minute; check spam too.`); sayResent(); }
    setResending(false);
  }

  function switchMode(next: 'login' | 'signup' | 'reset') {
    setMode(next);
    setError(null);
    setNotice(null);
    setResendTo(null);
  }

  const isReset = mode === 'reset';

  return (
    <div className={styles.wrap}>
      <div className={styles.stage}>
        <a href="/" className={styles.brandPanel}>
          <div className={styles.brandMockWindow}>
            <div className={styles.brandMockDots}>
              <span /><span /><span />
            </div>
            <div className={styles.brandMockRow}>
              <div className={styles.brandMockBlock} style={{ background: 'oklch(85% 0.06 265)' }} />
            </div>
            <div className={styles.brandMockRow}>
              <div className={styles.brandMockBlock} style={{ background: 'oklch(88% 0.07 90)', width: '70%' }} />
            </div>
            <div className={styles.brandMockRow}>
              <div className={styles.brandMockBlock} style={{ background: 'oklch(87% 0.06 155)', width: '55%' }} />
            </div>
          </div>
          <div className={styles.brandCopy}>
            <div className={styles.brandWordmark}>
              soma
            </div>
            <p className={styles.brandTagline}>
              Connect Canvas, get a plan for the day, and know what's next — free to use, no credit card required.
            </p>
          </div>
        </a>

        <div className={styles.card}>
          <a href="/" className={styles.wordmark}>
            soma
          </a>

          <div className={styles.heading}>
            {mode === 'login' && 'Welcome back'}
            {mode === 'signup' && 'Create your account'}
            {isReset && 'Reset your password'}
          </div>

          {isReset ? (
            <p className={styles.resetHint}>
              Enter the email on your account and we’ll send you a link to set a password. It works for accounts made with Google too.
            </p>
          ) : (
            <>
              <button
                className={styles.googleBtn}
                type="button"
                onClick={handleGoogleAuth}
                disabled={googleLoading || loading}
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                  <path d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z" fill="#4285F4"/>
                  <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z" fill="#34A853"/>
                  <path d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z" fill="#FBBC05"/>
                  <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z" fill="#EA4335"/>
                </svg>
                {googleLoading ? 'Redirecting…' : `Continue with Google`}
              </button>

              <div className={styles.divider}>
                <span className={styles.dividerLine} />
                <span className={styles.dividerText}>or</span>
                <span className={styles.dividerLine} />
              </div>
            </>
          )}

          <form className={styles.form} onSubmit={handleSubmit}>
            <div ref={fields} className={styles.fields}>
              <input
                className={styles.input}
                ref={emailBox}
                type="email"
                placeholder="Email"
                autoComplete="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
              />
              {!isReset && (
                <input
                  className={styles.input}
                  type="password"
                  placeholder="Password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                />
              )}
            </div>

            {mode === 'login' && (
              <button
                type="button"
                className={styles.forgotLink}
                onClick={() => switchMode('reset')}
              >
                Forgot password, or never set one?
              </button>
            )}

            {error && <p className={styles.error} role="alert">{error}</p>}
            {notice && <p className={styles.notice} role="status">{notice}</p>}
            {resendTo && (
              <button type="button" className={styles.resendLink} onClick={resend} disabled={resending}>
                <Doing busy={resending} working="Sending…" done={resent} worked="Sent">Resend confirmation email</Doing>
              </button>
            )}

            <button className={styles.submitBtn} type="submit" disabled={loading || googleLoading}>
              <Doing busy={loading} working={mode === 'login' ? 'Logging in…' : isReset ? 'Sending…' : 'Creating it…'}>{mode === 'login' ? 'Log in' : isReset ? 'Send reset link' : 'Create account'}</Doing>
            </button>

            {mode === 'signup' && (
              <p className={styles.consent}>
                By creating an account you agree to our{' '}
                <Link to="/terms" className={styles.consentLink}>Terms of Service</Link>
                {' '}and{' '}
                <Link to="/privacy" className={styles.consentLink}>Privacy Policy</Link>.
              </p>
            )}
          </form>

          <p className={styles.toggle}>
            {isReset ? (
              <button type="button" className={styles.toggleLink} onClick={() => switchMode('login')}>
                Back to log in
              </button>
            ) : (
              <>
                {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
                <button
                  type="button"
                  className={styles.toggleLink}
                  onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}
                >
                  {mode === 'login' ? 'Sign up' : 'Log in'}
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
