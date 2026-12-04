/**
 * A length the student types, in minutes, or null when it isn't one.
 * Takes "45m", "45 min", "1h", "1h30", "1h 30m", "1:30", "1.5h", "2 hours".
 * A bare number is hours up to 12 or with a decimal ("2", "1.5"), else minutes ("45", "90").
 */
export function parseDuration(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/,/g, '.').replace(/\s+left$/, '');
  if (!s) return null;
  let m = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  if (m) return whole(+m[1] * 60 + +m[2]);
  m = /^(\d+(?:\.\d+)?|\.\d+)$/.exec(s);
  if (m) { const n = +m[1]; return whole(m[1].includes('.') || n <= 12 ? n * 60 : n); }
  m = /^(?:(\d+(?:\.\d+)?|\.\d+)\s*(?:h|hr|hrs|hour|hours))?\s*(?:(\d+)\s*(?:m|min|mins|minute|minutes)?)?$/.exec(s);
  if (m && (m[1] || m[2])) return whole((m[1] ? +m[1] * 60 : 0) + (m[2] ? +m[2] : 0));
  return null;
}

const whole = (n: number) => Number.isFinite(n) && n > 0 ? Math.round(n) : null;
