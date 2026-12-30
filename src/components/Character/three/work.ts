import { BoxGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, TorusGeometry, Vector3, type Material, type Object3D } from 'three';
import { glide, type Doing, type Hands } from '../pose';
import type { Reach } from './creature';
import { slab } from './sets';

/** What someone sits down with, and their hands on it: a laptop to type on, a book to read, a notebook to write in, a phone, and a mug. */
const MUGS = ['#5b87b5', '#f5efe2', '#d9704f', '#e6b450', '#5f9e8c', '#8c74b4'], CASES = ['#2f3a4f', '#d8c7b0', '#7b8f86', '#c9ccd4', '#8d5f6b', '#4b4458'], COVERS = ['#a8413a', '#2f5d7c', '#4f7a55', '#7a4f86', '#c98a3a', '#3f4a6b'];
const put = (to: Object3D, geo: ConstructorParameters<typeof Mesh>[0], mat: Material, x: number, y: number, z: number) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; to.add(m); return m; };
const mid = (a: number, b: number, t: number) => a + (b - a) * t, c01 = (n: number) => Math.max(0, Math.min(1, n));
/** The desk's top. Whoever sits there is towards -z. */
const TOP = -1.94, ALL = ['type', 'read', 'write', 'phone'] as const;
const KEYS = .98;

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

type Grip = { at: Vector3; to: Vector3; up: Vector3; curl: number[] };
const grip = (): Grip => ({ at: new Vector3(), to: new Vector3(0, 0, 1), up: new Vector3(0, 1, 0), curl: [.2, .2, .2, .2] });
const blend = (g: Grip, a: Grip, b: Grip, k: number) => { g.at.lerpVectors(a.at, b.at, k); g.to.lerpVectors(a.to, b.to, k); g.up.lerpVectors(a.up, b.up, k); for (let i = 0; i < 4; i++) g.curl[i] = mid(a.curl[i], b.curl[i], k); };
/** What someone busy with something new does first: put the old thing away, then take the new one. In milliseconds. */
const AWAY = 1100, TAKE = 1300;

