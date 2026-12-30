import { BoxGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, TorusGeometry, Vector3, type Material, type Object3D } from 'three';
import { glide, type Doing, type Hands } from '../pose';
import type { Reach } from './creature';
import { slab } from './sets';

/** What someone sits down with, and their hands on it: a laptop to type on, a book to read, a notebook to write in, a phone, and a mug. */
const MUGS = ['#5b87b5', '#f5efe2', '#d9704f', '#e6b450', '#5f9e8c', '#8c74b4'], CASES = ['#2f3a4f', '#d8c7b0', '#7b8f86', '#c9ccd4', '#8d5f6b', '#4b4458'], COVERS = ['#a8413a', '#2f5d7c', '#4f7a55', '#7a4f86', '#c98a3a', '#3f4a6b'];
const put = (to: Object3D, geo: ConstructorParameters<typeof Mesh>[0], mat: Material, x: number, y: number, z: number) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; to.add(m); return m; };
const mid = (a: number, b: number, t: number) => a + (b - a) * t, c01 = (n: number) => Math.max(0, Math.min(1, n));
/** The desk's top. Whoever sits there is towards -z. */
const TOP = -1.94;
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
/** Everything a hand can move: 1 is in use, 0 is put away. The cover and the leaf are the halves of the book and the notebook that fold over. */
type Part = 'lid' | 'book' | 'cover' | 'pad' | 'leaf' | 'pencil' | 'phone';
const NEEDS: Record<Doing, Partial<Record<Part, 1>>> = { type: { lid: 1 }, read: { book: 1, cover: 1 }, write: { pad: 1, leaf: 1, pencil: 1 }, phone: { phone: 1 } };
/** One thing one hand does. Nothing on the desk ever moves except in one of these, with the hand on it. */
type Move = { hand: 0 | 1; part: Part; from: number; to: number; at: number; ms: number };
/** From one thing to the next, a hand takes this long. In milliseconds. */
const TRAVEL = 380, RIGHT = 0, LEFT = 1;
/** Shoulders, as seen from the seat, and how far an arm gets before the body has to lean. */
const SHOULDERS = [new Vector3(.74, -1.08, -.27), new Vector3(-.74, -1.08, -.27)], ARM = 1.46;

