import type { Step } from './timeline';

/** A student's day in Soma, a scroll at a time. Every selector is a label the app itself uses. */
const edit = (name: string) => `[aria-label^="Edit: ${name}"]`;
/** An open spot on Saturday. */
const SATURDAY = { x: 0.465, y: 0.66 };
const LOOSE = '[class*="_loose_"] [class*="foldLine"]';
const PLANIT = '[aria-label="Plan it: WebAssign 10.2"]', SCHEDULE = '[class*="planItGo"]';
/** The middle of the plan's column, across the screen. */
const PLAN = 0.44;
const row = (name: string) => `article:has(${edit(name)})`;

export const STEPS: Step[] = [
  {
    id: 'deadlines', color: 'oklch(36% .11 262)',
    title: 'Every deadline is already here',
    body: 'Canvas, Gradescope, WebAssign, syllabi and course sites, read for you into one list. Plan it finds the time.',
    scenes: [[0, 'deadlines'], [0.5, 'planit'], [0.82, 'planned']],
    look: [[0, { zoom: 1 }], [0.1, { zoom: 1 }], [0.34, { at: { x: 0.54, y: 0.62 }, zoom: 1.16 }], [0.49, { at: { x: 0.54, y: 0.62 }, zoom: 1.16 }], [0.56, { at: { x: 0.8, y: 0.3 }, zoom: 1.85 }], [0.81, { at: { x: 0.8, y: 0.3 }, zoom: 1.85 }], [0.92, { at: { x: 0.6, y: 0.4 }, zoom: 1 }]],
    cursor: [[0, { x: 0.34, y: 0.8 }], [0.1, { x: 0.34, y: 0.8 }], [0.4, PLANIT], [0.499, PLANIT], [0.5, { x: 0.72, y: 0.74 }], [0.7, SCHEDULE], [0.8, SCHEDULE], [0.82, { x: 0.86, y: 0.36 }], [1, { x: 0.7, y: 0.6 }]],
    press: [0.46, 0.77],
    over: [{ on: PLANIT, from: 0.3, to: 0.5 }, { on: SCHEDULE, from: 0.64, to: 0.82 }],
    phone: {
      scenes: [[0, 'deadlines'], [0.5, 'planit']],
      cursor: [[0, { x: 0.7, y: 0.85 }], [0.4, PLANIT], [0.499, PLANIT], [0.5, { x: 0.6, y: 0.8 }], [0.7, SCHEDULE], [1, SCHEDULE]],
      scroll: [[0, 0], [0.34, PLANIT], [0.499, PLANIT], [0.5, SCHEDULE], [1, SCHEDULE]],
    },
  },
  {
    id: 'day', color: 'oklch(37% .11 305)',
    title: 'Your day, in order',
    body: 'Classes stay where they are. Work fills the open time between them, and what’s next is one press away.',
    scenes: [[0, 'home'], [0.7, 'focus']],
    look: [[0, { zoom: 1 }], [0.1, { zoom: 1 }], [0.3, { at: row('Calc III written'), x: PLAN, zoom: 1.68 }], [0.5, { at: row('Orgo mechanisms'), x: PLAN, zoom: 1.68 }], [0.66, { at: '[aria-label^="Start focus: Physics reading"]', x: PLAN, zoom: 1.68 }], [0.72, { at: '[aria-label^="Start focus: Physics reading"]', x: PLAN, zoom: 1.68 }], [0.9, { at: '[aria-label="Focus timer"]', x: 0.8, zoom: 1.4 }]],
    cursor: [[0, { x: 0.6, y: 0.95 }], [0.28, edit('Calc III written')], [0.36, edit('Calc III written')], [0.48, edit('Orgo mechanisms')], [0.62, '[aria-label^="Start focus: Physics reading"]'], [0.74, '[aria-label^="Start focus: Physics reading"]'], [0.95, '[aria-label="Focus timer"]']],
    press: [0.67],
    scroll: [[0, 0], [0.74, 0], [0.92, '[aria-label="Focus timer"]']],
    over: [{ on: edit('Calc III written'), from: 0.24, to: 0.4 }, { on: edit('Orgo mechanisms'), from: 0.44, to: 0.56 }],
    phone: { scroll: [[0, 0], [0.2, row('Calc III written')], [0.5, row('Orgo mechanisms')], [0.62, '[aria-label^="Start focus: Physics reading"]'], [0.8, '[aria-label^="Start focus: Physics reading"]'], [0.95, '[aria-label="Focus timer"]']] },
  },
  {
    id: 'moves', color: 'oklch(43% .09 62)',
    title: 'When something moves, it says why',
    body: 'Missed work goes back on the plan by itself, with its reason under it. What’s unfinished waits in loose ends until you say so. Soma never marks it done for you.',
    scenes: [[0, 'home'], [0.46, 'loose'], [0.74, 'loose2']],
    look: [[0, { zoom: 1 }], [0.06, { zoom: 1 }], [0.2, { at: row('Psych Quizlet'), x: PLAN, zoom: 1.68 }], [0.4, { at: row('Psych Quizlet'), x: PLAN, zoom: 1.68 }], [0.5, { at: '[aria-label="Loose end"]', x: PLAN, zoom: 1.68 }], [1, { at: '[aria-label="Loose end"]', x: PLAN, zoom: 1.68 }]],
    cursor: [[0, { x: 0.7, y: 0.4 }], [0.22, edit('Psych Quizlet')], [0.42, edit('Psych Quizlet')], [0.64, '[aria-label="Next loose end"]'], [0.8, '[aria-label="Next loose end"]'], [1, '[class*="looseSuggest"]']],
    press: [0.71],
    over: [{ on: edit('Psych Quizlet'), from: 0.18, to: 0.4 }, { on: '[aria-label="Next loose end"]', from: 0.6, to: 0.82 }, { on: '[class*="looseSuggest"]', from: 0.94, to: 1.01 }],
    phone: { scroll: [[0, 0], [0.2, row('Psych Quizlet')], [0.45, row('Psych Quizlet')], [0.5, '[aria-label="Loose end"]'], [1, '[aria-label="Loose end"]']] },
  },
  {
    id: 'ask', color: 'oklch(39% .12 25)',
    title: 'Ask in your own words',
    body: 'Say what you want the way you’d text it. Soma answers with real times, and nothing changes until you accept.',
    scenes: [[0, 'ai'], [0.48, 'aiAsked'], [0.84, 'aiDone']],
    look: [[0, { zoom: 1 }], [0.1, { zoom: 1 }], [0.2, { at: { x: 0.66, y: 0.8 }, zoom: 1.65 }], [0.47, { at: { x: 0.66, y: 0.8 }, zoom: 1.65 }], [0.58, { at: { x: 0.62, y: 0.4 }, zoom: 1.6 }], [0.9, { at: { x: 0.62, y: 0.4 }, zoom: 1.6 }], [1, { zoom: 1 }]],
    cursor: [[0, { x: 0.3, y: 0.5 }], [0.14, 'textarea'], [0.34, 'textarea'], [0.43, '[class*="sendBtn"]'], [0.52, '[class*="sendBtn"]'], [0.76, '[class*="cardBtnAccent"]'], [1, { x: 0.74, y: 0.8 }]],
    press: [0.14, 0.46, 0.81],
    type: { into: 'textarea', text: 'plan my Sunday, orgo first', from: 0.17, to: 0.4 },
  },
  {
    id: 'week', color: 'oklch(36% .075 158)',
    title: 'See the whole week, and change it',
    body: 'Seven days side by side, with what’s planned, what’s due and your classes. Drag a block to another day.',
    scenes: [[0, 'week'], [0.74, 'week2']],
    look: [[0, { zoom: 1 }], [0.2, { at: { x: 0.42, y: 0.54 }, zoom: 1.6 }], [0.82, { at: { x: 0.42, y: 0.54 }, zoom: 1.6 }], [1, { at: { x: 0.5, y: 0.5 }, zoom: 1 }]],
    cursor: [[0, { x: 0.62, y: 0.9 }], [0.28, edit('Review §15.2')], [0.4, edit('Review §15.2')], [0.7, SATURDAY], [0.8, SATURDAY], [1, { x: 0.62, y: 0.6 }]],
    over: [{ on: edit('Review §15.2'), from: 0.24, to: 0.4 }],
    carry: { what: edit('Review §15.2'), from: 0.4, to: 0.74 },
    phone: {
      title: 'See the whole week', body: 'Today and tomorrow first, then every day after with how much is on it.',
      scenes: [[0, 'week']], carry: undefined, over: [], press: [],
      cursor: [[0, { x: 0.7, y: 0.9 }], [1, { x: 0.72, y: 0.6 }]], scroll: [[0, '[data-widget="calendar"]'], [1, '[data-widget="calendar"] [class*="weekDay"]:nth-child(2)']],
    },
  },
  {
    id: 'hours', color: 'oklch(37% .065 205)',
    title: 'Know where the hours went',
    body: 'Press Focus and the time is yours: by day, by course, and against what you guessed. The next plan starts from it.',
    scenes: [[0, 'insights']],
    look: [[0, { zoom: 1 }], [0.2, { zoom: 1 }], [0.36, { at: { x: 0.66, y: 0.35 }, zoom: 1.3 }], [0.5, { at: { x: 0.66, y: 0.35 }, zoom: 1.3 }], [0.7, { zoom: 1 }], [0.95, { at: { x: 0.78, y: 0.45 }, zoom: 1.5 }]],
    cursor: [[0, { x: 0.3, y: 0.9 }], [0.36, '[class*="barPeak"]'], [0.48, '[class*="barPeak"]'], [0.54, { x: 0.62, y: 0.5 }], [1, { x: 0.8, y: 0.52 }]],
    scroll: [[0, 0], [0.54, 0], [0.86, '[class*="evaList"]'], [1, '[class*="evaList"]']],
  },
];

