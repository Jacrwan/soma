import { AmbientLight, BoxGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, ExtrudeGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, Quaternion, RepeatWrapping, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3, type Material, type Object3D, type Texture } from 'three';
import type { Self } from '../character';

type Place = Self['scene'];
const seeded = (n: number) => () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
let grain: Texture | undefined;
function wood(tint: string, rough = .5) {
  if (!grain) {
    const el = document.createElement('canvas'); el.width = 512; el.height = 256; const c = el.getContext('2d')!, r = seeded(7); c.fillStyle = '#d8d0c8'; c.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 210; i++) { const y = r() * 256, v = 90 + r() * 120; c.strokeStyle = `rgba(${v},${v * .9},${v * .8},${.12 + r() * .3})`; c.lineWidth = .5 + r() * 2.2; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(150, y + r() * 14 - 7, 350, y + r() * 14 - 7, 512, y); c.stroke(); }
    grain = new CanvasTexture(el); grain.wrapS = grain.wrapT = RepeatWrapping; grain.colorSpace = SRGBColorSpace; grain.anisotropy = 8;
  }
  return new MeshPhysicalMaterial({ color: tint, map: grain, roughness: rough, clearcoat: .25, clearcoatRoughness: .35 });
}
const put = (to: Object3D, geo: ConstructorParameters<typeof Mesh>[0], mat: Material, x: number, y: number, z: number) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; to.add(m); return m; };
/** A box with soft edges, so its rim catches the light. */
const slab = (w: number, h: number, d: number, r = .05) => {
  const s = new Shape(), a = w / 2 - r, b = h / 2 - r; s.absarc(a, b, r, 0, Math.PI / 2); s.absarc(-a, b, r, Math.PI / 2, Math.PI); s.absarc(-a, -b, r, Math.PI, Math.PI * 1.5); s.absarc(a, -b, r, Math.PI * 1.5, Math.PI * 2);
  const g = new ExtrudeGeometry(s, { depth: d - r, bevelSize: r / 2, bevelThickness: r / 2, bevelSegments: 3, curveSegments: 5 }); g.translate(0, 0, -(d - r) / 2); return g;
};
const COVERS = ['#7b3b34', '#a8653f', '#c79a5b', '#38566b', '#2d4a46', '#5c4b74', '#8a8574', '#c9bda4', '#944d4d', '#3e3a46'];

function books(to: Object3D, x0: number, x1: number, rows: number[], z: number, seed: number) {
  const r = seeded(seed), at: { m: Matrix4; c: Color }[] = [];
  for (const y of rows) for (let x = x0; x < x1;) { const w = .13 + r() * .17, h = 1 + r() * .42, d = .75 + r() * .15; if (r() < .07) { x += .35 + r() * .5; continue; } const lean = r() < .06 ? .14 : 0; at.push({ m: new Matrix4().compose(new Vector3(x + w / 2, y + h / 2, z + d / 2), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), lean), new Vector3(w - .012, h, d)), c: new Color(COVERS[Math.floor(r() * COVERS.length)]).offsetHSL(0, 0, (r() - .5) * .08) }); x += w + lean; }
  const m = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ roughness: .72 }), at.length); at.forEach((b, i) => { m.setMatrixAt(i, b.m); m.setColorAt(i, b.c); }); m.castShadow = m.receiveShadow = true; to.add(m);
}
function plant(to: Object3D, x: number, y: number, z: number, k = 1) {
  const g = new Group(); g.position.set(x, y, z); g.scale.setScalar(k); to.add(g); put(g, new CylinderGeometry(.3, .22, .45, 28), new MeshStandardMaterial({ color: '#c8785a', roughness: .8 }), 0, .22, 0);
  const leaf = new SphereGeometry(1, 14, 10), r = seeded(Math.round(x * 100 + 900)), mats = ['#4d8a4a', '#5f9e55', '#3d7345'].map(c => new MeshStandardMaterial({ color: c, roughness: .55 }));
  for (let i = 0; i < 26; i++) { const a = r() * 6.3, up = r(), m = put(g, leaf, mats[i % 3], Math.cos(a) * (.1 + up * .34), .55 + up * .75, Math.sin(a) * (.1 + up * .34)); m.scale.set(.1, .26 + r() * .1, .03); m.rotation.set(Math.sin(a) * .8 * (1.2 - up), a, -Math.cos(a) * .8 * (1.2 - up)); }
}

