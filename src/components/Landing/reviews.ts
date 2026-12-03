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
    quote: 'Doesn’t keep any tasks where I move them and moved everything around constantly.', app: 'Motion', stars: 1, date: 'February 2026', where: store(1580440623),
    complaint: 'It keeps moving things', clip: 'moves', title: 'Moves come with a reason, and a way back',
    answer: 'A block that moves says where it was and why, right under its name. Open it to put it back. A block you pin stays put unless you ask Soma’s chat, or a clash forces it.',
  },
  {
    quote: 'Motion scheduled tasks directly on top of existing calendar events', app: 'Motion', stars: 1, date: 'June 2026', where: store(1580440623),
    complaint: 'It books over class', clip: 'class', title: 'Your classes come first',
    answer: 'Soma reads Google Calendar and puts work in the open time around it. If an event lands on a block later, the block moves and says so.',
  },
  {
    quote: 'Stuck with a massive list every day if I didn’t do everything', app: 'Sunsama', stars: 1, date: 'November 2025', where: store(1475755747),
    complaint: 'It piles up', clip: 'left', title: 'What’s left goes back on the plan',
    answer: 'Stop halfway and the rest gets its own time, before the work that depends on it. Nothing is marked done for you.',
  },
  {
    quote: 'quickly turned into what felt like an IT database management project', app: 'Notion', stars: 1, date: 'July 2026', where: store(1232780281),
    complaint: 'It’s a project to set up', clip: 'build', title: 'Nothing to build',
    answer: 'No templates, no databases. Small decisions wait behind one line, and come one at a time.',
  },
  {
    quote: 'wasted so much time creating an excel spreadsheet of course work', app: 'Notion Calendar', stars: 1, date: 'May 2025', where: store(1607562761),
    complaint: 'I typed it all in', clip: 'read', title: 'Your coursework is read for you',
    answer: 'The Canvas extension brings in assignments and due dates. A syllabus or reading guide becomes a checklist with dates.',
  },
  {
    quote: 'I just want a nice easy, clean “To do list” lol', app: 'Todoist', stars: 2, date: 'May 2026', where: store(572688855),
    complaint: 'It’s too much', clip: 'plain', title: 'A plain list',
    answer: 'A time, a name, how long. The buttons come out when you point at something.',
  },
];
