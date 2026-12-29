/// <reference types="node" />
// The school-team waitlist (/team, school_waitlist_migration.sql). Anyone can
// join with a school email, signed in or not: Soma emails a 6-digit code and
// the row is saved once the code comes back. The time limits live in the
// database functions, so they hold across servers; api/_rateLimit.ts only
// slows one address down.
//
// Email goes out through Resend (RESEND_API_KEY in Vercel). Without the key or
// the migration, every step answers not_set_up.
//
// Lives inside api/stripe.ts as actions: the project is at Vercel's
// 12-function limit.
import { createHmac, randomInt } from 'node:crypto';

const FROM = 'Soma <team@somastudy.app>';

const notSetUp = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST202' || e.code === 'PGRST205' || e.code === '42883' || e.code === '42P01' || /schema cache|does not exist/i.test(e.message ?? ''));

// Everyday inboxes: a real address, but it says nothing about a school.
const PERSONAL = /^((gmail|googlemail|icloud|me|mac|aol|proton|protonmail|pm|gmx|zoho|hey|fastmail|mail|qq|163|126|naver|duck|comcast|att|verizon|sbcglobal)\.(com|net|me)|(yahoo|ymail|outlook|hotmail|live|msn|gmx|yandex)\.[a-z.]{2,6})$/;

// Domains only schools can hold: .edu, and .edu.xx / .ac.xx abroad.
const ACADEMIC = /\.(edu|(edu|ac)\.[a-z]{2})$/;

/** The address as saved, one per inbox: lowercase, without a "+tag". Null when it isn't an email address. */
export function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = /^([a-z0-9._%'-]+)(?:\+[a-z0-9._%'+-]*)?@((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})$/.exec(raw.trim().toLowerCase());
  if (!m || m[1].length > 64) return null;
  const email = `${m[1]}@${m[2]}`;
  return email.length <= 254 ? email : null;
}

/** The school an address counts for: cs.berkeley.edu is berkeley.edu. Null for everyday inboxes. */
export function schoolOf(email: string): string | null {
  const host = email.slice(email.indexOf('@') + 1);
  if (PERSONAL.test(host)) return null;
  const abroad = /[^.]+\.(edu|ac)\.[a-z]{2}$/.exec(host);
  if (abroad) return abroad[0];
  const us = /[^.]+\.edu$/.exec(host);
  return us ? us[0] : host;
}

const tag = (v: unknown) => {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return /^[a-z0-9._-]{1,64}$/.test(t) ? t : null;
};

const hash = (secret: string, email: string, code: string) => createHmac('sha256', secret).update(`school-team:${email}:${code}`).digest('hex');

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export function codeEmail(to: string, code: string) {
  const text = `Your code is ${code}\n\nType it on the Soma page to join your school's team. It works for 10 minutes.\n\nIf you didn't ask for this, you can ignore this email. Nothing happens without the code.`;
  return {
    from: FROM,
    to: [to],
    subject: `${code} is your Soma code`,
    text,
    html: `<div style="font-family:'DM Sans',-apple-system,Segoe UI,sans-serif;font-size:16px;line-height:1.5;color:#1b1f2a;max-width:440px;padding:24px"><p style="margin:0 0 8px">Your code is</p><p style="margin:0 0 20px;font-size:36px;font-weight:600;letter-spacing:6px">${code}</p><p style="margin:0 0 20px">Type it on the Soma page to join your school’s team. It works for 10 minutes.</p><p style="margin:0;font-size:14px;color:#5a6072">If you didn’t ask for this, you can ignore this email. Nothing happens without the code.</p></div>`,
  };
}

type Out = { status: number; body: Record<string, unknown> };
const NOT_OPEN: Out = { status: 503, body: { error: 'not_set_up' } };
const BAD_EMAIL: Out = { status: 400, body: { error: 'That doesn’t look like an email address. Check it and try again.' } };
const NOT_SCHOOL: Out = { status: 400, body: { error: 'That’s a personal address. Use the email your school gave you.' } };

export async function sendTeamCode(
  admin: any, raw: Record<string, unknown>, secret: string,
  fetchImpl: typeof fetch = fetch, key = process.env.RESEND_API_KEY ?? '', code = newCode(),
): Promise<Out> {
  const email = cleanEmail(raw.email);
  if (!email) return BAD_EMAIL;
  if (!schoolOf(email)) return NOT_SCHOOL;
  if (!key) return NOT_OPEN;

  const { data, error } = await admin.rpc('school_waitlist_start', { p_email: email, p_code_hash: hash(secret, email, code) });
  if (notSetUp(error)) return NOT_OPEN;
  if (error) { console.error('[team] start:', error.code); return { status: 503, body: { error: 'Couldn’t send the code. Please try again.' } }; }
  // One went out moments ago (a double tap, a reload): that code still works.
  if (data === 'wait') return { status: 200, body: { sent: true, email } };
  if (data === 'limit') return { status: 429, body: { error: 'We’ve sent this address several codes today. Check your spam folder, or try again tomorrow.' } };
  if (data !== 'send') return { status: 429, body: { error: 'A lot of people are joining right now. Try again in a few minutes.' } };

  try {
    const r = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(codeEmail(email, code)),
      signal: AbortSignal.timeout(8000),
    });
    if (r.ok) return { status: 200, body: { sent: true, email } };
    console.error('[team] email service answered', r.status);
  } catch (err: any) {
    console.error('[team] email service not reached:', err?.name);
  }
  return { status: 502, body: { error: 'Couldn’t send the email. Try again in a minute.' } };
}

export async function joinTeam(admin: any, userId: string | null, raw: Record<string, unknown>, secret: string): Promise<Out> {
  const email = cleanEmail(raw.email);
  if (!email) return BAD_EMAIL;
  const school = schoolOf(email);
  if (!school) return NOT_SCHOOL;
  const code = typeof raw.code === 'string' ? raw.code.replace(/\D/g, '') : '';
  if (code.length !== 6) return { status: 400, body: { error: 'The code is 6 digits.' } };

  const { data, error } = await admin.rpc('school_waitlist_finish', {
    p_email: email, p_code_hash: hash(secret, email, code), p_school: school,
    p_user_id: userId, p_utm_source: tag(raw.utmSource), p_referral_code: tag(raw.ref),
  });
  if (notSetUp(error)) return NOT_OPEN;
  if (data === 'joined') return { status: 200, body: { joined: true, school } };
  if (data === 'wrong') return { status: 400, body: { error: 'That code doesn’t match. Check the newest email from us.' } };
  if (data === 'expired') return { status: 410, body: { error: 'That code has run out. Send a new one.' } };
  console.error('[team] finish:', error?.code);
  return { status: 503, body: { error: 'Couldn’t check the code. Please try again.' } };
}

/** Schools with 10 or more people. Only domains a school can hold are shown, so nobody can put words of their own on the landing page. */
export async function teamCounts(admin: any): Promise<Out> {
  const { data, error } = await admin.rpc('school_waitlist_counts');
  if (notSetUp(error)) return NOT_OPEN;
  if (error) return { status: 503, body: { error: 'Couldn’t load the counts.' } };
  const schools = ((data ?? []) as { school: string; people: number }[])
    .filter(s => s.people >= 10 && ACADEMIC.test(`.${s.school}`)).map(s => ({ school: s.school, people: s.people }));
  return { status: 200, body: { schools } };
}
