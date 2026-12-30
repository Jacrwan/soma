import { CylinderGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, SphereGeometry, TorusGeometry, Vector2, Vector3, type PerspectiveCamera } from 'three';

/** From its middle to the edge of its rim, and how big that is drawn. */
const R = .5, SIZE = .66;

/**
 * The exclamation mark over someone who picked up their phone, so the room can
 * call them back to work. Its colors ignore the lights: it has to stand out as
 * much in a room at night as in a bright one.
 */
export function alert() {
  const root = new Group(), face = new Group(), red = new MeshBasicMaterial({ color: '#d92f2f', toneMapped: false }), white = new MeshBasicMaterial({ color: '#fffaf5', toneMapped: false }), at = new Vector3();
  root.name = 'alert'; root.visible = false; root.add(face);
  const add = (geo: ConstructorParameters<typeof Mesh>[0], mat: MeshBasicMaterial, y = 0, z = 0) => { const m = new Mesh(geo, mat); m.position.set(0, y, z); face.add(m); return m; };
  add(new CylinderGeometry(.43, .43, .1, 48), red).rotation.x = Math.PI / 2; add(new TorusGeometry(.44, .055, 14, 56), white);
  // Wide at the top, narrow at the bottom, and a dot.
  add(new LatheGeometry([[0, -.1], [.035, -.095], [.05, -.07], [.082, .2], [.078, .245], [.045, .275], [0, .285]].map(([x, y]) => new Vector2(x, y)), 24), white, 0, .07); add(new SphereGeometry(.066, 20, 14), white, -.22, .07);
  let since = 0, k = 0, last = 0;
  return {
    root,
    /** `up`: whether they're on it. `top` is how high their head and hat go, from the seat this sits in. `tight`: people sit right above each other, as on a phone screen. */
    step(t: number, up: boolean, top: number, cam: PerspectiveCamera, tight: boolean, quiet: boolean) {
      const dt = Math.min(60, Math.max(0, t - last)); last = t;
      if (up && !k) since = t;
      k = quiet ? +up : Math.max(0, Math.min(1, k + (up ? dt / 260 : -dt / 160))); root.visible = k > 0;
      if (!k || !root.parent) return;
      const s = quiet ? 0 : (t - since) / 1000, bob = Math.sin(s * 2.1) * .03; root.scale.setScalar(SIZE * (1 - (1 - k) ** 3));
      // Over the head. Where that would cover the next row, or be cut off at the edge of the picture, at the corner of the head.
      const over = top + R * SIZE - .06, high = root.parent.localToWorld(at.set(0, over + R * SIZE + .05, 0)).project(cam).y;
      if (tight || high > .97) root.position.set(1.12, 1.1 + bob, .95); else root.position.set(0, over + bob, .1);
      root.parent.getWorldQuaternion(root.quaternion).invert().multiply(cam.quaternion);
      // A small shake every few seconds, so it's noticed without nagging.
      const beat = s % 4; face.rotation.z = beat < .7 ? Math.sin(beat * 27) * .2 * (1 - beat / .7) : 0;
    },
  };
}
