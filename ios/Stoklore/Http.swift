import Foundation

/// The app's only way out to the network - the same allowlist, headers and log as Android's Http.java.
/// HTTPS only; any other host is refused (and logged as refused).
enum Http {
    // keep equal to mobile/src/com/stoklore/app/Http.java HOSTS (minus GitHub: the App Store build has no
    // update check) - mobile/check.mjs compares them
    static let hosts: Set<String> = [
        "etmarketsapis.indiatimes.com", "etsearch.indiatimes.com", "priceapi.moneycontrol.com",
        "economictimes.indiatimes.com",
        "www.screener.in",
        "portal.amfiindia.com", "api.mfapi.in",
        "www.amfiindia.com", "staticassets.zerodha.com",
        "api.dhan.co",
    ]

    struct Res { let status: Int; let body: String } // status 0 = failed (body = why)

    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral // no cookies or cache kept between requests
        c.timeoutIntervalForRequest = 20
        return URLSession(configuration: c)
    }()

    static func get(_ url: String, headers: [String: String] = [:], src: String = "app", done: @escaping (Res) -> Void) {
        guard let u = URL(string: url), let host = u.host else { return done(Res(status: 0, body: "bad URL")) }
        guard u.scheme == "https", hosts.contains(host) else {
            note(host: host, status: -1, src: src)
            return done(Res(status: 0, body: "host not allowed: \(host)"))
        }
        var r = URLRequest(url: u)
        r.setValue("application/json, text/javascript, */*; q=0.01", forHTTPHeaderField: "Accept")
        // each feed is the one its own site's pages call, so send that site as the referrer
        let site = host.hasSuffix("moneycontrol.com") ? "https://www.moneycontrol.com"
            : host.hasSuffix("screener.in") ? "https://www.screener.in"
            : host.hasSuffix("indiatimes.com") ? "https://economictimes.indiatimes.com" : nil
        if let s = site { r.setValue(s, forHTTPHeaderField: "Origin"); r.setValue(s + "/", forHTTPHeaderField: "Referer") }
        r.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148", forHTTPHeaderField: "User-Agent")
        for (k, v) in headers { r.setValue(v, forHTTPHeaderField: k) }
        session.dataTask(with: r) { data, resp, err in
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            note(host: host, status: err == nil ? status : 0, src: src)
            if let err = err { return done(Res(status: 0, body: err.localizedDescription)) }
            done(Res(status: status, body: status == 200 ? String(decoding: data ?? Data(), as: UTF8.self) : ""))
        }.resume()
    }

    // ---- network log: host, time, status, source - never a path or query; newest 400 ----
    static var logDir: URL?
    private static let logQueue = DispatchQueue(label: "stoklore.netlog")
    static let maxLog = 400

    static func note(host: String, status: Int, src: String) {
        guard let dir = logDir else { return }
        let line = "\(Int(Date().timeIntervalSince1970 * 1000))\t\(host.replacingOccurrences(of: "\t", with: ""))\t\(status)\t\(src)"
        logQueue.async {
            let f = dir.appendingPathComponent("netlog.tsv")
            var lines = (try? String(contentsOf: f, encoding: .utf8))?.split(separator: "\n").map(String.init) ?? []
            lines.append(line)
            if lines.count > maxLog { lines = Array(lines.suffix(maxLog)) }
            try? (lines.joined(separator: "\n") + "\n").write(to: f, atomically: true, encoding: .utf8)
        }
    }

    /// The log as JSON for the privacy screen: [{t, host, status, src}].
    static func readLog() -> String {
        guard let dir = logDir, let s = try? String(contentsOf: dir.appendingPathComponent("netlog.tsv"), encoding: .utf8) else { return "[]" }
        let items: [[String: Any]] = s.split(separator: "\n").compactMap { l in
            let f = l.split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
            guard f.count == 4, let t = Int(f[0]), let st = Int(f[2]) else { return nil }
            return ["t": t, "host": f[1], "status": st, "src": f[3]]
        }
        return Bridge.json(items)
    }
}
