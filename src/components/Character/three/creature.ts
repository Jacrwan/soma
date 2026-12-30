import { Bone, Box3, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, ClampToEdgeWrapping, Color, DoubleSide, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PlaneGeometry, Quaternion, RepeatWrapping, SkinnedMesh, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { COLORS, type Self } from '../../../lib/character';
import type { Face, Posture } from '../pose';
import { egg, lch, sculpt, type RGB, type Shape } from './forge';
import { gill, head as makeHead, nose, tone, visor, type Eye, type Head } from './heads';
import { cage, head as skinOf } from './cage';
import { BODY, HIP, bend, rig, skin } from './body';
import { CREAM, buttons, cord, cut, denim, eyelets, goldwork, neckband, sew, zip } from './clothes';
import { hat as makeHat, headphones, type Piece } from './wear';
import { grips, joints, paw } from './paw';

/** Puts a hand somewhere, the arm follows. -1 is the side at -x. `to` is where the fingers point, `up` the back of the hand, `curl` how far each finger is bent, from the thumb side, the thumb itself last. */
export type Reach = (side: 1 | -1, at: Vector3, to: Vector3, up: Vector3, curl: number[]) => void;
export type Creature = { root: Group; /** How tall it stands, ears and hat included, to frame it. */ top: number; pose: (f: Face, swing: number, time: number, posture?: Posture) => void; /** After `pose`, for someone at a desk. In the space their desk is in. */ reach: Reach; dispose: () => void };
/** Shapes are the slow part, so each is sculpted once and shared. */
const shapes = new Map<string, BufferGeometry>();
const kept = (key: string, make: () => BufferGeometry) => { let g = shapes.get(key); if (!g) shapes.set(key, g = make()); return g; }, shaped = (key: string, make: () => Shape) => kept(key, () => sculpt(make()));

const canvas = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, color = false) => {
  const el = document.createElement('canvas'); el.width = w; el.height = h; draw(el.getContext('2d')!);
  const t = new CanvasTexture(el); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; if (color) t.colorSpace = SRGBColorSpace; return t;
};
const bumps = new Map<string, CanvasTexture>();
const weave = (of: 'knit' | 'fleece' | 'skin' | 'cotton' | 'gather' | 'jumper') => {
  let t = bumps.get(of); if (t) return t;
  t = canvas(256, 256, c => {
    c.fillStyle = '#808080'; c.fillRect(0, 0, 256, 256);
    if (of === 'knit') { c.fillStyle = '#202020'; c.fillRect(0, 0, 256, 256); for (let y = -1; y < 9; y++) for (let x = 0; x < 8; x++) for (const s of [-1, 1]) { const cx = x * 32 + 16 + s * 7.5, cy = y * 32 + 16; const g = c.createRadialGradient(cx, cy, 1, cx, cy, 17); g.addColorStop(0, '#fff'); g.addColorStop(.6, '#aaa'); g.addColorStop(1, '#2020'); c.save(); c.translate(cx, cy); c.rotate(s * .42); c.translate(-cx, -cy); c.fillStyle = g; c.beginPath(); c.ellipse(cx, cy, 8, 19, 0, 0, 7); c.fill(); c.restore(); } return; }
    // Columns of small Vs, the front of a plain knit.
    if (of === 'jumper') { const d = c.createImageData(256, 256); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const t = Math.abs((x / 32) % 1 * 2 - 1), v = Math.sin(((y / 32 + t * .6) % 1) * Math.PI) ** .6, g = 255 * Math.sin(Math.PI * Math.min(1, t * .94 + .03)) ** .6 * (.5 + .5 * v); d.data.set([g, g, g, 255], (y * 256 + x) * 4); } c.putImageData(d, 0, 0); return; }
    // One stuffed channel: gathers run in from the stitching at its top and bottom and fade out where it's full.
    if (of === 'gather') { for (let i = 0; i < 130; i++) { const x = Math.random() * 256, top = Math.random() < .5, l = 26 + Math.random() ** 2 * 90, w = 3 + Math.random() * 6, y0 = top ? 0 : 256, y1 = top ? l : 256 - l; for (const o of [-256, 0, 256]) { const g = c.createLinearGradient(0, y0, 0, y1), v = i % 2 ? 255 : 0; g.addColorStop(0, `rgba(${v},${v},${v},.34)`); g.addColorStop(1, `rgba(${v},${v},${v},0)`); c.strokeStyle = g; c.lineWidth = w; c.beginPath(); c.moveTo(x + o, y0); c.quadraticCurveTo(x + o, (y0 + y1) / 2, x + o + (Math.random() - .5) * 14, y1); c.stroke(); } } c.fillStyle = '#00000090'; c.fillRect(0, 0, 256, 3); c.fillRect(0, 253, 256, 3); return; }
    const n = of === 'cotton' ? 0 : of === 'fleece' ? 5200 : 1500; for (let i = 0; i < n; i++) { const v = 70 + Math.random() * 130; c.fillStyle = `rgba(${v},${v},${v},.5)`; c.beginPath(); c.arc(Math.random() * 256, Math.random() * 256, of === 'fleece' ? 1 + Math.random() * 2.4 : 2 + Math.random() * 5, 0, 7); c.fill(); }
    if (of === 'cotton') for (let i = 0; i < 256; i += 4) { c.fillStyle = i % 8 ? '#9a9a9a' : '#666'; c.fillRect(i, 0, 2, 256); c.fillStyle = i % 8 ? '#ffffff30' : '#00000030'; c.fillRect(0, i, 256, 2); }
  }); bumps.set(of, t); return t;
};
const bumped = (m: MeshPhysicalMaterial, of: Parameters<typeof weave>[0], u: number, v: number, by: number) => { const t = weave(of).clone(); t.repeat.set(u, v); t.needsUpdate = true; m.bumpMap = t; m.bumpScale = by; return m; };
const paint = (o: ConstructorParameters<typeof MeshPhysicalMaterial>[0]) => new MeshPhysicalMaterial({ vertexColors: true, roughness: .6, ...o });

