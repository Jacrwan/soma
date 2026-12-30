import { DataTexture, ExtrudeGeometry, Group, Mesh, MeshMatcapMaterial, SRGBColorSpace, Shape, Vector3, type PerspectiveCamera } from 'three';

/** How high it is, how long it stays while they keep at it, and how long one turn takes. */
const HIGH = .8, STAYS = 90_000, TURN = 4.5;

/** Glossy red plastic, lit the same in every room: it has to stand out as much at night as in a bright one. */
function gloss() {
  const n = 96, px = new Uint8Array(n * n * 4), byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + .5) / n * 2 - 1, y = (j + .5) / n * 2 - 1, r = Math.min(1, Math.hypot(x, y)), z = Math.sqrt(1 - r * r);
    const lit = Math.max(0, x * -.42 + y * .62 + z * .66), shine = Math.max(0, x * -.3 + y * .46 + z * .84) ** 38, k = .5 + lit * .58;
    px.set([byte(.9 * k + shine * .75), byte(.1 * k + .02 * lit + shine * .72), byte(.09 * k + shine * .7), 255], (j * n + i) * 4);
  }
  const map = new DataTexture(px, n, n); map.colorSpace = SRGBColorSpace; map.needsUpdate = true; return new MeshMatcapMaterial({ matcap: map, toneMapped: false });
}

/**
 * The exclamation mark over someone who picked up their phone, so the room can
 * call them back to work. It hovers and slowly turns, then goes: when the phone
 * is put down, or after a minute and a half.
 */
export function alert() {
  const root = new Group(), mark = new Group(), red = gloss(), at = new Vector3();
  root.name = 'alert'; root.visible = false; root.add(mark);
  // Flat sides, so you can see it turn. Wide at the top, narrow at the bottom, all corners round.
  const solid = (s: Shape, deep: number, round: number) => { const g = new ExtrudeGeometry(s, { depth: deep, bevelThickness: round, bevelSize: round, bevelOffset: -round, bevelSegments: 6, curveSegments: 18 }); g.translate(0, 0, -deep / 2); mark.add(new Mesh(g, red)); };
  const bar = new Shape(); bar.moveTo(-.075, -.13); bar.lineTo(-.15, .3); bar.bezierCurveTo(-.165, .4, -.09, .43, 0, .43); bar.bezierCurveTo(.09, .43, .165, .4, .15, .3); bar.lineTo(.075, -.13); bar.bezierCurveTo(.06, -.19, -.06, -.19, -.075, -.13);
  solid(bar, .1, .045); const dot = new Shape(); dot.absarc(0, -.325, .105, 0, Math.PI * 2, false); solid(dot, .1, .045);
  let since = 0, k = 0, last = 0, was = false;
  return {
    root,
    /** `up`: whether they're on it. `top` is how high their head and hat go, from the seat this sits in. `tight`: people sit right above each other, as on a phone screen. */
    step(t: number, up: boolean, top: number, cam: PerspectiveCamera, tight: boolean, quiet: boolean) {
      const dt = Math.min(60, Math.max(0, t - last)); last = t;
      if (up && !was) since = t; was = up;
      const on = up && t - since < STAYS;
      k = quiet ? +on : Math.max(0, Math.min(1, k + (on ? dt / 260 : -dt / 220))); root.visible = k > 0;
      if (!k || !root.parent) return;
      const s = quiet ? 0 : (t - since) / 1000, bob = Math.sin(s * 2.1) * .035; root.scale.setScalar(HIGH * (1 - (1 - k) ** 3));
      // Over the head. Where that would cover the next row, or be cut off at the edge of the picture, at the corner of the head.
      const over = top + HIGH * .43 + .1, high = root.parent.localToWorld(at.set(0, over + HIGH * .43 + .05, 0)).project(cam).y;
      if (tight || high > .97) root.position.set(1.12, 1.1 + bob, .95); else root.position.set(0, over + bob, .1);
      root.parent.getWorldQuaternion(root.quaternion).invert().multiply(cam.quaternion);
      // Round its own upright line, starting out facing the room.
      mark.rotation.y = s / TURN * Math.PI * 2;
    },
  };
}
