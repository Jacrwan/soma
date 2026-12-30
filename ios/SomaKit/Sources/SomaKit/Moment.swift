import Foundation

/// Times as the website writes and reads them.
public enum Moment {
    /// `new Date(x).toISOString()`: UTC, always three decimals.
    public static func iso(_ date: Date) -> String {
        let ms = Int64((date.timeIntervalSince1970 * 1000).rounded(.down))
        var c = Calendar(identifier: .gregorian); c.timeZone = .gmt
        let p = c.dateComponents([.year, .month, .day, .hour, .minute, .second], from: Date(timeIntervalSince1970: Double(ms / 1000)))
        return String(format: "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ", p.year!, p.month!, p.day!, p.hour!, p.minute!, p.second!, Int(ms % 1000))
    }

    /// Whole milliseconds, which is all the website keeps. A session's id is made from its
    /// start, so the phone and the website have to round it the same way.
    public static func now() -> Date { trim(Date()) }
    public static func trim(_ date: Date) -> Date { Date(timeIntervalSince1970: (date.timeIntervalSince1970 * 1000).rounded(.down) / 1000) }

    /// A moment from the database. Any number of decimals; no zone means UTC (as `utcIso` on the website).
    public static func parse(_ text: String) -> Date? {
        guard let m = text.wholeMatch(of: /(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?(Z|[+-]\d\d(?::?\d\d)?)?/) else { return nil }
        var c = DateComponents(); c.timeZone = .gmt
        c.year = Int(m.1); c.month = Int(m.2); c.day = Int(m.3); c.hour = Int(m.4); c.minute = Int(m.5); c.second = m.6.flatMap { Int($0) } ?? 0
        var utc = Calendar(identifier: .gregorian); utc.timeZone = .gmt
        guard let whole = utc.date(from: c) else { return nil }
        let ms = m.7.flatMap { Double("0.\($0)") }.map { ($0 * 1000).rounded(.down) / 1000 } ?? 0
        var offset = 0
        if let z = m.8, z != "Z" {
            let digits = z.dropFirst().filter(\.isNumber)
            offset = (Int(digits.prefix(2)) ?? 0) * 3600 + (Int(digits.dropFirst(2)) ?? 0) * 60
            if z.first == "-" { offset = -offset }
        }
        return whole.addingTimeInterval(ms - Double(offset))
    }

    /// "YYYY-MM-DD" on the student's own calendar.
    public static func day(_ date: Date, calendar: Calendar = .current) -> String {
        var g = Calendar(identifier: .gregorian); g.timeZone = calendar.timeZone
        let c = g.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    /// Noon of a "YYYY-MM-DD", safe on days the clocks change.
    public static func noon(of day: String, calendar: Calendar = .current) -> Date? {
        let p = day.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        var g = Calendar(identifier: .gregorian); g.timeZone = calendar.timeZone
        return g.date(from: DateComponents(year: p[0], month: p[1], day: p[2], hour: 12))
    }
}

/// Lengths of time as Soma says them.
public enum Length {
    /// 1:02:09 or 47:12, for the running clock.
    public static func clock(_ seconds: Int) -> String {
        let s = max(0, seconds), h = s / 3600
        return h > 0 ? String(format: "%d:%02d:%02d", h, s / 60 % 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
    }
    /// 3h 32m, 45m, 2h.
    public static func short(minutes: Int) -> String {
        let h = minutes / 60, m = minutes % 60
        return h == 0 ? "\(m)m" : m == 0 ? "\(h)h" : "\(h)h \(m)m"
    }
    /// The same, said out loud by VoiceOver.
    public static func spoken(minutes: Int) -> String {
        let h = minutes / 60, m = minutes % 60
        let hours = h == 0 ? nil : "\(h) hour\(h == 1 ? "" : "s")", mins = m == 0 && h > 0 ? nil : "\(m) minute\(m == 1 ? "" : "s")"
        return [hours, mins].compactMap { $0 }.joined(separator: " ")
    }
}