/** Light bleeding through skin: the edge of the shade warms and lifts instead of going gray. */
const fleshy = (m: MeshPhysicalMaterial, warm: Color) => { m.onBeforeCompile = s => { s.uniforms.warm = { value: warm }; s.fragmentShader = 'uniform vec3 warm;\n' + s.fragmentShader.replace('#include <opaque_fragment>', 'float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6); outgoingLight *= mix(.28, 1., smoothstep(.0, .06, max(vColor.r, max(vColor.g, vColor.b)))); outgoingLight += warm * diffuseColor.rgb * (rim * .55 + .05);\n#include <opaque_fragment>'); }; m.customProgramCacheKey = () => 'fleshy'; return m; };

/** Skin for a caged head. The pattern is drawn per pixel from where each point sits at rest, so its edges stay sharp and it moves with the face. */
function hide(k: { base: RGB; light: RGB; dark: RGB; deep: RGB }, coat: string, accent: RGB, warm: Color) {
  const m = bumped(new MeshPhysicalMaterial({ roughness: .62, sheen: .45, sheenRoughness: .55, side: DoubleSide }), 'skin', 9, 4, .25), c = (v: RGB) => ({ value: new Vector3(...v) });
  m.userData.uniforms = { base: c(k.base), light: c(k.light), dark: c(k.dark.map(n => n * .5) as RGB), white: c(lch(.955, .012, 85)), pink: c(lch(.79, .08, 15)), accent: c(accent), say: { value: 0 }, gums: c(lch(.4, .12, 18)), warm: { value: warm } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, m.userData.uniforms);
    s.vertexShader = 'attribute vec3 rest; attribute vec3 tags; attribute float shade; varying vec3 vRest; varying vec3 vTags; varying float vShade;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest; vTags = tags; vShade = shade;');
    s.fragmentShader = `uniform vec3 base, light, dark, white, pink, accent, gums, warm; uniform float say; varying vec3 vRest; varying vec3 vTags; varying float vShade;
      float edge(float d, float soft) { float w = clamp(fwidth(d), soft, soft * 3.); return smoothstep(-w, w, d); }
      float band(float v, float at, float half_) { return edge(half_ - abs(v - at), .008) * step(.004, half_); }
      ${coat}\n` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 skin = coat(vRest); skin = mix(skin, accent, edge(vTags.z - .45, .06)); skin = mix(skin, skin * .2, smoothstep(.6, 1., vTags.x) * (1. - vTags.y)); skin = mix(skin, gums * mix(1., .35, smoothstep(.8, .45, vRest.z)), smoothstep(.35, .75, vTags.y));
      diffuseColor.rgb = skin * vec3(pow(vShade, .75), vShade, vShade);`).replace('#include <opaque_fragment>', `float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6); outgoingLight += warm * diffuseColor.rgb * (rim * .5 + .05) * vShade;\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'hide' + coat; return m;
}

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
const jersey = () => bumped(paint({ roughness: .92, sheen: 1, sheenRoughness: .45 }), 'cotton', 14, 9, .7);
const fabric: Record<Self['outfit'], () => MeshPhysicalMaterial> = {
  hoodie: jersey, stripes: jersey, overalls: jersey, knit: () => bumped(paint({ roughness: .92, sheen: .8, sheenRoughness: .5 }), 'jumper', 6, 2, 3),
  puffer: () => bumped(paint({ roughness: .48, sheen: .3, sheenRoughness: .4, clearcoat: .25, clearcoatRoughness: .5, envMapIntensity: .8 }), 'gather', 3, 1, 5),
};

