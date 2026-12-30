import MetalKit
import SwiftUI

/// Light around the edge of the screen while Soma listens or thinks, in the blues of the book and nothing else (the owner's choice: no rainbow). It starts at the bottom, where the button is, runs around the screen, and swells with their voice.
/// It draws only while it's on.
struct EdgeGlow: View {
    let on: Bool
    var level = 0.0
    /// Thinking rather than listening: thinner and calmer.
    var calm = false
    /// Over Soma's blue timer: paler, so it shows.
    var pale = false
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        GeometryReader { box in Light(on: on, level: still ? 0 : level, calm: calm, pale: pale, day: scheme == .light && !pale, still: still, round: box.safeAreaInsets.bottom > 0).ignoresSafeArea() }
            .ignoresSafeArea(.keyboard).allowsHitTesting(false).accessibilityHidden(true)
    }

    private struct Light: UIViewRepresentable {
        let on: Bool, level: Double, calm: Bool, pale: Bool, day: Bool, still: Bool, round: Bool
        func makeUIView(context: Context) -> GlowView { GlowView() }
        func updateUIView(_ v: GlowView, context: Context) { v.set(on: on, level: Float(level), calm: calm, pale: pale, day: day, still: still, radius: round ? 54 : 0) }
    }
}

final class GlowView: MTKView, MTKViewDelegate {
    private struct Look { var size: SIMD2<Float> = .zero; var time: Float = 0, strength: Float = 0, level: Float = 0, reach: Float = 0, radius: Float = 0, calm: Float = 0, pale: Float = 0, day: Float = 0 }
    private var look = Look()
    private var on = false, still = false
    private var level: Float = 0, calm: Float = 0
    private var began = CACurrentMediaTime(), last = CACurrentMediaTime()
    private var line: MTLRenderPipelineState?
    private var queue: MTLCommandQueue?

    init() {
        super.init(frame: .zero, device: MTLCreateSystemDefaultDevice())
        isOpaque = false; backgroundColor = .clear; isUserInteractionEnabled = false
        clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
        colorPixelFormat = .bgra8Unorm; preferredFramesPerSecond = 60; isPaused = true; isHidden = true
        delegate = self
        queue = device?.makeCommandQueue()
        // Compiled on the phone, once: building it into the app needs an extra download for Xcode.
        device?.makeLibrary(source: Self.shader, options: nil) { [weak self] library, _ in
            guard let library else { return }
            nonisolated(unsafe) let library2 = library
            Task { @MainActor in self?.prepare(library2) }
        }
    }
    required init(coder: NSCoder) { fatalError() }
    private func prepare(_ library: MTLLibrary) {
        let d = MTLRenderPipelineDescriptor()
        d.vertexFunction = library.makeFunction(name: "corner"); d.fragmentFunction = library.makeFunction(name: "glow")
        d.colorAttachments[0].pixelFormat = colorPixelFormat
        line = try? device?.makeRenderPipelineState(descriptor: d)
    }
    /// Soft light doesn't need every pixel the screen has.
    override func didMoveToWindow() { super.didMoveToWindow(); contentScaleFactor = 1.5 }

    func set(on next: Bool, level: Float, calm: Bool, pale: Bool, day: Bool, still: Bool, radius: Float) {
        if next, !on { if look.strength < 0.05 { began = CACurrentMediaTime(); look.reach = 0 }; last = CACurrentMediaTime(); isHidden = false; isPaused = false }
        on = next; self.level = level; self.calm = calm ? 1 : 0; self.still = still; look.radius = radius; look.pale = pale ? 1 : 0; look.day = day ? 1 : 0
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}
    func draw(in view: MTKView) {
        let now = CACurrentMediaTime(), step = Float(min(0.1, now - last)); last = now
        func ease(_ v: inout Float, _ to: Float, _ speed: Float) { v += (to - v) * (1 - exp(-step * speed)) }
        ease(&look.strength, on ? 1 : 0, on ? 9 : 6); ease(&look.calm, calm, 4)
        ease(&look.level, on ? level : 0, level > look.level ? 16 : 6)
        if !on, look.strength < 0.01 { look.strength = 0; isPaused = true; isHidden = true; return }
        let t = Float(now - began); look.reach = still ? 1 : 1 - pow(1 - min(1, t / 1.1), 3)
        if !still { look.time += step }
        look.size = SIMD2(Float(bounds.width), Float(bounds.height))
        guard let line, let pass = currentRenderPassDescriptor, let target = currentDrawable, let work = queue?.makeCommandBuffer(), let pen = work.makeRenderCommandEncoder(descriptor: pass) else { return }
        pen.setRenderPipelineState(line)
        pen.setFragmentBytes(&look, length: MemoryLayout<Look>.stride, index: 0)
        pen.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
        pen.endEncoding(); work.present(target); work.commit()
    }

    private static let shader = """
    #include <metal_stdlib>
    using namespace metal;
    struct Look { float2 size; float time, strength, level, reach, radius, calm, pale, day; };
    struct Spot { float4 at [[position]]; float2 uv; };
    vertex Spot corner(uint i [[vertex_id]]) {
        float2 p = float2((i << 1) & 2, i & 2);
        Spot s; s.at = float4(p * 2 - 1, 0, 1); s.uv = float2(p.x, 1 - p.y); return s;
    }
    fragment float4 glow(Spot s [[stage_in]], constant Look &k [[buffer(0)]]) {
        float2 at = s.uv * k.size, half_ = k.size / 2, p = at - half_;
        float2 q = abs(p) - half_ + k.radius;
        float depth = max(0.0, -(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - k.radius));
        float a = atan2(p.y / half_.y, p.x / half_.x), t = k.time;

        // The book's own blues, from its spine to a pale one, drifting around the edge.
        const float3 colors[5] = { float3(.231, .357, .859), float3(.455, .561, 1.0), float3(.173, .275, .722), float3(.690, .765, 1.0), float3(.230, .400, 1.0) };
        float3 c = 0; float sum = 0;
        for (int i = 0; i < 5; i++) {
            float w = exp(3.2 * (cos(a - (i * 1.2566 + t * .7 + .7 * sin(t * .5 + i * 2.1))) - 1));
            c += colors[i] * w; sum += w;
        }
        c = mix(c / sum, float3(.76, .82, 1.0), k.pale * .6);
        // On a light page a pale edge reads as grey, so the blue is fuller there.
        c = mix(c, float3(.200, .345, .960), k.day * .55);

        float wave = .5 + .25 * sin(a * 2 + t * 1.3) + .25 * sin(a * 5 - t * 1.9);
        float far = length((at - float2(half_.x, k.size.y)) / k.size.y), edge = k.reach * 1.5;
        float front = exp(-pow((far - edge + .15) / .12, 2.0)) * (1 - k.reach);
        float wide = mix(7 + 8 * wave, 4 + 5 * wave, k.calm) + k.level * 17 * (.4 + .6 * wave);
        wide *= 1 + front * 1.6;

        float near = exp(-depth / wide), halo = exp(-depth / (wide * 2.3)) * .3, rim = exp(-depth / 2.0);
        float alpha = 1 - (1 - near * .92) * (1 - halo);
        alpha *= (1 - smoothstep(edge - .3, edge, far)) * k.strength * mix(1.0, .8, k.calm);
        c = mix(c, float3(1), rim * mix(.45, .08, k.day));
        // A little grain, so the fade has no steps in it.
        alpha = saturate(alpha + (fract(sin(dot(at, float2(12.99, 78.23))) * 43758.5) - .5) / 255 * step(.004, alpha));
        return float4(c * alpha, alpha);
    }
    """
}
