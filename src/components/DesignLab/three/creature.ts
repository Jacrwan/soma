import { Box3, BufferAttribute, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, ClampToEdgeWrapping, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PlaneGeometry, RepeatWrapping, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { COLORS, type Self } from '../character';
import type { Face } from '../pose';
import { egg, lch, sculpt, type RGB, type Shape } from './forge';
import { gill, head as makeHead, nose, tone, visor, type Eye, type Head } from './heads';
import { CLOTH, buttons, hat as makeHat, headphones, outfit, stitches, strings, zip, type Piece } from './wear';

export type Creature = { root: Group; /** How tall it stands, ears and hat included, to frame it. */ top: number; /** Where the top of the skull is, without ears or hat. */ crown: number; pose: (f: Face, swing: number, time: number) => void; dispose: () => void };
/** Shapes are the slow part, so each is sculpted once and shared. */
const shapes = new Map<string, BufferGeometry>();
const kept = (key: string, make: () => BufferGeometry) => { let g = shapes.get(key); if (!g) shapes.set(key, g = make()); return g; }, shaped = (key: string, make: () => Shape) => kept(key, () => sculpt(make()));

const canvas = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, color = false) => {
  const el = document.createElement('canvas'); el.width = w; el.height = h; draw(el.getContext('2d')!);
  const t = new CanvasTexture(el); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; if (color) t.colorSpace = SRGBColorSpace; return t;
};
const bumps = new Map<string, CanvasTexture>();
const weave = (of: 'knit' | 'fleece' | 'skin' | 'cotton' | 'nylon') => {
  let t = bumps.get(of); if (t) return t;
  t = canvas(256, 256, c => {
    c.fillStyle = '#808080'; c.fillRect(0, 0, 256, 256);
    if (of === 'knit') { c.fillStyle = '#202020'; c.fillRect(0, 0, 256, 256); for (let y = -1; y < 9; y++) for (let x = 0; x < 8; x++) for (const s of [-1, 1]) { const cx = x * 32 + 16 + s * 7.5, cy = y * 32 + 16; const g = c.createRadialGradient(cx, cy, 1, cx, cy, 17); g.addColorStop(0, '#fff'); g.addColorStop(.6, '#aaa'); g.addColorStop(1, '#2020'); c.save(); c.translate(cx, cy); c.rotate(s * .42); c.translate(-cx, -cy); c.fillStyle = g; c.beginPath(); c.ellipse(cx, cy, 8, 19, 0, 0, 7); c.fill(); c.restore(); } return; }
    if (of === 'nylon') { for (let i = 0; i < 150; i++) { const x = Math.random() * 256, y = Math.random() * 256, a = Math.random() * 7, l = 14 + Math.random() * 40; for (const [o, v] of [[0, 200], [3, 60]]) { c.strokeStyle = `rgba(${v},${v},${v},.22)`; c.lineWidth = 3 + Math.random() * 3; c.beginPath(); c.moveTo(x + o, y + o); c.quadraticCurveTo(x + Math.cos(a) * l * .5 + o + 6, y + Math.sin(a) * l * .5 + o, x + Math.cos(a) * l + o, y + Math.sin(a) * l + o); c.stroke(); } } for (let i = 0; i < 256; i += 3) { c.fillStyle = i % 6 ? '#ffffff16' : '#00000016'; c.fillRect(i, 0, 1, 256); c.fillRect(0, i, 256, 1); } return; }
    const n = of === 'cotton' ? 0 : of === 'fleece' ? 5200 : 1500; for (let i = 0; i < n; i++) { const v = 70 + Math.random() * 130; c.fillStyle = `rgba(${v},${v},${v},.5)`; c.beginPath(); c.arc(Math.random() * 256, Math.random() * 256, of === 'fleece' ? 1 + Math.random() * 2.4 : 2 + Math.random() * 5, 0, 7); c.fill(); }
    if (of === 'cotton') for (let i = 0; i < 256; i += 4) { c.fillStyle = i % 8 ? '#9a9a9a' : '#666'; c.fillRect(i, 0, 2, 256); c.fillStyle = i % 8 ? '#ffffff30' : '#00000030'; c.fillRect(0, i, 256, 2); }
  }); bumps.set(of, t); return t;
};
const bumped = (m: MeshPhysicalMaterial, of: Parameters<typeof weave>[0], u: number, v: number, by: number) => { const t = weave(of).clone(); t.repeat.set(u, v); t.needsUpdate = true; m.bumpMap = t; m.bumpScale = by; return m; };
const paint = (o: ConstructorParameters<typeof MeshPhysicalMaterial>[0]) => new MeshPhysicalMaterial({ vertexColors: true, roughness: .6, ...o });

