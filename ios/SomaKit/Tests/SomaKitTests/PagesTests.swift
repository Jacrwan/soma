import Foundation
import Testing
@testable import SomaKit

struct PagesTests {
    /// Things at the same time sit side by side; the next free row starts over at full width.
    @Test func overlapsShareTheRow() {
        let p = Columns.place([(9, 10), (9.5, 11), (10, 10.5), (11, 12), (13, 14)])
        #expect(p.map(\.column) == [0, 1, 0, 0, 0] && p.map(\.of) == [2, 2, 2, 1, 1])
        #expect(Columns.place([]).isEmpty)
    }

    @Test func shadesOfADay() { #expect([0, 1, 120, 121, 480, 5000].map(Insights.level) == [0, 1, 1, 2, 4, 5]) }

    @Test func membershipWords() {
        let day = Date(timeIntervalSince1970: 0), say = { (_: Date) in "Jan 1" }
        let w = { (s: String, end: Bool) in Membership(status: s, until: day, ending: end).words(say) }
        #expect(w("active", false).detail == "Renews Jan 1" && w("active", true).detail == "Ends Jan 1" && w("trialing", false).title == "Free trial" && w("past_due", false).title == "Payment didn’t go through")
    }

    /// Thirteen on the day itself, not the day before.
    @Test func thirteen() {
        let c = Calendar(identifier: .gregorian), at = { (y: Int, m: Int, d: Int) in c.date(from: DateComponents(year: y, month: m, day: d, hour: 12))! }
        #expect(Setup.oldEnough(at(2014, 1, 19), now: at(2027, 1, 19)) && !Setup.oldEnough(at(2014, 1, 20), now: at(2027, 1, 19)))
    }
}
