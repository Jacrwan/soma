import Foundation
import Testing
@testable import SomaKit

struct PlanTests {
    private func block(_ id: String, _ start: String?, _ end: String?, done: Bool = false, event: Bool = false) -> PlanBlock {
        PlanBlock(id: id, day: "2027-02-05", title: id, detail: "", subject: "", subjectId: nil, task: id, color: nil, start: start.flatMap(Moment.parse), end: end.flatMap(Moment.parse), minutes: 60, studiedSeconds: 0, done: done, started: false, event: event, canCheck: !event)
    }

    @Test func whatIsNext() {
        let day = PlanDay(date: "2027-02-05", blocks: [
            block("early", "2027-02-05T15:00:00Z", "2027-02-05T16:00:00Z"), block("class", "2027-02-05T17:00:00Z", "2027-02-05T18:00:00Z", event: true),
            block("a", "2027-02-05T18:00:00Z", "2027-02-05T19:00:00Z", done: true), block("b", "2027-02-05T20:00:00Z", "2027-02-05T21:00:00Z"), block("any time", nil, nil),
        ], plannedMinutes: 0, studiedSeconds: 0, bars: [])
        let at = { (h: String) in day.next(at: Moment.parse("2027-02-05T\(h):00Z")!)?.id }
        #expect(at("15:30") == "early" && at("17:30") == "b" && at("18:30") == "b" && at("20:30") == "b" && at("22:00") == "any time")
        #expect(day.blocks[0].isPast(at: Moment.parse("2027-02-05T16:00:00Z")!) && !day.blocks[2].isPast(at: .distantFuture) && !day.blocks[1].isPast(at: .distantFuture))
    }

    @Test func answersFromTheCore() throws {
        #expect(throws: SomaError.signedOut) { try CoreAnswer.decode(Bool.self, from: #"{"error":"signed_out"}"#) }
        #expect(throws: SomaError.offline) { try CoreAnswer.decode(Bool.self, from: #"{"error":"TypeError: Load failed"}"#) }
        #expect(try CoreAnswer.decode(Bool.self, from: #"{"ok":true}"#))
        // A database's own words never reach the screen.
        #expect(SomaError(core: "duplicate key value violates unique constraint").errorDescription == "That didn’t work. Please try again.")
    }

    @Test func lengths() {
        #expect(Length.clock(0) == "0:00" && Length.clock(2832) == "47:12" && Length.clock(3729) == "1:02:09")
        #expect(Length.short(minutes: 45) == "45m" && Length.short(minutes: 120) == "2h" && Length.short(minutes: 212) == "3h 32m")
        #expect(Length.spoken(minutes: 61) == "1 hour 1 minute" && Length.spoken(minutes: 0) == "0 minutes" && Length.spoken(minutes: 120) == "2 hours")
    }
}

struct PaletteTests {
    @Test func whoseColors() {
        let cal = "University of California, Berkeley"
        #expect(ColorSchool.showing(picked: nil, university: cal) == .berkeley && ColorSchool.showing(picked: "school", university: "Stanford University") == .stanford)
        #expect(ColorSchool.showing(picked: "soma", university: cal) == nil && ColorSchool.showing(picked: "stanford.edu", university: cal) == .stanford)
        #expect(ColorSchool.showing(picked: "nonsense", university: "Berkeley City College") == nil)
    }

    /// 4.5 to 1 for every word on every color it can sit on.
    @Test func everythingIsReadable() {
        for school in [nil, .berkeley, .stanford] as [ColorSchool?] { for dark in [false, true] {
            let p = Palette(school: school, dark: dark)
            var low: [String] = []
            let check = { (name: String, a: OKLCH, b: OKLCH) in let c = OKLCH.contrast(a, b); if c < 4.5 { low.append("\(name) \((c * 100).rounded() / 100)") } }
            for (n, bg) in [("page", p.background), ("card", p.card), ("raised", p.raised), ("now", p.now)] {
                check("text on \(n)", p.text, bg); check("secondary on \(n)", p.secondary, bg); check("muted on \(n)", p.muted, bg); check("accent on \(n)", p.accent, bg)
            }
            check("button", p.onFill, p.fill); check("header", p.headerText, p.header); check("header 2", p.headerSecondary, p.header)
            check("focus", p.onFill, p.focus); check("focus 2", p.focusSecondary, p.focus)
            check("danger", p.danger, p.card); check("success", p.success, p.card)
            #expect(low.isEmpty, "\(school?.name ?? "Soma") \(dark ? "dark" : "light"): \(low)")
        } }
    }

    @Test func colorsComeOutAsTheBrowserDrawsThem() {
        let p = OKLCH(55, 0.22, 266).srgb
        #expect([p.r, p.g, p.b].map { Int(($0 * 255).rounded()) } == [52, 97, 239])
    }
}
