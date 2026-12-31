import Foundation
import Testing
@testable import SomaKit

struct NightsTests {
    private let calendar = { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "America/Los_Angeles")!; return c }()
    private func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date { calendar.date(from: DateComponents(year: 2027, month: 1, day: day, hour: hour, minute: minute))! }
    private func clock(_ d: Date) -> String { "\(calendar.component(.hour, from: d)):00" }
    private func say(_ e: Nights.Evening) -> Nights.Note? { Nights.note(e, clock: clock, weekday: { _ in "Friday" }) }

    @Test func aStreakIsOnlyMentionedWhenItCouldEnd() {
        let open = Nights(streak: .init(days: 12, today: false), evenings: []), safe = Nights(streak: .init(days: 12, today: true), evenings: [])
        #expect(open.streakEnds(now: at(20, 15), calendar: calendar) == at(20, 20))
        #expect(open.streakEnds(now: at(20, 20, 30), calendar: calendar) == nil, "Not tomorrow either: it's over by then")
        #expect(open.streakEnds(now: at(20, 15), studying: true, calendar: calendar) == at(21, 20))
        #expect(safe.streakEnds(now: at(20, 15), calendar: calendar) == at(21, 20))
        #expect(Nights(streak: .init(days: 2, today: false), evenings: []).streakEnds(now: at(20, 15), calendar: calendar) == nil)
    }
    @Test func anotherLineEachDay() {
        let n = Nights(streak: .init(days: 12, today: false), evenings: [])
        #expect(Set((20...22).map { n.streakNote(on: at($0, 20), calendar: calendar).body }).count == 3)
        for d in 20...22 { #expect(n.streakNote(on: at(d, 20), calendar: calendar).title.contains("12")) }
    }
    @Test func theEveningBefore() {
        #expect(Nights.time(before: .init(day: "2027-01-21", minutes: 60, due: []), calendar: calendar) == at(20, 21))
        // The clocks change that morning.
        #expect(Nights.time(before: .init(day: "2027-03-15", minutes: 60, due: []), calendar: calendar).map { calendar.component(.hour, from: $0) } == 21)
    }
    @Test func whatTomorrowSays() {
        #expect(say(.init(day: "2027-01-21", minutes: 0, due: [], first: .init(title: "MATH 2210", at: at(21, 9), event: true))) == nil)
        #expect(say(.init(day: "2027-01-21", minutes: 250, due: ["Lab 10"], first: .init(title: "MATH 2210", at: at(21, 9), event: true))) == .init(title: "Tomorrow: 4h 10m to study", body: "Lab 10 is due. First up is MATH 2210 at 9:00."))
        #expect(say(.init(day: "2027-01-21", minutes: 0, due: ["Lab 10", "Essay", "Quiz"])) == .init(title: "Tomorrow: 3 things due", body: "Lab 10 and 2 more are due."))
        // On a day with a lot, the question comes instead of where it starts.
        #expect(say(.init(day: "2027-01-21", minutes: 390, due: ["Lab 10", "Essay"], first: .init(title: "Essay", at: at(21, 9), event: false), offer: .init(id: "a", title: "Flashcards", to: at(22, 15)))) == .init(title: "Tomorrow: 6h 30m to study", body: "That’s a lot. Move Flashcards to Friday, 15:00? Lab 10 and Essay are due."))
        #expect(Nights.brief("Paper summary: CRISPR interference screens") == "Paper summary: CRISPR…")
    }
}