/** What plays beside each review (reviews.ts): one short thing, on a loop. */
const clip = (id: string, s: Omit<Step, 'id' | 'color' | 'title' | 'body'>): Step => ({ id, color: '', title: '', body: '', ...s });
const FIRST = 'Pre-lab quiz 7', QUIZ = row('Psych Quizlet: Ch. 9'), PIN = '[aria-label="Pin: Psych Quizlet: Ch. 9 terms"]', PINNED = '[aria-label="Unpin: Psych Quizlet: Ch. 9 terms"]', ANKI = '[aria-label="Unpin: MCAT biochem Anki, deck 12"]';
const GOOGLE = '[class*="connectBtn"]', CALENDARS = '[class*="gcalCalendarPicker"]', SITE = '[aria-label="Course website address"]', READ = '[class*="siteImport"] [class*="restoreBtn"]', KEEP = '[class*="siteImportResults"] [class*="courseActions"] [class*="restoreBtn"]', ADDED = '[class*="importReceipt"]';
const task = (name: string) => `[aria-label="Details: ${name}"]`, scheduleOf = (name: string) => `*:has(> ${task(name)}) [class*="_link_"], li:has(${task(name)}) [class*="_link_"]`;
const A5 = 'Assignment 5: Graphs', LAB = 'Lab 11: Heaps';
const DONE = `[aria-label="It’s done: ${FIRST}"]`, NEXT = '[aria-label="Next loose end"]', CATCH = '[aria-label^="Catch up on"]', ADD = '[class*="_primary_"]';
const ASK = 'textarea', SEND = '[aria-label="Send to Soma"]', ACCEPT = '[class*="_proposal_"] [class*="_actions_"] > button:first-child', SLIPPED = '[class*="_card_"] [class*="_lead_"]', ALL = '[class*="acceptAll"]', SOMA = { x: 0.82, y: 0.82 };
export const CLIPS: Step[] = [
  clip('build', {
    ms: 16000,
    scenes: [[0, 'gcalNo'], [0.13, 'gcalYes'], [0.26, 'site'], [0.45, 'siteFound'], [0.58, 'siteDone'], [0.68, 'tasks'], [0.77, 'tasks1'], [0.85, 'tasks2'], [0.9, 'placed']],
    look: [[0, { at: { x: 0.36, y: 0.2 }, zoom: 1.35 }], [0.07, { at: { x: 0.5, y: 0.26 }, zoom: 1.75 }], [0.24, { at: { x: 0.5, y: 0.32 }, zoom: 1.75 }], [0.26, { at: { x: 0.5, y: 0.5 }, zoom: 1.55 }], [0.66, { at: { x: 0.5, y: 0.62 }, zoom: 1.65 }], [0.68, { at: { x: 0.58, y: 0.32 }, zoom: 1.2 }], [0.89, { at: { x: 0.58, y: 0.3 }, zoom: 1.2 }], [0.9, { at: { x: 0.6, y: 0.4 }, zoom: 1.3 }], [1, { at: { x: 0.66, y: 0.4 }, zoom: 1.7 }]],
    cursor: [[0, { x: 0.36, y: 0.4 }], [0.09, GOOGLE], [0.129, GOOGLE], [0.13, GOOGLE], [0.21, CALENDARS], [0.259, CALENDARS], [0.26, { x: 0.6, y: 0.6 }], [0.3, SITE], [0.38, SITE], [0.42, READ], [0.449, READ], [0.45, READ], [0.54, KEEP], [0.579, KEEP], [0.58, ADDED], [0.64, ADDED], [0.679, ADDED], [0.68, { x: 0.8, y: 0.5 }], [0.74, scheduleOf(A5)], [0.769, scheduleOf(A5)], [0.77, task(A5)], [0.82, scheduleOf(LAB)], [0.849, scheduleOf(LAB)], [0.85, { x: 0.9, y: 0.36 }], [0.899, { x: 0.8, y: 0.4 }], [0.9, { x: 0.78, y: 0.3 }], [1, edit(A5)]],
    press: [0.11, 0.3, 0.43, 0.56, 0.755, 0.835],
    type: { into: SITE, text: 'https://cs2110.campus.edu', from: 0.31, to: 0.39 },
    over: [{ on: GOOGLE, from: 0.07, to: 0.13 }, { on: READ, from: 0.4, to: 0.45 }, { on: KEEP, from: 0.52, to: 0.58 }, { on: scheduleOf(A5), from: 0.71, to: 0.77 }, { on: scheduleOf(LAB), from: 0.8, to: 0.85 }, { on: edit(A5), from: 0.97, to: 1.1 }],
    phone: {
      cursor: [[0, { x: 0.5, y: 0.7 }], [0.09, GOOGLE], [0.129, GOOGLE], [0.13, GOOGLE], [0.21, CALENDARS], [0.259, CALENDARS], [0.26, { x: 0.6, y: 0.7 }], [0.3, SITE], [0.38, SITE], [0.42, READ], [0.449, READ], [0.45, READ], [0.54, KEEP], [0.579, KEEP], [0.58, ADDED], [0.64, ADDED], [0.679, ADDED], [0.68, { x: 0.8, y: 0.7 }], [0.74, scheduleOf(A5)], [0.769, scheduleOf(A5)], [0.77, task(A5)], [0.82, scheduleOf(LAB)], [0.849, scheduleOf(LAB)], [0.85, task(LAB)], [0.899, task(LAB)], [0.9, { x: 0.6, y: 0.7 }], [1, edit(A5)]],
      scroll: [[0, 0], [0.259, 0], [0.26, SITE], [0.45, SITE], [0.53, KEEP], [0.579, KEEP], [0.58, ADDED], [0.679, ADDED], [0.68, 0], [0.73, task(A5)], [0.899, task(A5)], [0.9, edit(A5)], [1, edit(A5)]],
    },
  }),
  clip('plain', {
    scenes: [[0, 'home'], [0.78, 'checked']],
    look: [[0, { zoom: 1 }], [0.18, { at: { x: PLAN, y: 0.62 }, zoom: 1.75 }], [1, { at: { x: PLAN, y: 0.6 }, zoom: 1.75 }]],
    cursor: [[0, { x: 0.6, y: 0.4 }], [0.2, edit('Lab 13')], [0.34, edit('Orgo mechanisms')], [0.5, edit('Calc III written')], [0.66, '[aria-label^="Complete: Calc III written"]'], [0.779, '[aria-label^="Complete: Calc III written"]'], [0.78, { x: 0.616, y: 0.613 }], [1, { x: 0.5, y: 0.8 }]],
    press: [0.74], over: [{ on: edit('Lab 13'), from: 0.17, to: 0.27 }, { on: edit('Orgo mechanisms'), from: 0.3, to: 0.42 }, { on: edit('Calc III written'), from: 0.46, to: 0.6 }, { on: '[aria-label^="Complete: Calc III written"]', from: 0.6, to: 0.78 }],
    phone: { scenes: [[0, 'home']], press: [], scroll: [[0, 0], [0.2, row('Calc III written')], [1, row('Alberts')]], cursor: [[0, { x: 0.7, y: 0.6 }], [0.25, edit('Calc III written')], [0.5, edit('Orgo mechanisms')], [0.9, edit('Alberts')]], over: [{ on: edit('Calc III written'), from: 0.2, to: 0.36 }, { on: edit('Orgo mechanisms'), from: 0.44, to: 0.62 }] },
  }),
  clip('left', {
    ms: 12500,
    scenes: [[0, 'fold'], [0.18, 'loose'], [0.38, 'looseB'], [0.52, 'looseC'], [0.66, 'catch'], [0.84, 'caught']],
    look: [[0, { zoom: 1 }], [0.13, { at: { x: PLAN, y: 0.38 }, zoom: 1.75 }], [0.65, { at: { x: PLAN, y: 0.38 }, zoom: 1.75 }], [0.66, { at: { x: PLAN, y: 0.5 }, zoom: 1.45 }], [0.83, { at: { x: PLAN, y: 0.5 }, zoom: 1.45 }], [0.84, { at: { x: PLAN, y: 0.6 }, zoom: 1.5 }], [1, { at: { x: PLAN, y: 0.6 }, zoom: 1.65 }]],
    cursor: [[0, { x: 0.6, y: 0.8 }], [0.13, LOOSE], [0.179, LOOSE], [0.18, LOOSE], [0.32, DONE], [0.379, DONE], [0.38, { x: 0.3, y: 0.47 }], [0.47, NEXT], [0.519, NEXT], [0.52, NEXT], [0.61, CATCH], [0.659, CATCH], [0.66, { x: 0.4, y: 0.6 }], [0.79, ADD], [0.839, ADD], [0.84, { x: 0.3, y: 0.8 }], [1, edit('Myers Ch. 10')]],
    press: [0.16, 0.36, 0.5, 0.645, 0.82], over: [{ on: DONE, from: 0.28, to: 0.38 }, { on: NEXT, from: 0.44, to: 0.52 }, { on: CATCH, from: 0.58, to: 0.66 }, { on: ADD, from: 0.76, to: 0.84 }, { on: edit('Myers Ch. 10'), from: 0.97, to: 1.1 }],
    scroll: [[0, LOOSE], [0.659, LOOSE], [0.66, SLIPPED], [0.72, SLIPPED], [0.79, ADD], [0.839, ADD], [0.84, 0], [1, 0]],
    phone: { scroll: [[0, LOOSE], [0.379, LOOSE], [0.38, LOOSE], [0.659, LOOSE], [0.66, ADD], [0.839, ADD], [0.84, edit('Myers Ch. 10')], [1, edit('Myers Ch. 10')]] },
  }),
  clip('moves', {
    ms: 12500,
    scenes: [[0, 'home'], [0.22, 'pinned'], [0.56, 'asked'], [0.78, 'kept']],
    look: [[0, { zoom: 1 }], [0.14, { at: { x: PLAN, y: 0.76 }, zoom: 1.85 }], [0.3, { at: { x: PLAN, y: 0.76 }, zoom: 1.85 }], [0.36, { at: SOMA, zoom: 1.7 }], [0.55, { at: SOMA, zoom: 1.7 }], [0.56, { at: { x: 0.64, y: 0.42 }, zoom: 1.3 }], [0.77, { at: { x: 0.64, y: 0.42 }, zoom: 1.4 }], [0.78, { at: { x: PLAN, y: 0.7 }, zoom: 1.5 }], [1, { at: { x: PLAN, y: 0.8 }, zoom: 1.85 }]],
    cursor: [[0, { x: 0.5, y: 0.5 }], [0.1, QUIZ], [0.17, PIN], [0.219, PIN], [0.22, PINNED], [0.28, PINNED], [0.36, ASK], [0.48, ASK], [0.53, SEND], [0.559, SEND], [0.56, { x: 0.8, y: 0.6 }], [0.71, ACCEPT], [0.779, ACCEPT], [0.78, { x: 0.6, y: 0.5 }], [0.9, PINNED], [1, PINNED]],
    press: [0.2, 0.37, 0.545, 0.76], type: { into: ASK, text: 'clear my evening, move it to tomorrow', from: 0.38, to: 0.49 },
    over: [{ on: QUIZ, from: 0.08, to: 0.15 }, { on: PIN, from: 0.15, to: 0.22 }, { on: PINNED, from: 0.22, to: 0.3 }, { on: QUIZ, from: 0.9, to: 1.1 }],
    scroll: [[0, 0], [0.559, 0], [0.56, ACCEPT], [0.779, ACCEPT], [0.78, 0], [1, 0]],
    phone: {
      cursor: [[0, { x: 0.5, y: 0.5 }], [0.16, ANKI], [0.28, ANKI], [0.36, ASK], [0.48, ASK], [0.53, SEND], [0.559, SEND], [0.56, { x: 0.8, y: 0.6 }], [0.71, ACCEPT], [0.779, ACCEPT], [0.78, { x: 0.6, y: 0.5 }], [0.9, ANKI], [1, ANKI]],
      over: [], press: [0.37, 0.545, 0.76], scroll: [[0, 0], [0.14, ANKI], [0.28, ANKI], [0.36, ASK], [0.559, ASK], [0.56, ACCEPT], [0.779, ACCEPT], [0.78, 0], [0.9, ANKI], [1, ANKI]],
    },
  }),
  clip('class', {
    ms: 11500,
    scenes: [[0, 'sat'], [0.44, 'satAsked'], [0.74, 'satDone']],
    look: [[0, { zoom: 1 }], [0.08, { at: { x: PLAN, y: 0.36 }, zoom: 1.6 }], [0.16, { at: { x: PLAN, y: 0.36 }, zoom: 1.6 }], [0.23, { at: SOMA, zoom: 1.7 }], [0.43, { at: SOMA, zoom: 1.7 }], [0.44, { at: { x: PLAN, y: 0.52 }, zoom: 1.35 }], [0.73, { at: { x: PLAN, y: 0.52 }, zoom: 1.5 }], [0.74, { at: { x: PLAN, y: 0.5 }, zoom: 1.5 }], [1, { at: { x: PLAN, y: 0.5 }, zoom: 1.7 }]],
    cursor: [[0, { x: 0.6, y: 0.6 }], [0.12, row('Psych Quizlet: Ch. 11')], [0.16, row('Psych Quizlet: Ch. 11')], [0.23, ASK], [0.36, ASK], [0.41, SEND], [0.439, SEND], [0.44, { x: 0.56, y: 0.4 }], [0.56, { x: 0.5, y: 0.74 }], [0.68, ALL], [0.739, ALL], [0.74, { x: 0.6, y: 0.4 }], [0.86, edit('Orgo Midterm 1: practice exam (timed)')], [1, edit('Paper summary 2')]],
    press: [0.24, 0.425, 0.715], type: { into: ASK, text: 'Saturday: fit in orgo practice, calc and my paper', from: 0.25, to: 0.38 },
    over: [{ on: ALL, from: 0.65, to: 0.74 }, { on: edit('Orgo Midterm 1: practice exam (timed)'), from: 0.83, to: 0.9 }, { on: edit('Paper summary 2'), from: 0.96, to: 1.1 }],
    phone: { scroll: [[0, 0], [0.12, row('Psych Quizlet: Ch. 11')], [0.16, row('Psych Quizlet: Ch. 11')], [0.23, ASK], [0.439, ASK], [0.44, 0], [0.56, 0], [0.739, ALL], [0.74, 0], [0.86, edit('Orgo Midterm 1: practice exam (timed)')], [1, edit('Paper summary 2')]] },
  }),
];