/** The room itself, behind and around whoever is in it. */
export function backdrop(place: Place): { group: Group; lights: Group; env: number } {
  const g = new Group(), l = new Group(), sun = (c: string, k: number, at: [number, number, number]) => { const d = new DirectionalLight(c, k); d.position.set(...at); d.castShadow = true; d.shadow.mapSize.set(2048, 2048); d.shadow.normalBias = .04; d.shadow.bias = -.0006; d.shadow.radius = 5; Object.assign(d.shadow.camera, { left: -11, right: 11, top: 9, bottom: -7, near: 1, far: 34 }); l.add(d); return d; };
  const glow = (c: string, k: number, at: [number, number, number], far = 14) => { const p = new PointLight(c, k, far); p.position.set(...at); l.add(p); };
  const floor = (c: string) => { const f = put(g, new PlaneGeometry(60, 40), new MeshStandardMaterial({ color: c, roughness: .8 }), 0, -5.2, 0); f.rotation.x = -Math.PI / 2; };
  if (place === 'library') {
    floor('#4a3426'); const oak = wood('#8a5a38', .55); put(g, new BoxGeometry(46, 22, .4), wood('#4a2f20', .7), 0, 4, -8.6);
    const rows = [-4.6, -2.7, -.8, 1.1, 3, 4.9, 6.8, 8.7]; for (const y of rows) put(g, slab(44, .16, 1.3, .04), oak, 0, y - .08, -7.9); for (let x = -20; x <= 20; x += 4.6) put(g, slab(.26, 16, 1.4, .05), oak, x + .1, 2.6, -7.85);
    for (let x = -20; x < 20; x += 4.6) books(g, x + .26, x + 4.5, rows, -8.35, Math.round(x * 10 + 400));
    sun('#ffe6c2', 2.5, [-6, 9, 10]); glow('#ffb46a', 60, [-7, 4.5, -4.5], 16); glow('#ffb46a', 60, [7, 4.5, -4.5], 16); const rim = new DirectionalLight('#ffd2a0', 1.7); rim.position.set(5, 6, -7); l.add(rim, new AmbientLight('#ffdcc0', .35)); return { group: g, lights: l, env: .42 };
  }
  if (place === 'night') {
    floor('#23222e'); const wall = new MeshStandardMaterial({ color: '#3d3f58', roughness: .9 }), frame = new MeshStandardMaterial({ color: '#23243a', roughness: .5 });
    const el = document.createElement('canvas'); el.width = 1024; el.height = 512; const c = el.getContext('2d')!, r = seeded(31), sky = c.createLinearGradient(0, 0, 0, 512); sky.addColorStop(0, '#0c1230'); sky.addColorStop(.62, '#2c3a72'); sky.addColorStop(1, '#6d5a86'); c.fillStyle = sky; c.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(255,255,255,${.2 + r() * .6})`; c.beginPath(); c.arc(r() * 1024, r() * 260, .5 + r() * 1.3, 0, 7); c.fill(); }
    const moon = c.createRadialGradient(760, 95, 20, 760, 95, 130); moon.addColorStop(0, 'rgba(255,248,225,.55)'); moon.addColorStop(1, 'rgba(255,248,225,0)'); c.fillStyle = moon; c.fillRect(560, 0, 400, 300); c.fillStyle = '#fdf6df'; c.beginPath(); c.arc(760, 95, 30, 0, 7); c.fill();
    for (let layer = 0; layer < 3; layer++) for (let x = -20; x < 1024;) { const w = 34 + r() * 60, h = 90 + r() * 150 - layer * 45; c.fillStyle = ['#1a2144', '#141a38', '#0e1229'][layer]; c.fillRect(x, 512 - h, w, h); for (let a = x + 6; a < x + w - 6; a += 9) for (let b = 512 - h + 8; b < 506; b += 12) if (r() < .32) { c.fillStyle = ['#ffd98a', '#ffc267', '#cfe4ff'][Math.floor(r() * 3)]; c.fillRect(a, b, 4, 6); } x += w + 2 + r() * 8; }
    const t = new CanvasTexture(el); t.colorSpace = SRGBColorSpace; const view = put(g, new PlaneGeometry(30, 15), new MeshBasicMaterial({ map: t, color: new Color(1.25, 1.25, 1.25) }), 0, 3.6, -9.5); view.castShadow = false;
    put(g, new BoxGeometry(44, 5, .5), wall, 0, -3.6, -8); for (const x of [-13.2, -6.6, 0, 6.6, 13.2]) put(g, slab(.28, 14, .4, .06), frame, x, 5, -8); for (const y of [-1, 3.4, 8]) put(g, slab(27, .24, .4, .06), frame, 0, y, -8); put(g, slab(28, .2, 1.4, .06), wood('#5a4034'), 0, -1.05, -7.4); for (const s of [-1, 1]) put(g, new BoxGeometry(10, 18, .5), wall, s * 18.4, 4, -7.9); plant(g, -5, -.95, -7.2, 1.1); plant(g, 8.3, -.95, -7.2, .9);
    sun('#ffdcb0', 1.9, [-5, 7, 9]); glow('#ffa64d', 40, [-4.5, 2, -2]); const rim = new DirectionalLight('#8fb2ff', 3.2); rim.position.set(5, 6, -8); l.add(rim, new AmbientLight('#8e9cff', .5)); return { group: g, lights: l, env: .34 };
  }
  if (place === 'cafe') {
    floor('#8a6148'); put(g, new BoxGeometry(46, 22, .4), new MeshStandardMaterial({ color: '#e3c8a4', roughness: .95 }), 0, 4, -8.6); const tile = new MeshPhysicalMaterial({ color: '#3f7468', roughness: .22, clearcoat: .8 }), at = new Matrix4(), tiles = new InstancedMesh(slab(.94, .44, .1, .04), tile, 40 * 9); for (let i = 0; i < 360; i++) tiles.setMatrixAt(i, at.makeTranslation((i % 40 - 20 + (Math.floor(i / 40) % 2) * .5) * 1, -4.4 + Math.floor(i / 40) * .5, -8.35)); g.add(tiles);
    const shelf = wood('#a0703f'); for (const y of [2, 4.6]) { put(g, slab(17, .18, 1.2, .05), shelf, 0, y, -7.8); const r = seeded(y * 10); for (let x = -7.8; x < 8; x += .75 + r() * .7) { const n = r(); if (n < .2) plant(g, x, y + .1, -7.8, .85); else { const h = .4 + r() * .6, m = put(g, new CylinderGeometry(.2 + r() * .06, .17, h, 28), new MeshPhysicalMaterial({ color: ['#f2ebdd', '#d9805f', '#5e8f86', '#e8b75c', '#fbf7ef'][Math.floor(r() * 5)], roughness: .35, clearcoat: .5 }), x, y + .1 + h / 2, -7.8); if (h < .6) { const e = new Mesh(new TorusGeometry(.13, .035, 8, 20), m.material); e.position.set(.22, 0, 0); m.add(e); } } } }
    for (const x of [-7.4, -2.5, 2.5, 7.4]) { put(g, new CylinderGeometry(.025, .025, 6, 6), new MeshStandardMaterial({ color: '#2b2624' }), x, 9.6, -5); const s = put(g, new CylinderGeometry(.16, .75, .6, 40, 1, true), new MeshPhysicalMaterial({ color: '#2f5c52', roughness: .3, clearcoat: .6, side: 2 }), x, 6.4, -5); s.castShadow = false; const b = put(g, new SphereGeometry(.26, 20, 14), new MeshBasicMaterial({ color: new Color(3, 2.3, 1.3) }), x, 6.1, -5); b.castShadow = false; }
    glow('#ffc27a', 55, [-5, 5.4, -4.6]); glow('#ffc27a', 55, [5, 5.4, -4.6]); sun('#fff0dc', 2.6, [-7, 9, 9]); const rim = new DirectionalLight('#ffe0b8', 1.8); rim.position.set(6, 5, -7); l.add(rim, new AmbientLight('#ffe8d2', .5)); return { group: g, lights: l, env: .5 };
  }
  const bend = new MeshStandardMaterial({ color: '#b9c3dc', roughness: 1 }); put(g, new PlaneGeometry(80, 40), bend, 0, 6, -9); sun('#fff2e0', 2.6, [-6, 8, 10]); const rim = new DirectionalLight('#bcd4ff', 2.4); rim.position.set(5, 5, -7); l.add(rim, new AmbientLight('#ffffff', .3)); return { group: g, lights: l, env: .6 };
}

/** A desk with somebody's things on it. The front edge hides where a bust ends. */
export function desk(width: number, seed: number, mine = false) {
  const g = new Group(), r = seeded(seed * 97 + 13), top = wood('#b07a4b', .42), metal = new MeshPhysicalMaterial({ color: '#c39a55', metalness: 1, roughness: .28 });
  put(g, slab(width, .16, 1.9, .06), top, 0, 0, 0); put(g, slab(width - .2, 2.6, .12, .05), wood('#8f5d36', .5), 0, -1.38, .72);
  const laptop = (x: number, z: number, a: number) => { const n = new Group(); n.position.set(x, .1, z); n.rotation.y = a; g.add(n); const alu = new MeshPhysicalMaterial({ color: '#c4c8d0', metalness: .9, roughness: .32 }); put(n, slab(1.35, .05, .9, .02), alu, 0, 0, 0); const lid = put(n, slab(1.35, .86, .045, .03), alu, 0, .4, .48); lid.rotation.x = .28; };
  const pile = (x: number, z: number, n: number) => { let y = .08; for (let i = 0; i < n; i++) { const h = .1 + r() * .08, b = put(g, slab(.95 - r() * .15, h, .66, .02), new MeshStandardMaterial({ color: COVERS[Math.floor(r() * COVERS.length)], roughness: .7 }), x, y + h / 2, z); b.rotation.y = (r() - .5) * .5; y += h; } };
  const mug = (x: number, z: number) => { const c = new MeshPhysicalMaterial({ color: ['#f5efe2', '#d9704f', '#5b87b5', '#e6b450'][Math.floor(r() * 4)], roughness: .25, clearcoat: .8 }), m = put(g, new CylinderGeometry(.16, .14, .34, 32), c, x, .25, z), h = new Mesh(new TorusGeometry(.1, .028, 10, 24), c); h.position.x = .18; m.add(h); };
  const lamp = (x: number, z: number) => { put(g, new CylinderGeometry(.2, .24, .06, 32), metal, x, .11, z); put(g, new CylinderGeometry(.025, .025, .8, 10), metal, x, .5, z); const s = put(g, new CylinderGeometry(.2, .3, .24, 40), new MeshPhysicalMaterial({ color: '#2f8a63', emissive: '#1d6b45', emissiveIntensity: .55, roughness: .15, clearcoat: 1 }), x, .98, z); s.scale.x = 1.7; const p = new PointLight('#ffc983', 3.2, 4); p.position.set(x, .75, z + .1); g.add(p); };
  const w = width / 2;
  if (mine) { pile(-w + .75, .2, 3); mug(w - .7, .35); } else { const k = Math.floor(r() * 3); if (k === 0) { laptop(.15, .3, .1); mug(w - .35, .4); } else if (k === 1) { pile(-w + .65, .3, 2); lamp(w - .5, .2); } else { laptop(-.25, .3, -.12); pile(w - .6, .35, 2); } }
  return g;
}

/** One long table with everybody's books on it, and a stool where nobody sits. */
export function board(taken: boolean[]) {
  const group = new Group(), top = wood('#b07a4b', .42), face = wood('#8f5d36', .5), r = seeded(41), kit: Group[] = [], planks = [0, 1, 2].map(() => { const g = new Group(); group.add(g); put(g, slab(1, .16, 1.9, .012), top, 0, 0, 0); put(g, new BoxGeometry(1, 2.6, .12), face, 0, -1.38, .72); return g; });
  const seat = new MeshStandardMaterial({ color: '#a9744a', roughness: .6 }), leg = new MeshStandardMaterial({ color: '#4c3a30', roughness: .5 }), alu = new MeshPhysicalMaterial({ color: '#c4c8d0', metalness: .9, roughness: .32 }), paper = new MeshStandardMaterial({ color: '#f6f1e6', roughness: .9 });
  taken.forEach((on, i) => {
    const g = new Group(); group.add(g); kit.push(g);
    if (!on) { const b = put(g, slab(1.7, 1.5, .14, .3), seat, 0, -1.2, -.5); b.rotation.x = -.08; for (const x of [-.6, .6]) put(g, new CylinderGeometry(.06, .06, 2, 10), leg, x, -2.6, -.5); return; }
    if (i % 3 === 0) { put(g, slab(1.15, .05, .74, .02), paper, -.1, -1.9, 1.25); put(g, new BoxGeometry(.012, .06, .74), leg, -.1, -1.9, 1.25); let y = -1.94; for (let n = 0; n < 3; n++) { const h = .11 + r() * .08; put(g, slab(.85 - r() * .12, h, .6, .02), new MeshStandardMaterial({ color: COVERS[Math.floor(r() * COVERS.length)], roughness: .7 }), 1.1, y + h / 2, 1.2).rotation.y = (r() - .5) * .4; y += h; } return; }
    put(g, slab(1.35, .05, .8, .02), alu, 0, -1.9, 1.15); const lid = put(g, slab(1.35, .8, .045, .03), alu, 0, -1.52, 1.6); lid.rotation.x = .28;
    const c = new MeshPhysicalMaterial({ color: ['#f5efe2', '#d9704f', '#5b87b5', '#e6b450'][Math.floor(r() * 4)], roughness: .25, clearcoat: .8 }), mug = put(g, new CylinderGeometry(.16, .14, .34, 28), c, 1.05, -1.76, 1.4), ear = new Mesh(new TorusGeometry(.1, .028, 10, 20), c); ear.position.x = .17; mug.add(ear);
  });
  return { group, fit(seats: Group[], tall: boolean) { planks.forEach((p, i) => { p.visible = tall || !i; const at = seats[tall ? i * 2 : 0].position; p.scale.x = tall ? 7.6 : 21.4; p.position.set(0, -2.02, (tall ? at.z : -.1) + 1.15); if (tall) p.position.y += at.y; }); kit.forEach((k, i) => { k.position.copy(seats[i].position); k.rotation.y = seats[i].rotation.y; }); } };
}