/** Light bleeding through skin: the edge of the shade warms and lifts instead of going gray. */
const fleshy = (m: MeshPhysicalMaterial, warm: Color) => { m.onBeforeCompile = s => { s.uniforms.warm = { value: warm }; s.fragmentShader = 'uniform vec3 warm;\n' + s.fragmentShader.replace('#include <opaque_fragment>', 'float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6); outgoingLight *= mix(.28, 1., smoothstep(.0, .06, max(vColor.r, max(vColor.g, vColor.b)))); outgoingLight += warm * diffuseColor.rgb * (rim * .55 + .05);\n#include <opaque_fragment>'); }; m.customProgramCacheKey = () => 'fleshy'; return m; };

const irises = new Map<string, CanvasTexture>();
function iris(pupil: Eye['pupil'], hue: RGB) {
  const key = pupil + hue; let t = irises.get(key); if (t) return t;
  t = canvas(512, 512, c => {
    const im = c.createImageData(512, 512), g = (n: number) => 255 * n ** (1 / 2.2), rnd = Array.from({ length: 512 }, () => Math.random());
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
      // Rows run out from the middle of the eye, columns around it.
      const a = y / 511 * Math.PI, u = x / 512 * Math.PI * 2, C = Math.abs(Math.cos(u)), S = Math.abs(Math.sin(u)), R = pupil === 'bead' ? 3 : 1.08;
      const hole = pupil === 'round' ? .6 : pupil === 'bead' ? 3 : pupil === 'wide' ? 1 / Math.hypot(C / .74, S / .5) : 1 / Math.hypot(C / .42, S / .72);
      const edge = (p: number, w: number) => Math.min(1, Math.max(0, (a - p) / w + .5)), fiber = .75 + .5 * (rnd[x] * .5 + rnd[(x * 3 + 7) % 512] * .3 + rnd[x >> 2] * .2), deep = a / R;
      let v: RGB = [0, 1, 2].map(i => hue[i] * fiber * (.45 + 1.1 * Math.max(0, (Math.sin(u + 1.57) * -.5 + .5)) * deep + .35 * deep) * (1 - .8 * edge(R * .93, .14))) as RGB;
      const p = 1 - edge(hole, .035), w = edge(R, .05); v = v.map((n, i) => (n * (1 - p) + [.004, .004, .006][i] * p) * (1 - w) + [.86, .85, .82][i] * (1 - .25 * Math.max(0, a - 1.1)) * w) as RGB;
      const n = (y * 512 + x) * 4; im.data[n] = g(v[0]); im.data[n + 1] = g(v[1]); im.data[n + 2] = g(v[2]); im.data[n + 3] = 255;
    }
    c.putImageData(im, 0, 0);
  }, true); irises.set(key, t); return t;
}
export const EYE_HUES: Record<Self['eyes'], RGB> = { amber: lch(.76, .16, 72), brown: lch(.48, .09, 55), green: lch(.7, .15, 140), blue: lch(.66, .13, 238), violet: lch(.6, .16, 300) };