export function work(width: number, seat: number) {
  const root = new Group(), alu = new MeshPhysicalMaterial({ color: '#c9ced6', metalness: .55, roughness: .42 }), paper = new MeshStandardMaterial({ color: '#f6f1e4', roughness: .9 });
  const laptop = new Group(), lid = new Group(); laptop.name = 'laptop'; laptop.position.set(0, TOP + .025, KEYS + .1); root.add(laptop); put(laptop, slab(1.2, .05, .8, .02), alu, 0, 0, 0); put(laptop, new BoxGeometry(1.02, .012, .36), new MeshStandardMaterial({ color: '#3a3d46', roughness: .7 }), 0, .027, .14); put(laptop, new BoxGeometry(.36, .008, .22), new MeshStandardMaterial({ color: '#aeb4be', roughness: .5 }), 0, .027, -.2);
  lid.position.set(0, .03, .4); laptop.add(lid); put(lid, slab(1.2, .78, .04, .03), alu, 0, .39, 0); put(lid, slab(1.1, .68, .012, .02), new MeshStandardMaterial({ color: '#dfeaf8', emissive: '#bcd4f2', emissiveIntensity: .5, roughness: .4 }), 0, .4, -.022); const mark = put(lid, new CylinderGeometry(.065, .065, .01, 28), new MeshPhysicalMaterial({ color: COVERS[seat % COVERS.length], roughness: .35, clearcoat: .6 }), 0, .4, .021); mark.rotation.x = Math.PI / 2;
  const glaze = new MeshPhysicalMaterial({ color: MUGS[seat % MUGS.length], roughness: .25, clearcoat: .8 }), mug = put(root, new CylinderGeometry(.16, .14, .34, 32), glaze, width / 2 - .3, TOP + .17, 1.5), ear = new Mesh(new TorusGeometry(.1, .028, 10, 24), glaze); ear.position.x = .18; mug.add(ear);

  // The book: two covers on a spine, open towards the reader. Put away, it lies closed at the side of the desk.
  const book = new Group(), cover = new MeshPhysicalMaterial({ color: COVERS[seat % COVERS.length], roughness: .55, clearcoat: .2 }), band = new MeshStandardMaterial({ color: '#ead9ae', roughness: .6 }), halves: Group[] = []; root.add(book); book.name = 'book';
  for (const s of [-1, 1]) { const half = new Group(); book.add(half); halves.push(half); put(half, slab(.68, .92, .045, .03), cover, s * .34, .46, 0); put(half, slab(.63, .86, .08, .015), paper, s * .325, .46, -.06); if (s > 0) for (const y of [.74, .18]) put(half, new BoxGeometry(.57, .035, .012), band, .34, y, .028); }
  const page = new Group(); page.position.z = -.11; book.add(page); put(page, new PlaneGeometry(.61, .85), new MeshStandardMaterial({ color: '#fffaf0', roughness: .9, side: 2 }), .315, .46, 0);

  // The notebook: its right half folds over onto the left when it's closed.
  const pad = new Group(), fold = new Group(); root.add(pad); pad.add(fold); pad.name = 'pad';
  for (const s of [-1, 1]) { const to = s > 0 ? fold : pad; put(to, slab(.7, .035, .92, .015), cover, s * .36, 0, 0); put(to, slab(.67, .035, .88, .012), paper, s * .36, .026, 0); const p = put(to, new PlaneGeometry(.64, .84), new MeshStandardMaterial({ map: notes(), roughness: .9 }), s * .36, .05, 0); p.rotation.set(-Math.PI / 2, 0, Math.PI); p.castShadow = false; }
  const wire = new MeshPhysicalMaterial({ color: '#8d919b', metalness: 1, roughness: .3 }); for (let i = 0; i < 9; i++) put(pad, new TorusGeometry(.038, .009, 6, 14), wire, 0, .035, -.38 + i * .095);
  const pencil = new Group(); root.add(pencil); pencil.name = 'pencil'; put(pencil, new CylinderGeometry(.034, .034, .68, 6), new MeshPhysicalMaterial({ color: '#f0b429', roughness: .4, clearcoat: .5 }), 0, .46, 0); const tip = put(pencil, new ConeGeometry(.034, .12, 6), new MeshStandardMaterial({ color: '#e8c99a', roughness: .8 }), 0, .06, 0); tip.rotation.x = Math.PI; put(pencil, new CylinderGeometry(.036, .036, .07, 12), new MeshStandardMaterial({ color: '#e58a8a', roughness: .8 }), 0, .83, 0);

  // The phone: face down by the mug, or in the hand, its screen towards whoever holds it.
  const phone = new Group(), glass = new MeshPhysicalMaterial({ color: '#17181d', roughness: .15, clearcoat: 1 }); root.add(phone); phone.name = 'phone'; put(phone, slab(.36, .72, .05, .06), new MeshPhysicalMaterial({ color: CASES[seat % CASES.length], roughness: .4, clearcoat: .5 }), 0, 0, 0); put(phone, slab(.32, .67, .01, .045), new MeshStandardMaterial({ color: '#e8f0ff', emissive: '#c4d8ff', emissiveIntensity: .7, roughness: .3 }), 0, 0, -.024);
  put(phone, slab(.14, .17, .02, .035), glass, .085, .235, .03); for (const y of [.275, .195]) { const lens = put(phone, new CylinderGeometry(.027, .027, .016, 20), new MeshPhysicalMaterial({ color: '#2b3a58', roughness: .1, metalness: .4, clearcoat: 1 }), .085, y, .043); lens.rotation.x = Math.PI / 2; }

  const hands = [0, 1].map(() => ({ want: grip(), from: grip(), now: grip(), leg: '', part: '', was: '', since: 0 })), v = new Vector3(), w = new Vector3(), m = new Matrix4(), q = new Quaternion(), UP = new Vector3(0, 1, 0);
  const on: Record<Part, number> = { lid: 1, book: 0, cover: 0, pad: 0, leaf: 0, pencil: 0, phone: 0 };
  let doing: Doing = 'type', asked: Doing = 'type', moves: Move[] = [], started = 0, free = [0, 0], seated = false, cut = false, last = 0, lean = 0;
  /** The book and the notebook lie on one pile. Whatever came last is on top. */
  let low: 'book' | 'pad' = 'book'; const lift = { book: 0, pad: .2 };
  const pile = -width / 2 + .96, lying = { phone: new Vector3(width / 2 - .32, TOP + .045, .8), pencil: new Vector3(width / 2 - .92, TOP + .036, 1.5) };
  // Laid down with its top away from them and its back up, the way a hand turns it over.
  const down = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(-1, 0, .1).normalize(), new Vector3(.1, 0, 1).normalize(), UP)), flat = new Quaternion().setFromUnitVectors(UP, new Vector3(.2, .03, -.97).normalize()), up = new Quaternion();

  /** Who does what, in what order: away with the old, then the laptop, then the new. The right hand folds and does small things, the left carries. */
  function plan(t: number, next: Doing) {
    const go: Record<Part, number> = { lid: 0, book: 0, cover: 0, pad: 0, leaf: 0, pencil: 0, phone: 0, ...NEEDS[next] }, at = [t, t];
    // A phone gets picked up with the laptop as it is.
    if (next === 'phone') go.lid = on.lid > .5 ? 1 : 0;
    moves = []; started = t;
    const turn = (hand: 0 | 1, part: Part, ms: number, after = 0) => {
      if (Math.abs(on[part] - go[part]) < .01) return 0;
      const holds = at[hand] === t && !go[part] && part !== 'lid', start = Math.max(at[hand] + (holds ? 60 : TRAVEL), after); moves.push({ hand, part, from: on[part], to: go[part], at: start, ms }); return at[hand] = start + ms;
    };
    if (!go.phone) turn(RIGHT, 'phone', 700);
    if (!go.pencil) turn(RIGHT, 'pencil', 480);
    let clear = 0;
    for (const [thing, half] of [['book', 'cover'], ['pad', 'leaf']] as const) if (!go[thing]) { const shut = turn(RIGHT, half, 520); if (on[thing] > .01) { low = thing === 'book' ? 'pad' : 'book'; clear = turn(LEFT, thing, 850, shut - 80); } }
    const lid = turn(RIGHT, 'lid', 600, go.lid ? clear - 400 : 0);
    for (const [thing, half] of [['book', 'cover'], ['pad', 'leaf']] as const) if (go[thing]) { const here = turn(LEFT, thing, 850, lid - 450); turn(RIGHT, half, 520, here - 40); }
    if (go.pencil) turn(RIGHT, 'pencil', 480);
    if (go.phone) { const got = turn(RIGHT, 'phone', 750); at[LEFT] = Math.max(at[LEFT], got - 330); }
    if (go.lid) at[LEFT] = Math.max(at[LEFT], lid - 250);
    free = at;
  }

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
  const nib = new Vector3(), slant = new Vector3(.42, .84, -.36).normalize();
  /** Where the point of the pencil is, or would be. */
  const point = (h: Hands, s: number) => {
    const jot = h.busy * (1 - c01(h.lift * 3)), high = h.lift * .07 + h.up * .1;
    spot(pad, nib.set(.1 + h.line * .5 + Math.sin(s * 19) * .011 * jot, .055 + high, .3 - h.row * .44 + Math.sin(s * 23 + 1) * .017 * jot));
  };
  const write = (g: Grip, side: number) => {
    if (side < 0) {
      // Flat on the page. As the other half comes over, out from under it and on top.
      const out = c01((1 - on.leaf) * 2.2), top = c01(1 - on.leaf * 2.2);
      v.set(-.5, .12 + top * .07, -.34 - out * .56 + top * .26); g.to.set(mid(.42, .1, out), -.12, 1); g.up.set(-.1, 1, .1); g.curl.splice(0, 4, .1, .1, .1, .1 + out * .5); spot(pad, g.at.copy(v)); return;
    }
    // The pencil is where the writing is, and the hand is where the pencil is.
    g.at.copy(nib).add(v.set(.24, .2, -.4)); g.to.set(-.5, -.36, .8); g.up.set(.5, .8, .1); g.curl.splice(0, 4, .42, .62, .74, .85);
  };
  /** Both hands around the phone, thumbs on the screen, taking turns. */
  const hold = (g: Grip, side: number, h: Hands, s: number) => {
    const tap = Math.max(0, Math.sin(s * (side > 0 ? 7.1 : 6.3) + side)) * h.busy; g.at.set(side * .3, -.5, .03); g.to.set(-side * .2, 1, .1); g.up.set(side * .66, 0, .75); g.curl.splice(0, 4, .42, .46, .5, .5 + tap * .3 + (side > 0 ? h.line * .3 : 0));
    spot(phone, g.at); way(phone, g.to); way(phone, g.up);
  };

  /** Nothing to do until the other hand is done: down on the desk. */
  const wait = (g: Grip, side: number, h: Hands, s: number) => {
    if (on.lid > .5) return type(g, side, h, s);
    g.at.set(side * .42, TOP + .2, .5); g.to.set(-side * .3, -.14, 1); g.up.set(side * .1, 1, .1); g.curl.splice(0, 4, .2, .2, .2, .2);
  };

  const other = grip();
  /** Where a hand is while it moves something: on it, all the way. */
  const carry = (g: Grip, part: Part, h: Hands, s: number) => {
    const k = on[part]; g.curl.splice(0, 4, .4, .42, .44, .3);
    if (part === 'lid') { const a = lid.rotation.x; g.at.copy(laptop.position).add(v.set(.3, .13 + .78 * Math.cos(a), .4 + .78 * Math.sin(a) - .4)); g.to.set(-.1, -.3, 1); g.up.set(.05, 1, .25); g.curl.splice(0, 4, .3, .3, .3, .1); return; }
    if (part === 'cover') { g.at.set(mid(.5, .862, k), .2, mid(.22, .04, Math.min(1, k * 2))); g.to.set(-.31, .8, .35); g.up.set(.62, -.15, .8); g.curl.splice(0, 4, .3, .3, .3, .15); spot(halves[1], g.at); way(halves[1], g.to); way(halves[1], g.up); return; }
    if (part === 'leaf') { spot(fold, g.at.set(.62, .03, -.2)); g.at.y += .1; g.to.set(mid(.1, -.35, k), -.18, 1); g.up.set(0, 1, .15); return; }
    if (part === 'pad') { write(g, -1); return; }
    if (part === 'pencil') { write(other, 1); g.at.copy(lying.pencil).add(v.set(.14, .2, -.62)); g.to.set(-.12, -.3, 1); g.up.set(.1, 1, .2); g.curl.splice(0, 4, .42, .62, .74, .85); blend(g, g, other, k); g.at.y += Math.sin(k * Math.PI) * .1; return; }
    if (part === 'phone') { hold(other, 1, h, s); g.at.set(0, -.5, .13); g.to.set(0, 1, -.12); g.up.set(0, .1, 1); g.curl.splice(0, 4, .3, .3, .3, .3); spot(phone, g.at); way(phone, g.to); way(phone, g.up); blend(g, g, other, k); return; }
    g.at.set(-.6, -.2, -.24); g.to.set(.25, 1, .2); g.up.set(-.12, .1, -1); spot(book, g.at); way(book, g.to); way(book, g.up); read(other, -1, h, s); blend(g, g, other, k);
  };

  /** Puts everything where it is right now. */
  const lay = (h: Hands, s: number, dt: number) => {
    lid.rotation.x = -Math.PI / 2 + on.lid * (Math.PI / 2 + .66);
    // The one below is pulled out sideways, which lifts the one on top a little, and then that one comes down.
    const pulled = moves.find(x => x.to && x.part === low), tug = pulled ? Math.min(1, on[low] * 8) * .11 : 0;
    for (const [thing, high] of [['book', .125], ['pad', .2]] as const) { const above = low !== thing && on[low] < .55; lift[thing] += ((above ? high + tug : 0) - lift[thing]) * (above && !tug && on[thing] > .9 ? 1 : Math.min(1, dt / 90)); }
    const go = (thing: 'book' | 'pad', from: [number, number, number], to: [number, number, number], o: Group) => {
      const k = on[thing], under = !!pulled && low === thing, x = under ? c01(k / .6) : k, rest = under ? c01((k - .5) / .5) : k; o.position.set(mid(from[0], to[0], x), mid(from[1] + lift[thing] + (under ? tug : 0), to[1], rest) + (under ? 0 : Math.sin(k * Math.PI) * .24), mid(from[2], to[2], rest)); return rest;
    };
    const b = go('book', [pile, TOP + .03, .58], [0, TOP + .08, .72], book); book.rotation.set(mid(Math.PI / 2, .34 - h.up * .1, b), 0, mid(.06, 0, b));
    halves[0].rotation.y = -.28 * on.cover; halves[1].rotation.y = mid(Math.PI, .28, on.cover); halves[1].position.z = -.15 * (1 - on.cover);
    page.visible = on.cover > .99 && h.flip > .24 && h.flip < .78; page.rotation.y = mid(.28, Math.PI - .28, glide((h.flip - .24) / .52));
    const n = go('pad', [pile, TOP + .02, 1.04], [0, TOP + .1, .86], pad); pad.rotation.y = mid(.05, .14, n); fold.rotation.z = Math.PI * (1 - on.leaf); fold.position.y = .085 * (1 - on.leaf);
    const p = on.phone; phone.position.lerpVectors(lying.phone, v.set(0, -1.04 + Math.sin(s * .9) * .012, .66), p); phone.position.y += Math.sin(p * Math.PI) * .16; phone.quaternion.copy(down).slerp(up.setFromAxisAngle(w.set(1, 0, 0), .3), p);
    root.updateMatrixWorld(true); point(h, s);
    pencil.position.lerpVectors(lying.pencil, nib, on.pencil); pencil.position.y += Math.sin(on.pencil * Math.PI) * .1; pencil.quaternion.copy(flat).slerp(q.setFromUnitVectors(UP, slant), on.pencil);
  };

  return {
    root,
    /** Someone new sits down: straight to what they're doing. */
    fresh() { seated = false; },
    /** Whether they have the phone up, 0 to 1. */
    get phone() { return asked === 'phone' ? on.phone : 0; },
    /** How far they have to lean over the desk to get at something, in radians, for the next frame. */
    get lean() { return lean; },
    /** Moves the hands of whoever is there, and whatever they have hold of. `quiet`: nothing travels, for people who asked for less motion. */
    step(t: number, h: Hands, reach: Reach, quiet: boolean) {
      const s = t / 1000 + seat * 3.1, dt = Math.min(60, Math.max(0, t - last)); last = t; root.updateWorldMatrix(true, false); m.copy(root.matrixWorld).invert();
      if (!seated) { on.lid = 1; doing = 'type'; for (const k of Object.keys(on) as Part[]) if (k !== 'lid') on[k] = 0; }
      const jump = quiet || !seated;
      asked = h.what;
      if (asked !== doing || cut || !seated) {
        // Halfway through something else: what's in the hand gets put where it was going first, and the rest is dropped.
        if (!jump) { cut = true; moves = moves.filter(x => t >= x.at); free = [0, 1].map(i => Math.max(free[i] > t ? t : free[i], ...moves.map(x => x.at + x.ms))); }
        if (jump || moves.every(x => t >= x.at + x.ms)) { for (const x of moves) on[x.part] = x.to; plan(jump ? t - 1e5 : t, asked); doing = asked; cut = false; }
      }
      for (const x of moves) if (t >= x.at) on[x.part] = mid(x.from, x.to, glide((t - x.at) / x.ms));
      lay(h, s, jump ? 1e4 : dt);
      let far = 0;
      hands.forEach((hand, i) => {
        const side = i === RIGHT ? 1 : -1, g = hand.want, n = moves.find(x => x.hand === i && t < x.at + x.ms && t >= x.at - TRAVEL - 20), leg = `${started}${n?.part ?? (t < free[i] ? 'wait' : 'work')}`;
        if (leg !== hand.leg) { hand.leg = leg; hand.since = t; hand.was = hand.part; hand.part = n?.part ?? ''; blend(hand.from, hand.now, hand.now, 0); }
        if (n) carry(g, n.part, h, s); else if (t < free[i]) wait(g, side, h, s); else (doing === 'type' ? type : doing === 'read' ? read : doing === 'phone' ? hold : write)(g, side, h, s);
        // On the way to it: a smooth start and stop, in a low arc over whatever is on the desk.
        const k = jump ? 1 : glide((t - hand.since) / (n ? Math.max(60, Math.min(TRAVEL, n.at - hand.since)) : TRAVEL + 40)); blend(hand.now, hand.from, g, k); hand.now.at.y += Math.sin(k * Math.PI) * Math.min(.16, hand.from.at.distanceTo(g.at) * .3);
        // An open screen stands in the way: up first and then over it, and back the same way.
        if (k < 1 && on.lid > .5 && (n?.part === 'lid' || hand.was === 'lid')) { const over = n?.part === 'lid'; hand.now.at.y = mid(hand.from.at.y, g.at.y, over ? 1 - (1 - k) ** 3 : k ** 3) + Math.sin(k * Math.PI) * .34; hand.now.at.z = mid(hand.from.at.z, g.at.z, over ? k ** 2.4 : 1 - (1 - k) ** 2.4); hand.now.to.y += Math.sin(k * Math.PI) ** .6; }
        // Behind the shut book, not through it: the hand turns and draws back before it gets there.
        if (k < 1 && n?.part === 'cover') { const early = 1 - (1 - k) ** 3; hand.now.at.z = mid(hand.from.at.z, g.at.z, early); hand.now.to.lerpVectors(hand.from.to, g.to, early); hand.now.up.lerpVectors(hand.from.up, g.up, early); }
        far = Math.max(far, hand.now.at.distanceTo(SHOULDERS[i]) - ARM);
        reach(side, v.copy(hand.now.at), w.copy(hand.now.to), hand.now.up, hand.now.curl);
      });
      lean += (Math.min(.3, Math.max(0, far) * .8) - lean) * (jump ? 1 : Math.min(1, dt / 130));
      seated = true;
    },
  };
}
