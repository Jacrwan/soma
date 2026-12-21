// GENERATED from src/lib/schedulerBundle.ts (taskScheduler.ts + planPrep, pinKeys, sittingIds) by extension/build-scheduler.mjs. Do not edit by hand.
var somaScheduler = (() => {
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

  // src/lib/schedulerBundle.ts
  var schedulerBundle_exports = {};
  __export(schedulerBundle_exports, {
    DEFAULT_SCHEDULE: () => DEFAULT_SCHEDULE,
    DEFAULT_STUDY_WINDOW: () => DEFAULT_STUDY_WINDOW,
    adoptedTask: () => adoptedTask,
    adoptionIdFor: () => adoptionIdFor,
    autoPriority: () => autoPriority,
    availabilityFrom: () => availabilityFrom,
    basisOfRows: () => basisOfRows,
    capacityOf: () => capacityOf,
    dayKey: () => dayKey,
    dueMoment: () => dueMoment,
    effectiveRank: () => effectiveRank,
    finishByOf: () => finishByOf,
    firstOpenSlot: () => firstOpenSlot,
    guessRank: () => guessRank,
    handedInToClose: () => handedInToClose,
    heldOn: () => heldOn,
    isManaged: () => isManaged,
    logIsFor: () => logIsFor,
    loggedFor: () => loggedFor,
    mergeDeepSync: () => mergeDeepSync,
    normalizeSnapshot: () => normalizeSnapshot,
    pinKey: () => pinKey,
    plannedOn: () => plannedOn,
    prepSittings: () => prepSittings,
    priorityWhy: () => priorityWhy,
    rankBetween: () => rankBetween,
    remainingEffort: () => remainingEffort,
    resolvePrefs: () => resolvePrefs,
    sameAvailability: () => sameAvailability,
    sameCanvasStudent: () => sameCanvasStudent,
    schedule: () => schedule,
    sittingIdFor: () => sittingIdFor,
    startDayOf: () => startDayOf,
    toAdopt: () => toAdopt,
    unresolved: () => unresolved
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
  var sameAvailability = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  function canonical(a) {
    if (!a) return null;
    const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== void 0).map((k) => [k, sort(v[k])])) : v;
    return sort(a);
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
    const total = Math.max(0, input.total || 0);
    if (input.done) return { state: "completed", minutes: 0, total, progress, revision: "done" };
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
    if (total <= 0) return { state: "unknown", minutes: 0, total: 0, progress, revision: "unknown" };
    return progress >= total ? { state: "exhausted", minutes: 0, total, progress, revision: "estimate" } : { state: "estimated", minutes: Math.max(0, total - progress), total, progress, revision: "estimate" };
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
      const list2 = st.task.sittings.map((x) => ({ ...x })).sort((a, b) => a.start - b.start || Number(!!b.soon) - Number(!!a.soon));
      if (st.task.steps || st.task.count) return list2;
      const loose = (x) => !x.done && !x.pinned && !x.started && x.end > now;
      const out = [];
      let lastEnd = -Infinity;
      for (const s of list2) {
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
  function autoPriority(t, now = /* @__PURE__ */ new Date()) {
    if (!t.dueDate) return t.auto?.why.includes("missed once already") ? "medium" : "low";
    const days = guessRank(t) - (t.auto?.lead ?? 0) - now.getTime() / 864e5;
    return days <= 2 ? "high" : days <= 7 ? "medium" : "low";
  }
  function priorityWhy(t, now = /* @__PURE__ */ new Date()) {
    const parts = [];
    if (t.dueDate) {
      const d = dueMoment(t.dueDate), day = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5);
      parts.push(day < 0 ? "overdue" : day === 0 ? "due today" : day === 1 ? "due tomorrow" : `due in ${day} days`);
    } else parts.push("no due date");
    if (KIND_LEAD[t.kind ?? ""] >= 3) parts.push(t.kind === "exam" ? "an exam" : "a big piece of work");
    return [...parts, ...t.auto?.why ?? []].join(", ");
  }
  function rankBetween(above, below) {
    if (above !== void 0 && below !== void 0) return (above + below) / 2;
    if (above !== void 0) return above + 1;
    if (below !== void 0) return below - 1;
    return 0;
  }
  function isManaged(t, autoImported, today) {
    if (t.status === "done" || !t.dueDate) return false;
    if (t.autoSchedule !== void 0) return t.autoSchedule;
    return autoImported && !!t.kind && t.dueDate.slice(0, 10) >= today;
  }
  var MISSED_LOOKBACK_MS = 14 * 864e5;
  var plannedOn = (sittings, logged, now = Date.now()) => {
    const minutes = (list2) => list2.reduce((n, s) => n + Math.round((+s.end - +s.start) / 6e4), 0);
    const owed = sittings.filter((s) => !s.done && !s.started && (+s.end > now || +s.start >= now - MISSED_LOOKBACK_MS));
    return Math.max(logged, minutes(sittings.filter((s) => s.done))) + minutes(owed);
  };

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
  var ADOPT_DAYS = 21;
  function adoptable(a, autoImported, now) {
    if (!autoImported || !a.dueAt || a.submitted || a.done || a.linked || !a.hasSubject) return null;
    const due = Date.parse(a.dueAt);
    if (!Number.isFinite(due) || due < now) return null;
    return due > now + ADOPT_DAYS * 864e5 ? "later" : "now";
  }

  // src/lib/pinKeys.ts
  var pinKey = (todoId, date, start) => `${todoId}@${date}T${start}`;
  var dayKey = (todoId, date) => `${todoId}@${date}`;
  var heldOn = (keys, todoId, date, start) => keys.has(pinKey(todoId, date, start)) || keys.has(dayKey(todoId, date));

  // src/lib/sittingIds.ts
  async function sittingIdFor(userId, taskId, basis, start, end) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}|${taskId}|${basis}|${start}|${end}`)));
    const hex = Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }
  var iso = (s) => s ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`).toISOString() : "";
  var basisOfRows = (rows, taskId) => rows.filter((s) => s.todoId === taskId).map((s) => `${s.id}@${iso(s.startTime)}-${iso(s.endTime)}${s.doneAt ? ":d" : ""}`).sort().join(",");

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

  // src/lib/canvasDeepSync.ts
  var SNAPSHOT_VERSION = 1;
  var ownerOk = (v) => typeof v === "string" && /^[a-f0-9]{16,64}$/.test(v);
  function sameCanvasStudent(connectedOwner, offered) {
    if (!connectedOwner) return true;
    const o = offered.owner;
    return !!o && o === connectedOwner;
  }
  var MAX = { courses: 30, groups: 300, assignments: 3e3, announcements: 60, description: 2e3, message: 1500, name: 300 };
  var LOCAL_KEY = "soma_canvas_deep_sync";
  var num = (v) => typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null;
  var str = (v, max) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
  var iso2 = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
  var link = (v, host) => {
    try {
      const u = new URL(String(v));
      return u.protocol === "https:" && u.host === host ? u.href : "";
    } catch {
      return "";
    }
  };
  var list = (v, max) => Array.isArray(v) ? v.filter((x) => !!x && typeof x === "object" && !Array.isArray(x)).slice(0, max) : [];
  var GRADESCOPE_HOST = "www.gradescope.com";
  var WEBASSIGN_HOST = "www.webassign.net";
  function normalizeSnapshot(raw) {
    if (!raw || typeof raw !== "object") return null;
    const r = raw;
    const host = typeof r.host === "string" && /^[a-z0-9.-]+(:\d+)?$/i.test(r.host) ? r.host.toLowerCase() : "";
    const syncedAt = iso2(r.syncedAt);
    if (r.v !== SNAPSHOT_VERSION || !host || !syncedAt) return null;
    if (r.kind === "gradescope") return host === GRADESCOPE_HOST ? normalizeGradescope(r, syncedAt) : null;
    if (r.kind === "webassign") return host === WEBASSIGN_HOST ? normalizeWebassign(r, syncedAt) : null;
    if (r.kind !== void 0 && r.kind !== "canvas") return null;
    const courses = list(r.courses, MAX.courses).flatMap((c) => {
      const id = num(c.id), name = str(c.name, MAX.name);
      if (id === null || !name) return [];
      const score = num(c.currentScore);
      return [{
        id,
        name,
        courseCode: str(c.courseCode, MAX.name) || name,
        ...str(c.term, 100) ? { term: str(c.term, 100) } : {},
        ...score !== null ? { currentScore: Math.round(score * 10) / 10 } : {},
        ...str(c.currentGrade, 10) ? { currentGrade: str(c.currentGrade, 10) } : {},
        weighted: c.weighted === true
      }];
    });
    const courseIds = new Set(courses.map((c) => c.id));
    const groups = list(r.groups, MAX.groups).flatMap((g) => {
      const id = num(g.id), courseId = num(g.courseId), weight = num(g.weight);
      return id !== null && courseId !== null && courseIds.has(courseId) ? [{ id, courseId, name: str(g.name, 120), weight: weight ?? 0 }] : [];
    });
    const assignments = list(r.assignments, MAX.assignments).flatMap((a) => {
      const id = num(a.id), courseId = num(a.courseId), name = str(a.name, MAX.name);
      if (id === null || courseId === null || !courseIds.has(courseId) || !name) return [];
      return [{
        id,
        courseId,
        name,
        dueAt: iso2(a.dueAt),
        htmlUrl: link(a.htmlUrl, host),
        description: str(a.description, MAX.description),
        pointsPossible: num(a.pointsPossible),
        groupId: num(a.groupId),
        submittedAt: iso2(a.submittedAt),
        workflowState: str(a.workflowState, 30) || "unsubmitted",
        score: num(a.score),
        grade: str(a.grade, 20) || null,
        missing: a.missing === true,
        late: a.late === true,
        excused: a.excused === true,
        ..."lockAt" in a ? { lockAt: iso2(a.lockAt) } : {},
        ...Array.isArray(a.submissionTypes) ? { submissionTypes: a.submissionTypes.filter((t) => typeof t === "string").slice(0, 6).map((t) => t.slice(0, 40)) } : {},
        ...cleanFeatures(a.features) ? { features: cleanFeatures(a.features) } : {}
      }];
    });
    const announcements = list(r.announcements, MAX.announcements).flatMap((n) => {
      const id = num(n.id), courseId = num(n.courseId), postedAt = iso2(n.postedAt);
      if (id === null || courseId === null || !courseIds.has(courseId) || !postedAt) return [];
      return [{ id, courseId, title: str(n.title, MAX.name), message: str(n.message, MAX.message), postedAt, htmlUrl: link(n.htmlUrl, host) }];
    });
    const incomplete = list(r.incomplete, MAX.courses).flatMap((x) => {
      const courseId = num(x.courseId);
      return courseId !== null && courseIds.has(courseId) ? [{ courseId, reason: str(x.reason, 20) || "partial" }] : [];
    });
    if (list(r.assignments, Infinity).length > MAX.assignments) {
      for (const c of courses) if (!incomplete.some((x) => x.courseId === c.id)) incomplete.push({ courseId: c.id, reason: "too-many" });
    }
    return { kind: "canvas", v: SNAPSHOT_VERSION, host, syncedAt, courses, groups, assignments, announcements, changes: normalizeChanges(r.changes, host, "canvas"), ...incomplete.length ? { incomplete } : {}, ...ownerOk(r.owner) ? { owner: r.owner } : {} };
  }
  var CHANGE_TYPES = ["new", "due_moved", "graded", "announcement"];
  function normalizeChanges(raw, host, site) {
    return list(raw, 50).flatMap((c) => {
      const at = iso2(c.at), name = str(c.name, MAX.name);
      if (!at || !name || !CHANGE_TYPES.includes(c.type)) return [];
      const assignmentId = num(c.assignmentId), score = num(c.score), maxScore = num(c.maxScore);
      return [{
        at,
        site,
        type: c.type,
        name,
        course: str(c.course, 60),
        url: link(c.url, host),
        ...assignmentId !== null ? { assignmentId } : {},
        ...c.from !== void 0 ? { from: iso2(c.from) } : {},
        ...c.to !== void 0 ? { to: iso2(c.to) } : {},
        ...score !== null ? { score } : {},
        ...maxScore !== null ? { maxScore } : {}
      }];
    });
  }
  function normalizeGradescope(r, syncedAt) {
    const host = GRADESCOPE_HOST;
    const courses = list(r.courses, MAX.courses).flatMap((c) => {
      const id = num(c.id), shortName = str(c.shortName, MAX.name), name = str(c.name, MAX.name);
      if (id === null || !(shortName || name)) return [];
      return [{ id, shortName: shortName || name, name: name || shortName, ...str(c.term, 100) ? { term: str(c.term, 100) } : {} }];
    });
    const courseIds = new Set(courses.map((c) => c.id));
    const STATUSES = ["not_submitted", "submitted", "graded"];
    const assignments = list(r.assignments, MAX.assignments).flatMap((a) => {
      const id = num(a.id), courseId = num(a.courseId), name = str(a.name, MAX.name);
      if (id === null || courseId === null || !courseIds.has(courseId) || !name) return [];
      return [{
        id,
        courseId,
        name,
        dueAt: iso2(a.dueAt),
        lateDueAt: iso2(a.lateDueAt),
        htmlUrl: link(a.htmlUrl, host),
        status: STATUSES.includes(a.status) ? a.status : "not_submitted",
        score: num(a.score),
        maxScore: num(a.maxScore)
      }];
    });
    return { kind: "gradescope", v: SNAPSHOT_VERSION, host, syncedAt, courses, assignments, changes: normalizeChanges(r.changes, host, "gradescope") };
  }
  function normalizeWebassign(r, syncedAt) {
    const host = WEBASSIGN_HOST;
    const courses = list(r.courses, MAX.courses).flatMap((c) => {
      const id = num(c.id), name = str(c.name, MAX.name);
      return id !== null && name ? [{ id, name }] : [];
    });
    const courseIds = new Set(courses.map((c) => c.id));
    const STATUSES = ["not_started", "in_progress", "complete"];
    const assignments = list(r.assignments, MAX.assignments).flatMap((a) => {
      const id = num(a.id), courseId = num(a.courseId), name = str(a.name, MAX.name);
      if (id === null || courseId === null || !courseIds.has(courseId) || !name) return [];
      const parts = Math.max(0, num(a.parts) ?? 0), answered = Math.min(parts, Math.max(0, num(a.answered) ?? 0));
      return [{
        id,
        courseId,
        name,
        dueAt: iso2(a.dueAt),
        htmlUrl: link(a.htmlUrl, host),
        status: STATUSES.includes(a.status) ? a.status : "not_started",
        parts,
        answered,
        score: num(a.score),
        maxScore: num(a.maxScore)
      }];
    });
    return { kind: "webassign", v: SNAPSHOT_VERSION, host, syncedAt, courses, assignments, changes: normalizeChanges(r.changes, host, "webassign") };
  }
  function getLocalSnapshots() {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "{}");
      return Object.fromEntries(Object.values(raw).map(normalizeSnapshot).filter((s) => !!s).map((s) => [s.host, s]));
    } catch {
      return {};
    }
  }
  var canvasSnapshots = (all = getLocalSnapshots()) => Object.values(all).filter((s) => s.kind === "canvas");
  var isTurnedIn = (a) => a.excused || !!a.submittedAt || a.workflowState === "submitted" || a.workflowState === "graded" || a.workflowState === "pending_review";
  function enrich(base, a, s) {
    const course = s.courses.find((c) => c.id === a.courseId);
    const group = s.groups.find((g) => g.id === a.groupId);
    return {
      id: a.id,
      host: s.host.toLowerCase(),
      name: base?.name ?? a.name,
      courseId: a.courseId,
      // The feed's course name is the one Subjects were made from; keep it.
      courseName: base?.courseName || course?.name || "",
      dueAt: a.dueAt ?? base?.dueAt ?? "",
      htmlUrl: a.htmlUrl || base?.htmlUrl || "",
      status: isTurnedIn(a) ? "done" : base?.status ?? "not_started",
      description: a.description || base?.description,
      submittedAt: a.submittedAt,
      score: a.score,
      pointsPossible: a.pointsPossible,
      ...group ? { groupName: group.name, ...course?.weighted ? { groupWeight: group.weight } : {} } : {},
      missing: a.missing,
      late: a.late,
      deepSynced: true
    };
  }
  function mergeDeepSync(feed, snapshots = getLocalSnapshots(), now = /* @__PURE__ */ new Date()) {
    const all = Object.values(snapshots);
    if (!all.length) return feed;
    const deep = /* @__PURE__ */ new Map();
    const byId = /* @__PURE__ */ new Map();
    for (const s of canvasSnapshots(snapshots)) for (const a of s.assignments) {
      const key = `${s.host.toLowerCase()}|${a.id}`;
      if (!deep.has(key)) byId.set(a.id, [...byId.get(a.id) ?? [], key]);
      deep.set(key, { a, s });
    }
    const used = /* @__PURE__ */ new Set();
    const merged = feed.flatMap((f) => {
      const keys = byId.get(f.id) ?? [];
      if (!keys.length) return [f];
      if (keys.length > 1) return [];
      used.add(keys[0]);
      const d = deep.get(keys[0]);
      return [enrich(f, d.a, d.s)];
    });
    const since = now.getTime() - 14 * 864e5;
    for (const [key, { a, s }] of deep) {
      if (used.has(key) || !a.dueAt || Date.parse(a.dueAt) < since) continue;
      merged.push(enrich(void 0, a, s));
    }
    const courses = canvasCoursesIn(merged, canvasSnapshots(snapshots));
    for (const g of all) if (g.kind === "gradescope") mergeGradescope(merged, g, since, courses);
    for (const w of all) if (w.kind === "webassign") mergeWebassign(merged, w, courses);
    return merged;
  }
  var NOT_DEPT = /* @__PURE__ */ new Set(["fall", "spring", "summer", "winter", "fa", "sp", "su", "wi", "term", "semester", "quarter", "section", "sec", "lec", "lecture", "lab", "dis", "disc", "discussion", "sem", "seminar", "group", "week", "unit", "chapter", "part"]);
  var DEPT_ALIASES = { compsci: "cs", computerscience: "cs", comsci: "cs", phys: "physics", mathematics: "math", eleng: "ee", chem: "chemistry" };
  function courseParts(name) {
    const out = [];
    for (const m of name.toLowerCase().replace(/[^a-z0-9]+/g, " ").matchAll(/(?:([a-z]+)\s+)?([a-z]+)\s*(\d+[a-z]*)\b/g)) {
      if (NOT_DEPT.has(m[2]) || /^(19|20)\d\d$/.test(m[3])) continue;
      for (const raw of [m[2], m[1] && !NOT_DEPT.has(m[1]) ? m[1] + m[2] : ""]) {
        if (raw) out.push({ dept: DEPT_ALIASES[raw] ?? raw, num: m[3] });
      }
    }
    return out;
  }
  function sameCourse(a, b) {
    const ys = courseParts(b);
    return courseParts(a).some((x) => ys.some((y) => {
      if (x.num !== y.num) return false;
      const [short, long] = x.dept.length <= y.dept.length ? [x.dept, y.dept] : [y.dept, x.dept];
      return short === long || short.length >= 2 && long.startsWith(short);
    }));
  }
  function subjectForCourse(subjects, courseId, courseName) {
    const linked = courseId ? subjects.find((s) => s.canvasCourseId === courseId) : void 0;
    if (linked) return linked;
    const name = courseName.trim().toLowerCase();
    if (!name) return void 0;
    return subjects.find((s) => s.name.trim().toLowerCase() === name) ?? subjects.find((s) => !s.archived && (!courseId || !s.canvasCourseId) && sameCourse(s.name, courseName));
  }
  var workName = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  var sameWork = (a, b) => {
    const x = workName(a), y = workName(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    return short.length >= 5 && (long.startsWith(`${short} `) || long.endsWith(` ${short}`));
  };
  function mergeGradescope(merged, g, since, canvasCourses) {
    for (const a of g.assignments) {
      if (!a.dueAt) continue;
      const handedIn = a.status !== "not_submitted";
      const due = Date.parse(a.lateDueAt ?? a.dueAt);
      if (Date.parse(a.dueAt) < since && (handedIn || due < since)) continue;
      const course = g.courses.find((c) => c.id === a.courseId);
      const home = course && canvasCourses.find((c) => sameCourse(c.name, course.shortName) || sameCourse(c.name, course.name));
      const twin = home && merged.find((m) => m.courseId === home.id && !m.platform && sameWork(m.name, a.name));
      if (twin) {
        twin.platform = "gradescope";
        twin.htmlUrl = a.htmlUrl || twin.htmlUrl;
        twin.lateDueAt = a.lateDueAt ?? void 0;
        if (handedIn) twin.status = "done";
        continue;
      }
      merged.push({
        // Negative, so it can never collide with a Canvas assignment id.
        id: -a.id,
        name: a.name,
        courseId: home?.id ?? 0,
        courseName: home?.name ?? course?.shortName ?? "Gradescope",
        dueAt: a.dueAt,
        htmlUrl: a.htmlUrl,
        status: handedIn ? "done" : "not_started",
        pointsPossible: a.maxScore,
        score: a.score,
        platform: "gradescope",
        ...a.lateDueAt ? { lateDueAt: a.lateDueAt } : {},
        deepSynced: true
      });
    }
  }
  function canvasCoursesIn(merged, canvas = []) {
    const work = /* @__PURE__ */ new Map();
    for (const a of merged) if (!a.platform) work.set(a.courseId, (work.get(a.courseId) ?? 0) + 1);
    for (const s of canvas) for (const a of s.assignments) work.set(a.courseId, (work.get(a.courseId) ?? 0) + 1);
    const byId = /* @__PURE__ */ new Map();
    for (const a of merged) if (a.courseName && !a.platform && !byId.has(a.courseId)) byId.set(a.courseId, { id: a.courseId, name: a.courseName });
    for (const s of canvas) for (const c of s.courses) if (!byId.has(c.id)) byId.set(c.id, { id: c.id, name: c.name });
    return [...byId.values()].sort((a, b) => (work.get(b.id) ?? 0) - (work.get(a.id) ?? 0));
  }
  function mergeWebassign(merged, w, canvasCourses) {
    for (const a of w.assignments) {
      if (!a.dueAt) continue;
      const course = w.courses.find((c) => c.id === a.courseId);
      const home = course && canvasCourses.find((c) => sameCourse(c.name, course.name));
      const status = a.status === "complete" ? "done" : a.status === "in_progress" ? "in_progress" : "not_started";
      const progress = a.parts ? `${a.answered} of ${a.parts} parts answered` : void 0;
      const twin = home && merged.find((m) => m.courseId === home.id && !m.platform && sameWork(m.name, a.name));
      if (twin) {
        twin.platform = "webassign";
        twin.htmlUrl = a.htmlUrl || twin.htmlUrl;
        if (status !== "not_started") twin.status = status;
        if (progress) twin.progress = progress;
        continue;
      }
      merged.push({
        id: -a.id,
        name: a.name,
        courseId: home?.id ?? 0,
        courseName: home?.name ?? course?.name ?? "WebAssign",
        dueAt: a.dueAt,
        htmlUrl: a.htmlUrl,
        status,
        pointsPossible: a.maxScore,
        score: a.score,
        platform: "webassign",
        ...progress ? { progress } : {},
        deepSynced: true
      });
    }
  }

  // src/types/index.ts
  var TODO_KINDS = ["homework", "lab", "project", "exam", "quiz", "reading", "discussion", "other"];
  var asTodoKind = (value) => typeof value === "string" && TODO_KINDS.includes(value) ? value : void 0;

  // src/lib/assignmentIdentity.ts
  var lower = (h) => typeof h === "string" && h ? h.toLowerCase() : null;
  function linksTo(t, a) {
    if (t.assignmentId == null || t.assignmentId !== a.id) return false;
    const th = lower(t.canvasHost), ah = lower(a.host);
    return !th || !ah || th === ah;
  }

  // src/lib/estimator.ts
  var kindOf = (title) => classify({ title });

  // src/lib/canvasLifecycle.ts
  async function adoptionIdFor(userId, a) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}|canvas-task|${(a.host ?? "").toLowerCase()}|${a.id}`)));
    const hex = Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }
  function toAdopt(assignments, todos, subjects, autoImported, now, marked = {}) {
    const out = [];
    const taken = [...todos];
    for (const a of assignments) {
      const subject = subjectForCourse(subjects, a.courseId, a.courseName);
      const linked = taken.some((t) => linksTo(t, a));
      const done = (marked[a.id] ?? a.status) === "done";
      if (adoptable({ dueAt: a.dueAt, submitted: !!a.submittedAt, done, linked, hasSubject: !!subject && !subject.archived }, autoImported, now) !== "now" || !subject) continue;
      out.push({ a, subject });
      taken.push({ assignmentId: a.id, canvasHost: a.host, status: "nothing" });
    }
    return out;
  }
  function adoptedTask(a, subjectId, id, today) {
    return { id, text: a.name, status: "nothing", subjectId, assignmentId: a.id, dueDate: a.dueAt, kind: asTodoKind(kindOf(a.name)) ?? "homework", date: today, ...a.host ? { canvasHost: a.host, canvasCourseId: a.courseId } : {} };
  }
  function handedInToClose(todos, assignments) {
    return todos.filter((t) => {
      if (t.status === "done" || t.assignmentId == null || t.dismissedAt) return false;
      const hits = assignments.filter((a) => linksTo(t, a));
      return hits.length > 0 && hits.every((a) => !!a.submittedAt);
    });
  }
  return __toCommonJS(schedulerBundle_exports);
})();