const LOOKS: Record<Piece['look'], () => MeshPhysicalMaterial> = {
  knit: () => bumped(paint({ roughness: .9, sheen: .6, sheenRoughness: .5 }), 'knit', 5, 1.7, 7), gloss: () => paint({ roughness: .28, clearcoat: .8, clearcoatRoughness: .12 }),
  metal: () => paint({ roughness: .22, metalness: 1 }), soft: () => paint({ roughness: .55, sheen: .4 }), wool: () => bumped(paint({ roughness: .95, sheen: .8, sheenRoughness: .55 }), 'fleece', 4, 4, 4), cloth: () => bumped(paint({ roughness: .85, sheen: .7, sheenRoughness: .45 }), 'cotton', 10, 6, 1.4),
};
const fabric = { fleece: () => bumped(paint({ roughness: .95, sheen: .8, sheenRoughness: .55 }), 'fleece', 7, 4.5, 4), knit: LOOKS.knit, cotton: LOOKS.cloth, puff: () => bumped(paint({ roughness: .74, sheen: .55, sheenRoughness: .4, envMapIntensity: .7 }), 'nylon', 3, 2, 1.6) };

/** `fine` 1 is for one big character; 2 is lighter, for a room full. */
export function creature(self: Self, school: RGB, fine: 1 | 2, bust = true): Creature {
  const [, L, C, H] = COLORS[self.color], k = tone(L / 100, C, H), step = fine === 1 ? .023 : .04, root = new Group(), skull = new Group(), mine: Material[] = [], key = `${self.kind}.${self.color}.${fine}`;
  const cloth = self.cloth === 'school' ? { base: school, light: school.map(n => n * 1.6 + .04) as RGB, dark: school.map(n => n * .55) as RGB, deep: school.map(n => n * .3) as RGB } : tone(COLORS[self.cloth][1] / 100, COLORS[self.cloth][2], COLORS[self.cloth][3]);
  const add = (to: Object3D, geo: BufferGeometry, mat: Material) => { mine.push(mat); const m = new Mesh(geo, mat); m.castShadow = m.receiveShadow = true; to.add(m); return m; };
  const h: Head = makeHead(self.kind, k, step); if (self.kind === 'frog' && self.hat === 'beanie') h.hat = { ...h.hat, y: .99, r: .66 };
  const warm = new Color(1, .5, .32);
  const skin = h.skin === 'paint' ? paint({ roughness: .5, metalness: .05, clearcoat: .25, clearcoatRoughness: .4 }) : fleshy(bumped(paint({ roughness: .72, sheen: .35, sheenRoughness: .6 }), 'skin', 9, 4, .5), warm);
  const trunk = new Group(); trunk.position.y = self.kind === 'axolotl' ? .4 : self.kind === 'robot' ? .3 : .22; root.add(trunk);
  const body = add(trunk, shaped(`${self.outfit}.${self.cloth}.${self.cloth === 'school' ? school : ''}.${fine}`, () => outfit(self.outfit, cloth, step * 1.25, (x, y, z) => egg(x, y + .2, z, 1.08, .92, .92))), fabric[CLOTH[self.outfit]]());
  if (self.outfit === 'hoodie') add(trunk, shaped(`strings${fine}`, () => strings(step)), LOOKS.soft());
  if (self.outfit === 'puffer') add(trunk, kept('zip', zip), LOOKS.metal());
  if (self.outfit === 'overalls') { add(trunk, shaped(`buttons${fine}`, () => buttons(step)), LOOKS.metal()); add(trunk, kept('stitches', stitches), LOOKS.soft()); }
  trunk.visible = bust;
  // The head turns about the neck, not its own middle.
  skull.position.y = -.85; root.add(skull); const face = new Group(); face.position.y = .85; skull.add(face);
  const hg = shaped(key, () => h.shape), headMesh = add(face, hg, skin);
  const names: string[] = hg.userData.names ?? [], put = (n: string, v: number) => { const i = names.indexOf(n); if (i >= 0) headMesh.morphTargetInfluences![i] = v; };

  const lids: { up: Mesh; low: Mesh; ball: Mesh; look: CanvasTexture; at: Group; side: number }[] = [];
  if (h.eye) for (const side of [-1, 1]) {
    const e = h.eye, at = new Group(); at.position.set(side * e.at[0], e.at[1], e.at[2]); face.add(at);
    const look = iris(e.pupil, e.pupil === 'bead' ? lch(.2, .03, 300) : EYE_HUES[self.eyes]).clone(); look.wrapT = ClampToEdgeWrapping; look.needsUpdate = true;
    const ballMat = new MeshPhysicalMaterial({ map: look, roughness: .7, clearcoat: .2, clearcoatRoughness: .35, envMapIntensity: .3 });
    const globe = new SphereGeometry(e.r, 48, 32); globe.rotateX(Math.PI / 2); const ball = add(at, globe, ballMat); ball.castShadow = false;
    // The lid is the same skin as the face: same color, same finish, with only a thin crease where it closes.
    const tint = k.base, lid = (up: boolean) => {
      const g = new SphereGeometry(e.r * 1.03, 40, 18, 0, Math.PI * 2, 0, Math.PI / 2); if (!up) g.rotateX(Math.PI);
      const n = g.getAttribute('position').count; g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).map((_, i) => tint[i % 3]), 3));
      const cap = add(at, g, fleshy(bumped(paint({ roughness: .72, sheen: .35, sheenRoughness: .6, side: DoubleSide }), 'skin', 4, 2, .5), warm)); cap.castShadow = false;
      const rim = new TorusGeometry(e.r * 1.03, e.r * (up ? .02 : .016), 10, 56); rim.rotateX(Math.PI / 2); add(cap, rim, new MeshPhysicalMaterial({ color: new Color(...tint).multiplyScalar(up ? .45 : .7), roughness: .85 })).castShadow = false; return cap;
    };
    if (e.pupil === 'bead') { const u = lid(true), l = lid(false); lids.push({ up: u, low: l, ball, look, at, side }); } else lids.push({ up: lid(true), low: lid(false), ball, look, at, side });
  }
  let tongue: Mesh | undefined, screen: { c: CanvasRenderingContext2D; t: CanvasTexture } | undefined;
  if (h.mouth) {
    tongue = add(face, new SphereGeometry(1, 28, 20), new MeshPhysicalMaterial({ color: new Color(...lch(.66, .16, 18)), roughness: .35, clearcoat: .6, clearcoatRoughness: .25 })); 
    if (self.kind === 'cat' || self.kind === 'bunny') { const n = add(face, shaped(`nose${fine}`, () => nose(step * .6)), paint({ roughness: .35, clearcoat: .6, clearcoatRoughness: .3 })); n.position.set(0, self.kind === 'cat' ? -.16 : -.14, self.kind === 'cat' ? 1.03 : .97); }
    if (self.kind === 'bunny') { const t = add(face, shaped(`teeth${fine}`, () => ({ step: step * .5, box: [-.15, -.17, -.1, .15, .15, .1], sdf: (x, y, z) => Math.hypot(Math.max(0, Math.abs(Math.abs(x) - .056) - .03), Math.max(0, Math.abs(y) - .07), Math.max(0, Math.abs(z) - .012)) - .024, color: () => lch(.96, .015, 90) })), paint({ roughness: .2, clearcoat: .8 })); t.position.set(0, -.53, .95); }
    if (self.kind === 'cat') for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const w = add(face, new TorusGeometry(1.25, .0065, 5, 26, .6), new MeshPhysicalMaterial({ color: '#f4f1ea', roughness: .5 })); w.castShadow = false; w.position.set(s * (.3 + .0), -.36 - 1.25 - i * .055, .98); w.rotation.set(0, s > 0 ? .55 : Math.PI - .55, Math.PI / 2 - .62 + (i - 1) * -.12, 'YXZ'); }
  }
  // Eyebrows and tears lie on the skin: find it by walking in from the front.
  const flesh = h.shape.rest?.sdf ?? h.shape.sdf, on = (x: number, y: number) => { let z = 1.7; for (let i = 0; i < 60 && z > -.6; i++) { const d = flesh(x, y, z); if (d < .004) break; z -= Math.max(.006, d * .7); } return new Vector3(x, y, z); };
  const out = (p: Vector3) => { const d = (x: number, y: number, z: number) => flesh(p.x + x, p.y + y, p.z + z), q = .03; return new Vector3(d(q, 0, 0) - d(-q, 0, 0), d(0, q, 0) - d(0, -q, 0), d(0, 0, q) - d(0, 0, -q)).normalize(); };
  const browed: { at: Group; bar: Mesh; side: number }[] = [], tears: { side: number; pool: Mesh; trail: Mesh; path: CatmullRomCurve3; drops: Mesh[] }[] = [];
  if (h.eye) for (const side of [-1, 1]) {
    const e = h.eye, size = Math.max(e.r, .25), p = on(side * e.at[0], e.at[1] + e.r * 1.3 + size * .22), n = out(p), at = new Group(); at.position.copy(p).addScaledVector(n, .015); at.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), n); face.add(at);
    // A bar bent up in the middle and wrapped around the head.
    const g = new CapsuleGeometry(size * .17, size * 1.05, 8, 20); g.rotateZ(Math.PI / 2); const q = g.getAttribute('position'); for (let i = 0; i < q.count; i++) { const x = q.getX(i), t = x / size; q.setXYZ(i, x, q.getY(i) * (1 - .3 * Math.abs(t)) - t * t * size * .22, q.getZ(i) * .6 - x * x * .45); } g.computeVertexNormals();
    const bar = add(at, g, new MeshPhysicalMaterial({ color: new Color(...k.deep).multiplyScalar(.6), roughness: .75, sheen: .3 })); bar.castShadow = false; if (self.kind !== 'frog') browed.push({ at, bar, side }); else at.visible = false;
    const water = () => new MeshPhysicalMaterial({ color: '#9fdcff', roughness: .04, clearcoat: 1, clearcoatRoughness: .02, transparent: true, opacity: .82, envMapIntensity: 1.6, depthWrite: false });
    const pool = add(face, new SphereGeometry(1, 24, 14), water()); pool.position.set(side * (e.at[0] + e.r * .12), e.at[1] - e.r * .72, e.at[2] + e.r * .66); pool.castShadow = false;
    // Down the cheek, around the corner of the mouth and off the jaw.
    const x0 = e.at[0] + e.r * .35, x1 = Math.max(x0 + .06, Math.min(.98, (h.mouth ? h.mouth.corner : 0) + .14)), y0 = e.at[1] - e.r * 1.02, path = new CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => { const t = i / 8, q = on(side * (x0 + (x1 - x0) * Math.min(1, t * 1.5)), y0 + (-.72 - y0) * t); return q.addScaledVector(out(q), .012); }));
    const trail = add(face, new TubeGeometry(path, 40, e.r * .13 + .008, 10), water()); trail.castShadow = false;
    const drop = () => { const g = new SphereGeometry(.085, 24, 18), q = g.getAttribute('position'); for (let i = 0; i < q.count; i++) { const y = q.getY(i) / .085; if (y > 0) { const n = 1 - y * y * .55; q.setXYZ(i, q.getX(i) * n, y * .15, q.getZ(i) * n); } } g.computeVertexNormals(); const m = add(face, g, water()); m.castShadow = false; return m; };
    tears.push({ side, pool, trail, path, drops: [drop(), drop()] });
  }
  const gills: Group[] = [];
  if (self.kind === 'axolotl') for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const g = new Group(); g.position.set(s * 1.02, .26 - i * .2, -.2 - i * .06); g.scale.set(s, 1, 1); g.userData.at = [.75, .28, -.2][i]; const m = add(g, shaped(`gill${fine}`, () => gill(step * .55)), fleshy(paint({ roughness: .5, side: DoubleSide }), warm)); m.scale.setScalar([1, .95, .8][i]); m.rotation.y = .35; face.add(g); gills.push(g); }
  if (self.kind === 'robot') { add(face, shaped(`visor${fine}`, () => visor(step * .7)), paint({ roughness: .12, clearcoat: 1, clearcoatRoughness: .04 })); const el = document.createElement('canvas'); el.width = 512; el.height = 320; const t = new CanvasTexture(el); t.colorSpace = SRGBColorSpace; screen = { c: el.getContext('2d')!, t }; const p = add(face, new PlaneGeometry(1.6, 1), new MeshBasicMaterial({ map: t, transparent: true, toneMapped: false })); p.position.set(0, .1, .825); p.castShadow = false; const bulb = add(face, new SphereGeometry(.12, 24, 16), new MeshPhysicalMaterial({ color: '#ff8a4c', emissive: '#ff6a20', emissiveIntensity: .8, roughness: .2, clearcoat: 1 })); bulb.position.y = 1.32; if (self.hat !== 'none' && self.hat !== 'headphones') bulb.visible = false; else { const rod = add(face, new SphereGeometry(1, 12, 8), new MeshPhysicalMaterial({ color: '#cfd3da', metalness: 1, roughness: .25 })); rod.scale.set(.03, .24, .03); rod.position.y = 1.12; } }

  const top = new Group(); top.position.set(0, h.hat.y, h.hat.z); top.rotation.x = h.hat.tilt; face.add(top);
  if (self.kind === 'frog' && self.hat === 'sprout') top.position.set(0, .66, .02);
  const pieces = self.hat === 'headphones' ? headphones(h, step) : makeHat(self.hat, h, step), hung: Mesh[] = [];
  pieces.forEach((p, i) => { const id = `${self.hat}.${self.kind}.${i}.${fine}`, g = p.built ? kept(id, p.built) : shaped(id, () => p.shape!), m = add(self.hat === 'headphones' ? face : top, g, LOOKS[p.look]()); if (p.at) m.position.set(...p.at); if (i) hung.push(m); });
  if (self.extra !== 'none') { const g = h.glasses, dark = self.extra === 'shades', frame = new MeshPhysicalMaterial({ color: dark ? '#15161a' : '#6b2f1c', roughness: .2, clearcoat: 1 }), glass = new MeshPhysicalMaterial(dark ? { color: '#0b0c10', roughness: .06, clearcoat: 1, opacity: .93, transparent: true } : { color: '#fff', roughness: .03, opacity: .1, transparent: true, clearcoat: 1 });
    for (const s of [-1, 1]) { const at = new Group(); at.position.set(s * g.x, g.y, g.z); at.rotation.y = s * .28; face.add(at); add(at, new TorusGeometry(g.r, .042, 14, 48), frame); const l = add(at, new SphereGeometry(g.r * 2.4, 32, 12, 0, Math.PI * 2, 0, Math.asin(1 / 2.4)), glass); l.rotation.x = Math.PI / 2; l.position.z = -g.r * 2.4 * Math.cos(Math.asin(1 / 2.4)); l.castShadow = false; 
      // The arm runs from the outer edge of the frame back along the outside of the head.
      const from = new Vector3(s * (g.x + g.r * Math.cos(.28)), g.y + .04, g.z - g.r * Math.sin(.28)), to = new Vector3(s * Math.max(h.cups.x, g.x + g.r + .02), g.y + .08, -.1), arm = add(face, new CapsuleGeometry(.03, from.distanceTo(to), 6, 12), frame);
      arm.position.copy(from).lerp(to, .5); arm.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.sub(from).normalize()); }
    const gap = Math.max(.1, g.x - g.r + .04), bridge = add(face, new TorusGeometry(gap, .036, 10, 24, Math.PI), frame); bridge.position.set(0, g.y - .01, g.z + .05); bridge.scale.y = .5; }

  const draw = (f: Face, time: number) => { const { c, t } = screen!; c.clearRect(0, 0, 512, 320); c.fillStyle = c.strokeStyle = '#7ff4ff'; c.shadowColor = '#25d9ff'; c.shadowBlur = 22; c.lineCap = 'round'; c.lineWidth = 13;
    const gx = f.gx * 26 + f.turn * 14, gy = f.gy * 18, slope = f.mad * 1.1 - f.sad * .9, down = Math.min(1, Math.max(f.sad, -f.smile, f.mad * .9)), curve = Math.max(0, f.smile) - down * 1.1;
    for (const [side, x, o] of [[-1, 158, f.left], [1, 354, f.right]] as const) {
      const y = 122 - f.brow * 10; if (f.smile > .55 && o > .2) { c.beginPath(); c.arc(x + gx, y + 22, 30, Math.PI * 1.1, Math.PI * 1.9); c.stroke(); continue; }
      const v = Math.max(5, 40 * o * (1 + f.wow * .25)), w = 25 + f.wow * 10, X = x + gx, Y = y + gy; c.beginPath(); c.roundRect(X - w, Y - v, w * 2, v * 2, Math.min(24 + f.wow * 10, v)); c.fill();
      // A slanted cut across the top of the eye: down to the outside is sad, down to the middle is angry.
      if (Math.abs(slope) > .08 && v > 12) { const k = side * slope * 26, cut = Y - v + Math.abs(k) * .75; c.save(); c.globalCompositeOperation = 'destination-out'; c.shadowBlur = 0; c.beginPath(); c.moveTo(X - 70, Y - v - 60); c.lineTo(X + 70, Y - v - 60); c.lineTo(X + 70, cut - k * 1.6); c.lineTo(X - 70, cut + k * 1.6); c.fill(); c.restore(); }
      if (f.cry > .05) { c.save(); c.fillStyle = c.strokeStyle = '#4aa8ff'; c.shadowColor = '#2a7dff'; c.globalAlpha = f.cry; for (const n of [0, 1]) { const q = (time * .5 + n * .5 + (side > 0 ? .25 : 0)) % 1, dy = Y + v + 8 + q * q * (300 - Y - v); c.beginPath(); c.ellipse(X + side * 8, dy, 8, 12, 0, 0, 7); c.fill(); } c.restore(); }
    }
    const w = (44 + Math.abs(f.smile) * 22) * (1 - f.oh * .5), y = 238 + f.cry * Math.sin(time * 21) * 2, m = f.mouth * 42, X = 256 + gx * .5; c.beginPath();
    if (m > 4 && f.smile > .3 && f.wow < .5) { c.moveTo(X - w * .8, y - m * .5); c.quadraticCurveTo(X, y - m * .3, X + w * .8, y - m * .5); c.quadraticCurveTo(X, y + m * 2.6, X - w * .8, y - m * .5); c.fill(); c.stroke(); } else if (m > 4 && down < .4) { c.ellipse(X, y, w * .7, m, 0, 0, 7); c.fill(); } else if (m > 4) { c.moveTo(X - w * .8, y + m); c.quadraticCurveTo(X, y - m * 1.6 - 14, X + w * .8, y + m); c.quadraticCurveTo(X, y + m * .5, X - w * .8, y + m); c.fill(); c.stroke(); } else { c.moveTo(X - w, y - curve * 9); c.quadraticCurveTo(X, y + (down > .1 ? 0 : 10) + curve * 24, X + w, y - curve * 9); c.stroke(); } t.needsUpdate = true; };

  const top0 = new Box3().setFromObject(skull).max.y;
  return {
    root, top: top0, crown: h.hat.y,
    pose(f, swing, time) {
      const breath = Math.sin(time * 1.5) * .5 + .5;
      body.scale.set(1 + breath * .008, 1 + breath * .006, 1 + breath * .02); root.position.y = breath * .012;
      skull.rotation.set(f.nod * .42, f.turn * .78, -f.roll * .42 - f.turn * .05, 'YXZ'); skull.position.x = f.turn * .05 - f.roll * -.04; skull.position.z = .02 + f.nod * .05;
      root.rotation.y = f.turn * .12; root.rotation.z = -f.roll * .04;
      // Crying shakes the lips a little.
      const mouth = Math.min(1, f.mouth) + f.cry * Math.sin(time * 21) * .035, down = Math.min(1, Math.max(f.sad, -f.smile, f.mad * .9)), ears = f.brow * .25 + f.sad * 1.1 + f.mad * .7;
      put('shut', 1 - Math.max(0, mouth) * .95); put('grin', Math.max(0, f.smile) * (1 - f.wow) * 1.15); put('sad', Math.max(down, f.wow * .55)); put('oh', Math.min(1.25, f.oh + f.wow * .45)); put('brow', (f.brow - f.mad * .7) * (browed.length ? .4 : 1)); put('wide', f.wow); put('earL', -swing * 1.6 - ears); put('earR', -swing * 1.6 + ears);
      if (tongue && h.mouth) { const o = Math.max(0, mouth); tongue.visible = o > .06; const tight = 1 - Math.min(1, f.oh + f.wow * .45) * .4; tongue.scale.set(h.mouth.w * .62 * tight, h.mouth.h * .2 * o * tight + .01, .26); tongue.position.set(0, h.mouth.y - h.mouth.h * (.1 + .62 * o - Math.max(down, f.wow * .55) * .18), h.mouth.z - .12 - down * .08); }
      for (const e of lids) {
        const o = (e.side < 0 ? f.left : f.right), heavy = f.sad * .3 + f.mad * .38, open = Math.min(1.12, o) * h.eye!.open * (1 - heavy), squint = Math.max(0, f.smile) * .16 + f.mad * .14 + f.cry * .1;
        // Sad lids slope down to the outside, angry ones down to the nose.
        e.up.rotation.set(.22 - open * 1.12 + (f.nod > 0 ? f.nod * .12 : 0), 0, e.side * (f.mad * .5 - f.sad * .42) * Math.min(1, o * 1.5), 'ZXY'); e.low.rotation.x = .22 + open * (1 - squint * 2); e.ball.rotation.set(f.gy * .42 + f.nod * .1, f.gx * .5 + f.turn * .12 + e.side * -.02, 0, 'YXZ');
        if (h.eye!.pupil === 'bead') e.at.scale.setScalar(1 + f.wow * .3);
        // Pupils shrink with a fright and grow when sad.
        const p = 1 + f.wow * .38 - f.sad * .14 + f.mad * .12; e.look.repeat.y = p; e.look.offset.y = 1 - p;
      }
      // Eyebrows are only there when they have something to say, so a resting face keeps its clean look.
      const say = Math.min(1, Math.max(f.sad, f.mad, f.wow, (f.brow - .45) * 1.6, 0) * 1.4);
      for (const b of browed) { b.at.visible = say > .03; b.bar.scale.setScalar(Math.max(.001, say)); b.bar.rotation.z = b.side * (f.mad * .5 - f.sad * .48); b.bar.position.set(-b.side * (f.mad * .06 + f.sad * .03), Math.max(f.wow, f.brow * .7) * .13 - f.mad * .1 + f.sad * .02, Math.max(0, f.brow) * .06); }
      for (const w of tears) {
        const c = f.cry; w.pool.visible = w.trail.visible = c > .03; for (const d of w.drops) d.visible = c > .25; if (c <= .03) continue; const r = h.eye!.r;
        w.pool.scale.set(r * .4 * c, r * .15 * c, r * .2 * c); (w.trail.material as MeshPhysicalMaterial).opacity = .5 * Math.max(0, c * 1.4 - .4);
        w.drops.forEach((d, i) => { const t = (time * .42 + i * .5 + (w.side > 0 ? .23 : 0)) % 1, u = t * t * .75 + t * .25; w.path.getPointAt(u, d.position); d.scale.setScalar(c * (.55 + r) * Math.min(1, t * 7, (1 - t) * 9) + .001); });
      }
      gills.forEach((g, i) => { g.rotation.z = Math.sign(g.scale.x) * (g.userData.at - f.sad * .5 + f.wow * .15 + Math.sin(time * 1.3 + i) * .05) - swing * .7; g.rotation.y = Math.sin(time * .9 + i * 1.7) * .08 + swing * .5; });
      top.rotation.z = swing * (self.hat === 'sprout' ? .5 : .08); if (hung[0] && self.hat === 'beanie') hung[0].position.x = -swing * .12;
      if (screen) draw(f, time);
    },
    dispose() { for (const m of mine) { const b = (m as MeshPhysicalMaterial).bumpMap; b?.dispose(); m.dispose(); } for (const e of lids) e.look.dispose(); root.removeFromParent(); },
  };
}
