import { ACESFilmicToneMapping, AmbientLight, BackSide, BoxGeometry, Color, DirectionalLight, Mesh, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera, PMREMGenerator, PointLight, Scene, SphereGeometry, WebGLRenderer, type Texture } from 'three';

/** One graphics context for the whole page. Characters are drawn here, then copied to where they show. */
let shared: { gl: WebGLRenderer; env: Texture } | null | undefined;
export function renderer() {
  if (shared !== undefined) return shared;
  try {
    // Without a graphics chip each picture would take seconds and freeze the page, so ask for a real one or nothing.
    const canvas = document.createElement('canvas'), context = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: true, failIfMajorPerformanceCaveat: true });
    const info = context?.getExtension('WEBGL_debug_renderer_info'), name = info ? String(context!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    if (!context || /swiftshader|llvmpipe|software|basic render/i.test(name)) return shared = null;
    const gl = new WebGLRenderer({ canvas, context, antialias: true, alpha: true, preserveDrawingBuffer: true });
    gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1.08; gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap;
    // A photo studio of big soft lights, for reflections in eyes and skin.
    const s = new Scene(), pane = (c: string, k: number, w: number, h: number, at: [number, number, number]) => { const m = new Mesh(new BoxGeometry(w, h, .1), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(k) })); m.position.set(...at); m.lookAt(0, 0, 0); s.add(m); };
    s.add(new Mesh(new SphereGeometry(20, 24, 16), new MeshBasicMaterial({ color: new Color('#8d95a8').multiplyScalar(.42), side: BackSide })));
    pane('#fff3e2', 9, 5, 5, [-6, 6, 6]); pane('#dfeaff', 4, 3, 7, [8, 2, 4]); pane('#ffffff', 5, 9, 3, [0, 10, -1]); pane('#ffe3cf', 2, 12, 3, [0, -8, 3]);
    const p = new PMREMGenerator(gl);  shared = { gl, env: p.fromScene(s, .03).texture }; p.dispose();
  } catch { shared = null; }
  return shared;
}
/** Portrait light: warm key from the upper left, cool rim from behind. */
export function portrait(env: Texture) {
  const s = new Scene(); s.environment = env; s.environmentIntensity = .62;
  const key = new DirectionalLight('#fff0dd', 2.5); key.position.set(-3.2, 4.2, 5); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 7; key.shadow.normalBias = .035; key.shadow.bias = -.0006; Object.assign(key.shadow.camera, { left: -2.8, right: 2.8, top: 2.9, bottom: -3, near: 1, far: 14 });
  const rim = new DirectionalLight('#bcd4ff', 2.6); rim.position.set(4, 2.6, -4.5); const back = new PointLight('#ffc79a', 14, 12); back.position.set(-3.6, 1.2, -2.6);
  s.add(key, rim, back, new AmbientLight('#ffe9dc', .18));
  const cam = new PerspectiveCamera(22, 1, .1, 60); cam.position.set(0, .05, 10.6); cam.lookAt(0, -.42, 0);
  /** Fits whoever it is, long ears or a tall hat, from the chest up. */
  const frame = (top: number, aspect = 1) => { const lo = -2.08, hi = Math.max(1.35, top) + .16, mid = (lo + hi) / 2; cam.aspect = aspect; cam.position.set(0, mid + .25, Math.max(hi - lo, 3.5 / aspect) / 2 / Math.tan(11 * Math.PI / 180) + .6); cam.lookAt(0, mid, 0); cam.updateProjectionMatrix(); };
  return { scene: s, cam, frame };
}
