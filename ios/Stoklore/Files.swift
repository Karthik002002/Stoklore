import Foundation

/// The app's private files - the same names as Android: portfolio.json (the page's), portfolio_state.json (the
/// background check's), netlog.tsv (Http's log). In Application Support, excluded from iCloud backup: the app
/// has its own (encrypted) backups and keeps data on the phone.
enum Files {
    static let portfolio = "portfolio.json", state = "portfolio_state.json"
    static let readable: Set<String> = [portfolio, state]

    static let dir: URL = {
        var d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Stoklore", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        var v = URLResourceValues(); v.isExcludedFromBackup = true
        try? d.setResourceValues(v)
        return d
    }()

    static func read(_ name: String) -> String {
        guard let s = try? String(contentsOf: dir.appendingPathComponent(name), encoding: .utf8), !s.isEmpty else { return "{}" }
        return s
    }

    /// Atomic write (a crash mid-save never leaves half a portfolio).
    static func write(_ name: String, _ text: String) throws {
        try text.write(to: dir.appendingPathComponent(name), atomically: true, encoding: .utf8)
    }

    static func eraseAll() {
        for n in [portfolio, state, "netlog.tsv"] { try? FileManager.default.removeItem(at: dir.appendingPathComponent(n)) }
    }
}
