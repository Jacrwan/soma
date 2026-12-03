import type { Step } from './timeline';

/** A student's day in Soma, a scroll at a time. Every selector is a label the app itself uses. */
const edit = (name: string) => `[aria-label^="Edit: ${name}"]`;
/** An open spot on Saturday. */
const SATURDAY = { x: 0.465, y: 0.66 };
const EARLIER = '[class*="foldLine"]', LOOSE = '[class*="_loose_"] [class*="foldLine"]', LEAVE = '[class*="looseActs"] > button:last-of-type';
const BUILD = '[class*="head"] button', FIND = '[class*="modalFoot"] button:last-child';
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
const QUIZ = edit('Psych Quizlet'), PUTBACK = '[class*="editorActs"] button:last-child';
export const CLIPS: Step[] = [
  clip('moves', {
    scenes: [[0, 'home'], [0.42, 'undo'], [0.72, 'undone']],
    look: [[0, { zoom: 1 }], [0.18, { at: row('Psych Quizlet'), x: PLAN, zoom: 1.75 }], [0.4, { at: row('Psych Quizlet'), x: PLAN, zoom: 1.75 }], [0.52, { at: { x: 0.82, y: 0.24 }, zoom: 2.2 }], [0.7, { at: { x: 0.82, y: 0.24 }, zoom: 2.2 }], [0.82, { zoom: 1 }], [1, { zoom: 1 }]],
    cursor: [[0, { x: 0.6, y: 0.5 }], [0.2, QUIZ], [0.419, QUIZ], [0.42, { x: 0.4, y: 0.76 }], [0.6, PUTBACK], [0.719, PUTBACK], [0.72, { x: 0.86, y: 0.18 }], [1, { x: 0.7, y: 0.5 }]],
    press: [0.38, 0.68], over: [{ on: QUIZ, from: 0.16, to: 0.42 }, { on: PUTBACK, from: 0.56, to: 0.72 }],
    phone: { cursor: [[0, { x: 0.6, y: 0.5 }], [0.2, QUIZ], [0.419, QUIZ], [0.42, { x: 0.6, y: 0.7 }], [0.6, PUTBACK], [0.719, PUTBACK], [0.72, { x: 0.6, y: 0.4 }], [1, { x: 0.6, y: 0.5 }]], scroll: [[0, 0], [0.2, QUIZ], [0.419, QUIZ], [0.42, PUTBACK], [0.719, PUTBACK], [0.72, 0]] },
  }),
  clip('class', {
    scenes: [[0, 'week']],
    look: [[0, { zoom: 1 }], [0.25, { at: { x: 0.36, y: 0.5 }, zoom: 1.85 }], [0.6, { at: { x: 0.36, y: 0.6 }, zoom: 1.85 }], [0.85, { at: { x: 0.66, y: 0.55 }, zoom: 1.85 }], [1, { at: { x: 0.66, y: 0.55 }, zoom: 1.85 }]],
    cursor: [[0, { x: 0.7, y: 0.7 }], [0.3, edit('Review §15.2')], [0.45, edit('Review §15.2')], [0.65, edit('MCAT CARS')], [0.75, edit('MCAT CARS')], [1, edit('Myers Ch. 11')]],
    over: [{ on: edit('Review §15.2'), from: 0.26, to: 0.48 }, { on: edit('MCAT CARS'), from: 0.6, to: 0.8 }, { on: edit('Myers Ch. 11'), from: 0.94, to: 1.1 }],
    phone: { scroll: [[0, '[data-widget="calendar"]'], [0.5, '[data-widget="calendar"] [class*="weekDay"]:nth-child(2)']], cursor: [[0, { x: 0.7, y: 0.8 }], [1, { x: 0.7, y: 0.55 }]], over: [] },
  }),
  clip('left', {
    scenes: [[0, 'home'], [0.4, 'earlier']],
    look: [[0, { zoom: 1 }], [0.25, { at: { x: PLAN, y: 0.46 }, zoom: 1.75 }], [1, { at: { x: PLAN, y: 0.56 }, zoom: 1.75 }]],
    cursor: [[0, { x: 0.6, y: 0.9 }], [0.26, EARLIER], [0.44, EARLIER], [0.64, 'article[data-kind="study"] ' + edit('Physics reading')], [1, '[aria-label^="Start focus: Physics reading"]']],
    press: [0.36], over: [{ on: EARLIER, from: 0.2, to: 0.5 }],
    phone: { scroll: [[0, 0], [0.25, EARLIER], [0.6, EARLIER], [1, '[aria-label^="Start focus: Physics reading"]']] },
  }),
  clip('build', {
    scenes: [[0, 'fold'], [0.3, 'loose'], [0.52, 'loose2'], [0.8, 'left']],
    look: [[0, { zoom: 1 }], [0.2, { at: { x: PLAN, y: 0.5 }, zoom: 1.75 }], [1, { at: { x: PLAN, y: 0.5 }, zoom: 1.75 }]],
    cursor: [[0, { x: 0.6, y: 0.8 }], [0.2, LOOSE], [0.299, LOOSE], [0.3, LOOSE], [0.46, '[aria-label="Next loose end"]'], [0.56, '[aria-label="Next loose end"]'], [0.74, LEAVE], [0.8, LEAVE], [1, { x: 0.6, y: 0.7 }]],
    press: [0.26, 0.5, 0.78], over: [{ on: '[aria-label="Next loose end"]', from: 0.42, to: 0.58 }, { on: LEAVE, from: 0.7, to: 0.8 }],
    phone: { scroll: [[0, LOOSE], [1, LOOSE]] },
  }),
  clip('read', {
    scenes: [[0, 'documents'], [0.28, 'build'], [0.56, 'sections']],
    look: [[0, { zoom: 1 }], [0.2, { at: { x: 0.8, y: 0.2 }, zoom: 1.6 }], [0.27, { at: { x: 0.8, y: 0.2 }, zoom: 1.6 }], [0.4, { zoom: 1.75 }], [1, { zoom: 1.75 }]],
    cursor: [[0, { x: 0.5, y: 0.6 }], [0.18, BUILD], [0.28, BUILD], [0.4, FIND], [0.56, FIND], [0.8, { x: 0.5, y: 0.6 }], [1, { x: 0.6, y: 0.64 }]],
    press: [0.25, 0.53], over: [{ on: BUILD, from: 0.14, to: 0.28 }, { on: FIND, from: 0.36, to: 0.56 }],
    phone: { scroll: [[0, 0]] },
  }),
  clip('plain', {
    scenes: [[0, 'home'], [0.78, 'checked']],
    look: [[0, { zoom: 1 }], [0.18, { at: { x: PLAN, y: 0.62 }, zoom: 1.75 }], [1, { at: { x: PLAN, y: 0.6 }, zoom: 1.75 }]],
    cursor: [[0, { x: 0.6, y: 0.4 }], [0.2, edit('Lab 13')], [0.34, edit('Orgo mechanisms')], [0.5, edit('Calc III written')], [0.66, '[aria-label^="Complete: Calc III written"]'], [0.779, '[aria-label^="Complete: Calc III written"]'], [0.78, { x: 0.622, y: 0.612 }], [1, { x: 0.5, y: 0.8 }]],
    press: [0.74], over: [{ on: edit('Lab 13'), from: 0.17, to: 0.27 }, { on: edit('Orgo mechanisms'), from: 0.3, to: 0.42 }, { on: edit('Calc III written'), from: 0.46, to: 0.6 }, { on: '[aria-label^="Complete: Calc III written"]', from: 0.6, to: 0.78 }],
    phone: { scenes: [[0, 'home']], press: [], scroll: [[0, 0], [0.2, row('Calc III written')], [1, row('Alberts')]], cursor: [[0, { x: 0.7, y: 0.6 }], [0.25, edit('Calc III written')], [0.5, edit('Orgo mechanisms')], [0.9, edit('Alberts')]], over: [{ on: edit('Calc III written'), from: 0.2, to: 0.36 }, { on: edit('Orgo mechanisms'), from: 0.44, to: 0.62 }] },
  }),
];
