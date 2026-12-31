import Foundation
import Testing
@testable import SomaKit

struct NewsTests {
    private let calendar = { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "America/Los_Angeles")!; return c }()
    private func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date { calendar.date(from: DateComponents(year: 2027, month: 1, day: day, hour: hour, minute: minute))! }
    private func person(_ name: String, _ subject: String? = nil, since: Date? = nil) -> Person { var p = Person(username: name.lowercased(), name: name); p.subject = subject; p.since = since; return p }

    @Test func aFriendOnceADay() {
        var said = News.Said()
        let maya = [person("Maya", "Physics II", since: at(20, 15)), person("Sam")]
        let n = News.friends(maya, said: &said, now: at(20, 15, 12), calendar: calendar)
        #expect(n?.title == "Maya is studying" && n?.body == "Physics II, 12m. Study along?" && n?.place == .friends)
        #expect(News.friends(maya, said: &said, now: at(20, 15, 40), calendar: calendar) == nil)
        // Another sitting the same day says nothing; the next day does.
        #expect(News.friends([person("Maya", "Physics II", since: at(20, 19))], said: &said, now: at(20, 19, 5), calendar: calendar) == nil)
        #expect(News.friends([person("Maya", "Physics II", since: at(21, 10))], said: &said, now: at(21, 10, 5), calendar: calendar) != nil)
    }
    @Test func severalAtOnceAreOneNote() {
        var said = News.Said()
        let all = ["Maya", "Jo", "Li"].map { person($0, "Bio", since: at(20, 15)) }
        #expect(News.friends(all, said: &said, now: at(20, 15, 1), calendar: calendar)?.title == "Maya, Jo and 1 more are studying")
        #expect(said.notes == 1 && said.friends.count == 3)
    }
    @Test func threeNotesADayAndNoneAtNight() {
        var said = News.Said()
        let went = ["A", "B", "C", "D"].compactMap { News.friends([person($0, "Bio", since: at(20, 15))], said: &said, now: at(20, 15, 1), calendar: calendar) }
        #expect(went.count == 3)
        var fresh = News.Said()
        for t in [at(20, 23, 30), at(20, 2), at(20, 7, 59)] { #expect(News.friends([person("Maya", "Bio", since: t)], said: &fresh, now: t, calendar: calendar) == nil) }
        #expect(fresh.friends.isEmpty, "Not used up by a note that never went out")
    }
    @Test func whatTheySawOrIsOldIsntNews() {
        var said = News.Said()
        News.seen([person("Maya", "Bio", since: at(20, 15))], said: &said, now: at(20, 15, 5), calendar: calendar)
        #expect(News.friends([person("Maya", "Bio", since: at(20, 15))], said: &said, now: at(20, 15, 30), calendar: calendar) == nil)
        #expect(News.friends([person("Jo", "Bio", since: at(20, 9))], said: &said, now: at(20, 15), calendar: calendar) == nil)
    }

    private func race(_ score: [Int]?, mine: Race.Mine = .in, under: String = "Week 2, 3 days left", counts: Bool = true) -> Race {
        let school = { (n: String) in Race.School(id: n, name: n, fill: [], ink: [], terms: []) }, part = Race.Part(heading: "", under: under, score: score, minutes: 0, share: 0)
        return Race(phase: "on", season: "", starts: "", ends: "", schools: [school("UC Berkeley"), school("Stanford")], week: part, whole: part, waiting: [], weeks: [], won: [0, 0], others: [], mine: mine, school: "UC Berkeley", counts: counts)
    }
    @Test func landOnlyWhileBehind() {
        var said = News.Said()
        let n = News.land(race([171, 188]), said: &said, now: at(20, 16), calendar: calendar)
        #expect(n?.title == "Stanford is coming for your land" && n?.body == "They’re 17 hours ahead this week with 3 days left. Whoever wins the week moves the border. Go study.")
        #expect(News.land(race([171, 190]), said: &said, now: at(20, 20), calendar: calendar) == nil, "Once a day")
        for r in [race([188, 171]), race([5, 5]), race(nil), race([1, 9], mine: .none), race([1, 9], mine: .soon), race([1, 9], counts: false)] { var s = News.Said(); #expect(News.land(r, said: &s, now: at(20, 16), calendar: calendar) == nil) }
        var s = News.Said()
        #expect(News.land(race([1, 2], under: "Week 2, last day"), said: &s, now: at(20, 16), calendar: calendar)?.body.hasPrefix("They’re 1 hour ahead this week, and it’s the last day.") == true)
    }
}
