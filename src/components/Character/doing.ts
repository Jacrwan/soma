import type { Doing } from './pose';

/** Something the camera sees: what, how sure, where its middle is and how much of the picture it takes, all 0 to 1. */
export type Thing = { is: 'phone' | 'book' | 'laptop'; sure: number; x: number; y: number; size: number };
/** The part of the picture a look is at, from its left and top, as wide a share of the picture as it is high. */
export type Part = { x: number; y: number; w: number };
type Seen = { is: Thing['is']; x: number; y: number; at: number; looks: number; sure: boolean; moved: number; was: Record<string, { x: number; y: number }> };

/** A phone or book stops counting this long after it was last seen: hands cover things for a moment. In milliseconds. */
const GONE = 3500, READ = 20_000;
/** What counts as in use has moved this far, not too long ago. A phone lying there, or books on a shelf, haven't. */
const MOVED = .012, HELD = 20_000;
/** A phone that went below the picture is still in their hands while their head stays down, for this long. */
const LOW = .62, BELOW = 12_000;
/** The whole picture, then closer at the bottom of it, left and right: a phone is mostly held low, where it is small and half out of view. */
const WHOLE: Part = { x: 0, y: 0, w: 1 }, PARTS: Part[] = [WHOLE, { x: 0, y: .375, w: .625 }, WHOLE, { x: .375, y: .375, w: .625 }];

/**
 * What someone is doing at their desk, from what their camera shows. It only
 * says phone when it sees one being held: nobody should be shown on their
 * phone because of a guess. Looking down with nothing to see counts as writing.
 */
export function watch() {
  let seen: Seen[] = [], down = 0, up = 0, bent = false, read = -1e9, head = 0, turn = 0, part = WHOLE, low = -1e9;
  const using = (is: Thing['is'], t: number) => seen.some(s => s.is === is && s.looks > (s.sure ? 1 : 2) && t - s.moved < HELD);
  return {
    /** Where to look now. */
    where(): Part {
      const phone = seen.find(s => s.is === 'phone'), fresh = seen.find(s => s.is === 'book' && s.looks === 1); turn++;
      // Every other look goes closer to a phone it found; the first two right away, to be sure.
      if (phone && (phone.looks < 3 || turn % 2)) { const w = .5; return part = { x: Math.max(0, Math.min(1 - w, phone.x - w / 2)), y: Math.max(0, Math.min(1 - w, phone.y - w / 2)), w }; }
      return part = phone || fresh ? WHOLE : PARTS[turn % 4];
    },
    /** What one look found, as places in the whole picture. */
    look(things: Thing[], t: number) {
      seen = seen.filter(s => t - s.at < GONE);
      const open = [...seen], from = part.w === .5 ? 'near' : `${part.x},${part.y}`;
      for (const g of [...things].sort((a, b) => b.sure - a.sure)) {
        const i = open.findIndex(s => s.is === g.is && Math.hypot(s.x - g.x, s.y - g.y) < .3), had = i < 0 ? null : open.splice(i, 1)[0];
        // Sure the first time; after that a weaker sight of the same thing will do. With their head down, a phone may start out less sure, but takes more looks.
        if (g.sure < (had ? .3 : g.is === 'phone' && head > .3 ? .36 : .5) || (g.is === 'book' && g.size < .04)) continue;
        if (!had) { seen.push({ is: g.is, x: g.x, y: g.y, at: t, looks: 1, sure: g.sure >= .5, moved: -1e9, was: { [from]: g } }); continue; }
        // Moved since it was last seen in the same part: from closer up the same thing looks to be in a slightly different place.
        const was = had.was[from]; had.at = t; had.looks++; had.sure ||= g.sure >= .5; had.x = g.x; had.y = g.y;
        if (!was || Math.hypot(g.x - was.x, g.y - was.y) > MOVED) { if (was) had.moved = t; had.was[from] = { x: g.x, y: g.y }; }
      }
      if (using('phone', t)) low = seen.find(s => s.is === 'phone' && s.y > LOW)?.at ?? -1e9;
      else if (seen.some(s => s.is === 'phone' || (s.is === 'book' && s.looks > 1))) low = -1e9;
    },
    /** `nod`: how far the head is down, or null when nobody is there. Null back: no telling, so the hands rest. */
    now(nod: number | null, t: number): Doing | null {
      seen = seen.filter(s => t - s.at < GONE); head = nod ?? 0;
      // A glance at the keys isn't work on paper, and a glance up isn't the end of it.
      if (nod === null) { bent = false; down = up = 0; }
      else if (nod > .6) { up = 0; down ||= t; if (t - down > 2500) bent = true; } else if (nod < .4) { down = 0; up ||= t; if (t - up > 2000) bent = false; }
      if (nod === null || nod < .15) low = t - low < GONE ? low : -1e9;
      if (using('phone', t) || t - low < (head > .3 ? BELOW : GONE)) return 'phone';
      if (using('book', t)) { read = t; return 'read'; }
      if (nod === null) return null;
      return !bent || seen.some(s => s.is === 'laptop' && s.looks > 1) ? 'type' : t - read < READ ? 'read' : 'write';
    },
  };
}
