// The drawing half of make.mjs: each line becomes the shape of its stroke, at four weights, in the file format Xcode reads symbols from.
import CoreGraphics
import Foundation

struct Icon: Decodable { let name: String, mode: String, shapes: [[[Part]]] }
enum Part: Decodable { case letter(String), number(Double)
    init(from d: Decoder) throws { let c = try d.singleValueContainer(); if let n = try? c.decode(Double.self) { self = .number(n) } else { self = .letter(try c.decode(String.self)) } }
}
let out = URL(fileURLWithPath: CommandLine.arguments[1])
let icons = try JSONDecoder().decode([Icon].self, from: FileHandle.standardInput.readDataToEndOfFile())

// The website draws a 24 by 24 icon with a 1.75 line. Beside text of 100, Apple's symbols are about 118 across, centered on its capitals.
let across = 118.0, scale = across / 24, capital = 70.459
let weights: [(String, Double)] = [("Regular", 1.75), ("Medium", 1.95), ("Semibold", 2.2), ("Bold", 2.6)]

func path(_ commands: [[Part]]) -> CGPath {
    let p = CGMutablePath()
    for c in commands {
        guard case .letter(let l) = c[0] else { continue }
        let n = c.dropFirst().compactMap { if case .number(let v) = $0 { v } else { nil } }
        let at = { (i: Int) in CGPoint(x: n[i], y: n[i + 1]) }
        switch l { case "M": p.move(to: at(0)); case "L": p.addLine(to: at(0)); case "C": p.addCurve(to: at(4), control1: at(0), control2: at(2)); default: p.closeSubpath() }
    }
    return p
}
func stroke(_ p: CGPath, _ w: Double) -> CGPath { p.copy(strokingWithWidth: w, lineCap: .round, lineJoin: .round, miterLimit: 4).normalized() }
func text(_ p: CGPath) -> String {
    var s = ""; let f = { (q: CGPoint) in String(format: "%.3f %.3f", q.x, q.y) }
    p.applyWithBlock { e in let q = e.pointee.points
        switch e.pointee.type { case .moveToPoint: s += "M\(f(q[0]))"; case .addLineToPoint: s += "L\(f(q[0]))"; case .addQuadCurveToPoint: s += "Q\(f(q[0])) \(f(q[1]))"; case .addCurveToPoint: s += "C\(f(q[0])) \(f(q[1])) \(f(q[2]))"; case .closeSubpath: s += "Z"; @unknown default: break }
    }
    return s
}
func drawing(_ icon: Icon, _ w: Double) -> CGPath {
    let shapes = icon.shapes.map(path)
    let line = shapes.dropFirst().reduce(stroke(shapes[0], w)) { $0.union(stroke($1, w)) }
    switch icon.mode {
    case "fill": return shapes.reduce(line) { $0.union($1.normalized()) }
    // The first shape is the disc; the rest is cut out of it, a little heavier to read at small sizes.
    case "cut":
        let disc = shapes.map { $0 }.max { $0.boundingBox.width < $1.boundingBox.width }!
        return shapes.filter { $0 !== disc }.reduce(disc.normalized().union(stroke(disc, w))) { $0.subtracting(stroke($1, w * 1.15)) }
    default: return line
    }
}

try? FileManager.default.removeItem(at: out)
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
let info = #""info":{"author":"xcode","version":1}"#
try "{\(info)}\n".write(to: out.appending(path: "Contents.json"), atomically: true, encoding: .utf8)
let base = 1126.0, left = 1400.0, column = 300.0
for icon in icons {
    let folder = out.appending(path: "\(icon.name).symbolset")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var marks = "", groups = ""
    for (i, (name, w)) in weights.enumerated() {
        let x = left + Double(i) * column, y = base - capital / 2 - across / 2
        marks += #"<line id="left-margin-\#(name)-M" style="fill:none;stroke:#00AEEF;stroke-width:0.5;opacity:1.0;" x1="\#(x)" x2="\#(x)" y1="1030.79" y2="1150.12"/><line id="right-margin-\#(name)-M" style="fill:none;stroke:#00AEEF;stroke-width:0.5;opacity:1.0;" x1="\#(x + across)" x2="\#(x + across)" y1="1030.79" y2="1150.12"/>"# + "\n"
        var move = CGAffineTransform(translationX: 0, y: y - base).scaledBy(x: scale, y: scale)
        groups += #"<g id="\#(name)-M" transform="matrix(1 0 0 1 \#(x) \#(base))"><path d="\#(text(drawing(icon, w).copy(using: &move)!))"/></g>"# + "\n"
    }
    let line = { (id: String, y: Double) in #"<line id="\#(id)" style="fill:none;stroke:#27AAE1;opacity:1;stroke-width:0.5;" x1="263" x2="3036" y1="\#(y)" y2="\#(y)"/>"# }
    let svg = """
    <?xml version="1.0" encoding="UTF-8"?>
    <svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="3300" height="2200">
    <g id="Notes"><text id="template-version" style="stroke:none;fill:black;font-family:sans-serif;font-size:13;text-anchor:end;" transform="matrix(1 0 0 1 3036 1933)">Template v.3.0</text></g>
    <g id="Guides">
    \(line("Baseline-S", 696)) \(line("Capline-S", 696 - capital)) \(line("Baseline-M", base)) \(line("Capline-M", base - capital)) \(line("Baseline-L", 1556)) \(line("Capline-L", 1556 - capital))
    \(marks)</g>
    <g id="Symbols">
    \(groups)</g>
    </svg>

    """
    try svg.write(to: folder.appending(path: "\(icon.name).svg"), atomically: true, encoding: .utf8)
    try "{\(info),\"symbols\":[{\"filename\":\"\(icon.name).svg\",\"idiom\":\"universal\"}]}\n".write(to: folder.appending(path: "Contents.json"), atomically: true, encoding: .utf8)
}
print("\(icons.count) icons")
