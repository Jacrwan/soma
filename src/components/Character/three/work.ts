import { BoxGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, TorusGeometry, Vector3, type Material, type Object3D } from 'three';
import type { Hands } from '../pose';
import type { Creature } from './creature';
import { slab } from './sets';

/** What someone sits down with, and their hands on it: a laptop to type on, a book to read, a notebook to write in, and a mug. */
const MUGS = ['#5b87b5', '#f5efe2', '#d9704f', '#e6b450', '#5f9e8c', '#8c74b4'], COVERS = ['#a8413a', '#2f5d7c', '#4f7a55', '#7a4f86', '#c98a3a', '#3f4a6b'];
const put = (to: Object3D, geo: ConstructorParameters<typeof Mesh>[0], mat: Material, x: number, y: number, z: number) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; to.add(m); return m; };
const ease = (n: number) => { const t = Math.max(0, Math.min(1, n)); return t * t * (3 - 2 * t); };
/** Desk top and its middle, seen from whoever sits there. */
const TOP = -1.94, MID = 1.15;
/** Laptops stand a little turned, so the hand on the keys can be seen. */
const ANGLE = -.34;

let ruled: CanvasTexture | undefined;
/** A page of notes. */
function notes() {
  if (ruled) return ruled;
  const el = document.createElement('canvas'); el.width = 256; el.height = 320; const c = el.getContext('2d')!; c.fillStyle = '#fbf8f0'; c.fillRect(0, 0, 256, 320);
  for (let y = 44, i = 0; y < 310; y += 24, i++) {
    c.strokeStyle = '#b9cbe2'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, y); c.lineTo(256, y); c.stroke();
    if (i > 7) continue; c.strokeStyle = '#3c4460'; c.lineWidth = 2.6; c.beginPath(); c.moveTo(22, y - 5);
    for (let x = 22; x < (i % 3 === 2 ? 150 : 232); x += 3) c.lineTo(x, y - 6 - Math.sin(x * .55 + i) * 4 * (Math.sin(x * .13 + i * 2) > -.6 ? 1 : 0) - Math.sin(x * 1.3) * 1.5); c.stroke();
  }
  ruled = new CanvasTexture(el); ruled.colorSpace = SRGBColorSpace; ruled.anisotropy = 8; return ruled;
}

type Grip = { at: Vector3; to: Vector3; up: Vector3 };
const grip = (): Grip => ({ at: new Vector3(), to: new Vector3(), up: new Vector3() });
/** Where each hand goes for each thing, for the side at +x; the other side mirrors. `to` is where the fingers point, `up` the back of the hand. */
const HOLD: Record<Hands['what'], [at: number[], to: number[], up: number[]][]> = {
  type: [[[.42, TOP + .19, .9], [-.42, -.12, 1], [0, 1, .1]], [[.14, TOP + .19, .8], [-.3, -.12, 1], [0, 1, .1]]],
  read: [[[.72, TOP + .3, 1.42], [-.35, .75, .3], [.25, -.2, 1]], [[.72, TOP + .3, 1.42], [-.35, .75, .3], [.25, -.2, 1]]],
  write: [[[.5, TOP + .2, .98], [-.35, -.25, 1], [.35, 1, .2]], [[.72, TOP + .14, 1.05], [-.55, 0, 1], [0, 1, 0]]],
};

