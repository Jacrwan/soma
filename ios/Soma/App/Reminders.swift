import Foundation
import Observation
import SomaKit
import UserNotifications

/// Nudges for study blocks, set on this phone from the plan it last read. Nothing is sent from anywhere.
@MainActor @Observable final class Reminders {
    /// Minutes before a block, or nil for none.
    private(set) var lead: Int? = UserDefaults.standard.object(forKey: "reminders.lead") as? Int
    @ObservationIgnored private let real: Bool
    nonisolated private static let prefix = "block."

    /// The made-up student never sets one.
    init(real: Bool) { self.real = real }

    /// False when the phone doesn't allow it.
    func set(_ minutes: Int?) async -> Bool {
        if minutes != nil, real {
            let allowed = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
            guard allowed else { save(nil); return false }
        }
        save(minutes)
        return true
    }
    private func save(_ m: Int?) { lead = m; UserDefaults.standard.set(m, forKey: "reminders.lead") }

    /// What should ring, soonest first. iOS keeps 64 at most.
    nonisolated static func due(_ plan: Plan?, lead: Int, now: Date = Date()) -> [(id: String, at: Date, block: PlanBlock)] {
        (plan?.days ?? []).flatMap(\.blocks).compactMap { b in
            guard !b.event, !b.done, let s = b.start else { return nil }
            let at = s.addingTimeInterval(Double(-lead * 60))
            return at > now ? (prefix + b.id, at, b) : nil
        }.sorted { $0.1 < $1.1 }.prefix(50).map { $0 }
    }

    /// Called whenever the plan was read, so a block that moved rings at its new time.
    func plan(_ plan: Plan?) {
        guard real else { return }
        let center = UNUserNotificationCenter.current(), lead = lead, wanted = lead.map { Self.due(plan, lead: $0) } ?? []
        Task {
            let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(Self.prefix) }
            center.removePendingNotificationRequests(withIdentifiers: old)
            for w in wanted {
                let c = UNMutableNotificationContent()
                c.title = w.block.title; c.sound = .default; c.threadIdentifier = "plan"
                c.body = "\(lead == 0 ? "Starting now" : "Starts at \(Say.clock(w.block.start!))"), \(Length.short(minutes: w.block.minutes))\(w.block.detail.isEmpty ? "" : " of \(w.block.subject)")"
                let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: w.at)
                try? await center.add(UNNotificationRequest(identifier: w.id, content: c, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
            }
        }
    }
    /// Signed out: nothing of theirs rings.
    func clear() { save(nil); plan(nil) }
}
