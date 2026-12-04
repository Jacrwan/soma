/**
 * What people wrote about other planners, word for word, from the App Store's
 * own review feed, read 2026-12-03. No names of reviewers. Each is one
 * person's experience; check again now and then, and drop one that has gone.
 * `complaint` is ours, in short, for the list. `where` is the app's reviews page.
 */
export type Review = { quote: string; app: string; stars: number; date: string; where: string; complaint: string; title: string; answer: string; /** Which of CLIPS plays. */ clip: string };
const store = (id: number) => `https://apps.apple.com/us/app/id${id}?see-all=reviews&platform=iphone`;

export const READ_ON = 'December 3, 2026';
export const REVIEWS: Review[] = [
  {
    quote: 'quickly turned into what felt like an IT database management project', app: 'Notion', stars: 1, date: 'July 2026', where: store(1232780281),
    complaint: 'It’s a project to set up', clip: 'build', title: 'Connect it, and it fills itself in',
    answer: 'Sign in to Google Calendar. Paste a course website, any course website. Soma pulls out the deadlines, you press Schedule, and each one finds its place in your week.',
  },
  {
    quote: 'I just want a nice easy, clean “To do list” lol', app: 'Todoist', stars: 2, date: 'May 2026', where: store(572688855),
    complaint: 'It’s too much', clip: 'plain', title: 'A plain list',
    answer: 'A time, a name, how long. The buttons come out when you point at something.',
  },
  {
    quote: 'Stuck with a massive list every day if I didn’t do everything', app: 'Sunsama', stars: 1, date: 'November 2025', where: store(1475755747),
    complaint: 'It piles up', clip: 'left', title: 'What you missed, one at a time',
    answer: 'Missed work waits under one line, loose ends. They come one at a time, each with a time Soma already found. One press and it’s back on your plan.',
  },
  {
    quote: 'Doesn’t keep any tasks where I move them and moved everything around constantly.', app: 'Motion', stars: 1, date: 'February 2026', where: store(1580440623),
    complaint: 'It keeps moving things', clip: 'moves', title: 'Pin it',
    answer: 'Press the pin, and Soma’s chat won’t move that block unless you ask it to. Everything else can shift around it, after you accept.',
  },
  {
    quote: 'Motion scheduled tasks directly on top of existing calendar events', app: 'Motion', stars: 1, date: 'June 2026', where: store(1580440623),
    complaint: 'It books over class', clip: 'class', title: 'Around your events, and your pins',
    answer: 'Ask for three things at once. Each takes an open time between your Google Calendar events and what you pinned.',
  },
];
