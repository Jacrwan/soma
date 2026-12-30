import type { Doing } from './pose';

/** Something the camera sees: what, how sure, where its middle is and how much of the picture it takes, all 0 to 1. */
export type Thing = { is: 'phone' | 'book' | 'laptop'; sure: number; x: number; y: number; size: number };
type Seen = { is: Thing['is']; x: number; y: number; at: number; looks: number; moved: number };

/** A phone or book stops counting this long after it was last seen: hands cover things for a moment. In milliseconds. */
const GONE = 3500, READ = 20_000;
/** What counts as in use has moved this far, not too long ago. A phone lying there, or books on a shelf, haven't. */
const MOVED = .012, HELD = 20_000;

/**
 * What someone is doing at their desk, from what their camera shows. It only
 * says phone when it sees one being held: nobody should be shown on their
 * phone because of a guess. Looking down with nothing to see counts as writing.
 */
export function watch() {
  let seen: Seen[] = [], down = 0, up = 0, bent = false, read = -1e9;
  return {
    /** What one look found. */
    look(things: Thing[], t: number) {
      seen = seen.filter(s => t - s.at < GONE);
      const open = [...seen];
      for (const g of [...things].sort((a, b) => b.sure - a.sure)) {
        const i = open.findIndex(s => s.is === g.is && Math.hypot(s.x - g.x, s.y - g.y) < .3), had = i < 0 ? null : open.splice(i, 1)[0];
        // Sure the first time; after that a weaker sight of the same thing will do.
        if (g.sure < (had ? .3 : .5) || (g.is === 'book' && g.size < .04)) continue;
        if (!had) seen.push({ is: g.is, x: g.x, y: g.y, at: t, looks: 1, moved: -1e9 });
        else { had.at = t; had.looks++; if (Math.hypot(g.x - had.x, g.y - had.y) > MOVED) { had.moved = t; had.x = g.x; had.y = g.y; } }
      }
    },
    /** `nod`: how far the head is down, or null when nobody is there. Null back: no telling, so the hands rest. */
    now(nod: number | null, t: number): Doing | null {
      seen = seen.filter(s => t - s.at < GONE);
      const using = (is: Thing['is']) => seen.some(s => s.is === is && s.looks > 1 && t - s.moved < HELD);
      // A glance at the keys isn't work on paper, and a glance up isn't the end of it.
      if (nod === null) { bent = false; down = up = 0; }
      else if (nod > .6) { up = 0; down ||= t; if (t - down > 2500) bent = true; } else if (nod < .4) { down = 0; up ||= t; if (t - up > 2000) bent = false; }
      if (using('phone')) return 'phone';
      if (using('book')) { read = t; return 'read'; }
      if (nod === null) return null;
      return !bent || seen.some(s => s.is === 'laptop' && s.looks > 1) ? 'type' : t - read < READ ? 'read' : 'write';
    },
  };
}