const HAND = 1.18, LAP = [.12, .12, .12, .2];
/** `fine` 1 is for one big character; 2 is lighter, for a room full. */
export function creature(self: Self, school: RGB, fine: 1 | 2, atDesk = false): Creature {
  const [, L, C, H] = COLORS[self.color], k = tone(L / 100, C, H), step = fine === 1 ? .023 : .04, root = new Group(), skull = new Group(), mine: Material[] = [], key = `${self.kind}.${self.color}.${fine}`;
  const cloth = self.cloth === 'school' ? { base: school, light: school.map(n => n * 1.6 + .04) as RGB, dark: school.map(n => n * .55) as RGB, deep: school.map(n => n * .3) as RGB } : tone(COLORS[self.cloth][1] / 100, COLORS[self.cloth][2], COLORS[self.cloth][3]);
  const add = (to: Object3D, geo: BufferGeometry, mat: Material) => { mine.push(mat); const m = new Mesh(geo, mat); m.castShadow = m.receiveShadow = true; to.add(m); return m; };
  const h: Head = makeHead(self.kind, k, step); if (self.kind === 'frog' && self.hat === 'beanie') h.hat = { ...h.hat, y: .99, r: .66 };
  const warm = new Color(1, .5, .32);
  const trunk = new Group(); trunk.position.y = self.kind === 'axolotl' ? .26 : self.kind === 'robot' ? .3 : .22; root.add(trunk);
  const fabricOf = sew(fabric[self.outfit](), self.outfit, cloth.base); mine.push(fabricOf);
  const body = rig(kept(`${self.outfit}.${fine}`, () => cut(self.outfit, step * 1.15, fabricOf.bumpMap!.repeat.x, (x, y, z) => egg(x, y + .2, z, 1.08, .92, .92))), fabricOf, BODY);
  // Sewn-on things go where the chest goes.
  const chest = new Group(), sewn = new Group(); chest.position.set(...HIP); sewn.position.set(-HIP[0], -HIP[1], -HIP[2]); chest.add(sewn); trunk.add(body.mesh, ...body.bones, chest);
  // A short neck, for when they look up.
  const nape = add(sewn, new CapsuleGeometry(.34, .5, 8, 28), new MeshPhysicalMaterial({ color: new Color(...k.base), roughness: .62, sheen: .45, sheenRoughness: .55 })); nape.position.set(0, -1.12, -.04); nape.castShadow = false;
  if (self.outfit === 'hoodie') { add(sewn, kept('cord', cord), LOOKS.soft()); add(sewn, kept('eyelets', eyelets), LOOKS.metal()); }
  if (self.outfit === 'puffer') add(sewn, kept('zip', zip), LOOKS.gloss());
  if (self.outfit === 'stripes' || self.outfit === 'overalls') { const m = jersey(); m.color.setRGB(...(self.outfit === 'stripes' ? cloth.base : CREAM)); add(sewn, kept(`neckband${fine}`, () => neckband(step)), m); }
  if (self.outfit === 'overalls') { const m = bumped(paint({ roughness: .8, sheen: .5, sheenRoughness: .5 }), 'cotton', 3, 3, 1.6); m.color.setRGB(...cloth.base); add(sewn, kept('denim', denim), m); add(sewn, kept('buttons', buttons), LOOKS.metal()); add(sewn, kept('goldwork', goldwork), LOOKS.soft()); }
  const places = joints(self.kind), hands = [1, -1].map(side => {
    const g = new Group(), skinned = self.kind === 'robot' ? paint({ roughness: .5, metalness: .05, clearcoat: .25 }) : fleshy(bumped(paint({ roughness: .62, sheen: .45, sheenRoughness: .55 }), 'skin', 3, 3, .2), warm); mine.push(skinned);
    const h = rig(kept(`paw.${key}`, () => skin(sculpt(paw(self.kind, k, step * .55)), 8, grips(self.kind))), skinned, places); g.scale.set(side * HAND, HAND, HAND); g.add(h.mesh, ...h.bones); trunk.add(g); return { g, bones: h.bones };
  });
  const spine = new Matrix4(), turned = new Quaternion(), wrist = new Vector3(), dir = new Vector3(), side_ = new Vector3(), back = new Vector3(), basis = new Matrix4(), knuckle = new Vector3();
  const reach: Reach = (side, at, to, up, curl) => {
    const { g, bones } = hands[side > 0 ? 0 : 1]; wrist.copy(at).sub(root.position).sub(trunk.position); const fore = bend(body.bones, side, wrist, spine, turned);
    // A wrist only bends so far: past that the hand gives in and follows the forearm.
    dir.copy(to).normalize(); const off = dir.angleTo(fore); if (off > 1.05) dir.lerp(fore, (off - 1.05) / off).normalize();
    side_.crossVectors(dir, up).normalize(); back.crossVectors(side_, dir); g.position.copy(wrist); g.quaternion.setFromRotationMatrix(basis.makeBasis(side_, dir, back));
    for (let i = 0; i < 3; i++) { const [a, b]: Bone[] = [bones[1 + i * 2], bones[2 + i * 2]], c = curl[i]; a.rotation.x = -c * 1.15; b.rotation.x = -c * 2.1; const p = places[1 + i * 2], q = places[2 + i * 2]; b.position.copy(knuckle.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]).applyQuaternion(a.quaternion)).add(a.position); }
    bones[7].rotation.set(-curl[3] * .5, 0, -curl[3] * .75);
  };
  // The head turns about the neck, not its own middle.
  skull.position.y = -.85; root.add(skull); const face = new Group(); face.position.y = .85; skull.add(face);
  const hg = h.plan ? kept(key, () => skinOf(cage(h.plan!), fine === 1 ? 2 : 1, h.plan!.skull)) : shaped(key, () => h.shape), coat = h.plan ? hide(k, h.coat!, h.accent ?? lch(.79, .08, 15), warm) : paint({ roughness: .5, metalness: .05, clearcoat: .25, clearcoatRoughness: .4 }), headMesh = add(face, hg, coat);
  if (h.tuft) add(face, shaped(`tuft${key}`, () => h.tuft!), fleshy(bumped(paint({ roughness: .62, sheen: .45, sheenRoughness: .55 }), 'skin', 9, 4, .25), warm));
  const names: string[] = hg.userData.names ?? [], put = (n: string, v: number) => { const i = names.indexOf(n); if (i >= 0) headMesh.morphTargetInfluences![i] = v; };

  const eyes: { ball: Mesh; look: CanvasTexture; side: number }[] = [];
  if (h.eye) for (const side of [-1, 1]) {
    const e = h.eye, bead = e.pupil === 'bead', at = new Group(); at.position.set(side * e.at[0], e.at[1], e.at[2]); face.add(at); const look = iris(e.pupil, bead ? lch(.2, .03, 300) : EYE_HUES[self.eyes]).clone(); look.wrapT = ClampToEdgeWrapping; look.needsUpdate = true;
    const globe = new SphereGeometry(e.r, 48, 32); globe.rotateX(Math.PI / 2); const ball = add(at, globe, new MeshPhysicalMaterial({ map: look, roughness: .7, clearcoat: 1, clearcoatRoughness: .06, envMapIntensity: .4 })); ball.castShadow = false;
    // The glint stays put while the eye turns, as light in a wet eye does.
    const glint = add(at, new SphereGeometry(e.r * (bead ? .17 : .12), 16, 12), new MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .92 })), u = -.32 + (bead ? side * .55 : 0), v = .38; glint.position.set(Math.sin(u) * Math.cos(v), Math.sin(v), Math.cos(u) * Math.cos(v)).multiplyScalar(e.r * 1.005); glint.rotation.set(-v, u, 0, 'YXZ'); glint.scale.z = .2; glint.castShadow = false;
    eyes.push({ ball, look, side });
  }
  let tongue: Mesh | undefined, screen: { c: CanvasRenderingContext2D; t: CanvasTexture } | undefined;
  if (h.mouth) {
    tongue = add(face, new SphereGeometry(1, 28, 20), new MeshPhysicalMaterial({ color: new Color(...lch(.66, .16, 18)), roughness: .35, clearcoat: .6, clearcoatRoughness: .25 })); 
    if (self.kind === 'cat' || self.kind === 'bunny') { const n = add(face, shaped(`nose${fine}`, () => nose(step * .6)), paint({ roughness: .35, clearcoat: .6, clearcoatRoughness: .3 })); n.position.set(0, self.kind === 'cat' ? -.2 : -.14, self.kind === 'cat' ? 1.04 : .97); }
    if (self.kind === 'bunny') { const t = add(face, shaped(`teeth${fine}`, () => ({ step: step * .5, box: [-.15, -.17, -.1, .15, .15, .1], sdf: (x, y, z) => Math.hypot(Math.max(0, Math.abs(Math.abs(x) - .056) - .03), Math.max(0, Math.abs(y) - .07), Math.max(0, Math.abs(z) - .012)) - .024, color: () => lch(.96, .015, 90) })), paint({ roughness: .2, clearcoat: .8 })); t.position.set(0, -.53, .95); }
    if (self.kind === 'cat') for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const w = add(face, new TorusGeometry(1.25, .0065, 5, 26, .6), new MeshPhysicalMaterial({ color: '#f4f1ea', roughness: .5 })); w.castShadow = false; w.position.set(s * .4, -.36 - 1.25 - i * .055, .98); w.rotation.set(0, s > 0 ? .55 : Math.PI - .55, Math.PI / 2 - .62 + (i - 1) * -.12, 'YXZ'); }
  }
  // Tears lie on the skin: find it by walking in from the front.
  const flesh = h.shape.sdf, on = (x: number, y: number) => { let z = 1.7; for (let i = 0; i < 60 && z > -.6; i++) { const d = flesh(x, y, z); if (d < .004) break; z -= Math.max(.006, d * .7); } return new Vector3(x, y, z); };
  const out = (p: Vector3) => { const d = (x: number, y: number, z: number) => flesh(p.x + x, p.y + y, p.z + z), q = .03; return new Vector3(d(q, 0, 0) - d(-q, 0, 0), d(0, q, 0) - d(0, -q, 0), d(0, 0, q) - d(0, 0, -q)).normalize(); };
  const tears: { side: number; path: CatmullRomCurve3; drops: Mesh[] }[] = [];
  if (h.eye) for (const side of [-1, 1]) {
    const e = h.eye;
    const water = () => new MeshPhysicalMaterial({ color: '#9fdcff', roughness: .04, clearcoat: 1, clearcoatRoughness: .02, transparent: true, opacity: .82, envMapIntensity: 1.6, depthWrite: false });
    // Down the cheek, around the corner of the mouth and off the jaw.
    const x0 = e.at[0] + e.r * .35, x1 = Math.max(x0 + .06, Math.min(.98, (h.mouth ? h.mouth.corner : 0) + .14)), y0 = e.at[1] - e.r * .9, path = new CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => { const t = i / 8, q = on(side * (x0 + (x1 - x0) * Math.min(1, t * 1.5)), y0 + (-.72 - y0) * t); return q.addScaledVector(out(q), .012); }));
    const drop = () => { const g = new SphereGeometry(.085, 24, 18), q = g.getAttribute('position'); for (let i = 0; i < q.count; i++) { const y = q.getY(i) / .085; if (y > 0) { const n = 1 - y * y * .55; q.setXYZ(i, q.getX(i) * n, y * .15, q.getZ(i) * n); } } g.computeVertexNormals(); const m = add(face, g, water()); m.castShadow = false; return m; };
    tears.push({ side, path, drops: [drop(), drop(), drop()] });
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

  const bent = new Euler(), unhip = new Matrix4().makeTranslation(-HIP[0], -HIP[1], -HIP[2]), neck = new Vector3(), lap = new Vector3(), palm = new Vector3(), over = new Vector3(), top0 = new Box3().setFromObject(skull).max.y;
  return {
    root, top: top0, reach,
    pose(f, swing, time, posture = { lean: f.nod * .08, side: -f.roll * .04, twist: f.turn * .12, shrug: 0 }) {
      // A breath starts low, widens the chest a moment later and lifts the shoulders last.
      const air = (late: number) => Math.sin(time * 1.5 - late) * .5 + .5, { lean, side, twist, shrug } = posture;
      turned.setFromEuler(bent.set(lean, twist, side, 'YXZ')); chest.position.set(HIP[0], HIP[1] + air(.9) * .016 + shrug * .1, HIP[2]); chest.quaternion.copy(turned); chest.scale.set(1 + air(.5) * .01, 1, 1 + air(.5) * .025);
      chest.updateMatrix(); spine.copy(chest.matrix).multiply(unhip); body.bones[1].position.copy(chest.position); body.bones[1].quaternion.copy(turned); body.bones[1].scale.copy(chest.scale); body.bones[0].scale.set(1 + air(0) * .012, 1, 1 + air(0) * .03);
      // The head rides on the chest, and stays more level than the chest does.
      neck.set(f.turn * .05 + f.roll * .04, -.85 - trunk.position.y, .02 + f.nod * .05).applyMatrix4(spine); skull.position.copy(neck).add(trunk.position);
      skull.rotation.set(f.nod * .42 + lean * .35, f.turn * .78 + twist * .2, -f.roll * .42 - f.turn * .05 + side * .5, 'YXZ');
      if (!atDesk) for (const s of [1, -1] as const) reach(s, lap.set(s * .4, -2.62, .62).add(root.position).add(trunk.position), palm.set(-s * .5, -.2, 1), over.set(s * .2, 1, .2), LAP);
      // Crying shakes the lips a little.
      const mouth = Math.min(1, f.mouth) + f.cry * Math.sin(time * 21) * .035, down = Math.min(1, Math.max(f.sad, -f.smile, f.mad * .9)), ears = f.brow * .25 + f.sad * 1.1 + f.mad * .7;
      if (h.plan) {
        const o = Math.max(0, mouth), glad = Math.max(0, f.smile), follow = Math.max(0, f.gy) * .16;
        // Tearful eyes narrow, but stay open enough to read.
        for (const [n, w] of [['L', f.left], ['R', f.right]] as const) { const v = w > .3 && w < 1 ? w + (1 - w) * .5 * f.sad : w; const t = Math.min(3, Math.max(0, 1 - v + (follow + f.sad * .06 + f.cry * .1) * Math.min(1, Math.max(0, v))) * 3); for (const i of [1, 2, 3]) put(`blink${n}${i}`, Math.max(0, 1 - Math.abs(t - i))); }
        const lit = Math.min(1, (f.left + f.right) / 2);
        put('wide', Math.max(f.wow, Math.min(1, Math.max(0, f.left - 1, f.right - 1) * 4))); put('squint', Math.min(1, glad * .7 + f.mad * .45 + f.cry * .5)); put('lidSad', f.sad * lit); put('lidMad', f.mad * lit);
        put('jaw', o * (1 - f.oh * .25)); put('upper', o * .35 + f.mad * .2); put('smile', glad * (1 - f.wow * .8)); put('frown', down); put('oh', Math.min(1, f.oh + f.wow * .5));
        put('browIn', Math.max(f.brow * .6, f.sad, f.wow)); put('browOut', Math.max(f.brow * .7, f.wow)); put('browDown', Math.max(f.mad, -f.brow * .5)); put('earL', Math.max(-.5, ears + swing * 1.4)); put('earR', Math.max(-.5, ears - swing * 1.4));
      }
      if (tongue && h.mouth) { const o = Math.max(0, mouth); tongue.visible = o > .06; const tight = 1 - Math.min(1, f.oh + f.wow * .45) * .4; tongue.scale.set(h.mouth.w * .62 * tight, h.mouth.h * .2 * o * tight + .01, .26); tongue.position.set(0, h.mouth.y - h.mouth.h * (.18 + .62 * o + down * .1), h.mouth.z - .12 - down * .08); }
      for (const e of eyes) {
        e.ball.rotation.set(f.gy * .42 + f.nod * .1, f.gx * .5 + f.turn * .12 + e.side * h.plan!.eye.out * .5, 0, 'YXZ');
        // Pupils shrink with a fright and grow when sad.
        const p = 1 + f.wow * .38 - f.sad * .14 + f.mad * .12; e.look.repeat.y = p; e.look.offset.y = 1 - p;
      }
      const say = Math.min(1, Math.max(f.sad, f.mad, f.wow, (f.brow - .45) * 1.6, 0) * 1.4); if (coat.userData.uniforms) coat.userData.uniforms.say.value = say;
      for (const w of tears) {
        const c = f.cry; for (const d of w.drops) d.visible = c > .2; if (c <= .2) continue; const r = Math.max(.24, h.eye!.r);
        w.drops.forEach((d, i) => { const t = (time * .38 + i / 3 + (w.side > 0 ? .17 : 0)) % 1, u = t * t * .75 + t * .25; w.path.getPointAt(u, d.position); const n = out(d.position), k = c * (.75 + r) * Math.min(1, t * 6, (1 - t) * 9) + .001; d.rotation.set(-Math.asin(n.y) * .6, Math.atan2(n.x, n.z), 0, 'YXZ'); d.scale.set(k, k * 1.1, k * .6); });
      }
      gills.forEach((g, i) => { g.rotation.z = Math.sign(g.scale.x) * (g.userData.at - f.sad * .5 + f.wow * .15 + Math.sin(time * 1.3 + i) * .05) - swing * .7; g.rotation.y = Math.sin(time * .9 + i * 1.7) * .08 + swing * .5; });
      top.rotation.z = swing * (self.hat === 'sprout' ? .5 : .08); if (hung[0] && self.hat === 'beanie') hung[0].position.x = -swing * .12;
      if (screen) draw(f, time);
    },
    dispose() { for (const m of mine) { const b = (m as MeshPhysicalMaterial).bumpMap; b?.dispose(); m.dispose(); } for (const e of eyes) e.look.dispose(); body.mesh.skeleton.dispose(); for (const { g } of hands) (g.children[0] as SkinnedMesh).skeleton.dispose(); root.removeFromParent(); },
  };
}
