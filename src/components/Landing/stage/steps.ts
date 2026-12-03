import type { Step } from './timeline';

/** A student's day in Soma, a scroll at a time. Every selector is a label the app itself uses. */
const edit = (name: string) => `[aria-label^="Edit: ${name}"]`;
/** The middle of the plan's column, across the screen. */
const PLAN = 0.44;
const row = (name: string) => `article:has(${edit(name)})`;

export const STEPS: Step[] = [
  {
    id: 'deadlines', color: 'oklch(36% .11 262)',
    title: 'Every deadline is already here',
    body: 'Canvas, Gradescope, WebAssign, syllabi and course sites, read for you into one list. Plan it finds the time.',
    scenes: [[0, 'deadlines'], [0.66, 'planit']],
    look: [[0, { zoom: 1 }], [0.14, { zoom: 1 }], [0.36, { at: { x: 0.52, y: 0.5 }, zoom: 1 }], [0.65, { at: { x: 0.52, y: 0.5 }, zoom: 1 }], [0.72, { at: { x: 0.62, y: 0.4 }, zoom: 1.08 }], [1, { at: { x: 0.62, y: 0.4 }, zoom: 1.08 }]],
    cursor: [[0, { x: 0.16, y: 0.8 }], [0.16, { x: 0.16, y: 0.8 }], [0.5, '[aria-label="Plan it: WebAssign 10.2"]'], [0.72, '[aria-label="Plan it: WebAssign 10.2"]'], [1, { x: 0.82, y: 0.5 }]],
    press: [0.62],
    over: [{ on: '[aria-label="Plan it: WebAssign 10.2"]', from: 0.4, to: 0.66 }],
    phone: { cursor: [[0, { x: 0.7, y: 0.95 }], [0.5, '[aria-label="Plan it: WebAssign 10.2"]'], [0.8, '[aria-label="Plan it: WebAssign 10.2"]'], [1, { x: 0.7, y: 0.8 }]], scroll: [[0, 0], [0.4, '[aria-label="Plan it: WebAssign 10.2"]'], [0.65, '[aria-label="Plan it: WebAssign 10.2"]'], [0.66, 0]] },
  },
  {
    id: 'day', color: 'oklch(37% .11 305)',
    title: 'Your day, in order',
    body: 'Classes stay where they are. Work fills the open time between them, and what’s next is one press away.',
    scenes: [[0, 'home'], [0.7, 'focus']],
    look: [[0, { zoom: 1 }], [0.1, { zoom: 1 }], [0.3, { at: row('Calc III written'), x: PLAN, zoom: 1.36 }], [0.5, { at: row('Orgo mechanisms'), x: PLAN, zoom: 1.36 }], [0.66, { at: '[aria-label^="Start focus: Lab 13"]', x: PLAN, zoom: 1.36 }], [0.72, { at: '[aria-label^="Start focus: Lab 13"]', x: PLAN, zoom: 1.36 }], [0.9, { at: '[aria-label="Focus timer"]', x: 0.8, zoom: 1.4 }]],
    cursor: [[0, { x: 0.6, y: 0.95 }], [0.28, edit('Calc III written')], [0.36, edit('Calc III written')], [0.48, edit('Orgo mechanisms')], [0.62, '[aria-label^="Start focus: Lab 13"]'], [0.74, '[aria-label^="Start focus: Lab 13"]'], [0.95, '[aria-label="Focus timer"]']],
    press: [0.67],
    scroll: [[0, 0], [0.74, 0], [0.92, '[aria-label="Focus timer"]']],
    over: [{ on: edit('Calc III written'), from: 0.24, to: 0.4 }, { on: edit('Orgo mechanisms'), from: 0.44, to: 0.56 }],
    phone: { scroll: [[0, 0], [0.2, row('Calc III written')], [0.5, row('Orgo mechanisms')], [0.62, '[aria-label^="Start focus: Lab 13"]'], [0.8, '[aria-label^="Start focus: Lab 13"]'], [0.95, '[aria-label="Focus timer"]']] },
  },
  {
    id: 'moves', color: 'oklch(43% .09 62)',
    title: 'When something moves, it says why',
    body: 'Missed work goes back on the plan by itself, with its reason under it. What’s unfinished waits in loose ends until you say so. Soma never marks it done for you.',
    scenes: [[0, 'home'], [0.46, 'loose'], [0.74, 'loose2']],
    look: [[0, { zoom: 1 }], [0.2, { at: row('Psych Quizlet'), x: PLAN, zoom: 1.36 }], [0.4, { at: row('Psych Quizlet'), x: PLAN, zoom: 1.36 }], [0.5, { at: '[aria-label="Loose end"]', x: PLAN, zoom: 1.36 }], [1, { at: '[aria-label="Loose end"]', x: PLAN, zoom: 1.36 }]],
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
    look: [[0, { zoom: 1 }], [0.16, { at: 'textarea', zoom: 1.28 }], [0.44, { at: 'textarea', zoom: 1.28 }], [0.56, { at: { x: 0.57, y: 0.5 }, zoom: 1.3 }], [0.86, { at: { x: 0.57, y: 0.6 }, zoom: 1.3 }], [1, { at: { x: 0.57, y: 0.6 }, zoom: 1.3 }]],
    cursor: [[0, { x: 0.3, y: 0.5 }], [0.14, 'textarea'], [0.34, 'textarea'], [0.43, '[class*="sendBtn"]'], [0.52, '[class*="sendBtn"]'], [0.76, '[class*="cardBtnAccent"]'], [1, { x: 0.74, y: 0.8 }]],
    press: [0.14, 0.46, 0.81],
    type: { into: 'textarea', text: 'plan my Saturday, orgo first', from: 0.17, to: 0.4 },
  },
  {
    id: 'week', color: 'oklch(36% .075 158)',
    title: 'See the whole week, and change it',
    body: 'Seven days side by side, with what’s planned, what’s due and your classes. Drag a block to another day.',
    scenes: [[0, 'week'], [0.74, 'week2']],
    look: [[0, { zoom: 1 }], [0.2, { at: { x: 0.42, y: 0.56 }, zoom: 1.22 }], [0.8, { at: { x: 0.42, y: 0.56 }, zoom: 1.22 }], [1, { at: { x: 0.5, y: 0.5 }, zoom: 1 }]],
    cursor: [[0, { x: 0.8, y: 0.9 }], [0.28, edit('Paper summary')], [0.4, edit('Paper summary')], [0.7, { x: 0.46, y: 0.62 }], [0.8, { x: 0.46, y: 0.62 }], [1, { x: 0.6, y: 0.4 }]],
    over: [{ on: edit('Paper summary'), from: 0.24, to: 0.4 }],
    carry: { what: edit('Paper summary'), from: 0.4, to: 0.74 },
    phone: { scenes: [[0, 'week']], carry: undefined, over: [], cursor: [[0, { x: 0.7, y: 0.9 }], [0.5, '[class*="weekName"]'], [1, { x: 0.5, y: 0.5 }]], scroll: [[0, '[data-widget="calendar"]'], [1, '[class*="weekDay"]:nth-child(3)']] },
  },
  {
    id: 'hours', color: 'oklch(37% .065 205)',
    title: 'Know where the hours went',
    body: 'Press Focus and the time is yours: by day, by course, and against what you guessed. The next plan starts from it.',
    scenes: [[0, 'insights']],
    look: [[0, { zoom: 1 }], [0.3, { zoom: 1.12 }], [1, { zoom: 1.12 }]],
    cursor: [[0, { x: 0.3, y: 0.9 }], [0.4, '[class*="barPeak"]'], [0.6, '[class*="barPeak"]'], [1, { x: 0.7, y: 0.6 }]],
    scroll: [[0, 0], [0.35, 0], [0.8, '[class*="streakHero"]'], [1, '[class*="streakHero"]']],
  },
];