export function work(width: number, seat: number) {
  const root = new Group(), alu = new MeshPhysicalMaterial({ color: '#c4c8d0', metalness: .9, roughness: .32 }), paper = new MeshStandardMaterial({ color: '#f6f1e4', roughness: .9 });
  const laptop = new Group(), lid = new Group(); laptop.position.set(-.12, TOP + .02, MID + .2); laptop.rotation.y = ANGLE; root.add(laptop); put(laptop, slab(1.35, .05, .9, .02), alu, 0, 0, 0); put(laptop, new BoxGeometry(1.12, .012, .46), new MeshStandardMaterial({ color: '#3a3d46', roughness: .7 }), 0, .03, .1);
  lid.position.set(0, .03, .45); laptop.add(lid); put(lid, slab(1.35, .86, .045, .03), alu, 0, .43, 0);
  const glaze = new MeshPhysicalMaterial({ color: MUGS[seat % MUGS.length], roughness: .25, clearcoat: .8 }), mug = put(root, new CylinderGeometry(.16, .14, .34, 32), glaze, width / 2 - .5, TOP + .17, MID + .38), ear = new Mesh(new TorusGeometry(.1, .028, 10, 24), glaze); ear.position.x = .18; mug.add(ear);

  // The book stands on its lower edge, open towards the reader, so its cover faces the room.
  const book = new Group(), cover = new MeshPhysicalMaterial({ color: COVERS[seat % COVERS.length], roughness: .55, clearcoat: .2 }), band = new MeshStandardMaterial({ color: '#ead9ae', roughness: .6 }); root.add(book);
  for (const s of [-1, 1]) { const half = new Group(); half.rotation.y = s * .3; book.add(half); put(half, slab(.74, 1, .05, .03), cover, s * .37, .5, 0); put(half, slab(.68, .93, .09, .015), paper, s * .35, .5, -.07); if (s > 0) for (const y of [.8, .2]) put(half, new BoxGeometry(.62, .035, .012), band, .37, y, .032); }
  const page = new Group(); page.position.z = -.12; book.add(page); const sheet = put(page, new PlaneGeometry(.66, .92), new MeshStandardMaterial({ color: '#fffaf0', roughness: .9, side: 2 }), .33, .5, 0);

  const pad = new Group(); root.add(pad); pad.position.set(0, TOP + .06, MID + .38); pad.rotation.y = -.1;
  for (const s of [-1, 1]) { put(pad, slab(.78, .05, 1, .02), cover, s * .4, 0, 0); put(pad, slab(.74, .05, .95, .02), paper, s * .4, .035, 0); const p = put(pad, new PlaneGeometry(.7, .9), new MeshStandardMaterial({ map: notes(), roughness: .9 }), s * .4, .077, 0); p.rotation.set(-Math.PI / 2, 0, Math.PI); p.castShadow = false; }
  const wire = new MeshPhysicalMaterial({ color: '#8d919b', metalness: 1, roughness: .3 }); for (let i = 0; i < 9; i++) put(pad, new TorusGeometry(.045, .01, 6, 14), wire, 0, .05, -.42 + i * .105);
  const pencil = new Group(); root.add(pencil); put(pencil, new CylinderGeometry(.036, .036, .74, 6), new MeshPhysicalMaterial({ color: '#f0b429', roughness: .4, clearcoat: .5 }), 0, .5, 0); const tip = put(pencil, new ConeGeometry(.036, .13, 6), new MeshStandardMaterial({ color: '#e8c99a', roughness: .8 }), 0, .065, 0); tip.rotation.x = Math.PI; put(pencil, new CylinderGeometry(.038, .038, .08, 12), new MeshStandardMaterial({ color: '#e58a8a', roughness: .8 }), 0, .9, 0);

  const on: Record<Hands['what'], number> = { type: 1, read: 0, write: 0 }, now = [grip(), grip()], a = new Vector3(), b = new Vector3(), nib = new Vector3(), up = new Vector3(0, 1, 0); let whose: Creature['arms'], sat = false, last = 0;
  return {
    root,
    /** Someone new sits down: straight to what they're doing. */
    fresh() { sat = false; },
    /** Moves everything on the desk, and the hands of whoever is there. `quiet`: nothing glides, for people who asked for less motion. */
    step(t: number, h: Hands, arms: Creature['arms'], quiet: boolean) {
      const dt = Math.min(60, t - last || 16) / 16.7, glide = 1 - .93 ** dt; last = t;
      for (const w of ['type', 'read', 'write'] as const) on[w] += Math.sign((h.what === w ? 1 : 0) - on[w]) * Math.min(Math.abs((h.what === w ? 1 : 0) - on[w]), quiet || !sat ? 1 : .018 * dt); sat = true;
      const open = ease(on.type * 1.6 - .3), read = ease(on.read * 1.8 - .8), write = ease(on.write * 1.8 - .8);
      lid.rotation.x = -Math.PI / 2 + open * (Math.PI / 2 + .28);
      book.visible = read > .01; book.scale.setScalar(read || .01); book.position.set(0, TOP + .07, MID + .42); book.rotation.x = -.3 - h.up * .12;
      page.visible = h.flip > 0; page.rotation.y = .3 + (Math.PI - .6) * ease(h.flip); sheet.position.y = .5 + Math.sin(h.flip * Math.PI) * .05;
      pad.visible = write > .01; pad.scale.setScalar(write || .01); pencil.visible = write > .5;
      if (!arms) return;
      // Someone new starts with their hands in place.
      const k = quiet || whose !== arms ? 1 : glide; whose = arms;
      const s = t / 1000 + seat * 3.1;
      for (const side of [1, -1] as const) {
        const i = side > 0 ? 0 : 1, g = now[i], [at, to, back] = HOLD[h.what][i];
        g.at.lerp(a.set(at[0] * side, at[1], at[2]), k); g.to.lerp(a.set(to[0] * side, to[1], to[2]), k); g.up.lerp(a.set(back[0] * side, back[1], back[2]), k);
        a.copy(g.at); b.copy(g.to);
        const tap = Math.max(0, Math.sin(s * (side > 0 ? 13 : 11.3) + side) * Math.sin(s * 1.9 + side * 2)) * h.busy * on.type;
        a.y += tap * .07; b.y -= tap * .25; a.x += Math.sin(s * 2.3 + side) * .05 * h.busy * on.type; a.z += Math.sin(s * 1.7 + side * 2) * .04 * h.busy * on.type;
        // Turning a page: the hand goes across and back.
        if (side > 0 && h.flip > 0) { const f = Math.sin(h.flip * Math.PI); a.x -= f * .9 * on.read; a.y += f * .75 * on.read; a.z -= f * .25 * on.read; }
        if (side > 0 && on.write > .5) {
          const jot = h.busy * (1 - h.up); a.x += (-.42 + h.line * .5) * write; a.y += (h.lift * .1 + h.up * .08) * write; a.z += (h.row * .26 + Math.sin(s * 17) * .02 * jot) * write; a.x += Math.sin(s * 11) * .015 * jot;
          nib.set(a.x - .17, TOP + .125 + (h.lift * .1 + h.up * .1), a.z + .42); pencil.position.copy(nib); pencil.quaternion.setFromUnitVectors(up, b.set(.45, 1, -.62).normalize()); b.copy(g.to);
        }
        arms.reach(side, a, b, g.up);
      }

    },
  };
}
