import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, Shape, ShapeGeometry, VideoTexture } from 'three';

const SHAPE = 4 / 3, ROUND = .2, STILL_MS = 4000;
function plate(w: number, h: number, r: number) {
  const s = new Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new ShapeGeometry(s, 10), at = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / w + .5, at.getY(i) / h + .5);
  return g;
}

/** Someone's real camera, as a picture sitting at their desk where their character would. Your own is bigger, and turned around as in a mirror. */
export function screen(video: HTMLVideoElement, mine: boolean) {
  // The others have a laptop in front of them, so theirs stands higher.
  const W = mine ? 3.5 : 2.9, H = W / SHAPE, frame = new MeshStandardMaterial({ color: '#f3ece0', roughness: .6 });
  const root = new Group(), map = new VideoTexture(video), picture = new Mesh(plate(W, H, ROUND), new MeshBasicMaterial({ map, toneMapped: false })), rim = new Mesh(plate(W + .14, H + .14, ROUND + .06), frame), foot = new Mesh(new BoxGeometry(.5, 1.6, .05), frame);
  map.colorSpace = SRGBColorSpace; rim.position.z = -.02; rim.castShadow = true; foot.position.set(0, -H / 2 - .7, -.05); root.add(foot, rim, picture); root.position.y = mine ? -.62 : -.2;
  let last = -1, moved = -1e9;
  return {
    video, root,
    /** Whether there's a picture to show now: a camera that stopped sending doesn't leave a frozen face behind. */
    on(t: number) {
      const { videoWidth: w, videoHeight: h, currentTime } = video;
      if (video.readyState >= 2 && w && currentTime !== last) {
        last = currentTime; moved = t; map.needsUpdate = true;
        // Fills the frame, whatever shape the camera's picture is.
        const k = w / h / SHAPE, x = Math.min(1, 1 / k), y = Math.min(1, k);
        map.repeat.set(mine ? -x : x, y); map.offset.set(mine ? (1 + x) / 2 : (1 - x) / 2, (1 - y) / 2);
      }
      return t - moved < STILL_MS;
    },
    dispose() { map.dispose(); for (const m of [picture, rim, foot]) m.geometry.dispose(); picture.material.dispose(); frame.dispose(); },
  };
}
