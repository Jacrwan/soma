// GENERATED from src/lib/forecast.ts by extension/build-forecast.mjs. Do not edit by hand.
var somaForecast = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/lib/forecast.ts
  var forecast_exports = {};
  __export(forecast_exports, {
    EARLIEST_START: () => EARLIEST_START,
    FORECAST_VERSION: () => FORECAST_VERSION,
    HORIZON_DAYS: () => HORIZON_DAYS,
    LATEST_END: () => LATEST_END,
    MAX_SIM_DAYS: () => MAX_SIM_DAYS,
    MIN_IMPROVEMENT: () => MIN_IMPROVEMENT,
    STALE_HOURS: () => STALE_HOURS,
    availabilityFrom: () => availabilityFrom,
    capacity: () => capacity,
    effectiveRank: () => effectiveRank,
    fingerprintOf: () => fingerprintOf,
    forecast: () => forecast,
    forecastFrom: () => forecastFrom,
    localClock: () => localClock,
    nextMonday: () => nextMonday,
    normalize: () => normalize,
    schedulerInput: () => schedulerInput,
    simulate: () => simulate
  });

  // src/lib/clockRange.ts
  var clockMinutes = (s) => {
    const [h, m] = s.split(":").map(Number);
    return h * 60 + m;
  };
  function spanMinutes(start, end) {
    const d = clockMinutes(end) - clockMinutes(start);
    return d > 0 ? d : d < 0 ? d + 1440 : 0;
  }
  function windowOf(w) {
    const open = clockMinutes(w.start);
    return [open, open + (spanMinutes(w.start, w.end) || 1440)];
  }

  // src/lib/taskScheduler.ts
  var DEFAULT_SCHEDULE = {
    days: {},
    maxPerDay: 0,
    usual: 50,
    longest: 120,
    breakMinutes: 10,
    finishEarly: 1,
    spread: "even",
    autoImported: true
  };
  function resolvePrefs(settings) {
    const s = { ...DEFAULT_SCHEDULE, ...settings.schedule ?? {} };
    const clamp = (n, lo, hi, d) => typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
    const shortest = clamp(settings.chunks?.min, 15, 240, 30);
    const longest = Math.max(shortest, clamp(s.longest, 30, 240, 120));
    return {
      windowFor: (weekday) => {
        if (settings.studyWindow.off) return [0, 1440];
        const w = s.days?.[String(weekday)] ?? settings.studyWindow;
        if (w.off || w.start === w.end) return w.off ? null : windowOf(settings.studyWindow);
        return windowOf(w);
      },
      shortest,
      longest,
      usual: Math.min(longest, Math.max(shortest, clamp(s.usual, 15, 240, 50))),
      brk: clamp(s.breakMinutes, 0, 60, 10),
      maxPerDay: clamp(s.maxPerDay, 0, 1440, 0),
      finishEarly: clamp(s.finishEarly, 0, 2, 1),
      spread: s.spread === "early" || s.spread === "late" ? s.spread : "even"
    };
  }
  var DEFAULT_STUDY_WINDOW = { start: "08:00", end: "23:00" };
  var isWindow = (w) => !!w && typeof w.start === "string" && typeof w.end === "string";
  function availabilityFrom(raw) {
    if (!raw || typeof raw !== "object") return null;
    const r = raw;
    let studyWindow = isWindow(r.studyWindow) ? { start: r.studyWindow.start, end: r.studyWindow.end, ...r.studyWindow.off ? { off: true } : {} } : null;
    if (!studyWindow && r.personalHoursEnabled !== false) {
      const week = r.personalHours ?? r.availability;
      const days = Object.values(week ?? {}).filter((d) => d?.start && d?.end);
      if (days.length) studyWindow = { start: days.map((d) => d.start).sort()[0], end: days.map((d) => d.end).sort().reverse()[0] };
    }
    if (!studyWindow) return null;
    const chunks = r.chunks && typeof r.chunks.min === "number" ? { min: r.chunks.min } : void 0;
    const schedule2 = r.schedule && typeof r.schedule === "object" ? r.schedule : void 0;
    return { studyWindow, ...chunks ? { chunks } : {}, ...schedule2 ? { schedule: schedule2 } : {}, ...typeof r.invadePersonalTime === "boolean" ? { invadePersonalTime: r.invadePersonalTime } : {} };
  }
  var DAY = 1440;
  var ceil5 = (n) => Math.ceil(n / 5) * 5;
  var round5 = (n) => Math.max(5, Math.round(n / 5) * 5);
  var dayOf = (t) => Math.floor(t / DAY);
  var MISSED_LOOKBACK = 14 * DAY;
  function subtract(set, a, z) {
    if (z <= a) return set;
    const out = [];
    for (const [x, y] of set) {
      if (y <= a || x >= z) {
        out.push([x, y]);
        continue;
      }
      if (x < a) out.push([x, a]);
      if (y > z) out.push([z, y]);
    }
    return out;
  }
  function union(set, a, z) {
    if (z <= a) return set;
    const all = [...set, [a, z]].sort((p, q) => p[0] - q[0]);
    const out = [];
    for (const [x, y] of all) {
      const last = out[out.length - 1];
      if (last && x <= last[1]) last[1] = Math.max(last[1], y);
      else out.push([x, y]);
    }
    return out;
  }
  function finishByOf(due, now, finishEarly, shortest = 30) {
    const deadline = due % DAY < 180 && due % DAY > 0 ? dayOf(due) * DAY : due;
    if (deadline <= now) return (dayOf(now) + 2) * DAY;
    if (!finishEarly) return deadline;
    const early = (dayOf(deadline - 1) - finishEarly + 1) * DAY;
    return early - now >= shortest ? early : deadline;
  }
  function remainingEffort(input) {
    const progress = Math.max(0, input.logged || 0, input.doneMinutes || 0);
    const total2 = Math.max(0, input.total || 0);
    if (input.done) return { state: "completed", minutes: 0, total: total2, progress, revision: "done" };
    if (input.steps) {
      const minutes = input.steps.reduce((n, x) => n + Math.max(0, x.minutes), 0);
      return { state: "steps", minutes, total: minutes, progress, revision: "steps" };
    }
    const ex = input.explicit;
    if (ex && Number.isFinite(ex.minutes) && ex.minutes >= 0 && Number.isFinite(ex.basis)) {
      const since = Math.max(0, progress - Math.max(0, ex.basis));
      const left = Math.max(0, Math.round(ex.minutes) - since);
      const revision = `explicit:${ex.at ?? ""}:${Math.round(ex.minutes)}@${Math.round(ex.basis)}`;
      return left > 0 ? { state: "explicit", minutes: left, total: Math.round(progress + left), progress, revision } : { state: "exhausted", minutes: 0, total: Math.round(progress), progress, revision };
    }
    if (total2 <= 0) return { state: "unknown", minutes: 0, total: 0, progress, revision: "unknown" };
    return progress >= total2 ? { state: "exhausted", minutes: 0, total: total2, progress, revision: "estimate" } : { state: "estimated", minutes: Math.max(0, total2 - progress), total: total2, progress, revision: "estimate" };
  }
  var unresolved = (r) => r.state === "exhausted" || r.state === "unknown";
  function startDayOf(remaining, lastT, now, prefs, count) {
    const today = dayOf(now), lastDay = dayOf(lastT - 1);
    if (prefs.spread === "early") return today;
    const sittings = count ? count : remaining <= Math.max(60, prefs.usual) ? 1 : Math.ceil(remaining / prefs.usual);
    const lead = prefs.spread === "late" ? sittings : Math.min(14, Math.max(2, sittings * 2));
    return Math.max(today, lastDay - lead + 1);
  }
  function openTimeOf(busy, prefs, now, days, weekday0) {
    let hours = [];
    for (let d = Math.max(0, dayOf(now) - 1); d < days; d++) {
      const w = prefs.windowFor(((weekday0 + d) % 7 + 7) % 7);
      if (w) hours = union(hours, d * DAY + w[0], d * DAY + w[1]);
    }
    hours = subtract(subtract(hours, -Infinity, now), days * DAY, Infinity);
    let free = hours;
    const used = /* @__PURE__ */ new Map();
    for (const b of busy) {
      free = subtract(free, b.start, ceil5(b.end + (b.study ? prefs.brk : 0)));
      if (b.study) used.set(dayOf(b.start), (used.get(dayOf(b.start)) ?? 0) + b.end - b.start);
    }
    free = free.map(([a, z]) => [ceil5(a), z]).filter(([a, z]) => z > a);
    return { free, used };
  }
  function firstOpenSlot(busy, prefs, now, days, weekday0, len) {
    for (const [a, z] of openTimeOf(busy, prefs, ceil5(now), days, weekday0).free) if (z - a >= len) return a;
    return null;
  }
  function capacityOf(input) {
    const { prefs, from, to } = input;
    const start = Math.max(input.now, from);
    const { free, used } = openTimeOf(input.busy, prefs, ceil5(start), input.days, input.weekday0);
    const clip = (segs, a, z) => segs.map(([x, y]) => [Math.max(x, a), Math.min(y, z)]).filter(([x, y]) => y > x);
    const len = (segs) => segs.reduce((n, [x, y]) => n + y - x, 0);
    let busyU = [];
    for (const b of input.busy) busyU = union(busyU, b.start, b.end);
    const out = [];
    for (let d = dayOf(Math.max(from, 0)); d * DAY < to; d++) {
      const a = Math.max(d * DAY, start), z = Math.min((d + 1) * DAY, to);
      if (z <= a) {
        out.push({ day: d, windowMinutes: 0, committedMinutes: 0, breakMinutes: 0, productiveMinutes: 0, unusableMinutes: 0 });
        continue;
      }
      let winU = [];
      for (let k = d - 1; k <= d; k++) {
        const w = prefs.windowFor(((input.weekday0 + k) % 7 + 7) % 7);
        if (w) winU = union(winU, k * DAY + w[0], k * DAY + w[1]);
      }
      const window = clip(winU, a, z);
      const windowMinutes = len(window);
      let committed = 0;
      for (const [x, y] of window) committed += len(clip(busyU, x, y));
      const open = clip(free, a, z);
      let productive = 0, breaks = 0;
      for (const [x, y] of open) {
        const L = y - x;
        if (L < prefs.shortest) continue;
        const k = Math.floor((L + prefs.brk) / (prefs.longest + prefs.brk));
        const rest = Math.max(0, L - k * (prefs.longest + prefs.brk));
        const extra = rest >= prefs.shortest ? Math.min(rest, prefs.longest) : 0;
        const sat = k * prefs.longest + extra;
        productive += sat;
        breaks += Math.min(L - sat, (k + (extra ? 1 : 0)) * prefs.brk);
      }
      if (prefs.maxPerDay) productive = Math.min(productive, Math.max(0, prefs.maxPerDay - (used.get(d) ?? 0)));
      const afterBlocks = Math.max(0, windowMinutes - committed - len(open));
      breaks += afterBlocks;
      out.push({ day: d, windowMinutes, committedMinutes: committed, breakMinutes: breaks, productiveMinutes: productive, unusableMinutes: Math.max(0, windowMinutes - committed - breaks - productive) });
    }
    return out;
  }
  function schedule(input) {
    const { prefs, now: rawNow, days, weekday0 } = input;
    const now = ceil5(rawNow);
    const { brk } = prefs;
    const left = /* @__PURE__ */ new Map();
    const place = [], remove = [], atRisk = [];
    const finishBy = {};
    const open0 = openTimeOf(input.busy, prefs, now, days, weekday0);
    let free = open0.free;
    const used = open0.used;
    const use = (start, len) => used.set(dayOf(start), (used.get(dayOf(start)) ?? 0) + len);
    const reserve = (a, z) => {
      free = subtract(free, a, z + brk);
    };
    const release = (a, z) => {
      free = union(free, Math.max(a, now), z);
    };
    const isFree = (a, z) => free.some(([x, y]) => x <= a && y >= z);
    const notFree = (a, z, own) => {
      const on = input.busy.filter((b) => b.start < z && b.end > a).flatMap((b) => b.label ? [b.label] : []);
      if (!on.length) {
        for (const st of states) if (st.task.id !== own && st.task.label && (st.movable.some((x) => x.start < z && x.end > a) || st.task.sittings.some((x) => !x.done && (x.pinned || x.started) && x.start < z && x.end > a))) on.push(st.task.label);
      }
      if (on.length) return { code: "blocked", on };
      if (input.busy.some((b) => b.start < z && b.end > a)) return { code: "blocked" };
      const inHours = [dayOf(a) - 1, dayOf(a)].some((d) => {
        const w = prefs.windowFor(((weekday0 + d) % 7 + 7) % 7);
        return !!w && d * DAY + w[0] <= a && d * DAY + w[1] >= z;
      });
      return inHours ? { code: "blocked" } : { code: "hours" };
    };
    const capOk = (start, len) => !prefs.maxPerDay || (used.get(dayOf(start)) ?? 0) + len <= prefs.maxPerDay;
    const states = [...input.tasks].sort((a, b) => a.rank - b.rank).map((task, order) => {
      const doneMin = task.sittings.filter((s) => s.done).reduce((n, s) => n + s.end - s.start, 0);
      const lastT = task.until !== void 0 ? Math.max(task.until, Math.min(now + prefs.shortest, task.due)) : finishByOf(task.due, now, prefs.finishEarly, prefs.shortest);
      finishBy[task.id] = lastT;
      const dueT = task.until !== void 0 ? lastT : Math.max(lastT, finishByOf(task.due, now, 0, prefs.shortest));
      const effort = remainingEffort({ total: task.total, logged: task.logged, doneMinutes: doneMin, steps: task.steps, explicit: task.explicit });
      const remaining = effort.minutes;
      const hold = unresolved(effort) && !(effort.revision === "estimate" && doneMin >= task.total);
      const startT = task.from !== void 0 ? Math.max(now, task.from) : task.high || hold ? now : Math.max(now, startDayOf(remaining, lastT, now, prefs, task.steps?.length || task.count) * DAY);
      return { task, order, lastT, dueT, startT, remaining, hold, covered: 0, movable: [], pool: [], days: /* @__PURE__ */ new Set(), stepEnd: /* @__PURE__ */ new Map(), placedN: 0 };
    });
    const today = dayOf(now);
    let todayRoom = input.tasks.flatMap((t) => t.sittings).filter((s) => !s.done && dayOf(s.start) === today).reduce((n, s) => n + s.end - s.start, 0);
    const forcedToday = (st) => dayOf(st.lastT - 1) <= today;
    const roomOn = (st, d) => d !== today || forcedToday(st) ? Infinity : Math.max(0, todayRoom);
    const sittingsSettled = (st) => st.task.sittings.filter((s) => s.done || s.started || s.end > now && (s.pinned || s.start < now)).length + st.pool.filter((p) => p.asap).length;
    const joined = /* @__PURE__ */ new Set();
    const joinPieces = (st) => {
      const list = st.task.sittings.map((x) => ({ ...x })).sort((a, b) => a.start - b.start || Number(!!b.soon) - Number(!!a.soon));
      if (st.task.steps || st.task.count) return list;
      const loose = (x) => !x.done && !x.pinned && !x.started && x.end > now;
      const out = [];
      let lastEnd = -Infinity;
      for (const s of list) {
        const prev = out[out.length - 1];
        if (prev && loose(prev) && loose(s) && dayOf(prev.start) === dayOf(s.start) && s.start - lastEnd <= brk + 5 && prev.end - prev.start + s.end - s.start <= prefs.longest) {
          prev.end += s.end - s.start;
          joined.add(prev.id);
          left.set(prev.id, { code: "joined" });
          left.set(s.id, { code: "joined" });
          remove.push({ taskId: st.task.id, id: s.id });
        } else out.push(s);
        lastEnd = s.end;
      }
      return out;
    };
    for (const st of states) {
      const open = st.task.steps ? new Set(st.task.steps.map((x) => x.id)) : null;
      let lastDay = -1;
      const sooner = (s) => {
        const len = s.end - s.start;
        const held = input.tasks.flatMap((t) => t.sittings.filter((x) => !x.done && x.end > now && x.id !== s.id && (x.pinned || x.started || t !== st.task && st.task.first === "open")));
        let open2 = free.map(([a, z]) => [Math.max(a, st.startT), z]);
        for (const h of held) open2 = subtract(open2, h.start - brk, h.end + brk);
        for (const [a0, z] of open2) for (let a = ceil5(a0); a + len <= Math.min(z, st.dueT); a += 5) {
          if (a >= s.start) return void 0;
          if (lastDay >= 0 && dayOf(a) <= lastDay) {
            a = Math.max(a, (lastDay + 1) * DAY - 5);
            continue;
          }
          if (capOk(a, len)) return a;
        }
        return void 0;
      };
      for (const s of joinPieces(st)) {
        if (s.done) continue;
        const len = s.end - s.start;
        if (st.task.first && s.start > now && !s.pinned && !s.started && (!open || s.stepId && open.has(s.stepId))) {
          const at = sooner(s);
          if (at !== void 0) {
            left.set(s.id, { code: "priority" });
            place.push({ taskId: st.task.id, id: s.id, start: at, end: at + len, landed: { code: "first" }, ...s.stepId ? { stepId: s.stepId } : {} });
            Object.assign(s, { start: at, end: at + len });
          }
          lastDay = dayOf(s.start);
        }
        const stepOk = !open || !!s.stepId && open.has(s.stepId) && !st.stepEnd.has(s.stepId) && !st.pool.some((p) => p.stepId === s.stepId);
        if (open && !stepOk && !s.pinned && !s.started) {
          if (s.end > now) {
            left.set(s.id, { code: "steps" });
            st.pool.push({ id: s.id, len, asap: false, removable: true });
          }
          continue;
        }
        if (s.end <= now) {
          left.set(s.id, { code: "missed" });
          if (!s.started && s.start >= now - MISSED_LOOKBACK) st.pool.push({ id: s.id, len, asap: true, removable: false, ...open && s.stepId ? { stepId: s.stepId } : {} });
          else if (s.started && open && stepOk && s.stepId) st.stepEnd.set(s.stepId, s.end);
          continue;
        }
        if (s.pinned || s.started) {
          reserve(Math.max(s.start, now), s.end);
          use(s.start, len);
          if (dayOf(s.start) === today) todayRoom -= len;
          st.covered += s.end - Math.max(s.start, now);
          st.days.add(dayOf(s.start));
          if (open && stepOk && s.stepId) st.stepEnd.set(s.stepId, s.end);
          continue;
        }
        if (s.start < now) {
          if (isFree(now, s.end)) {
            reserve(now, s.end);
            use(s.start, len);
            if (dayOf(s.start) === today) todayRoom -= len;
            st.covered += len;
            st.days.add(dayOf(s.start));
            if (open && stepOk && s.stepId) st.stepEnd.set(s.stepId, s.end);
            if (joined.has(s.id)) place.push({ taskId: st.task.id, id: s.id, start: s.start, end: s.end, landed: { code: "joined" } });
          } else {
            left.set(s.id, notFree(now, s.end, st.task.id));
            st.pool.push({ id: s.id, len, asap: false, removable: true, ...open && s.stepId ? { stepId: s.stepId } : {} });
          }
          continue;
        }
        if (s.end <= st.dueT && (s.soon || s.start >= dayOf(st.startT) * DAY) && isFree(s.start, s.end)) {
          reserve(s.start, s.end);
          use(s.start, len);
          if (dayOf(s.start) === today) todayRoom -= len;
          st.covered += len;
          st.movable.push(s);
          st.days.add(dayOf(s.start));
          if (open && s.stepId) st.stepEnd.set(s.stepId, s.end);
          if (joined.has(s.id)) place.push({ taskId: st.task.id, id: s.id, start: s.start, end: s.end, landed: { code: "joined" } });
        } else {
          left.set(s.id, s.end > st.dueT ? { code: "due" } : !isFree(s.start, s.end) ? notFree(s.start, s.end, st.task.id) : { code: "early", ...st.task.from !== void 0 ? { chosen: true } : {} });
          st.pool.push({ id: s.id, len, asap: false, removable: true, ...open && s.stepId ? { stepId: s.stepId } : {} });
        }
      }
      if (st.task.steps) {
        let lastEnd = -Infinity;
        for (const step of st.task.steps) {
          const end = st.stepEnd.get(step.id);
          if (end === void 0) continue;
          const s = st.movable.find((x) => x.stepId === step.id);
          if (s && s.start < lastEnd) {
            st.movable = st.movable.filter((x) => x !== s);
            st.covered -= s.end - s.start;
            release(s.start, s.end);
            use(s.start, -(s.end - s.start));
            if (dayOf(s.start) === today) todayRoom += s.end - s.start;
            st.stepEnd.delete(step.id);
            left.set(s.id, { code: "order" });
            st.pool.push({ id: s.id, len: s.end - s.start, asap: false, removable: true, stepId: step.id });
            continue;
          }
          lastEnd = Math.max(lastEnd, end);
        }
        continue;
      }
      if (st.hold) {
        st.remaining = st.covered + st.pool.filter((p) => !p.asap).reduce((n, p) => n + p.len, 0);
        continue;
      }
      if (st.task.count) {
        const settled = sittingsSettled(st);
        if (st.movable.length && settled + st.movable.length > st.task.count) {
          for (const s of st.movable) {
            release(s.start, s.end);
            use(s.start, -(s.end - s.start));
            if (dayOf(s.start) === today) todayRoom += s.end - s.start;
            st.covered -= s.end - s.start;
            st.days.delete(dayOf(s.start));
            left.set(s.id, { code: "count" });
            st.pool.push({ id: s.id, len: s.end - s.start, asap: false, removable: true });
          }
          st.movable = [];
          continue;
        }
      }
      for (const s of [...st.movable].sort((a, b) => b.start - a.start)) {
        const extra = st.covered - st.remaining;
        if (extra <= 0) break;
        const len = s.end - s.start;
        if (extra >= len) {
          st.movable = st.movable.filter((x) => x !== s);
          st.covered -= len;
          release(s.start, s.end);
          use(s.start, -len);
          left.set(s.id, { code: "done" });
          remove.push({ taskId: st.task.id, id: s.id });
        } else if (len - extra >= prefs.shortest && extra >= 5) {
          const end = s.start + round5(len - extra);
          release(end, s.end);
          use(s.start, end - s.end);
          st.covered -= s.end - end;
          s.end = end;
          left.set(s.id, { code: "less" });
          place.push({ taskId: st.task.id, id: s.id, start: s.start, end, landed: { code: "shorter" } });
          break;
        } else break;
      }
    }
    const settledOf = new Map(states.map((st) => [st, sittingsSettled(st)]));
    const need = (st) => Math.max(0, st.remaining - st.covered);
    const freeBefore = (t) => free.reduce((n, [a, z]) => n + Math.max(0, Math.min(z, t) - Math.max(a, now)), 0);
    const safe = (st, a, z, bumped) => {
      if (dayOf(st.dueT - 1) <= today) return true;
      for (const low of states) {
        if (low.order <= st.order) continue;
        const bumpedLen = bumped?.owner === low ? bumped.s.end - bumped.s.start : 0;
        const n = need(low) + bumpedLen;
        if (!n) continue;
        const regained = bumped && bumped.s.start < low.dueT ? Math.min(bumped.s.end, low.dueT) - bumped.s.start : 0;
        const taken = Math.max(0, Math.min(z + brk, low.dueT) - a);
        if (freeBefore(low.dueT) + regained - taken < n) return false;
      }
      return true;
    };
    const commit = (st, start, end, asap, stepId, landed = { code: asap ? "first" : "open" }) => {
      reserve(start, end);
      use(start, end - start);
      if (dayOf(start) === today) todayRoom -= end - start;
      st.covered += end - start;
      st.days.add(dayOf(start));
      st.placedN++;
      const same = stepId ? st.pool.findIndex((p) => p.stepId === stepId) : -1;
      const at = same >= 0 ? same : st.pool.findIndex((p) => p.asap === asap && (!stepId || !p.stepId));
      const reuse = at >= 0 ? at : st.pool.findIndex((p) => !stepId || !p.stepId);
      const id = reuse >= 0 ? st.pool.splice(reuse, 1)[0].id : void 0;
      if (stepId) st.stepEnd.set(stepId, end);
      place.push({ taskId: st.task.id, ...id ? { id } : {}, start, end, landed, ...stepId ? { stepId } : {} });
    };
    const segsOn = (d, lastT) => free.map(([a, z]) => [Math.max(a, now), Math.min(z, lastT)]).filter(([a, z]) => z > a && dayOf(a) === d);
    const bumpable = (st) => states.filter((o) => o.order > st.order).flatMap((owner) => owner.movable.map((s) => ({ owner, s }))).filter(({ s }) => s.start >= now && s.end <= st.lastT).sort((p, q) => p.s.start - q.s.start);
    const bump = (owner, s, by) => {
      left.set(s.id, { code: "bumped", ...by.task.label ? { for: by.task.label } : {} });
      owner.movable = owner.movable.filter((x) => x !== s);
      owner.covered -= s.end - s.start;
      use(s.start, -(s.end - s.start));
      if (dayOf(s.start) === today) todayRoom += s.end - s.start;
      release(s.start, s.end + brk);
      owner.pool.push({ id: s.id, len: s.end - s.start, asap: false, removable: true });
    };
    const segAt = (t) => free.find(([a, z]) => a <= t && z > t);
    function placeSteps(st) {
      const saved = { free, used: new Map(used), todayRoom, place: place.length, covered: st.covered, days: new Set(st.days), stepEnd: new Map(st.stepEnd), pool: [...st.pool], movable: [...st.movable], placedN: st.placedN };
      let short = trySteps(st);
      const movableSteps = st.movable.filter((s) => s.stepId);
      if (short >= 5 && movableSteps.length) {
        free = saved.free;
        used.clear();
        saved.used.forEach((v, k) => used.set(k, v));
        todayRoom = saved.todayRoom;
        place.length = saved.place;
        Object.assign(st, { covered: saved.covered, days: saved.days, stepEnd: saved.stepEnd, pool: saved.pool, movable: saved.movable, placedN: saved.placedN });
        for (const s of st.movable.filter((x) => x.stepId)) {
          const len = s.end - s.start;
          release(s.start, s.end + brk);
          use(s.start, -len);
          if (dayOf(s.start) === today) todayRoom += len;
          st.covered -= len;
          st.stepEnd.delete(s.stepId);
          left.set(s.id, { code: "order" });
          st.pool.push({ id: s.id, len, asap: false, removable: true, stepId: s.stepId });
        }
        st.movable = st.movable.filter((x) => !x.stepId);
        short = trySteps(st);
      }
      if (short >= 5) atRisk.push({ taskId: st.task.id, short });
    }
    function trySteps(st) {
      const steps = st.task.steps, lastT = st.lastT;
      const firstDay = dayOf(now), lastDay = dayOf(lastT - 1);
      const startDay = Math.max(firstDay, dayOf(st.startT));
      const span = Math.max(0, lastDay - startDay);
      let after = st.startT;
      let short = 0;
      steps.forEach((step, i) => {
        const kept = st.stepEnd.get(step.id);
        if (kept !== void 0) {
          after = Math.max(after, kept);
          return;
        }
        const len = step.minutes;
        const ok = (a) => capOk(a, len) && len <= roomOn(st, dayOf(a)) && safe(st, a, a + len);
        const slotOn = (d) => segsOn(d, lastT).map(([a, z]) => [Math.max(a, after), z]).find(([a, z]) => z - a >= len && ok(a));
        const asap = st.pool.some((p) => p.asap && p.stepId === step.id);
        let at;
        if (asap) at = free.map(([a, z]) => [Math.max(a, after, now), Math.min(z, lastT)]).find(([a, z]) => z - a >= len && ok(a))?.[0];
        else {
          const want = Math.max(dayOf(after), startDay + (steps.length === 1 ? 0 : Math.round(i * span / (steps.length - 1))));
          const window = Array.from({ length: span + 1 }, (_, k) => startDay + k).filter((d) => d >= dayOf(after));
          const order = prefs.spread === "late" ? [...window].reverse() : prefs.spread === "early" ? window : [...window.filter((d) => d >= want), ...window.filter((d) => d < want).reverse()];
          const early = st.task.from !== void 0 ? [] : Array.from({ length: Math.max(0, startDay - Math.max(firstDay, dayOf(after))) }, (_, k) => startDay - 1 - k);
          const ranked = [...order.filter((d) => !st.days.has(d)), ...order.filter((d) => st.days.has(d)), ...early];
          for (const d of ranked) {
            const seg = slotOn(d);
            if (seg) {
              at = seg[0];
              break;
            }
          }
        }
        if (at === void 0) {
          short += len;
          return;
        }
        commit(st, at, at + len, asap, step.id);
        after = at + len;
      });
      return short;
    }
    for (const st of states) {
      const before = atRisk.length;
      placeRest(st);
      const mine = atRisk.findIndex((r, k) => k >= before && r.taskId === st.task.id);
      if (mine < 0 || st.dueT <= st.lastT) continue;
      atRisk.splice(mine, 1);
      st.lastT = st.dueT;
      placeRest(st);
    }
    function placeRest(st) {
      const { lastT } = st;
      const lastDay = dayOf(lastT - 1), firstDay = dayOf(now);
      if (st.task.steps) {
        placeSteps(st);
        return;
      }
      let short = need(st);
      if (!short) return;
      const scrap = (n) => n < prefs.shortest && n < st.task.total;
      const missedAny = st.pool.some((p) => p.asap);
      if (scrap(short) && !missedAny) return;
      const missedMin = st.pool.filter((p) => p.asap).reduce((n, p) => n + p.len, 0);
      let asapLeft = missedMin && short - missedMin < prefs.shortest ? short : Math.min(short, missedMin);
      while (asapLeft > 0) {
        const piece = Math.min(asapLeft, prefs.longest);
        const want = Math.min(piece, prefs.shortest);
        const from = Math.max(now, st.startT);
        const open = free.map(([a, z]) => [Math.max(a, from), Math.min(z, lastT)]).find(([a, z]) => z - a >= want && capOk(a, Math.min(piece, z - a)) && safe(st, a, a + Math.min(piece, z - a)));
        const swap = bumpable(st).filter(({ s }) => s.start >= from).find(({ owner, s }) => capOk(s.start, Math.min(piece, s.end - s.start)) && safe(st, s.start, s.start + Math.min(piece, s.end - s.start), { owner, s }));
        if (!open && !swap) break;
        if (open && (!swap || open[0] <= swap.s.start)) {
          const len = Math.min(piece, open[1] - open[0]);
          commit(st, open[0], open[0] + len, true);
          asapLeft -= len;
          short -= len;
        } else if (swap) {
          bump(swap.owner, swap.s, st);
          const seg = segAt(swap.s.start);
          const len = Math.min(piece, (seg ? Math.min(seg[1], lastT) : swap.s.end) - swap.s.start);
          if (len < Math.min(prefs.shortest, asapLeft)) break;
          commit(st, swap.s.start, swap.s.start + len, true, void 0, { code: "took", ...swap.owner.task.label ? { from: swap.owner.task.label } : {} });
          asapLeft -= len;
          short -= len;
        }
      }
      if (missedMin && asapLeft <= 0) {
        for (const p of st.pool) if (p.asap) p.removable = true;
      }
      if (!short || scrap(short)) return;
      const pieces = [];
      const slots = st.task.count ? st.task.count - (settledOf.get(st) ?? 0) - st.movable.length - st.placedN : null;
      if (slots !== null && slots <= 0) {
        if (short >= 5) atRisk.push({ taskId: st.task.id, short });
        return;
      }
      const setCount = slots ?? 0;
      if (!setCount && short <= Math.max(60, prefs.usual) && short <= prefs.longest) pieces.push(short);
      else {
        const n = setCount || Math.ceil(short / prefs.usual), size = round5(short / n);
        for (let i = 0; i < n; i++) pieces.push(i === n - 1 ? short - size * (n - 1) : size);
        if (pieces[n - 1] <= 0) {
          pieces.pop();
          pieces[pieces.length - 1] += short - pieces.reduce((a, b) => a + b, 0);
        }
      }
      const startDay = Math.max(firstDay, dayOf(st.startT));
      const before = st.task.from !== void 0 ? [] : Array.from({ length: startDay - firstDay }, (_, k) => startDay - 1 - k);
      const span = Math.max(0, lastDay - startDay);
      const dayOrder = (i, n) => {
        const all = Array.from({ length: span + 1 }, (_, k) => startDay + k);
        if (prefs.spread === "early") return [...all, ...before];
        if (prefs.spread === "late") return [...all].reverse().concat(before);
        const want = startDay + (n === 1 ? 0 : Math.round(i * span / (n - 1)));
        return [...all.filter((d) => d >= want), ...all.filter((d) => d < want).reverse(), ...before];
      };
      const leftovers = [];
      pieces.forEach((size, i) => {
        const order = dayOrder(i, pieces.length);
        const inWindow = order.filter((d) => d >= startDay), early = order.filter((d) => d < startDay);
        const ranked = [...inWindow.filter((d) => !st.days.has(d)), ...inWindow.filter((d) => st.days.has(d)), ...early.filter((d) => !st.days.has(d)), ...early.filter((d) => st.days.has(d))];
        const fit = (d, oneADay) => {
          if (oneADay && st.days.has(d)) return null;
          if (!capOk(d * DAY, size) || size > roomOn(st, d)) return null;
          const seg = segsOn(d, lastT).map(([a, z]) => [d === dayOf(st.startT) ? Math.max(a, st.startT) : a, z]).find(([a, z]) => z - a >= size && safe(st, a, a + size));
          return seg ? seg[0] : null;
        };
        for (const group of [ranked.filter((d) => d >= startDay), ranked.filter((d) => d < startDay)]) {
          for (const oneADay of [true, false]) {
            for (const d of group) {
              const at = fit(d, oneADay);
              if (at !== null) {
                commit(st, at, at + size, false);
                return;
              }
            }
          }
        }
        leftovers.push(size);
      });
      short = leftovers.reduce((a, b) => a + b, 0);
      let picks = setCount ? leftovers.length : Infinity;
      const cap = setCount ? Infinity : prefs.longest;
      if (setCount) {
        const windowDays = new Set(Array.from({ length: span + 1 }, (_, k) => startDay + k));
        while (picks > 0 && short > 0 && !scrap(short)) {
          const options = [...windowDays, ...before].flatMap((d) => segsOn(d, lastT).map(([a, z]) => {
            const room = prefs.maxPerDay ? prefs.maxPerDay - (used.get(d) ?? 0) : Infinity;
            return { a, len: Math.min(short, z - a, room, roomOn(st, d)), early: !windowDays.has(d) };
          })).filter((o) => o.len >= Math.min(short, prefs.shortest) && o.len >= 5 && safe(st, o.a, o.a + o.len)).sort((x, y) => Number(x.early) - Number(y.early) || y.len - x.len || x.a - y.a);
          if (!options.length) break;
          const len = Math.floor(options[0].len / 5) * 5 || options[0].len;
          commit(st, options[0].a, options[0].a + len, false);
          short -= len;
          picks--;
        }
      }
      for (const d of setCount ? [] : [...Array.from({ length: span + 1 }, (_, k) => startDay + k), ...before]) {
        if (short <= 0 || scrap(short)) break;
        for (const [a, z] of segsOn(d, lastT)) {
          if (short <= 0 || scrap(short)) break;
          const room = prefs.maxPerDay ? prefs.maxPerDay - (used.get(d) ?? 0) : Infinity;
          const len = Math.min(short, prefs.longest, z - a, room, roomOn(st, d));
          if (len < Math.min(short, prefs.shortest) || len < 5 || !safe(st, a, a + len)) continue;
          commit(st, a, a + len, false);
          short -= len;
        }
      }
      const swaps = bumpable(st);
      for (const { owner, s } of [...swaps.filter((x) => x.s.start >= st.startT), ...st.task.from !== void 0 ? [] : swaps.filter((x) => x.s.start < st.startT).reverse()]) {
        if (short <= 0 || picks <= 0 || scrap(short)) break;
        const len0 = Math.min(short, cap, s.end - s.start, dayOf(s.start) === today ? roomOn(st, today) + (s.end - s.start) : Infinity);
        if (len0 < Math.min(short, prefs.shortest) || !capOk(s.start, 0) || !safe(st, s.start, s.start + len0, { owner, s })) continue;
        bump(owner, s, st);
        const seg = segAt(s.start);
        const len = Math.min(short, cap, (seg ? Math.min(seg[1], lastT) : s.end) - s.start, roomOn(st, dayOf(s.start)));
        commit(st, s.start, s.start + len, false, void 0, { code: "took", ...owner.task.label ? { from: owner.task.label } : {} });
        short -= len;
        picks--;
      }
      if (short >= 5 && !scrap(short)) atRisk.push({ taskId: st.task.id, short });
    }
    for (const st of states) for (const p of st.pool) if (p.removable) remove.push({ taskId: st.task.id, id: p.id });
    const original = new Map(input.tasks.flatMap((t) => t.sittings.map((s) => [s.id, s])));
    const last = new Map(place.map((p, i) => [p.id ?? i, i]));
    const placed = place.filter((p, i) => last.get(p.id ?? i) === i).filter((p) => {
      const o = p.id ? original.get(p.id) : void 0;
      return !o || o.start !== p.start || o.end !== p.end;
    }).map((p) => ({ ...p, left: p.id ? left.get(p.id) : { code: "new" } }));
    const todayOpen = segsOnDay(free, today, now).reduce((n, [a, z]) => n + z - a, 0);
    let ahead;
    const moved = new Map(place.filter((p) => p.id).map((p) => [p.id, p]));
    for (const r of atRisk) {
      const len = Math.min(r.short, prefs.longest);
      const slot = segsOnDay(free, today, now).find(([a, z]) => z - a >= Math.min(len, prefs.shortest) && capOk(a, Math.min(len, z - a)));
      if (slot) {
        ahead = { taskId: r.taskId, start: slot[0], end: slot[0] + Math.min(len, slot[1] - slot[0]) };
        break;
      }
    }
    for (const st of ahead ? [] : states) {
      const later = st.task.sittings.filter((s) => !s.done && !s.pinned && !s.started && !remove.some((r) => r.id === s.id)).map((s) => ({ id: s.id, ...moved.get(s.id) ?? s })).filter((s) => dayOf(s.start) > today).sort((a, b) => a.start - b.start)[0];
      if (!later) continue;
      const len = later.end - later.start;
      const slot = segsOnDay(free, today, now).find(([a, z]) => z - a >= len && capOk(a, len));
      if (slot) {
        ahead = { taskId: st.task.id, id: later.id, from: later.start, start: slot[0], end: slot[0] + len };
        break;
      }
    }
    return { place: placed, remove: remove.map((r) => ({ ...r, left: left.get(r.id) })), atRisk, finishBy, todayOpen, ...ahead ? { ahead } : {} };
  }
  var segsOnDay = (free, d, now) => free.map(([a, z]) => [Math.max(a, now, d * DAY), Math.min(z, (d + 1) * DAY)]).filter(([a, z]) => z > a);
  var KIND_LEAD = { exam: 5, project: 3, essay: 3, quiz: 1, homework: 0, lab: 0, reading: -1, discussion: -1 };
  var TITLE_KINDS = [
    ["exam", /\b(exam|examen|midterm|final|test)\b/i],
    ["quiz", /\bquiz/i],
    ["lab", /\blab\b/i],
    ["project", /\bproject\b/i],
    ["essay", /\b(essay|paper|draft)\b/i],
    ["homework", /\b(homework|hw|problem set|pset|worksheet)\b/i],
    ["reading", /\b(reading|chapter|ch\.)/i]
  ];
  var dueMoment = (due) => due.length <= 10 ? /* @__PURE__ */ new Date(`${due}T23:59:00`) : new Date(due);
  function guessRank(t) {
    const kind = t.kind && t.kind !== "other" ? t.kind : TITLE_KINDS.find(([, re]) => re.test(t.text))?.[0];
    const days = t.dueDate ? dueMoment(t.dueDate).getTime() / 864e5 : 1e6;
    return Math.round((days - (KIND_LEAD[kind ?? ""] ?? 0)) * 1e3) / 1e3;
  }
  var PRIORITY_LEAD = { high: 30, medium: 0, low: -30 };
  var effectiveRank = (t, now = /* @__PURE__ */ new Date()) => {
    if (t.rank != null) return t.rank;
    const soon = !t.dueDate && t.priority && t.priority !== "low" ? now.getTime() / 864e5 + 7 : guessRank(t);
    return soon - (t.auto?.lead ?? 0) - (t.priority ? PRIORITY_LEAD[t.priority] : 0);
  };
  function isManaged(t, autoImported, today) {
    if (t.status === "done" || !t.dueDate) return false;
    if (t.autoSchedule !== void 0) return t.autoSchedule;
    return autoImported && !!t.kind && t.dueDate.slice(0, 10) >= today;
  }
  var MISSED_LOOKBACK_MS = 14 * 864e5;
  var plannedOn = (sittings, logged, now = Date.now()) => {
    const minutes = (list) => list.reduce((n, s) => n + Math.round((+s.end - +s.start) / 6e4), 0);
    const owed = sittings.filter((s) => !s.done && !s.started && (+s.end > now || +s.start >= now - MISSED_LOOKBACK_MS));
    return Math.max(logged, minutes(sittings.filter((s) => s.done))) + minutes(owed);
  };

  // src/lib/carryOver.ts
  var SHORTEST = 15;
  var RAN_OVER = 30;
  function carryId(id) {
    let hex = "";
    for (let seed = 1; seed <= 4; seed++) {
      let h = 2166136261 ^ seed * 2654435761;
      for (const ch of `carry:${id}`) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
      h = Math.imul(h ^ h >>> 15, 2246822507);
      h = Math.imul(h ^ h >>> 13, 3266489909);
      hex += ((h ^ h >>> 16) >>> 0).toString(16).padStart(8, "0");
    }
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }
  var carriedTo = (s, all) => {
    const id = carryId(s.id);
    return all.find((x) => x.id === id && x.todoId === s.todoId && x.stepId === s.stepId);
  };
  var carriedFrom = (s, all) => all.find((x) => x.todoId === s.todoId && x.stepId === s.stepId && carryId(x.id) === s.id);
  function chainOf(s, all) {
    let first = s;
    for (let p = carriedFrom(first, all); p; p = carriedFrom(first, all)) first = p;
    const out = [first];
    for (let n = carriedTo(first, all); n; n = carriedTo(n, all)) out.push(n);
    return out;
  }
  var ms = (iso) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  function loggedPerBlock(todo, sessions, logs, todos = [todo]) {
    const same = new Set(todos.filter((t) => t.text === todo.text && t.subjectId === todo.subjectId).map((t) => t.id).concat(todo.id));
    const mine = sessions.filter((s) => same.has(s.todoId) && s.startTime && s.endTime).map((s) => ({ id: s.id, a: ms(s.startTime), z: ms(s.endTime) })).sort((x, y) => x.a - y.a);
    const out = new Map(mine.map((s) => [s.id, 0]));
    const give = (id, minutes) => out.set(id, out.get(id) + minutes);
    const day = (t) => new Date(t).toDateString();
    for (const h of logs) {
      if (h.subject_id !== todo.subjectId || h.task_text !== todo.text || !h.start_time || !(h.duration_seconds > 0)) continue;
      const a = ms(h.start_time), minutes = h.duration_seconds / 60, z = h.end_time ? ms(h.end_time) : a + minutes * 6e4;
      const over = (s) => Math.max(0, Math.min(z, s.z) - Math.max(a, s.a)) / 6e4;
      const inside = mine.filter((s) => over(s) > 0).sort((x, y) => over(y) - over(x));
      if (inside.length) {
        const total2 = inside.reduce((n, s) => n + over(s), 0), share = Math.min(1, minutes / total2);
        for (const s of inside) give(s.id, over(s) * share);
        give(inside[0].id, Math.max(0, minutes - total2));
        continue;
      }
      const near = mine.filter((s) => day(s.a) === day(a)), to = near.filter((s) => s.a <= a).pop() ?? near[0];
      if (to) give(to.id, minutes);
    }
    return out;
  }
  var restOf = (planned, did) => did >= planned ? RAN_OVER : Math.max(SHORTEST, Math.ceil((planned - did) / 5) * 5);
  var finished = (s, todo) => !!s.doneAt || todo.status === "done" || !!(s.stepId && todo.steps?.find((x) => x.id === s.stepId)?.done);
  function carryPlan({ sessions, todos, logs, now, since, live, scheduled }) {
    const plan = { add: [], remove: [], finish: [] };
    for (const todo of todos) {
      const mine = sessions.filter((s) => s.todoId === todo.id && s.startTime && s.endTime);
      if (!mine.length) continue;
      const running = !!live && live.subjectId === todo.subjectId && live.task === todo.text;
      const did = loggedPerBlock(todo, sessions, logs, todos);
      for (const s of mine) {
        const next = carriedTo(s, mine), over = chainOf(s, mine).some((x) => finished(x, todo));
        if (next) {
          if (!over) continue;
          if ((did.get(next.id) ?? 0) > 0) {
            if (!next.doneAt && todo.status !== "done") plan.finish.push(next.id);
          } else if (!running && !next.doneAt) plan.remove.push(next);
          continue;
        }
        const end = ms(s.endTime), worked = did.get(s.id) ?? 0;
        if (end > now || ms(s.startTime) < since || running || worked <= 0 || over) continue;
        if (scheduled?.has(todo.id) && mine.some((x) => x.id !== s.id && !x.doneAt && x.stepId === s.stepId && ms(x.endTime) > now)) continue;
        const planned = Math.round((end - ms(s.startTime)) / 6e4);
        plan.add.push({ id: carryId(s.id), from: s, todo, planned, did: Math.round(worked), minutes: restOf(planned, worked) });
      }
    }
    const key = (c) => `${c.todo.subjectId}|${c.todo.text}|${c.from.stepId ?? ""}`;
    plan.add = plan.add.filter((c, i, all) => !all.some((x, j) => j !== i && key(x) === key(c) && (ms(x.from.startTime) > ms(c.from.startTime) || x.from.startTime === c.from.startTime && j > i)));
    return plan;
  }

  // src/lib/planPrep.ts
  var utcMs = (s) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  var logIsFor = (t) => (h) => h.todo_id ? h.todo_id === t.id : !!t.subjectId && h.subject_id === t.subjectId && h.task_text === t.text;
  var loggedFor = (t, logs) => Math.round(logs.filter(logIsFor(t)).reduce((n, h) => n + Math.max(0, h.duration_seconds || 0), 0) / 60);
  var liveIsFor = (t, live) => !!live && (live.todoId ? live.todoId === t.id : !!t.subjectId && live.subjectId === t.subjectId && live.task === t.text);
  function prepSittings(t, sessions, logs, o) {
    const mine = logs.filter(logIsFor(t)).filter((h) => h.start_time && h.end_time);
    const focusing = liveIsFor(t, o.live ?? null);
    return sessions.filter((s) => s.todoId === t.id && s.startTime && s.endTime).map((s) => {
      const a = utcMs(s.startTime), z = utcMs(s.endTime);
      return {
        id: s.id,
        start: o.at(a),
        end: o.at(z),
        startMs: a,
        endMs: z,
        row: s,
        done: !!s.doneAt,
        ...s.stepId ? { stepId: s.stepId } : {},
        pinned: !!s.pinned || !!o.held?.(s),
        started: mine.some((h) => utcMs(h.start_time) < z && utcMs(h.end_time) > a) || focusing && o.live.start < z && o.now > a
      };
    }).sort((p, q) => p.start - q.start);
  }
  var openSteps = (t, sittings) => (t.steps ?? []).filter((x) => !x.done && !sittings.some((s) => s.stepId === x.id && s.done));
  function schedTaskFor(t, o) {
    const mine = o.sessions.filter((s) => s.todoId === t.id);
    const sittings = o.sittings.filter((x) => {
      const s = mine.find((y) => y.id === x.id);
      return !s || !carriedTo(s, mine);
    });
    const isCarry = (id) => {
      const s = mine.find((y) => y.id === id);
      return !!s && chainOf(s, mine)[0] !== s;
    };
    const ahead = sittings.filter((x) => !x.done && isCarry(x.id));
    const steps = t.steps?.length ? openSteps(t, o.sittings).map((x) => {
      const c = ahead.find((y) => y.stepId === x.id);
      return { id: x.id, minutes: c ? c.end - c.start : x.minutes };
    }) : void 0;
    const carryFloor = ahead.length ? o.logged + ahead.reduce((n, x) => n + x.end - x.start, 0) : 0;
    return {
      id: t.id,
      label: t.text,
      rank: o.rank,
      total: steps ? steps.reduce((n, x) => n + x.minutes, 0) : Math.max(o.total, carryFloor),
      logged: o.logged,
      due: o.due,
      sittings: sittings.map((s) => ({ id: s.id, start: s.start, end: s.end, done: s.done, pinned: s.pinned, started: s.started, ...isCarry(s.id) ? { soon: true } : {}, ...s.stepId ? { stepId: s.stepId } : {} })),
      ...steps ? { steps } : {},
      ...t.sittingCount && !steps ? { count: t.sittingCount } : {},
      ...t.priority === "high" ? { high: true } : {},
      ...t.remaining && !steps ? { explicit: { minutes: t.remaining.minutes, basis: t.remaining.basis, ...t.remaining.at ? { at: t.remaining.at } : {} } } : {},
      ...o.from !== void 0 ? { from: o.from } : {},
      ...o.until !== void 0 ? { until: o.until } : {},
      carryFloor
    };
  }
  function pendingCarry(a) {
    const plan = carryPlan(a);
    const add = /* @__PURE__ */ new Map();
    for (const c of plan.add) add.set(c.todo.id, [...add.get(c.todo.id) ?? [], { fromId: c.from.id, minutes: c.minutes, ...c.from.stepId ? { stepId: c.from.stepId } : {} }]);
    return { add, remove: new Set(plan.remove.map((s) => s.id)), finish: new Set(plan.finish), count: plan.add.length + plan.remove.length + plan.finish.length };
  }
  var ADOPT_DAYS = 21;
  function adoptable(a, autoImported, now) {
    if (!autoImported || !a.dueAt || a.submitted || a.done || a.linked || !a.hasSubject) return null;
    const due = Date.parse(a.dueAt);
    if (!Number.isFinite(due) || due < now) return null;
    return due > now + ADOPT_DAYS * 864e5 ? "later" : "now";
  }

  // src/lib/estimateContent.ts
  var FEATURE_VERSION = 1;
  var CONTENT_CONFIG = {
    /** Characters of HTML read at most, and of text kept after conversion. */
    maxHtml: 1e5,
    maxText: 2e4,
    /** A count above this is not believed (a range "1-500" is a page range or a typo). */
    maxProblems: 200,
    maxWords: 2e4,
    maxPages: 400,
    /** Comparable finished work needed before the ratio is used. */
    minComparable: 3,
    maxComparable: 8,
    /** Shrinkage: ratio^(n / (n + k)). k = 3: three comparables move halfway (in log terms). */
    shrinkK: 3,
    minRatio: 0.5,
    maxRatio: 2.5,
    /** Ratios this close to 1 leave the estimate as it is (noise, not a difference). */
    deadBand: 0.1
  };
  var DASH = "(?:-|–|—|to|through|thru|a|al|hasta|~|부터)";
  var ITEM = `\\d{1,3}(?![.]\\d)[a-z]?(?:\\s*${DASH}\\s*\\d{1,3}[a-z]?)?`;
  var PROBLEM_WORD = "(?:problems?|exercises?|questions?|qs?|probs?|exs?|problemas?|ejercicios?|preguntas?|actividades|문제|문항)";
  var PARITY = "(?:(odd|even|odd-numbered|even-numbered|impares|pares|홀수|짝수)\\s+(?:numbered\\s+)?)?";
  var LIST_RE = new RegExp(`${PARITY}(?:(?<![A-Za-z])${PROBLEM_WORD}\\s*(?:#|nos?\\.?|numbers?|n[uú]meros?)?|#)\\s*:?\\s*(?:\\d{1,2}\\.\\d{1,2}\\s*:?\\s*(?:#\\s*)?)?(${ITEM}(?:\\s*(?:,|and|y|&|및)\\s*(?:#\\s*)?${ITEM})*)(?:\\s*\\(?(odd|even|odds|evens|impares|pares|홀수|짝수)\\)?(?:\\s+only)?)?`, "giu");
  var QTY_RE = new RegExp(`(?<![\\d.])(\\d{1,3})\\s+(?:short\\s+|practice\\s+|word\\s+|review\\s+)?${PROBLEM_WORD}(?![A-Za-z])|문제\\s*(\\d{1,3})\\s*개|(\\d{1,3})\\s*개(?:의)?\\s*(?:문제|문항)`, "giu");
  var DELIVERABLES = [
    ["video", /\b(videos?|v[ií]deos?|film|filmar|grabar un v[ií]deo)\b|영상|동영상/iu],
    ["presentation", /\b(presentations?|presentaci[oó]n|presentar|slides?|diapositivas|powerpoint|google slides)\b|발표|프레젠테이션/iu],
    ["poster", /\b(posters?|p[oó]ster|cartel|infographic|infograf[ií]a)\b|포스터/iu],
    ["podcast", /\b(podcasts?)\b|팟캐스트/iu],
    ["model", /\b(maqueta|diorama|prototype|prototipo)\b|모형/iu],
    ["website", /\b(website|sitio web|p[aá]gina web)\b|웹사이트/iu]
  ];
  function cleanFeatures(raw) {
    if (!raw || typeof raw !== "object") return void 0;
    const r = raw;
    if (r.v !== FEATURE_VERSION || typeof r.rev !== "string" || r.rev.length > 40) return void 0;
    const f = { v: FEATURE_VERSION, rev: r.rev };
    const n = (k, max, nullable = false) => {
      const v = r[k];
      if (v === null && nullable) f[k] = null;
      else if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max) f[k] = Math.round(v);
    };
    n("problems", CONTENT_CONFIG.maxProblems);
    n("words", CONTENT_CONFIG.maxWords);
    n("pages", CONTENT_CONFIG.maxPages);
    n("readingPages", CONTENT_CONFIG.maxPages);
    n("quizQuestions", 999, true);
    n("quizMinutes", 999, true);
    n("rubricCriteria", 200);
    n("attachments", 200);
    if (Array.isArray(r.deliverables)) {
      const d = r.deliverables.filter((x) => typeof x === "string" && DELIVERABLES.some(([k]) => k === x));
      if (d.length) f.deliverables = [...new Set(d)];
    }
    if (r.text === true) f.text = true;
    return f;
  }
  var KNOWN_KINDS = ["exam", "quiz", "lab", "project", "discussion", "essay", "homework", "reading"];
  var REVIEW = /\b(review|reviews|repaso|study guide|gu[ií]a de estudio|practice|pr[aá]ctica|prep|preparation|preparaci[oó]n|corrections?|correcciones|wrapper)\b|복습|대비|정리/iu;
  var FINAL_NOT_EXAM = /\bfinal\s+(projects?|papers?|essays?|drafts?|presentations?|reports?|portfolios?|reflections?|videos?|labs?)\b/i;
  var TITLE_RULES = [
    ["project", /\b(projects?|proyectos?|projet|capstone|portfolio|portafolio|presentations?|presentaci[oó]n)\b|프로젝트|발표|\b(create|make|film|record|crear|hacer|grabar)\s+(an?\s+|un\s+|una\s+)?(v[ií]deo|podcast|poster|p[oó]ster)\b/iu],
    ["exam", /\b(exams?|examen|ex[aá]menes|midterms?|finals?|tests?|parcial(es)?|pruebas? (final|parcial))\b|시험|중간고사|기말고사/iu],
    ["quiz", /\b(quiz(zes)?|quizz|cuestionarios?|pruebas?|prueba corta)\b|퀴즈|쪽지시험/iu],
    ["lab", /\b(labs?|laboratorios?|laboratory)\b|실험/iu],
    ["discussion", /\b(discussions?|forums?|discusi[oó]n|foro|debate)\b|토론/iu],
    ["essay", /\b(essays?|papers?|drafts?|reflections?|responses?|reports?|write-?ups?|ensayos?|composici[oó]n|redacci[oó]n|informes?|reflexi[oó]n|borrador)\b|에세이|보고서|감상문|작문|레포트|리포트/iu],
    ["homework", /\b(homework|hw|problem sets?|psets?|worksheets?|tareas?|deberes|ejercicios|hojas? de trabajo|actividad(es)?|assignment sheet)\b|과제|숙제|연습문제|문제지/iu],
    ["reading", /\b(reading|readings|chapters?|lectura|lecturas|leer|cap[ií]tulos?)\b|\bch\.\s*\d|읽기|독서|챕터/iu]
  ];
  function fromText(s) {
    if (!s) return void 0;
    for (const [kind, re] of TITLE_RULES) {
      if (!re.test(s)) continue;
      if (kind === "exam") {
        if (REVIEW.test(s) || /쪽지시험/.test(s)) continue;
        const onlyFinal = !/\b(exams?|examen|ex[aá]menes|midterms?|tests?|parcial(es)?|pruebas?)\b|시험|중간고사|기말고사/iu.test(s);
        if (onlyFinal && (FINAL_NOT_EXAM.test(s) || TITLE_RULES.some(([k, r]) => k !== "exam" && r.test(s)))) continue;
      }
      if (kind === "quiz" && REVIEW.test(s) && !/\bquiz/i.test(s)) continue;
      return kind;
    }
    return void 0;
  }
  function fromContent(submissionTypes, f) {
    const types = submissionTypes ?? [];
    if (types.includes("online_quiz")) return "quiz";
    if (types.includes("discussion_topic")) return "discussion";
    if (!f) return void 0;
    const votes = /* @__PURE__ */ new Set();
    if (f.words || f.pages) votes.add("essay");
    if (f.problems) votes.add("homework");
    if (f.readingPages && !f.words && !f.pages && !f.problems) votes.add("reading");
    if (f.deliverables?.some((d) => d !== "presentation") && !f.problems) votes.add("project");
    return votes.size === 1 ? [...votes][0] : void 0;
  }
  function classify(input) {
    const user = input.userKind && KNOWN_KINDS.includes(input.userKind) ? input.userKind : void 0;
    return user ?? fromText(input.title) ?? (input.group ? fromText(input.group) : void 0) ?? fromContent(input.submissionTypes, input.features);
  }
  var MEASURES = {
    homework: ["problems"],
    essay: ["words", "pages"],
    reading: ["readingPages"],
    quiz: ["quizQuestions"],
    lab: ["problems"],
    discussion: ["words"]
  };
  var valueOf = (f, m) => {
    const v = f?.[m];
    return typeof v === "number" && v > 0 ? v : void 0;
  };
  function measureFor(kind, f) {
    for (const m of kind && MEASURES[kind] || ["problems"]) if (valueOf(f, m) !== void 0) return m;
    return void 0;
  }
  function weightedMedian(values, weights) {
    const pts = values.map((v, i) => [v, weights[i]]).sort((a, b) => a[0] - b[0]);
    const total2 = pts.reduce((n, [, w]) => n + w, 0);
    let cum = 0;
    for (const [v, w] of pts) {
      cum += w;
      if (cum >= total2 / 2 - 1e-9) return v;
    }
    return pts[pts.length - 1][0];
  }
  function contentAdjustment(target, kind, comparable, recencyDecay, config = CONTENT_CONFIG) {
    const measure = measureFor(kind, target);
    if (!measure) return null;
    const targetValue = valueOf(target, measure);
    const pool = comparable.filter((o) => valueOf(o.features, measure) !== void 0).sort((a, b) => b.lastAt - a.lastAt).slice(0, config.maxComparable);
    if (pool.length < config.minComparable) return null;
    const weights = pool.map((_, i) => recencyDecay ** i);
    const referenceValue = weightedMedian(pool.map((o) => valueOf(o.features, measure)), weights);
    const rawRatio = targetValue / referenceValue;
    const n = pool.length;
    const shrunk = Math.exp(Math.log(rawRatio) * n / (n + config.shrinkK));
    const bounded = Math.min(config.maxRatio, Math.max(config.minRatio, shrunk));
    const applied = Math.abs(bounded - 1) > config.deadBand;
    return { measure, targetValue, referenceValue, comparable: n, rawRatio, ratio: applied ? bounded : 1, applied };
  }
  var UNIT = {
    problems: ["problem", "problems"],
    words: ["word", "words"],
    pages: ["page", "pages"],
    readingPages: ["page to read", "pages to read"],
    quizQuestions: ["question", "questions"]
  };
  var unit = (m, n) => UNIT[m][n === 1 ? 0 : 1];
  var shown = (n) => n >= 1e3 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : String(Math.round(n));
  var adjustmentLine = (a, scope = "your recent ones") => `${shown(a.targetValue)} ${unit(a.measure, a.targetValue)}; ${scope} had about ${shown(a.referenceValue)}`;

  // src/lib/estimateCalibration.ts
  var ADAPTIVE_VERSION = 1;
  var ADAPTIVE_CONFIG = {
    /** Comparable finished predictions needed before any correction. */
    minSample: 5,
    /** The most recent this many are used. */
    maxSample: 20,
    /** Recency weight: newest 1, each older one this times the next (gentler than the baseline's 0.85: 20 points). */
    recencyDecay: 0.92,
    /** Strength n / (n + k) in log space: 5 → half, 20 → 0.8. */
    shrinkK: 5,
    minFactor: 0.75,
    maxFactor: 1.5,
    /** A factor this close to 1 is left out (noise, not a pattern). */
    neutralBand: 0.08,
    /** A single task whose actual/predicted is beyond these is untrustworthy (timer left running, most work untimed). */
    minRatio: 0.25,
    maxRatio: 4
  };
  var COMPATIBLE_METHODS = ["range-v2", "range-v3", "range-v4", "range-v5"];
  var HISTORY_SOURCES = /* @__PURE__ */ new Set(["course-group", "course-type", "course", "type"]);
  function parseMethod(method) {
    const m = /^(range-v\d+):([a-z-]+)((?:\+[a-z]+)*)(?:;pre=(\d{1,4})\/(\d{1,4})\/(\d{1,4}))?$/.exec(String(method ?? ""));
    if (!m) return void 0;
    const flags = m[3].split("+").filter(Boolean);
    return {
      version: m[1],
      source: m[2],
      contentAdjusted: flags.includes("content"),
      adaptiveApplied: flags.includes("adaptive"),
      ...m[4] ? { pre: { lower: Number(m[4]), upper: Number(m[5]), planning: Number(m[6]) } } : {}
    };
  }
  function calibrationOf(t, config = ADAPTIVE_CONFIG) {
    const o = t.original;
    if (!o) return "no-prediction";
    const at = Date.parse(o.at);
    if (![o.low, o.high, o.planning].every((n) => Number.isFinite(n) && n > 0) || o.low > o.high || !Number.isFinite(at)) return "invalid-prediction";
    const parsed = parseMethod(o.method);
    if (!parsed || !COMPATIBLE_METHODS.includes(parsed.version)) return "incompatible-method";
    if (parsed.adaptiveApplied && !parsed.pre) return "incompatible-method";
    if (t.estimatedMinutes && t.estimatedMinutes > 0 && Math.round(t.estimatedMinutes) !== Math.round(o.planning)) return "manual-override";
    if (!(t.actualMinutes > 0) || !Number.isFinite(t.actualMinutes)) return "no-actual";
    if (!t.firstWorkAt) return "unknown-timing";
    if (at > t.firstWorkAt) return "predicted-after-work";
    const pre = parsed.pre ?? { lower: o.low, upper: o.high, planning: o.planning };
    if (!(pre.lower > 0) || pre.lower > pre.upper) return "invalid-prediction";
    const ratio = t.actualMinutes / ((pre.lower + pre.upper) / 2);
    if (ratio < config.minRatio || ratio > config.maxRatio) return "implausible-ratio";
    return {
      assignmentKey: t.assignmentKey ?? t.taskId,
      taskId: t.taskId,
      subjectId: t.subjectId,
      ...t.kind ? { kind: t.kind } : {},
      ...t.groupKey ? { groupKey: t.groupKey } : {},
      predictedLowerMinutes: o.low,
      predictedUpperMinutes: o.high,
      preAdaptiveLowerMinutes: pre.lower,
      preAdaptiveUpperMinutes: pre.upper,
      preAdaptivePlanningMinutes: pre.planning,
      actualCompletedMinutes: t.actualMinutes,
      predictedAt: at,
      firstWorkAt: t.firstWorkAt,
      completedAt: t.completedAt,
      methodologyVersion: parsed.version,
      source: parsed.source,
      contentAdjusted: parsed.contentAdjusted,
      adaptiveApplied: parsed.adaptiveApplied,
      ratio
    };
  }
  var comparableContext = (o, contentAdjusted) => HISTORY_SOURCES.has(o.source) && o.contentAdjusted === contentAdjusted;
  function weightedMedian2(values, weights) {
    const pts = values.map((v, i) => [v, weights[i]]).sort((a, b) => a[0] - b[0]);
    const total2 = pts.reduce((n, [, w]) => n + w, 0);
    let cum = 0;
    for (let i = 0; i < pts.length; i++) {
      cum += pts[i][1];
      if (Math.abs(cum - total2 / 2) < 1e-9 && i + 1 < pts.length) return (pts[i][0] + pts[i + 1][0]) / 2;
      if (cum > total2 / 2) return pts[i][0];
    }
    return pts[pts.length - 1][0];
  }
  function residualCorrection(obs, level, config = ADAPTIVE_CONFIG) {
    const byTask = /* @__PURE__ */ new Map();
    for (const o of obs) if (!byTask.has(o.taskId)) byTask.set(o.taskId, o);
    const pool = [...byTask.values()].sort((a, b) => b.completedAt - a.completedAt || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0)).slice(0, config.maxSample);
    if (pool.length < config.minSample) return null;
    const logs = pool.map((o) => Math.log(o.ratio));
    const weights = pool.map((_, i) => config.recencyDecay ** i);
    const med = weightedMedian2(logs, weights);
    const n = pool.length;
    const raw = Math.exp(med * n / (n + config.shrinkK));
    const bounded = Math.min(config.maxFactor, Math.max(config.minFactor, raw));
    const applied = Math.abs(bounded - 1) > config.neutralBand;
    return { version: ADAPTIVE_VERSION, level, sample: n, medianRatio: Math.exp(med), factor: applied ? bounded : 1, applied };
  }

  // src/lib/estimator.ts
  var METHOD_VERSION = "range-v5";
  var ESTIMATOR_CONFIG = {
    minSessionMinutes: 5,
    maxSample: 8,
    minSample: 3,
    outlierFactor: 3,
    recencyDecay: 0.85,
    lowerPercentile: 0.25,
    upperPercentile: 0.75,
    displayStep: 15,
    planningStep: 5,
    planningPosition: 0.5,
    /** range-v5: the typical/general range is scaled to the student's own pace once this many tasks are finished. */
    paceMinSample: 3,
    /** Shrinkage toward 1 for the pace factor: n / (n + paceShrink). */
    paceShrink: 3,
    paceMin: 0.5,
    paceMax: 2,
    /** range-v5: the course's finished work of this kind or no kind, before the kind across courses. */
    courseLevel: true,
    /** range-v5: widen the range to how far each past task fell from the others (leave-one-out), never narrow it. */
    looWiden: true,
    shortest: 15,
    longest: 600
  };
  var TYPICAL_RANGES = {
    exam: [120, 210],
    quiz: [30, 60],
    lab: [90, 150],
    project: [180, 300],
    discussion: [15, 45],
    essay: [120, 240],
    homework: [60, 120],
    reading: [30, 60]
  };
  var GENERIC_RANGE = [45, 75];
  var SITTING = / · \d+ of \d+$/;
  var baseTitle = (t) => t.replace(SITTING, "").trim();
  function endOf(s) {
    for (const t of [s.end_time, s.start_time]) {
      if (!t) continue;
      const ms2 = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`);
      if (Number.isFinite(ms2)) return ms2;
    }
    const d = s.date ? Date.parse(`${s.date}T12:00:00Z`) : NaN;
    return Number.isFinite(d) ? d : 0;
  }
  function startOf(s, minutes) {
    const parse = (t) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`);
    if (s.start_time) {
      const ms2 = parse(s.start_time);
      if (Number.isFinite(ms2)) return ms2;
    }
    if (s.end_time) {
      const ms2 = parse(s.end_time);
      if (Number.isFinite(ms2)) return ms2 - minutes * 6e4;
    }
    return 0;
  }
  function normalizeHistory(sessions, tasks, infoOf, config = ESTIMATOR_CONFIG) {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const byCanvas = /* @__PURE__ */ new Map();
    const byTitle = /* @__PURE__ */ new Map();
    for (const t of tasks) {
      if (t.assignmentId && t.canvasHost) {
        const k2 = `${t.canvasHost}|${t.assignmentId}`;
        byCanvas.set(k2, [...byCanvas.get(k2) ?? [], t]);
      }
      const k = `${t.subjectId ?? ""}|${baseTitle(t.text)}`;
      byTitle.set(k, [...byTitle.get(k) ?? [], t]);
    }
    const taskFor = (s) => {
      if (s.todo_id) return byId.get(s.todo_id);
      if (s.canvas_host && s.canvas_assignment_id) {
        const hits2 = (byCanvas.get(`${s.canvas_host}|${s.canvas_assignment_id}`) ?? []).filter((t) => !s.canvas_course_id || !t.canvasCourseId || t.canvasCourseId === s.canvas_course_id);
        return hits2.length === 1 ? hits2[0] : void 0;
      }
      if (!s.task_text || !s.subject_id) return void 0;
      const hits = byTitle.get(`${s.subject_id}|${baseTitle(s.task_text)}`) ?? [];
      return hits.length === 1 ? hits[0] : void 0;
    };
    const seen = /* @__PURE__ */ new Set();
    const sums = /* @__PURE__ */ new Map();
    for (const s of sessions) {
      const minutes = Number(s.duration_seconds) / 60;
      if (!Number.isFinite(minutes) || minutes < config.minSessionMinutes) continue;
      if (s.id !== void 0 && s.id !== null) {
        const key = String(s.id);
        if (seen.has(key)) continue;
        seen.add(key);
      }
      const task = taskFor(s);
      if (!task) continue;
      const at = endOf(s);
      const start = startOf(s, minutes);
      const cur = sums.get(task.id);
      if (cur) {
        cur.minutes += minutes;
        cur.sessions += 1;
        cur.lastAt = Math.max(cur.lastAt, at);
        cur.firstAt = cur.firstAt && start ? Math.min(cur.firstAt, start) : 0;
      } else sums.set(task.id, { task, minutes, sessions: 1, lastAt: at, firstAt: start });
    }
    const out = [];
    for (const { task, minutes, sessions: n, lastAt, firstAt } of sums.values()) {
      if (task.status !== "done") continue;
      const title = baseTitle(task.text);
      const raw = infoOf?.(task);
      const info = raw && "key" in raw ? { group: raw } : raw;
      const group = info?.group;
      const kind = classify({ title, group: group?.name, userKind: task.kind, submissionTypes: info?.submissionTypes, features: info?.features });
      const cal = calibrationOf({
        taskId: task.id,
        subjectId: task.subjectId ?? null,
        ...kind ? { kind } : {},
        ...group ? { groupKey: group.key } : {},
        ...task.assignmentId && task.canvasHost ? { assignmentKey: `${task.canvasHost.toLowerCase()}|${task.canvasCourseId ?? ""}|${task.assignmentId}` } : {},
        original: task.original,
        estimatedMinutes: task.estimatedMinutes,
        actualMinutes: minutes,
        firstWorkAt: firstAt,
        completedAt: lastAt
      });
      out.push({
        taskId: task.id,
        subjectId: task.subjectId ?? null,
        title,
        kind,
        ...group ? { group: group.name, groupKey: group.key } : {},
        ...info?.features ? { features: info.features } : {},
        minutes,
        sessions: n,
        lastAt,
        ...firstAt ? { firstWorkAt: firstAt } : {},
        ...typeof cal === "string" ? task.original ? { calibrationIssue: cal } : {} : { calibration: cal }
      });
    }
    return out.sort(byRecency);
  }
  var byRecency = (a, b) => b.lastAt - a.lastAt || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0);
  function median(xs) {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function weightedPercentile(values, weights, p) {
    const pts = values.map((v, i) => [v, weights[i]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const total2 = pts.reduce((n, [, w]) => n + w, 0);
    let cum = 0;
    const pos = pts.map(([v, w]) => {
      cum += w;
      return [(cum - w / 2) / total2, v];
    });
    if (p <= pos[0][0]) return pos[0][1];
    for (let i = 1; i < pos.length; i++) {
      const [p1, v1] = pos[i];
      if (p <= p1) {
        const [p0, v0] = pos[i - 1];
        return p1 === p0 ? v1 : v0 + (v1 - v0) * (p - p0) / (p1 - p0);
      }
    }
    return pos[pos.length - 1][1];
  }
  var recencyWeights = (n, decay = ESTIMATOR_CONFIG.recencyDecay) => Array.from({ length: n }, (_, i) => decay ** i);
  function shapeRange(low, high, config = ESTIMATOR_CONFIG) {
    const step = config.displayStep;
    let lower2 = Math.floor(low / step + 1e-9) * step;
    let upper = Math.ceil(high / step - 1e-9) * step;
    lower2 = Math.min(config.longest - step, Math.max(config.shortest, lower2));
    upper = Math.min(config.longest, Math.max(lower2 + step, upper));
    const raw = lower2 + config.planningPosition * (upper - lower2);
    const planning = Math.min(upper, Math.max(lower2, Math.ceil(raw / config.planningStep - 1e-9) * config.planningStep));
    return { lowerMinutes: lower2, upperMinutes: upper, planningMinutes: planning };
  }
  function usableSample(obs, config = ESTIMATOR_CONFIG) {
    const recent = [...obs].sort(byRecency).slice(0, config.maxSample);
    if (recent.length < config.minSample) return null;
    const m = median(recent.map((o) => o.minutes));
    const kept = recent.filter((o) => o.minutes <= config.outlierFactor * m);
    return kept.length >= config.minSample ? kept : null;
  }
  function confidenceOf(source, n, spread) {
    if (source === "typical" || source === "generic") return "low";
    if (n >= 5 && spread <= 0.5 && source !== "type") return "high";
    if (spread <= 1) return "medium";
    return "low";
  }
  var PLURAL = {
    exam: "exams",
    quiz: "quizzes",
    lab: "labs",
    project: "projects",
    discussion: "discussions",
    essay: "essays",
    homework: "homework assignments",
    reading: "readings"
  };
  var article = (kind) => kind === "homework" ? "homework" : `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;
  function explain(source, n, target, kind, group) {
    switch (source) {
      case "course-group":
        return `Based on your last ${n} in ${group}`;
      case "course-type":
        return `Based on your last ${n} ${PLURAL[kind] ?? "assignments"}${target.subjectName ? ` in ${target.subjectName}` : ""}`;
      case "course":
        return `Based on your last ${n} assignments${target.subjectName ? ` in ${target.subjectName}` : " in this course"}`;
      case "type":
        return `Based on your last ${n} ${PLURAL[kind] ?? "assignments"} across your courses`;
      case "typical":
        return `Typical for ${article(kind)}; Soma learns your pace`;
      default:
        return "General estimate; Soma learns your pace";
    }
  }
  function estimateAssignment(target, history, config = ESTIMATOR_CONFIG, options = {}) {
    const group = target.groupKey ? target.group || void 0 : void 0;
    const kind = classify({ title: baseTitle(target.title), group: target.group, userKind: target.kind, submissionTypes: target.submissionTypes, features: target.features });
    const pool = history.filter((o) => o.taskId !== target.taskId && Number.isFinite(o.minutes) && o.minutes > 0);
    const inCourse = target.subjectId ? pool.filter((o) => o.subjectId === target.subjectId) : [];
    const levels = [];
    if (group && target.subjectId) levels.push(["course-group", inCourse.filter((o) => o.groupKey === target.groupKey)]);
    if (kind) {
      if (target.subjectId) levels.push(["course-type", inCourse.filter((o) => o.kind === kind)]);
    }
    if (config.courseLevel && target.subjectId) levels.push(["course", inCourse.filter((o) => !o.kind || !kind || o.kind === kind)]);
    if (kind) levels.push(["type", pool.filter((o) => o.kind === kind)]);
    for (const [source2, obs] of levels) {
      const sample = usableSample(obs, config);
      if (!sample) continue;
      const values = sample.map((o) => o.minutes);
      const weights = recencyWeights(sample.length, config.recencyDecay);
      const p25raw = weightedPercentile(values, weights, config.lowerPercentile);
      const p50 = weightedPercentile(values, weights, 0.5);
      const p75raw = weightedPercentile(values, weights, config.upperPercentile);
      const [p25, p75] = config.looWiden ? widened(values, weights, p25raw, p50, p75raw) : [p25raw, p75raw];
      const wide = shapeRange(p25, p75, config);
      const shaped = { ...wide, planningMinutes: Math.min(wide.upperMinutes, Math.max(wide.lowerMinutes, shapeRange(p25raw, p75raw, config).planningMinutes)) };
      const base = {
        ...shaped,
        medianMinutes: p50,
        source: source2,
        sampleSize: sample.length,
        confidence: confidenceOf(source2, sample.length, p50 > 0 ? (p75 - p25) / p50 : Infinity),
        explanation: explain(source2, sample.length, target, kind, group),
        ...kind ? { kind } : {},
        methodologyVersion: METHOD_VERSION
      };
      const withC = options.contentAware ? withContent(base, p25, p75, target, kind, group, levels, config, options.content) : { e: base, lo: p25, hi: p75 };
      return options.adaptive ? withAdaptive(withC.e, withC.lo, withC.hi, target, kind, group, pool, inCourse, config, options.adaptiveConfig) : withC.e;
    }
    const [lo, hi] = kind ? TYPICAL_RANGES[kind] : GENERIC_RANGE;
    const source = kind ? "typical" : "generic";
    const pace = paceOf(pool, config);
    return {
      ...shapeRange(lo * pace, hi * pace, config),
      source,
      sampleSize: 0,
      confidence: "low",
      explanation: explain(source, 0, target, kind, group) + (pace !== 1 ? ", scaled to your pace" : ""),
      ...kind ? { kind } : {},
      methodologyVersion: METHOD_VERSION
    };
  }
  function withContent(base, p25, p75, target, kind, group, levels, config, content = CONTENT_CONFIG) {
    const same = { e: base, lo: p25, hi: p75 };
    if (!target.features) return same;
    for (const [source, obs] of levels) {
      const recent = [...obs].sort(byRecency);
      const m = recent.length ? median(recent.slice(0, config.maxSample).map((o) => o.minutes)) : 0;
      const pool = recent.filter((o) => o.minutes <= config.outlierFactor * m);
      const adj = contentAdjustment(target.features, kind, pool, config.recencyDecay, content);
      if (!adj) continue;
      const baseline = { lowerMinutes: base.lowerMinutes, upperMinutes: base.upperMinutes, planningMinutes: base.planningMinutes };
      if (!adj.applied) return { e: { ...base, baseline, content: adj }, lo: p25, hi: p75 };
      const shaped = shapeRange(p25 * adj.ratio, p75 * adj.ratio, config);
      return { e: { ...base, ...shaped, baseline, content: adj, explanation: adjustmentLine(adj, scopeOf(source, adj.comparable, target, kind, group)) }, lo: p25 * adj.ratio, hi: p75 * adj.ratio };
    }
    return same;
  }
  function withAdaptive(pre, lo, hi, target, kind, group, pool, inCourse, config, adaptive = ADAPTIVE_CONFIG) {
    if (pre.source !== "course-group" && pre.source !== "course-type" && pre.source !== "type") return pre;
    const contentAdjusted = !!pre.content?.applied;
    const usable = (obs) => obs.flatMap((o) => o.calibration && comparableContext(o.calibration, contentAdjusted) ? [o.calibration] : []);
    const levels = [];
    if (group && target.subjectId && target.groupKey) levels.push(["course-group", usable(inCourse.filter((o) => o.groupKey === target.groupKey))]);
    if (kind) {
      if (target.subjectId) levels.push(["course-type", usable(inCourse.filter((o) => o.kind === kind))]);
      levels.push(["type", usable(pool.filter((o) => o.kind === kind))]);
    }
    const preAdaptive = { lowerMinutes: pre.lowerMinutes, upperMinutes: pre.upperMinutes, planningMinutes: pre.planningMinutes };
    for (const [level, obs] of levels) {
      const c = residualCorrection(obs, level, adaptive);
      if (!c) continue;
      if (!c.applied) return { ...pre, preAdaptive, adaptive: c };
      const shaped = shapeRange(lo * c.factor, hi * c.factor, config);
      const changed = shaped.lowerMinutes !== pre.lowerMinutes || shaped.upperMinutes !== pre.upperMinutes || shaped.planningMinutes !== pre.planningMinutes;
      return { ...pre, ...shaped, preAdaptive, adaptive: c, ...changed ? { explanation: `${pre.explanation}; adjusted using your recent completion times` } : {} };
    }
    return pre;
  }
  function scopeOf(source, n, target, kind, group) {
    switch (source) {
      case "course-group":
        return `your last ${n} in ${group}`;
      case "course-type":
        return `your last ${n} ${PLURAL[kind] ?? "assignments"}${target.subjectName ? ` in ${target.subjectName}` : ""}`;
      case "course":
        return `your last ${n} assignments${target.subjectName ? ` in ${target.subjectName}` : ""}`;
      default:
        return `your last ${n} ${PLURAL[kind] ?? "assignments"}`;
    }
  }
  function widened(values, weights, p25, p50, p75) {
    if (values.length < 3 || p50 <= 0) return [p25, p75];
    const dist = values.map((v, i) => Math.abs(Math.log(v / median(values.filter((_, j) => j !== i)))));
    const q = weightedPercentile(dist, weights, 0.5);
    return [Math.min(p25, p50 * Math.exp(-q)), Math.max(p75, p50 * Math.exp(q))];
  }
  function paceOf(pool, config = ESTIMATOR_CONFIG) {
    const recent = [...pool].sort(byRecency).slice(0, config.maxSample);
    if (recent.length < config.paceMinSample) return 1;
    const logs = recent.map((o) => {
      const [lo, hi] = o.kind && TYPICAL_RANGES[o.kind] ? TYPICAL_RANGES[o.kind] : GENERIC_RANGE;
      return Math.log(o.minutes / ((lo + hi) / 2));
    });
    const m = weightedPercentile(logs, recencyWeights(logs.length, config.recencyDecay), 0.5);
    const shrunk = Math.exp(m * recent.length / (recent.length + config.paceShrink));
    return Math.min(config.paceMax, Math.max(config.paceMin, Math.round(shrunk * 100) / 100));
  }
  var groupKeyOf = (host, courseId, groupId) => `${host.toLowerCase()}|${courseId}|${groupId}`;
  var assignmentKey = (m) => `${m.host.toLowerCase()}|${m.courseId}|${m.assignmentId}`;
  function targetOf(m, subject) {
    return {
      taskId: m.todoId ?? null,
      title: m.title,
      subjectId: subject?.id ?? null,
      subjectName: subject?.name ?? "",
      ...m.groupName ? { group: m.groupName } : {},
      ...m.groupId ? { groupKey: groupKeyOf(m.host, m.courseId, m.groupId) } : {},
      ...m.kind ? { kind: m.kind } : {},
      ...m.features ? { features: m.features } : {},
      ...m.submissionTypes?.length ? { submissionTypes: m.submissionTypes } : {}
    };
  }
  function canvasDirectory(snapshots) {
    const byId = /* @__PURE__ */ new Map();
    const names = /* @__PURE__ */ new Map();
    for (const s of snapshots) {
      if (s.kind && s.kind !== "canvas") continue;
      const host = s.host.toLowerCase();
      for (const g of s.groups ?? []) names.set(groupKeyOf(host, g.courseId, g.id), g.name ?? "");
      for (const a of s.assignments ?? []) {
        const features = cleanFeatures(a.features);
        const types = Array.isArray(a.submissionTypes) ? a.submissionTypes.filter((t) => typeof t === "string") : void 0;
        byId.set(a.id, [...byId.get(a.id) ?? [], { host, courseId: a.courseId, groupId: a.groupId, ...features ? { features } : {}, ...types?.length ? { submissionTypes: types } : {} }]);
      }
    }
    const hitOf = (host, assignmentId) => {
      if (!assignmentId) return void 0;
      const hits = (byId.get(assignmentId) ?? []).filter((h) => !host || h.host === host.toLowerCase());
      return hits.length === 1 ? hits[0] : void 0;
    };
    const groupOf = (host, assignmentId) => {
      const hit = hitOf(host, assignmentId);
      if (!hit || !hit.groupId) return void 0;
      const key = groupKeyOf(hit.host, hit.courseId, hit.groupId);
      return { key, name: names.get(key) ?? "" };
    };
    const infoOf = (host, assignmentId) => {
      const hit = hitOf(host, assignmentId);
      if (!hit) return void 0;
      const group = groupOf(host, assignmentId);
      return { ...group ? { group } : {}, ...hit.features ? { features: hit.features } : {}, ...hit.submissionTypes ? { submissionTypes: hit.submissionTypes } : {} };
    };
    return { groupOf, infoOf, groupOfTask: (t) => groupOf(t.canvasHost, t.assignmentId), infoOfTask: (t) => infoOf(t.canvasHost, t.assignmentId) };
  }
  function isOutstanding(m, now) {
    if (m.published === false) return false;
    if (m.todoDone) return false;
    const s = m.submission ?? {};
    if (s.excused) return false;
    const handedIn = !!s.submittedAt || s.state === "submitted" || s.state === "graded" || s.state === "pending_review";
    if (handedIn && !s.redo) return false;
    if (m.lockAt && Date.parse(m.lockAt) < now) return false;
    const offline = !!m.submissionTypes?.length && m.submissionTypes.every((t) => OFFLINE.has(t));
    if (offline && m.dueAt && Date.parse(m.dueAt) < now) return false;
    return true;
  }
  var OFFLINE = /* @__PURE__ */ new Set(["none", "on_paper", "not_graded"]);

  // src/lib/forecast.ts
  var FORECAST_VERSION = "forecast-v1";
  var HORIZON_DAYS = 7;
  var MAX_SIM_DAYS = 60;
  var STALE_HOURS = 12;
  var MIN_IMPROVEMENT = 15;
  var EARLIEST_START = 7 * 60;
  var LATEST_END = 23 * 60;
  var DAY2 = 1440;
  var formatters = /* @__PURE__ */ new Map();
  function partsOf(ms2, tz) {
    let f = formatters.get(tz);
    if (!f) {
      f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
      formatters.set(tz, f);
    }
    const p = {};
    for (const x of f.formatToParts(new Date(ms2))) if (x.type !== "literal") p[x.type] = Number(x.value);
    return { y: p.year, m: p.month, d: p.day, hh: p.hour % 24, mm: p.minute };
  }
  var dayNumber = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / 864e5);
  var ymdOf = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
  var dayNumberOf = (ymd) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return dayNumber(y, m, d);
  };
  var hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  function localClock(timezone, nowMs) {
    const now = partsOf(nowMs, timezone);
    const day0 = dayNumber(now.y, now.m, now.d);
    const wall = (ms2) => {
      const p = partsOf(ms2, timezone);
      return (dayNumber(p.y, p.m, p.d) - day0) * DAY2 + p.hh * 60 + p.mm;
    };
    const msOf = (w) => {
      const day = Math.floor(w / DAY2), min = w - day * DAY2;
      const [y, m, d] = ymdOf(day0 + day).split("-").map(Number);
      let guess = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60);
      for (let i = 0; i < 3; i++) {
        const off = wall(guess) - w;
        if (!off) break;
        guess -= off * 6e4;
      }
      return guess;
    };
    return {
      day0,
      wall,
      msOf,
      iso: (w) => new Date(msOf(w)).toISOString(),
      dateOf: (day) => ymdOf(day0 + day),
      dayOfDate: (ymd) => dayNumberOf(ymd) - day0,
      weekdayOf: (day) => new Date((day0 + day) * 864e5).getUTCDay(),
      /** A deadline: a date alone is that day's 11:59 PM, local. */
      deadline: (due) => due.length <= 10 ? (dayNumberOf(due) - day0) * DAY2 + 23 * 60 + 59 : wall(Date.parse(due))
    };
  }
  function merge(segs) {
    const out = [];
    for (const [a, z] of [...segs].filter(([a2, z2]) => z2 > a2).sort((p, q) => p[0] - q[0])) {
      const last = out[out.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], z);
      else out.push([a, z]);
    }
    return out;
  }
  function minus(set, cut) {
    let out = set;
    for (const [a, z] of cut) {
      const next = [];
      for (const [x, y] of out) {
        if (y <= a || x >= z) {
          next.push([x, y]);
          continue;
        }
        if (x < a) next.push([x, a]);
        if (y > z) next.push([z, y]);
      }
      out = next;
    }
    return out;
  }
  var overlap = (a, z, x, y) => Math.max(0, Math.min(z, y) - Math.max(a, x));
  var total = (segs) => segs.reduce((n, [a, z]) => n + z - a, 0);
  var lower = (s) => (s ?? "").toLowerCase();
  var utcMs2 = (s) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  var GRADED = /* @__PURE__ */ new Set(["submitted", "graded", "pending_review", "complete"]);
  function normalize(src) {
    const nowMs = Date.parse(src.now);
    const clock = localClock(src.timezone, nowMs);
    const nowWall = clock.wall(nowMs);
    const startDay = src.window ? clock.dayOfDate(src.window.startDate) : 0;
    const days = src.window?.days ?? HORIZON_DAYS;
    const windowStart = Math.max(nowWall, startDay * DAY2), windowEnd = (startDay + days) * DAY2;
    const studyWindow = src.settings?.studyWindow && typeof src.settings.studyWindow.start === "string" ? src.settings.studyWindow : DEFAULT_STUDY_WINDOW;
    const settings = {
      studyWindow,
      chunks: src.settings?.chunks,
      schedule: src.settings?.schedule,
      ...typeof src.settings?.invadePersonalTime === "boolean" ? { invadePersonalTime: src.settings.invadePersonalTime } : {}
    };
    const prefs = resolvePrefs(settings);
    const today = clock.dateOf(0);
    const autoImported = settings.schedule?.autoImported ?? true;
    const managedOf = (t) => !t.dismissed && isManaged({ status: t.status, dueDate: t.dueDate ?? void 0, kind: t.kind ?? void 0, autoSchedule: typeof t.autoSchedule === "boolean" ? t.autoSchedule : void 0 }, autoImported, today);
    const sites = src.canvas.filter((s) => !s.kind || s.kind === "canvas");
    const canvasSites = sites.map((s) => {
      const synced = s.syncedAt ? Date.parse(s.syncedAt) : NaN;
      return { host: lower(s.host), syncedAt: s.syncedAt ?? null, stale: !Number.isFinite(synced) || nowMs - synced > STALE_HOURS * 36e5, incompleteCourses: (s.incomplete ?? []).length, assignments: (s.assignments ?? []).length, undatedAssignments: (s.assignments ?? []).filter((a) => !a.dueAt).length };
    });
    const dir = canvasDirectory(sites);
    const subjects = src.subjects;
    const subjectById = new Map(subjects.map((s) => [s.id, s]));
    const subjectForCourse = (courseId, courseName) => subjects.find((s) => s.canvasCourseId === courseId) ?? (courseName ? subjects.find((s) => s.name.trim().toLowerCase() === courseName.trim().toLowerCase()) : void 0) ?? null;
    const byId = /* @__PURE__ */ new Map();
    for (const s of sites) {
      const host = lower(s.host);
      const names = new Map((s.courses ?? []).map((c) => [c.id, c.name]));
      for (const a of s.assignments ?? []) byId.set(a.id, [...byId.get(a.id) ?? [], { host, a, courseName: names.get(a.courseId) ?? null }]);
    }
    const canvasOf = (host, id) => {
      if (!id) return void 0;
      const hits = (byId.get(id) ?? []).filter((h) => !host || h.host === lower(host));
      return hits.length === 1 ? hits[0] : void 0;
    };
    const metaOf = (h, todo) => ({
      host: h.host,
      courseId: h.a.courseId,
      assignmentId: h.a.id,
      title: h.a.name ?? "",
      courseName: h.courseName ?? void 0,
      ...h.a.groupId ? { groupId: h.a.groupId } : {},
      dueAt: h.a.dueAt ?? null,
      ...h.a.lockAt ? { lockAt: h.a.lockAt } : {},
      submission: { state: h.a.workflowState, submittedAt: h.a.submittedAt ?? null, excused: !!h.a.excused, missing: !!h.a.missing },
      ...h.a.submissionTypes?.length ? { submissionTypes: h.a.submissionTypes } : {},
      ...todo ? { todoId: todo.id, todoDone: todo.status === "done" } : {}
    });
    const taskRows = src.todos.map((t) => ({
      id: t.id,
      text: t.text,
      status: t.status,
      subjectId: t.subjectId ?? null,
      ...t.chosenKind ? { kind: t.chosenKind } : {},
      assignmentId: t.assignmentId ?? null,
      canvasHost: t.canvasHost ?? null,
      canvasCourseId: t.canvasCourseId ?? null,
      ...t.original ? { original: t.original } : {},
      ...t.estimatedMinutes ? { estimatedMinutes: t.estimatedMinutes } : {}
    }));
    const obs = normalizeHistory(src.history, taskRows, dir.infoOfTask);
    const estOpts = { contentAware: !!src.contentAware, adaptive: !!src.adaptive };
    const logs = src.history;
    const live = src.live ? { todoId: src.live.todoId ?? null, subjectId: src.live.subjectId ?? null, task: src.live.taskText ?? null, start: Date.parse(src.live.start) } : null;
    const personal = new Set(subjects.filter((x) => x.name === "Personal commitment").map((x) => x.id));
    const managedIds = new Set(src.todos.filter(managedOf).map((t) => t.id));
    const rows = src.sessions.map((s) => ({
      id: s.id,
      todoId: s.todoId,
      ...s.start ? { startTime: s.start } : {},
      ...s.end ? { endTime: s.end } : {},
      ...s.done ? { doneAt: src.now } : {},
      ...s.stepId ? { stepId: s.stepId } : {},
      ...s.pinned ? { pinned: true } : {}
    }));
    const carry = pendingCarry({
      sessions: rows,
      logs,
      now: nowMs,
      since: clock.msOf(-DAY2),
      scheduled: managedIds,
      todos: src.todos.filter((t) => !t.dismissed && !personal.has(t.subjectId ?? "")).map((t) => ({ id: t.id, text: t.text, status: t.status, ...t.subjectId ? { subjectId: t.subjectId } : {}, steps: t.steps ?? null })),
      live: live?.subjectId ? { subjectId: live.subjectId, task: live.task ?? "" } : null
    });
    const sessions = rows.filter((r) => !carry.remove.has(r.id)).map((r) => carry.finish.has(r.id) ? { ...r, doneAt: src.now } : r);
    if (carry.add.size) {
      const taken = [
        ...src.busy.flatMap((b) => {
          const a = Date.parse(b.start), z = Date.parse(b.end);
          return z > a ? [{ start: clock.wall(a), end: clock.wall(z), study: !!b.study }] : [];
        }),
        ...sessions.flatMap((r) => !r.doneAt && r.startTime && r.endTime ? [{ start: clock.wall(utcMs2(r.startTime)), end: clock.wall(utcMs2(r.endTime)), study: true }] : [])
      ];
      for (const [todoId, adds] of carry.add) for (const c of adds) {
        const at = firstOpenSlot(taken, prefs, nowWall, MAX_SIM_DAYS, clock.weekdayOf(0), c.minutes) ?? Math.ceil(nowWall / 5) * 5;
        taken.push({ start: at, end: at + c.minutes, study: true });
        sessions.push({ id: carryId(c.fromId), todoId, startTime: clock.iso(at), endTime: clock.iso(at + c.minutes), ...c.stepId ? { stepId: c.stepId } : {} });
      }
    }
    const tasks = [];
    const linked = /* @__PURE__ */ new Set();
    const undated = [];
    let beyondHorizon = 0, missed = 0;
    const overdueStatus = { actionable: 0, ambiguous: 0, closed: 0, submitted: 0, excused: 0, lowerMinutes: 0, upperMinutes: 0 };
    const horizonEnd = MAX_SIM_DAYS * DAY2;
    const simulated = /* @__PURE__ */ new Set();
    const missedSince = nowMs - 14 * 864e5;
    for (const t of [...src.todos].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
      const hit = t.assignmentId ? canvasOf(t.canvasHost, t.assignmentId) : void 0;
      const key = hit ? assignmentKey(metaOf(hit)) : void 0;
      if (key) {
        if (linked.has(key) && t.status !== "done") continue;
        linked.add(key);
      }
      if (t.status === "done" || t.dismissed) continue;
      if (hit && !isOutstanding(metaOf(hit, t), nowMs)) continue;
      const subject = t.subjectId ? subjectById.get(t.subjectId) ?? null : null;
      if (subject?.archived) continue;
      const dueStr = t.myDue || hit?.a.dueAt || t.dueDate || null;
      const info = dir.infoOf(t.canvasHost ?? hit?.host, t.assignmentId);
      const group = info?.group;
      const est = subject ? estimateAssignment({
        taskId: t.id,
        title: t.text,
        subjectId: subject.id,
        subjectName: subject.name,
        ...t.chosenKind ? { kind: t.chosenKind } : {},
        ...group ? { group: group.name, groupKey: group.key } : {},
        ...info?.features ? { features: info.features } : {},
        ...info?.submissionTypes ? { submissionTypes: info.submissionTypes } : {}
      }, obs, void 0, estOpts) : null;
      const ps = prepSittings(t, sessions, logs, { at: (ms2) => clock.wall(ms2), now: nowMs, live });
      const logged = loggedFor(t, logs);
      const managed = managedOf(t);
      const openSteps2 = t.steps?.length ? t.steps.filter((x) => !x.done && !ps.some((s) => s.stepId === x.id && s.done)) : void 0;
      let planning, lo, hi, source;
      if (openSteps2) {
        planning = lo = hi = openSteps2.reduce((n, x) => n + x.minutes, 0);
        source = "steps";
      } else if (t.estimatedMinutes) {
        planning = lo = hi = t.estimatedMinutes;
        source = "set";
      } else {
        const guess = est ? est.planningMinutes : 60;
        [lo, hi] = est ? [est.lowerMinutes, est.upperMinutes] : GENERIC_RANGE;
        source = est ? est.source : "guess";
        const planned = plannedOn(ps.map((s) => ({ start: new Date(s.startMs), end: new Date(s.endMs), done: s.done, started: s.started })), logged, nowMs);
        planning = guess;
        if (planned > guess) {
          planning = planned;
          source = "planned";
        }
        lo = Math.min(lo, planning);
        hi = Math.max(hi, planning);
      }
      if (!dueStr) {
        undated.push({ lower: lo, upper: hi });
        continue;
      }
      const due = clock.deadline(dueStr);
      if (due > horizonEnd) {
        beyondHorizon++;
        continue;
      }
      const sched = schedTaskFor(t, {
        sittings: ps,
        sessions,
        logged,
        total: planning,
        due,
        rank: t.rank,
        ...t.workFrom ? { from: clock.dayOfDate(t.workFrom.slice(0, 10)) * DAY2 } : {},
        ...t.workUntil ? { until: clock.dayOfDate(t.workUntil.slice(0, 10)) * DAY2 + DAY2 } : {}
      });
      if (sched.steps) planning = lo = hi = sched.total;
      else if (sched.carryFloor) {
        planning = Math.max(planning, sched.carryFloor);
        lo = Math.max(lo, sched.carryFloor);
        hi = Math.max(hi, sched.carryFloor);
      }
      const doneMin = sched.sittings.filter((s) => s.done).reduce((n, s) => n + s.end - s.start, 0);
      const progress = Math.max(logged, doneMin);
      const overdue = due <= nowWall;
      if (!managed && !overdue && !ps.some((s) => s.endMs > nowMs) && ps.some((s) => !s.done && !s.started && s.endMs <= nowMs && s.startMs >= missedSince)) missed++;
      const outside = overdue && !managed;
      if (outside) {
        overdueStatus.actionable++;
        overdueStatus.lowerMinutes += Math.max(0, lo - progress);
        overdueStatus.upperMinutes += Math.max(0, hi - progress);
      }
      tasks.push({
        id: t.id,
        source: "soma",
        todoId: t.id,
        ...key ? { assignmentKey: key } : {},
        title: t.text,
        courseKey: subject?.id ?? (hit ? `canvas:${hit.host}|${hit.a.courseId}` : null),
        courseName: subject?.name ?? hit?.courseName ?? null,
        ...hit?.a.htmlUrl ? { url: hit.a.htmlUrl } : {},
        dueAt: dueStr,
        due,
        rank: t.rank,
        estimateSource: source,
        planning,
        lower: lo,
        upper: hi,
        logged,
        sittings: sched.sittings.map((s) => ({ id: s.id, start: s.start, end: s.end, done: !!s.done, pinned: !!s.pinned, started: !!s.started, ...s.stepId ? { stepId: s.stepId } : {}, ...s.soon ? { soon: true } : {} })),
        ...sched.steps ? { steps: sched.steps } : {},
        ...sched.count ? { count: sched.count } : {},
        ...sched.high ? { high: true } : {},
        ...sched.from !== void 0 ? { from: sched.from } : {},
        ...sched.until !== void 0 ? { until: sched.until } : {},
        ...sched.carryFloor ? { carryFloor: sched.carryFloor } : {},
        selfPlanned: !managed,
        ...outside ? { outside: true } : {},
        ...sched.explicit ? { explicit: sched.explicit } : {},
        ...((r) => ({ overEstimate: !sched.steps && unresolved(r), remaining: { state: r.state, minutes: r.minutes } }))(remainingEffort({ total: planning, logged, doneMinutes: doneMin, steps: sched.steps, explicit: sched.explicit }))
      });
      simulated.add(t.id);
    }
    for (const s of sites) {
      const host = lower(s.host);
      const names = new Map((s.courses ?? []).map((c) => [c.id, c.name]));
      for (const a of s.assignments ?? []) {
        const h = { host, a, courseName: names.get(a.courseId) ?? null };
        const meta = metaOf(h);
        const key = assignmentKey(meta);
        const pastDue = !!a.dueAt && Date.parse(a.dueAt) < nowMs;
        if (!isOutstanding(meta, nowMs)) {
          if (pastDue && !linked.has(key)) {
            if (a.excused) overdueStatus.excused++;
            else if (a.submittedAt || GRADED.has(a.workflowState ?? "")) overdueStatus.submitted++;
            else if (a.lockAt && Date.parse(a.lockAt) < nowMs) overdueStatus.closed++;
          }
          linked.add(key);
          continue;
        }
        if (linked.has(key)) continue;
        linked.add(key);
        const subject = subjectForCourse(a.courseId, h.courseName);
        if (subject?.archived) continue;
        const ainfo = dir.infoOf(host, a.id);
        const est = estimateAssignment(targetOf({ ...meta, ...ainfo?.features ? { features: ainfo.features } : {} }, subject), obs, void 0, estOpts);
        if (!a.dueAt) {
          undated.push({ lower: est.lowerMinutes, upper: est.upperMinutes });
          continue;
        }
        const due = clock.deadline(a.dueAt);
        if (due > horizonEnd) {
          beyondHorizon++;
          continue;
        }
        const adopt = adoptable({ dueAt: a.dueAt, hasSubject: !!subject }, autoImported, nowMs);
        const overdue = due <= nowWall;
        if (overdue) {
          overdueStatus.actionable++;
          if (!("lockAt" in a)) overdueStatus.ambiguous++;
          overdueStatus.lowerMinutes += est.lowerMinutes;
          overdueStatus.upperMinutes += est.upperMinutes;
        }
        tasks.push({
          id: `canvas:${key}`,
          source: "canvas",
          assignmentKey: key,
          title: a.name ?? "",
          courseKey: subject?.id ?? `canvas:${host}|${a.courseId}`,
          courseName: subject?.name ?? h.courseName,
          ...a.htmlUrl ? { url: a.htmlUrl } : {},
          dueAt: a.dueAt,
          due,
          rank: guessRank({ dueDate: a.dueAt, text: a.name ?? "" }),
          estimateSource: est.source,
          planning: est.planningMinutes,
          lower: est.lowerMinutes,
          upper: est.upperMinutes,
          logged: 0,
          sittings: [],
          selfPlanned: !adopt,
          ...!adopt ? { notPlanned: true } : {},
          ...overdue ? { outside: true } : {},
          overEstimate: false
        });
      }
    }
    const busy = [];
    for (const b of src.busy) {
      const a = Date.parse(b.start), z = Date.parse(b.end);
      if (!(z > a)) continue;
      busy.push({ start: clock.wall(a), end: clock.wall(z), study: !!b.study, ...b.label ? { label: b.label } : {} });
    }
    for (const s of sessions) {
      if (simulated.has(s.todoId) || !s.startTime || !s.endTime || s.doneAt) continue;
      const a = utcMs2(s.startTime), z = utcMs2(s.endTime);
      if (z > a) busy.push({ start: clock.wall(a), end: clock.wall(z), study: true });
    }
    busy.sort((p, q) => p.start - q.start || p.end - q.end);
    const furthest = Math.max(0, ...tasks.map((t) => Math.ceil(Math.max(t.due, 0) / DAY2) + 1));
    const simDays = Math.min(MAX_SIM_DAYS, Math.max(Math.ceil(windowEnd / DAY2), furthest));
    const lowerSum = undated.reduce((n, u) => n + u.lower, 0), upperSum = undated.reduce((n, u) => n + u.upper, 0);
    const canvasState = !canvasSites.length ? "none" : canvasSites.some((s) => s.incompleteCourses) ? "partial" : canvasSites.some((s) => s.stale) ? "stale" : "ok";
    const dataStatus = {
      complete: false,
      canvas: { state: canvasState, sites: canvasSites },
      calendar: src.calendar,
      availability: src.settings?.studyWindow ? "set" : "assumed",
      availabilitySource: src.availabilitySource ?? (src.settings?.studyWindow ? "synced" : "default"),
      tasks: src.complete.todos && src.complete.sessions ? "ok" : "partial",
      history: src.complete.history ? "ok" : "partial",
      undated: { count: undated.length, lowerMinutes: lowerSum, upperMinutes: upperSum },
      overdue: overdueStatus,
      pendingChanges: { carry: carry.count, missed },
      beyondHorizon,
      needsReview: tasks.filter((t) => t.overEstimate).length
    };
    dataStatus.complete = (canvasState === "ok" || canvasState === "none") && (src.calendar === "ok" || src.calendar === "empty" || src.calendar === "none") && dataStatus.tasks === "ok" && dataStatus.history === "ok" && !dataStatus.needsReview;
    tasks.sort((a, b) => a.rank - b.rank || a.due - b.due || (a.id < b.id ? -1 : 1));
    return { nowWall, clock, timezone: src.timezone, windowStart, windowEnd, simDays, prefs, settings, tasks, busy, dataStatus };
  }
  var lengthOf = (t, s) => s === "lower" ? t.lower : s === "upper" ? t.upper : t.planning;
  function schedulerInput(input, scenario = "planning") {
    const tasks = [];
    const busy = [...input.busy];
    for (const t of input.tasks) {
      if (t.selfPlanned) {
        for (const s of t.sittings) if (!s.done) busy.push({ start: s.start, end: s.end, study: true, label: t.title });
        continue;
      }
      tasks.push({
        id: t.id,
        label: t.title,
        rank: t.rank,
        total: t.steps ? t.planning : lengthOf(t, scenario),
        logged: t.logged,
        due: t.due,
        sittings: t.sittings.map((s) => ({ id: s.id, start: s.start, end: s.end, done: s.done, pinned: s.pinned, started: s.started, ...s.soon ? { soon: true } : {}, ...s.stepId ? { stepId: s.stepId } : {} })),
        ...t.steps ? { steps: t.steps } : {},
        ...t.count ? { count: t.count } : {},
        ...t.high ? { high: true } : {},
        ...t.from !== void 0 ? { from: t.from } : {},
        ...t.until !== void 0 ? { until: t.until } : {},
        ...t.explicit && !t.steps ? { explicit: t.explicit } : {}
      });
    }
    return { tasks, busy, prefs: input.prefs, now: input.nowWall, days: input.simDays, weekday0: input.clock.weekdayOf(0) };
  }
  function simulate(input, scenario = "planning") {
    const result = schedule(schedulerInput(input, scenario));
    const removed = new Set(result.remove.map((r) => r.id));
    const placed = /* @__PURE__ */ new Map();
    const moved = /* @__PURE__ */ new Map();
    for (const p of result.place) {
      if (p.id) moved.set(p.id, p);
      else placed.set(p.taskId, [...placed.get(p.taskId) ?? [], p]);
    }
    const now = input.nowWall;
    const outcomes = /* @__PURE__ */ new Map();
    for (const t of input.tasks) {
      const after = [
        ...t.sittings.filter((s) => !removed.has(s.id)).map((s) => {
          const m = moved.get(s.id);
          return { start: m?.start ?? s.start, end: m?.end ?? s.end, done: s.done, started: s.started, kept: !m };
        }),
        ...(placed.get(t.id) ?? []).map((p) => ({ start: p.start, end: p.end, done: false, started: false, kept: false }))
      ];
      const len = t.steps ? t.planning : lengthOf(t, scenario);
      const doneMin = t.sittings.filter((s) => s.done).reduce((n, s) => n + s.end - s.start, 0);
      const remaining = t.steps ? t.planning : remainingEffort({ total: len, logged: t.logged, doneMinutes: doneMin, explicit: t.explicit }).minutes;
      const overdue = t.due <= now;
      let onTime = 0, inWindow = 0, afterDeadline = 0;
      for (const s of after) {
        if (s.done || s.end <= now) continue;
        const a = s.start < now && !s.started ? s.start : Math.max(s.start, now);
        const span = s.end - a;
        const before = overdue ? span : overlap(a, s.end, a, t.due);
        onTime += before;
        afterDeadline += span - before;
        inWindow += overdue ? overlap(a, s.end, input.windowStart, input.windowEnd) : overlap(a, Math.min(s.end, t.due), input.windowStart, input.windowEnd);
      }
      let unallocated = Math.max(0, remaining - onTime);
      if (unallocated < 5 || unallocated < input.prefs.shortest && unallocated < len) unallocated = 0;
      outcomes.set(t.id, { remaining, onTime, inWindow, afterDeadline, unallocated, sittings: after.map((s) => ({ start: s.start, end: s.end, done: s.done })) });
    }
    return { result, outcomes };
  }
  function capacity(input) {
    const { windowStart, windowEnd, prefs, clock } = input;
    const firstDay = Math.floor(windowStart / DAY2), lastDay = Math.ceil(windowEnd / DAY2);
    let hours = [];
    for (let d = firstDay - 1; d < lastDay; d++) {
      const w = prefs.windowFor(clock.weekdayOf(d));
      if (w) hours.push([d * DAY2 + w[0], d * DAY2 + w[1]]);
    }
    hours = merge(hours).map(([a, z]) => [Math.max(a, windowStart), Math.min(z, windowEnd)]).filter(([a, z]) => z > a);
    const segs = minus(hours, merge(input.busy.map((b) => [b.start, b.end])));
    const perDay = capacityOf({ busy: input.busy, prefs, now: input.nowWall, days: Math.max(input.simDays, lastDay), weekday0: clock.weekdayOf(0), from: windowStart, to: windowEnd });
    return { perDay, segs };
  }
  function analyse(input, sims) {
    const now = input.nowWall;
    const tasks = input.tasks.map((t) => {
      const p = sims.planning.outcomes.get(t.id), lo = sims.lower.outcomes.get(t.id), up = sims.upper.outcomes.get(t.id);
      const overdue = t.due <= now;
      const dueInWindow = t.due <= input.windowEnd;
      const doneMin = t.sittings.filter((s) => s.done).reduce((n, s) => n + s.end - s.start, 0);
      const progress = t.steps ? 0 : Math.max(t.logged, doneMin);
      const remLo = Math.min(p.remaining, Math.max(0, t.lower - progress)), remHi = Math.max(p.remaining, Math.max(0, t.upper - progress));
      const windowMinutes = overdue || dueInWindow ? p.remaining : p.inWindow;
      const share = p.remaining ? windowMinutes / p.remaining : 0;
      let level;
      if (t.overEstimate) level = "needs-review";
      else if (overdue) level = "overdue";
      else if (t.notPlanned) level = "not-planned";
      else if (t.selfPlanned) level = p.unallocated ? "self-planned" : "fits";
      else if (!p.unallocated) level = "fits";
      else level = lo.unallocated ? "at-risk" : "fits-if-quicker";
      if (level === "fits" && input.dataStatus.calendar === "failed") level = "unknown";
      return {
        id: t.id,
        source: t.source,
        ...t.todoId ? { todoId: t.todoId } : {},
        ...t.assignmentKey ? { assignmentKey: t.assignmentKey } : {},
        title: t.title,
        courseKey: t.courseKey,
        courseName: t.courseName,
        ...t.url ? { url: t.url } : {},
        dueAt: t.dueAt,
        dueDate: input.clock.dateOf(Math.floor(Math.max(t.due, -1e9) / DAY2)),
        dueInWindow,
        overdue,
        level,
        tightIfLonger: level === "fits" && up.unallocated > 0,
        estimateSource: t.estimateSource,
        remainingMinutes: p.remaining,
        remainingRange: { lowerMinutes: remLo, upperMinutes: remHi },
        loggedMinutes: t.logged,
        scheduledOnTimeMinutes: p.onTime,
        scheduledInWindowMinutes: p.inWindow,
        windowMinutes,
        windowRange: { lowerMinutes: Math.round(remLo * share), upperMinutes: Math.round(remHi * share) },
        unallocatedMinutes: p.unallocated,
        unallocatedIfQuickerMinutes: lo.unallocated,
        afterDeadlineMinutes: p.afterDeadline,
        managed: !t.selfPlanned,
        outside: !!t.outside
      };
    });
    return tasks;
  }
  var shortfall = (sim) => [...sim.outcomes.values()].reduce((n, o) => n + o.unallocated, 0);
  function forecast(input, opts = {}) {
    const sims = { planning: simulate(input, "planning"), lower: simulate(input, "lower"), upper: simulate(input, "upper") };
    const tasks = analyse(input, sims);
    const cap = capacity(input);
    const firstDay = Math.floor(input.windowStart / DAY2);
    const inWin = (t) => t.overdue || t.dueInWindow;
    const counted = tasks.filter((t) => t.level !== "needs-review" && !t.outside);
    const planningMinutes = counted.reduce((n, t) => n + t.windowMinutes, 0);
    const scheduledMinutes = counted.reduce((n, t) => n + t.scheduledInWindowMinutes, 0);
    const unallocatedMinutes = counted.filter(inWin).reduce((n, t) => n + t.unallocatedMinutes, 0);
    const workloadRange = { lowerMinutes: counted.reduce((n, t) => n + t.windowRange.lowerMinutes, 0), upperMinutes: counted.reduce((n, t) => n + t.windowRange.upperMinutes, 0) };
    const availableMinutes = cap.perDay.reduce((a, b) => a + b.productiveMinutes, 0);
    const dailyBreakdown = cap.perDay.map((c, i) => {
      const d = firstDay + i, a = d * DAY2, z = (d + 1) * DAY2;
      let scheduled = 0;
      for (const t of input.tasks) {
        const o = sims.planning.outcomes.get(t.id);
        if (t.overEstimate || t.outside) continue;
        for (const s of o.sittings) {
          if (s.done) continue;
          const from = Math.max(s.start, input.nowWall), to = t.due <= input.nowWall ? s.end : Math.min(s.end, t.due);
          scheduled += overlap(from, to, Math.max(a, input.windowStart), Math.min(z, input.windowEnd));
        }
      }
      const due = counted.filter((t) => !t.overdue && t.dueDate === input.clock.dateOf(d));
      return {
        date: input.clock.dateOf(d),
        weekday: input.clock.weekdayOf(d),
        availableMinutes: c.productiveMinutes,
        windowMinutes: c.windowMinutes,
        committedMinutes: c.committedMinutes,
        breakMinutes: c.breakMinutes,
        productiveMinutes: c.productiveMinutes,
        scheduledMinutes: scheduled,
        dueMinutes: due.reduce((n, t) => n + t.remainingMinutes, 0),
        dueRange: { lowerMinutes: due.reduce((n, t) => n + t.remainingRange.lowerMinutes, 0), upperMinutes: due.reduce((n, t) => n + t.remainingRange.upperMinutes, 0) },
        dueCount: due.length
      };
    });
    const courses = /* @__PURE__ */ new Map();
    for (const t of counted) {
      if (!t.windowMinutes) continue;
      const k = t.courseKey ?? "";
      const c = courses.get(k) ?? { courseKey: t.courseKey, courseName: t.courseName, windowMinutes: 0, lowerMinutes: 0, upperMinutes: 0, scheduledMinutes: 0, unallocatedMinutes: 0, taskCount: 0 };
      c.windowMinutes += t.windowMinutes;
      c.lowerMinutes += t.windowRange.lowerMinutes;
      c.upperMinutes += t.windowRange.upperMinutes;
      c.scheduledMinutes += t.scheduledInWindowMinutes;
      c.unallocatedMinutes += inWin(t) ? t.unallocatedMinutes : 0;
      c.taskCount++;
      courses.set(k, c);
    }
    const courseBreakdown = [...courses.values()].sort((a, b) => b.windowMinutes - a.windowMinutes || String(a.courseName).localeCompare(String(b.courseName)));
    const RISKY = ["at-risk", "fits-if-quicker", "overdue", "needs-review", "self-planned", "not-planned"];
    const taskRisks = tasks.filter((t) => RISKY.includes(t.level) && (inWin(t) || t.unallocatedMinutes > 0)).sort((a, b) => a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : 0);
    const laterRisks = counted.filter((t) => !inWin(t) && t.unallocatedMinutes > 0).length;
    const windowRisk = counted.some((t) => inWin(t) && (t.unallocatedMinutes > 0 || t.level === "overdue"));
    const status = planningMinutes > availableMinutes && planningMinutes > 0 ? "over-capacity" : windowRisk ? "deadline-risk" : !input.dataStatus.complete ? "incomplete" : planningMinutes === 0 ? "empty" : "on-track";
    const fingerprint = fingerprintOf(input);
    const base = {
      windowStart: input.clock.iso(input.windowStart),
      windowEnd: input.clock.iso(input.windowEnd),
      startDate: input.clock.dateOf(firstDay),
      endDate: input.clock.dateOf(Math.ceil(input.windowEnd / DAY2) - 1),
      timezone: input.timezone,
      status,
      workloadRange,
      planningMinutes,
      availableMinutes,
      scheduledMinutes,
      unallocatedMinutes,
      laterRisks,
      dailyBreakdown,
      courseBreakdown,
      tasks,
      taskRisks,
      recommendations: [],
      dataStatus: input.dataStatus,
      fingerprint,
      methodologyVersion: FORECAST_VERSION
    };
    if (opts.recommendations !== false) base.recommendations = recommend(input, sims.planning, tasks, cap.segs);
    return base;
  }
  var forecastFrom = (src, opts) => forecast(normalize(src), opts);
  function withTask(input, id, change) {
    return { ...input, tasks: input.tasks.map((t) => t.id === id ? change(t) : t) };
  }
  function withHours(input, weekday, w) {
    const schedule2 = { ...input.settings.schedule ?? {}, days: { ...input.settings.schedule?.days ?? {}, [String(weekday)]: w } };
    const settings = { ...input.settings, schedule: schedule2 };
    return { ...input, settings, prefs: resolvePrefs(settings) };
  }
  function recommend(input, base, tasks, open) {
    const before = shortfall(base);
    if (!before) return [];
    const short = tasks.filter((t) => t.unallocatedMinutes > 0 && !t.outside && (t.level === "at-risk" || t.level === "fits-if-quicker" || t.level === "overdue")).sort((a, b) => input.tasks.find((x) => x.id === a.id).due - input.tasks.find((x) => x.id === b.id).due).slice(0, 5);
    const now = input.nowWall, today = Math.floor(now / DAY2);
    const candidates = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (c) => {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        candidates.push(c);
      }
    };
    const planned = merge([...base.outcomes.values()].flatMap((o) => o.sittings.filter((s) => !s.done).map((s) => [s.start, s.end + input.prefs.brk])));
    const todayOpen = minus(open.map(([a, z]) => [Math.max(a, now), Math.min(z, (today + 1) * DAY2)]).filter(([a, z]) => z > a), planned).map(([a, z]) => [Math.ceil(a / 5) * 5, z]).filter(([a, z]) => z - a >= input.prefs.shortest);
    for (const tf of short) {
      const t = input.tasks.find((x) => x.id === tf.id);
      const isTodo = !!t.todoId;
      const seg = todayOpen.find(([a]) => a < t.due || t.due <= now);
      if (seg && !t.steps) {
        const len = Math.min(tf.unallocatedMinutes, input.prefs.longest, seg[1] - seg[0], t.due > now ? t.due - seg[0] : Infinity);
        if (len >= Math.min(input.prefs.shortest, tf.unallocatedMinutes)) {
          const slot = { start: seg[0], end: seg[0] + Math.round(len / 5) * 5 };
          add({
            id: `start-today:${t.id}`,
            kind: "start-today",
            disruption: 1,
            apply: (i) => withTask(i, t.id, (x) => ({ ...x, sittings: [...x.sittings, { id: `rec:${t.id}`, start: slot.start, end: slot.end, done: false, pinned: true, started: false }] })),
            rec: { id: `start-today:${t.id}`, kind: "start-today", taskId: t.id, ...t.todoId ? { todoId: t.todoId } : {}, taskTitle: t.title, date: input.clock.dateOf(today), slot: { start: input.clock.iso(slot.start), end: input.clock.iso(slot.end) }, applicable: isTodo }
          });
        }
      }
      if (t.count) add({
        id: `split:${t.id}`,
        kind: "split",
        disruption: 1,
        apply: (i) => withTask(i, t.id, (x) => {
          const { count: _c, ...rest } = x;
          return rest;
        }),
        rec: { id: `split:${t.id}`, kind: "split", taskId: t.id, ...t.todoId ? { todoId: t.todoId } : {}, taskTitle: t.title, applicable: isTodo }
      });
      if (t.from !== void 0 && t.from > now) add({
        id: `start-earlier:${t.id}`,
        kind: "start-earlier",
        disruption: 1,
        apply: (i) => withTask(i, t.id, (x) => {
          const { from: _f, ...rest } = x;
          return rest;
        }),
        rec: { id: `start-earlier:${t.id}`, kind: "start-earlier", taskId: t.id, ...t.todoId ? { todoId: t.todoId } : {}, taskTitle: t.title, applicable: isTodo }
      });
      if (!input.settings.studyWindow.off) {
        const lastDay = Math.min(Math.floor((t.due - 1) / DAY2), input.simDays - 1);
        const tried = /* @__PURE__ */ new Set();
        for (let d = today + 1; d <= lastDay && tried.size < 7; d++) {
          const wd = input.clock.weekdayOf(d);
          if (tried.has(wd)) continue;
          tried.add(wd);
          const w = input.prefs.windowFor(wd);
          if (!w || w[1] > DAY2) continue;
          const options = [];
          if (w[1] < LATEST_END) options.push([w[0], Math.min(LATEST_END, w[1] + 60)]);
          if (w[0] > EARLIEST_START) options.push([Math.max(EARLIEST_START, w[0] - 60), w[1]]);
          for (const [a, z] of options) {
            const extra = a < w[0] ? [d * DAY2 + a, d * DAY2 + w[0]] : [d * DAY2 + w[1], d * DAY2 + z];
            if (total(minus([extra], merge(input.busy.map((b) => [b.start, b.end])))) < 30) continue;
            const hours = { start: hhmm(a), end: hhmm(z) };
            const id = `more-hours:${wd}:${hours.start}-${hours.end}`;
            add({
              id,
              kind: "more-hours",
              disruption: 2,
              apply: (i) => withHours(i, wd, hours),
              rec: { id, kind: "more-hours", weekday: wd, hours, previousHours: { start: hhmm(w[0]), end: hhmm(w[1]) }, date: input.clock.dateOf(d), applicable: true }
            });
          }
        }
      }
    }
    const baseShort = new Map([...base.outcomes].map(([id, o]) => [id, o.unallocated]));
    const kept = [];
    for (const c of candidates) {
      const sim = simulate(c.apply(input), "planning");
      const after = shortfall(sim);
      const worse = [...sim.outcomes].some(([id, o]) => o.unallocated > (baseShort.get(id) ?? 0) + 4);
      if (worse || before - after < MIN_IMPROVEMENT) continue;
      const resolves = [...sim.outcomes].filter(([id, o]) => !o.unallocated && (baseShort.get(id) ?? 0) > 0).map(([id]) => id);
      kept.push({ ...c.rec, unallocatedBefore: before, unallocatedAfter: after, reducedMinutes: before - after, resolves, _d: c.disruption });
    }
    return kept.sort((a, b) => b.reducedMinutes - a.reducedMinutes || b.resolves.length - a.resolves.length || a._d - b._d || (a.id < b.id ? -1 : 1)).slice(0, 3).map(({ _d, ...r }) => r);
  }
  function fingerprintOf(input) {
    const shape = {
      day: input.clock.dateOf(0),
      tz: input.timezone,
      w: [input.windowEnd - Math.floor(input.windowStart / DAY2) * DAY2],
      s: input.settings,
      t: input.tasks.map((t) => [
        t.id,
        t.due,
        t.planning,
        t.lower,
        t.upper,
        t.logged,
        t.count ?? 0,
        t.from ?? -1,
        t.until ?? -1,
        t.high ? 1 : 0,
        t.selfPlanned ? 1 : 0,
        t.notPlanned ? 1 : 0,
        t.outside ? 1 : 0,
        t.steps?.map((x) => [x.id, x.minutes]) ?? 0,
        t.sittings.map((s) => [s.id, s.start, s.end, s.done ? 1 : 0, s.pinned ? 1 : 0, s.started ? 1 : 0])
      ]),
      b: input.busy.map((b) => [b.start, b.end, b.study ? 1 : 0])
    };
    const text = JSON.stringify(shape);
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  }
  function nextMonday(timezone, nowMs) {
    const c = localClock(timezone, nowMs);
    const wd = c.weekdayOf(0);
    return c.dateOf(wd === 0 ? 1 : 8 - wd);
  }
  return __toCommonJS(forecast_exports);
})();
