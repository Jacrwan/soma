import Foundation
import Testing
@testable import SomaKit

private let course = Course(id: "5b0d7c1e-2f3a-4b6c-8d9e-0a1b2c3d4e5f", name: "CS 61B", color: "#42a5f5")
private func at(_ iso: String) -> Date { Moment.parse(iso)! }
private let start = at("2027-02-05T18:04:09.037Z")

struct FocusTests {
    /// Made with the website's own code. A different id would save one session twice, and leave it out of the school race.
    @Test func idsMatchTheWebsite() {
        #expect(FocusSession.id(courseId: course.id, startedAt: start) == "f42eac2d-8400-5a4c-a325-9dbbae7551d8")
        #expect(FocusSession.id(courseId: "course-é", startedAt: at("2026-12-29T10:00:00.000Z")) == "c32d641b-22e0-5447-abe7-92ce0016223b")
    }

    @Test func pausesDoNotCount() {
        var s = FocusSession(course: course, task: "Project 2", at: start)
        #expect(s.elapsed(at: start + 90) == 90)
        s.pause(at: start + 600)
        #expect(s.elapsed(at: start + 5000) == 600)
        s.resume(at: start + 900)
        #expect(s.elapsed(at: start + 1000) == 700)
        let row = s.finished(userId: "u", at: start + 1500)
        #expect(row.duration_seconds == 1200)
        #expect(row.pauses == [[600, 900]])
        #expect(row.start_time == "2027-02-05T18:04:09.037Z" && row.end_time == "2027-02-05T18:29:09.037Z")
    }

    @Test func aShortPauseIsNotRecordedAndAnOpenOneRunsToTheEnd() {
        var s = FocusSession(course: course, task: "", at: start)
        s.pause(at: start + 100); s.resume(at: start + 120); s.pause(at: start + 200)
        let row = s.finished(userId: "u", at: start + 260)
        #expect(row.pauses == [[200, 260]] && row.duration_seconds == 180 && row.task_text == nil)
    }

    @Test func aPauseLeftForHalfAnHourEndsWhereItBegan() {
        var s = FocusSession(course: course, task: "x", at: start)
        s.pause(at: start + 300)
        #expect(s.abandoned(at: start + 300 + 1799) == nil)
        #expect(s.abandoned(at: start + 300 + 1800) == start + 300)
        #expect(s.finished(userId: "u", at: start + 300).duration_seconds == 300)
        #expect(s.finished(userId: "u", at: start + 300).pauses == nil)
    }

    @Test func theDayIsTheStudentsOwn() {
        var pacific = Calendar(identifier: .gregorian); pacific.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        let late = FocusSession(course: course, task: "x", at: at("2027-02-06T07:30:00Z"))
        #expect(late.finished(userId: "u", at: at("2027-02-06T08:30:00Z"), calendar: pacific).date == "2027-02-05")
    }

    @Test func aClockSetBackNeverCountsDown() {
        let s = FocusSession(course: course, task: "x", at: start)
        #expect(s.elapsed(at: start - 500) == 0)
        #expect(s.finished(userId: "u", at: start - 500).end_time == Moment.iso(start))
    }

    // MARK: Two devices

    private func shared(_ s: FocusSession) -> ActiveTimerRow { s.row(userId: "u", now: start) }
    private func known(_ s: FocusSession) -> FocusSession { var s = s; s.synced = true; s.seen = true; return s }

    @Test func pausedOnTheWebsite() {
        let mine = known(FocusSession(course: course, task: "x", at: start))
        var there = mine; there.pause(at: start + 60)
        guard case .replaced(let now) = mine.reconcile(with: shared(there)) else { Issue.record("not followed"); return }
        #expect(now.isPaused && now.elapsed(at: start + 500) == 60 && now.pausedSince == start + 60)
        there.resume(at: start + 100)
        guard case .replaced(let on) = now.reconcile(with: shared(there)) else { Issue.record("not followed"); return }
        #expect(!on.isPaused && on.elapsed(at: start + 160) == 120 && on.pauses == [.init(from: start + 60, to: start + 100)])
        #expect(on.reconcile(with: shared(there)) == .keep)
    }

    @Test func aPauseThatNeverArrivedIsSentAgain() {
        var mine = known(FocusSession(course: course, task: "x", at: start))
        let old = shared(mine)
        mine.pause(at: start + 60)
        #expect(mine.reconcile(with: old) == .sendAgain)
        #expect(FocusSession(course: course, task: "x", at: start).reconcile(with: nil) == .sendAgain)
    }

    @Test func stoppedOrReplacedElsewhere() {
        let mine = known(FocusSession(course: course, task: "x", at: start))
        #expect(mine.reconcile(with: nil) == .stoppedElsewhere)
        let other = FocusSession(course: Course(id: "b", name: "Math 54", color: "#42a5f5"), task: "Set 5", at: start + 40)
        guard case .replaced(let now) = mine.reconcile(with: shared(other)) else { Issue.record("not replaced"); return }
        #expect(now.course.name == "Math 54" && now.task == "Set 5" && now.elapsed(at: start + 50) == 10)
    }

    @Test func theSharedRowReadsBackAsTheDatabaseWritesIt() throws {
        let json = #"[{"user_id":"u","subject_id":"a","subject_name":null,"task_text":null,"session_start_time":"2027-02-05T18:04:09.037+00:00","start_time":"2027-02-05 10:05:09.5-08:00","accumulated_seconds":61,"is_paused":true,"updated_at":null}]"#
        let row = try JSONDecoder().decode([ActiveTimerRow].self, from: Data(json.utf8))[0]
        #expect(row.sessionStart == start && row.changedAt == at("2027-02-05T18:05:09.500Z"))
        let sent = try JSONSerialization.jsonObject(with: JSONEncoder().encode(row)) as! [String: Any]
        #expect(sent["task_text"] is NSNull && sent["session_start_time"] as? String == "2027-02-05T18:04:09.037Z")
    }
}
