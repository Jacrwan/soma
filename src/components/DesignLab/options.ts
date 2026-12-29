export type Option = { id: string; pick: string; label: string; differs: string };
export type Group = { name: string; note?: string; options: Option[] };
export const GROUPS: Group[] = [
  { name: 'Dashboard', options: [
    { id: 'dashboard-a', pick: 'Dashboard A', label: 'Today’s dashboard, plus the rivalry', differs: 'The layout you have now, with Rivalry week and Friends online as widgets. Closest to the Dec 20 sketch.' },
    { id: 'dashboard-b', pick: 'Dashboard B', label: 'Subjects first', differs: 'The timer and your subjects are the whole page. Press a subject and you’re studying. No widgets.' },
    { id: 'dashboard-c', pick: 'Dashboard C', label: 'The day as a line', differs: 'Your day runs left to right, with friends’ days on the same clock underneath.' },
    { id: 'dashboard-d', pick: 'Dashboard D', label: 'Desk and field', differs: 'Split in two: your desk on one side, the live map and score on the other. The most like a game.' },
  ] },
  { name: 'Study rooms', options: [
    { id: 'rooms-1', pick: 'Rooms 1', label: 'The long table', differs: 'Avatars only. You take a seat at a shared table; there is no camera anywhere.' },
    { id: 'rooms-2', pick: 'Rooms 2', label: 'Mirror', differs: 'Your camera moves your avatar. The picture is read on your device and never sent.' },
    { id: 'rooms-3', pick: 'Rooms 3', label: 'Window seats', differs: 'Real video if you want it: off when you join, then blurred, then clear for friends only.' },
    { id: 'rooms-4', pick: 'Rooms 4', label: 'Lights on', differs: 'No faces or names. Each lit window is someone studying, one building per school.' },
  ] },
  { name: 'School map', options: [{ id: 'map', pick: 'Map', label: 'Territory', differs: 'Play the season week by week and zoom from the Bay Area to the whole country. The rules can be changed on the page.' }] },
  { name: 'Leaderboard', options: [{ id: 'leaderboard', pick: 'Leaderboard', label: 'School vs school', differs: 'This week and the season, how each week went, and what you added.' }] },
  { name: 'Friends', options: [{ id: 'friends', pick: 'Friends', label: 'Add a friend', differs: 'By username, invite link, or contacts, including what a browser without contacts shows.' }] },
  { name: 'Theme', options: [
    { id: 'theme-a', pick: 'Theme A', label: 'Soma blue', differs: 'Today’s colors. School color appears only on the rivalry.' },
    { id: 'theme-b', pick: 'Theme B', label: 'Your school', differs: 'The sidebar, buttons and tint follow the student’s school. Use the school switch to see both.' },
    { id: 'theme-c', pick: 'Theme C', label: 'Highlighter', differs: 'Black ink on white paper, with one yellow marker for whatever matters now.' },
    { id: 'theme-d', pick: 'Theme D', label: 'Evergreen', differs: 'Deep green with a warm apricot. Belongs to neither school.' },
    { id: 'themes', pick: '', label: 'All four side by side', differs: 'The same dashboard in every theme, in light or dark.' },
  ] },
];
export const ALL = GROUPS.flatMap(g => g.options);