export function work(width: number, seat: number) {
  const root = new Group(), alu = new MeshPhysicalMaterial({ color: '#c9ced6', metalness: .55, roughness: .42 }), paper = new MeshStandardMaterial({ color: '#f6f1e4', roughness: .9 });
  const laptop = new Group(), lid = new Group(); laptop.name = 'laptop'; laptop.position.set(0, TOP + .025, KEYS + .1); root.add(laptop); put(laptop, slab(1.2, .05, .8, .02), alu, 0, 0, 0); put(laptop, new BoxGeometry(1.02, .012, .36), new MeshStandardMaterial({ color: '#3a3d46', roughness: .7 }), 0, .027, .14); put(laptop, new BoxGeometry(.36, .008, .22), new MeshStandardMaterial({ color: '#aeb4be', roughness: .5 }), 0, .027, -.2);
  lid.position.set(0, .03, .4); laptop.add(lid); put(lid, slab(1.2, .78, .04, .03), alu, 0, .39, 0); put(lid, slab(1.1, .68, .012, .02), new MeshStandardMaterial({ color: '#dfeaf8', emissive: '#bcd4f2', emissiveIntensity: .5, roughness: .4 }), 0, .4, -.022); const mark = put(lid, new CylinderGeometry(.065, .065, .01, 28), new MeshPhysicalMaterial({ color: COVERS[seat % COVERS.length], roughness: .35, clearcoat: .6 }), 0, .4, .021); mark.rotation.x = Math.PI / 2;
  const glaze = new MeshPhysicalMaterial({ color: MUGS[seat % MUGS.length], roughness: .25, clearcoat: .8 }), mug = put(root, new CylinderGeometry(.16, .14, .34, 32), glaze, width / 2 - .3, TOP + .17, 1.5), ear = new Mesh(new TorusGeometry(.1, .028, 10, 24), glaze); ear.position.x = .18; mug.add(ear);

  // The book: two covers on a spine, open towards the reader. Put away, it lies closed at the side of the desk.
  const book = new Group(), cover = new MeshPhysicalMaterial({ color: COVERS[seat % COVERS.length], roughness: .55, clearcoat: .2 }), band = new MeshStandardMaterial({ color: '#ead9ae', roughness: .6 }), halves: Group[] = []; root.add(book);
  for (const s of [-1, 1]) { const half = new Group(); book.add(half); halves.push(half); put(half, slab(.68, .92, .045, .03), cover, s * .34, .46, 0); put(half, slab(.63, .86, .08, .015), paper, s * .325, .46, -.06); if (s > 0) for (const y of [.74, .18]) put(half, new BoxGeometry(.57, .035, .012), band, .34, y, .028); }
  const page = new Group(); page.position.z = -.11; book.add(page); put(page, new PlaneGeometry(.61, .85), new MeshStandardMaterial({ color: '#fffaf0', roughness: .9, side: 2 }), .315, .46, 0);

  // The notebook: its left half folds over onto the right when it's closed.
  const pad = new Group(), fold = new Group(); root.add(pad); pad.add(fold);
  for (const s of [-1, 1]) { const to = s < 0 ? fold : pad; put(to, slab(.7, .035, .92, .015), cover, s * .36, 0, 0); put(to, slab(.67, .035, .88, .012), paper, s * .36, .026, 0); const p = put(to, new PlaneGeometry(.64, .84), new MeshStandardMaterial({ map: notes(), roughness: .9 }), s * .36, .05, 0); p.rotation.set(-Math.PI / 2, 0, Math.PI); p.castShadow = false; }
  const wire = new MeshPhysicalMaterial({ color: '#8d919b', metalness: 1, roughness: .3 }); for (let i = 0; i < 9; i++) put(pad, new TorusGeometry(.038, .009, 6, 14), wire, 0, .035, -.38 + i * .095);
  const pencil = new Group(); root.add(pencil); put(pencil, new CylinderGeometry(.034, .034, .68, 6), new MeshPhysicalMaterial({ color: '#f0b429', roughness: .4, clearcoat: .5 }), 0, .46, 0); const tip = put(pencil, new ConeGeometry(.034, .12, 6), new MeshStandardMaterial({ color: '#e8c99a', roughness: .8 }), 0, .06, 0); tip.rotation.x = Math.PI; put(pencil, new CylinderGeometry(.036, .036, .07, 12), new MeshStandardMaterial({ color: '#e58a8a', roughness: .8 }), 0, .83, 0);

  // The phone: face down by the mug, or in the hand, its screen towards whoever holds it.
  const phone = new Group(), glass = new MeshPhysicalMaterial({ color: '#17181d', roughness: .15, clearcoat: 1 }); root.add(phone); put(phone, slab(.36, .72, .05, .06), new MeshPhysicalMaterial({ color: CASES[seat % CASES.length], roughness: .4, clearcoat: .5 }), 0, 0, 0); put(phone, slab(.32, .67, .01, .045), new MeshStandardMaterial({ color: '#e8f0ff', emissive: '#c4d8ff', emissiveIntensity: .7, roughness: .3 }), 0, 0, -.024);
  put(phone, slab(.14, .17, .02, .035), glass, .085, .235, .03); for (const y of [.275, .195]) { const lens = put(phone, new CylinderGeometry(.027, .027, .016, 20), new MeshPhysicalMaterial({ color: '#2b3a58', roughness: .1, metalness: .4, clearcoat: 1 }), .085, y, .043); lens.rotation.x = Math.PI / 2; }

  const hands = [1, -1].map(() => ({ want: grip(), from: grip(), now: grip(), since: -1e9, far: 0 })), v = new Vector3(), w = new Vector3(), m = new Matrix4(), UP = new Vector3(0, 1, 0), q = new Quaternion(), lying = new Quaternion().setFromUnitVectors(UP, new Vector3(-.25, .02, .97).normalize()), out: Record<Doing, number> = { type: 1, read: 0, write: 0, phone: 0 };
  let doing: Doing = 'type', since = -1e9, seated = false;

  /** A spot, or a direction, on one of the things, as seen from the seat. */
  const spot = (on: Object3D, p: Vector3) => on.localToWorld(p).applyMatrix4(m), way = (on: Object3D, d: Vector3) => d.transformDirection(on.matrixWorld).transformDirection(m);
  /** Where the hands go for what they're doing. Everything is worked out from where the things are, so a hand on a book moves with the book. */
  const type = (g: Grip, side: number, h: Hands, s: number) => {
    const home = side * .31, drift = Math.sin(s * 1.7 + side * 2) * .07 * h.busy;
    v.set(home + drift, .22, -.62 + .02 * Math.sin(s * .8 + side)); g.to.set(-side * .22, -.24, 1); g.up.set(side * .12, 1, .24);
    // Keys go down one finger at a time, a little unevenly, the two hands taking turns.
    for (let i = 0; i < 3; i++) { const beat = s * (3.1 + i * .37) + i * 2.1 + side * 1.3, hit = Math.max(0, Math.sin(beat * Math.PI) - .45) / .55 * (Math.sin(beat * .7 + i) > -.35 ? 1 : 0); g.curl[i] = .24 + hit * .4 * h.busy; v.y -= hit * .03 * h.busy; g.to.y -= hit * .05 * h.busy; }
    // Between keys the hand lifts and moves along the row.
    const hop = Math.max(0, Math.sin(s * 5.3 + side * 1.6)) * h.busy; v.y += hop * .055; v.z += Math.sin(s * 2.9 + side) * .035 * h.busy;
    g.curl[3] = .25;
    if (side > 0 && h.pad) { w.set(.12 + Math.sin(s * 2.1) * .05, .2, -.86 + Math.cos(s * 1.7) * .04); v.lerp(w, h.pad); v.y += Math.sin(h.pad * Math.PI) * .05; g.curl[1] = mid(g.curl[1], .5, h.pad); g.curl[2] = mid(g.curl[2], .6, h.pad); }
    spot(laptop, g.at.copy(v)); way(laptop, g.to);
  };
  const read = (g: Grip, side: number, h: Hands, s: number) => {
    // Fingers behind the cover, thumb on the page.
    v.set(side * .84, .2 + Math.sin(s * .5 + side) * .008, -.2); g.to.set(-side * .2, .8, .42); g.up.set(side * .82, -.15, .6); g.curl.splice(0, 4, .5, .46, .44, .15);
    if (side > 0 && h.flip) {
      // Off to the top corner of the page, across with it, and back.
      const go = glide(h.flip / .26), back = glide((h.flip - .6) / .4), turn = glide((h.flip - .24) / .52), a = mid(.3, Math.PI - .3, Math.min(turn, .72));
      // Around the edge of the cover, never through it.
      const k = go * (1 - back), round = Math.sin(k * Math.PI); w.set(Math.cos(a) * .6 + .1, .56 + Math.sin(turn * Math.PI) * .06, -.42 - Math.sin(a) * .42); v.lerp(w, k); v.x += round * .24; v.z -= round * .2; v.y += round * .08; g.to.lerp(w.set(.25, 1, -.1), round); g.to.lerp(w.set(-.8, .5, .12), k * k); g.up.lerp(w.set(.35, .75, -.5), k); g.curl[0] = mid(g.curl[0], .42, k); g.curl[1] = mid(g.curl[1], .42, k); g.curl[3] = mid(.15, .7, k);
    }
    spot(book, g.at.copy(v)); way(book, g.to); way(book, g.up);
  };
  const nib = new Vector3(), lean = new Vector3(.42, .84, -.36).normalize();
  const write = (g: Grip, side: number, h: Hands, s: number) => {
    if (side < 0) { v.set(-.5, .12, -.34); g.to.set(.42, -.12, 1); g.up.set(-.1, 1, .1); g.curl.splice(0, 4, .1, .1, .1, .1); spot(pad, g.at.copy(v)); return; }
    const jot = h.busy * (1 - c01(h.lift * 3)), high = h.lift * .07 + h.up * .1;
    nib.set(.1 + h.line * .5 + Math.sin(s * 19) * .011 * jot, .055 + high, .3 - h.row * .44 + Math.sin(s * 23 + 1) * .017 * jot); spot(pad, nib);
    // The pencil is where the writing is, and the hand is where the pencil is.
    g.at.copy(nib).add(v.set(.24, .2, -.4)); g.to.set(-.5, -.36, .8); g.up.set(.5, .8, .1); g.curl.splice(0, 4, .42, .62, .74, .85);
  };

  const hold = (g: Grip, side: number, h: Hands, s: number) => {
    // One hand around the phone with the thumb on the screen; the other arm lies on the desk.
    if (side < 0) { g.at.set(-.42, TOP + .16, .62); g.to.set(.95, -.1, .3); g.up.set(0, 1, .05); g.curl.splice(0, 4, .3, .34, .38, .2); return; }
    v.set(.13, -.56 + Math.sin(s * .6) * .006, .1); g.to.set(-.22, 1, -.06); g.up.set(.25, .05, 1); g.curl.splice(0, 4, .3, .34, .42, .75 + h.line * .35);
    spot(phone, g.at.copy(v)); way(phone, g.to); way(phone, g.up);
  };

  return {
    root,
    /** Someone new sits down: straight to what they're doing. */
    fresh() { seated = false; },
    /** Moves everything on the desk, and the hands of whoever is there. `quiet`: nothing travels, for people who asked for less motion. */
    step(t: number, h: Hands, reach: Reach, quiet: boolean) {
      const jump = quiet || !seated, s = t / 1000 + seat * 3.1; root.updateWorldMatrix(true, false); m.copy(root.matrixWorld).invert();
      if (h.what !== doing || !seated) { for (const o of ALL) if (jump) out[o] = h.what === o || (h.what === 'phone' && o === 'type' && !seated) ? 1 : 0; since = jump ? -1e9 : t; doing = h.what; }
      // Whatever was out goes back first, then the next thing comes. An open laptop stays open behind a phone.
      const gone = c01((t - since) / AWAY), here = c01((t - since - AWAY * .75) / TAKE); for (const o of ALL) out[o] = o === doing ? Math.max(out[o], here) : doing === 'phone' && o === 'type' ? out[o] : Math.min(out[o], 1 - gone);
      const open = glide(out.type), r = glide(out.read), n = glide(out.write);
      lid.rotation.x = -Math.PI / 2 + open * (Math.PI / 2 + .66);
      const side = -width / 2 + .52, arc = (k: number) => Math.sin(k * Math.PI) * .22;
      book.position.set(mid(side - .28, 0, r), TOP + mid(.09, .08, r) + arc(r), mid(1.5, .72, r)); book.rotation.set(mid(-Math.PI / 2, .34 - h.up * .1, r), 0, mid(-.06, 0, r)); halves.forEach((g, i) => { g.rotation.y = i ? .28 * r : -.28 * r + -Math.PI * (1 - r); if (!i) g.position.z = -.15 * (1 - r); });
      page.visible = h.flip > .24 && h.flip < .78; page.rotation.y = mid(.28, Math.PI - .28, glide((h.flip - .24) / .52));
      pad.position.set(mid(side - .3, 0, n), TOP + mid(.2, .1, n) + arc(n), mid(1.5, .86, n)); pad.rotation.y = mid(.08, .14, n); fold.rotation.z = -Math.PI * (1 - n); fold.position.y = .085 * (1 - n);
      const p = glide(out.phone); phone.position.set(mid(width / 2 - .6, .3, p), mid(TOP + .04, -1.04 + Math.sin(s * .9) * .012, p) + arc(p) * .5, mid(.86, .68, p)); phone.rotation.set(mid(-Math.PI / 2, .3, p), mid(0, -.12, p), mid(.12, -.08, p), 'YXZ');
      root.updateMatrixWorld(true);
      hands.forEach((hand, i) => {
        const sd = i ? -1 : 1, g = hand.want; (doing === 'type' ? type : doing === 'read' ? read : doing === 'phone' ? hold : write)(g, sd, h, s);
        if (since === t) { blend(hand.from, hand.now, hand.now, 0); hand.since = t; }
        // On the way: a smooth start and stop, in a low arc over whatever is on the desk.
        const wait = i ? 0 : 160, k = jump ? 1 : glide((t - hand.since - wait) / (AWAY * .8 + (i ? 0 : TAKE * .5))); blend(hand.now, hand.from, g, k); hand.now.at.y += Math.sin(k * Math.PI) * .16;
        reach(sd as 1 | -1, v.copy(hand.now.at), w.copy(hand.now.to), hand.now.up, hand.now.curl);
      });
      // Pencil: lying by the notebook, or in the hand.
      const held = jump ? out.write : doing === 'write' ? glide((out.write - .45) / .55) : n; pencil.position.set(width / 2 - .75, TOP + .036, 1.25); pencil.quaternion.copy(lying);
      if (held > 0 && doing === 'write') { pencil.position.lerp(nib, held); pencil.quaternion.slerp(q.setFromUnitVectors(UP, lean), held); }
      seated = true;
    },
  };
}
