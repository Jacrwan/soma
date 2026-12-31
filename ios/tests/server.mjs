// A pretend Soma for the iPhone app's tests: the parts of Supabase and of somastudy.app it talks to,
// with one made-up student in memory. `npm run ios -- test` starts it. Nothing here reaches the real one.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

const user = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com' };
const day = new Date(), pad = n => String(n).padStart(2, '0');
const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
const at = hour => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour).toISOString();
let state;
// A new account: nothing in it, made just now, so it starts with the setup.
const empty = () => ({ settings: [], subjects: [], todos: [], todo_sessions: [], timer_sessions: [], active_timer: [] });
const reset = () => { state = {
  token: 0, live: new Set(), created: '2026-01-01T00:00:00Z', email: user.email, password: 'correct horse', secrets: {}, status: 'active', failing: false, expiresIn: 3600, log: [],
  tables: {
    settings: [{ user_id: user.id, data: { onboardingCompleted: true, theme: 'light', timeFormat: '24h', university: { name: 'University of California, Berkeley', country: 'US' }, canvasIcalUrl: 'https://private.example/feed' } }],
    subjects: [{ id: 'biology', user_id: user.id, name: 'Biology', color: '#66bb6a', archived: false }],
    todos: [
      { id: 'review', user_id: user.id, text: 'Cell review', subject_id: 'biology', status: 'nothing', date, estimated_minutes: 45 },
      { id: 'lab', user_id: user.id, text: 'Lab report', subject_id: 'biology', status: 'nothing', date, estimated_minutes: 30 },
    ],
    todo_sessions: [
      { id: 'review-slot', user_id: user.id, todo_id: 'review', date, start_time: at(23), end_time: new Date(+new Date(at(23)) + 45 * 60_000).toISOString() },
      { id: 'lab-slot', user_id: user.id, todo_id: 'lab', date, start_time: at(22), end_time: new Date(+new Date(at(22)) + 30 * 60_000).toISOString() },
    ],
    timer_sessions: [], active_timer: [],
  },
}; };
reset();

const session = () => { const t = `token-${++state.token}`; state.live.add(t); return { access_token: t, refresh_token: `refresh-${state.token}`, token_type: 'bearer', expires_in: state.expiresIn, user: me() }; };
const me = () => ({ ...user, email: state.email, created_at: state.created, identities: [{ provider: 'email' }], app_metadata: { providers: ['email'] }, user_metadata: {} });
const matches = (row, params) => [...params].every(([k, v]) => {
  const [, not, op, arg] = v.match(/^(not\.)?(eq|gte|lte|gt|lt|in|is)\.(.*)$/s) ?? [];
  if (!op || !(k in row)) return true;
  const x = row[k], hit = op === 'eq' ? String(x) === arg : op === 'in' ? arg.slice(1, -1).split(',').map(s => s.replace(/^"|"$/g, '')).includes(String(x))
    : op === 'is' ? String(x ?? null) === arg : op === 'gte' ? x >= arg : op === 'lte' ? x <= arg : op === 'gt' ? x > arg : x < arg;
  return not ? !hit : hit;
});

createServer((req, res) => {
  let text = '';
  req.on('data', c => { text += c; }).on('end', () => {
    const url = new URL(req.url, 'http://x'), body = text ? JSON.parse(text) : null;
    const send = (status, json) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(status === 204 ? undefined : JSON.stringify(json)); };
    if (url.pathname === '/test/reset') { reset(); Object.assign(state, body ?? {}); return send(200, {}); }
    if (url.pathname === '/test/set') { Object.assign(state, body); return send(200, {}); }
    if (url.pathname === '/test/row') { state.tables[body.table] = body.rows; return send(200, {}); }
    if (url.pathname === '/test/state') return send(200, { tables: state.tables, log: state.log, tokens: state.token });
    if (state.failing) return req.socket.destroy();

    if (url.pathname === '/auth/v1/token') {
      const kind = url.searchParams.get('grant_type');
      state.log.push(`auth ${kind}`);
      if (kind === 'password') return body.email === state.email && body.password === state.password ? send(200, session()) : send(400, { error_code: 'invalid_credentials' });
      // A refresh token works once, like Supabase's.
      if (kind === 'refresh_token' && body.refresh_token === `refresh-${state.token}`) return send(200, session());
      // The code in an emailed link works once, and only with the secret whose fingerprint came with the request for it.
      if (kind === 'pkce' && createHash('sha256').update(body.code_verifier).digest('base64url') === state.secrets[body.auth_code]) { delete state.secrets[body.auth_code]; return send(200, session()); }
      return send(400, { error_code: 'refresh_token_not_found' });
    }
    if (url.pathname === '/auth/v1/signup') {
      state.log.push('signup');
      if (body.email === state.email) return send(200, { ...me(), identities: [] });
      Object.assign(state, { email: body.email, password: body.password, created: new Date().toISOString(), tables: empty() });
      state.secrets['from-signup'] = body.code_challenge;
      return send(200, me());
    }
    if (url.pathname === '/auth/v1/recover') { state.log.push('recover'); state.secrets['from-recover'] = body.code_challenge; return send(200, {}); }
    if (url.pathname === '/auth/v1/logout') { state.log.push('logout'); return send(204); }
    if (!state.live.has((req.headers.authorization ?? '').replace('Bearer ', ''))) return send(401, { message: 'JWT' });
    if (url.pathname === '/auth/v1/user') { if (req.method === 'PUT') { state.log.push('new password'); state.password = body.password ?? state.password; } return send(200, me()); }
    // Soma's owner has no plan, only no limit, and sees what isn't open yet.
    if (url.pathname === '/api/stripe') return send(200, state.owner && body.action === 'get-ai-budget' ? { unlimited: true } : { status: state.status });
    if (url.pathname === '/rest/v1/rpc/is_soma_owner') return send(200, !!state.owner);
    if (url.pathname === '/api/google-calendar-events') return send(200, { events: [], incomplete: false });
    // Friends, rooms and the race aren't switched on here.
    if (!url.pathname.startsWith('/rest/v1/') || url.pathname.startsWith('/rest/v1/rpc/')) return send(404, { code: 'PGRST202', message: 'not here' });

    const table = url.pathname.split('/').pop(), rows = state.tables[table] ?? [];
    if (req.method !== 'GET') state.log.push(`${req.method} ${table}`);
    const one = req.headers.accept?.includes('vnd.pgrst.object');
    if (req.method === 'GET') { const found = rows.filter(r => matches(r, url.searchParams)); return send(200, one ? found[0] ?? null : found); }
    const key = table === 'active_timer' || table === 'settings' ? 'user_id' : 'id';
    if (req.method === 'POST') for (const item of [body].flat()) {
      const old = (state.tables[table] ??= []).find(r => r[key] === item[key]);
      if (old) Object.assign(old, item); else state.tables[table].push(item);
    }
    const hit = (state.tables[table] ?? []).filter(r => matches(r, url.searchParams));
    if (req.method === 'PATCH') hit.forEach(r => Object.assign(r, body));
    if (req.method === 'DELETE') state.tables[table] = rows.filter(r => !hit.includes(r));
    send(200, one ? hit[0] ?? null : hit);
  });
}).listen(5190, '127.0.0.1', () => console.log('pretend Soma on 5190'));
