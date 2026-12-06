import LocalAuthentication
import UIKit
import UniformTypeIdentifiers
import UserNotifications
import WebKit

/// `window.Native` for the shared web app - the same 38 methods as Android's MainActivity, so the page runs
/// unchanged. Android's bridge is synchronous; WKWebView's isn't, so every call goes through prompt():
/// the shim calls prompt("stoklore:{m, a}") and WebViewController answers with this method's JSON result. Calls
/// that take time (network, pickers, Face ID) answer at once and call the page back (window.onNative,
/// onPicked, onExported, onBackupFolder, onLockState, onNotifyState), exactly like Android.
final class Bridge: NSObject, WKScriptMessageHandler, UIDocumentPickerDelegate {
    static let prefix = "stoklore:"
    static let methods = ["lastCrash", "lockState", "setLock", "pickFile", "downloadUpdate", "get", "setBroker", "brokerState", "brokerHoldings",
                          "open", "openDhan", "setBars", "setTextZoom", "version", "readFile", "savePortfolio", "checkNow", "checkAlerts", "testAlerts",
                          "batteryState", "notifyState", "requestNotify", "openBattery", "pickBackupFolder", "backupFolder", "forgetBackupFolder",
                          "writeBackup", "setBackupPass", "backupSealed", "sealBackup", "openBackup", "store", "netLog", "eraseAll", "backupAt", "exportFile"]
    static var shim: String {
        """
        (() => {
          const call = (m, a) => { const r = prompt('\(prefix)' + JSON.stringify({ m, a })); return r == null || r === '' ? undefined : JSON.parse(r) }
          window.Native = Object.fromEntries(\(json(methods)).map((m) => [m, (...a) => call(m, a)]))
          // page errors and console output go to the app's log (Xcode console / `simctl launch --console-pty`)
          const log = (k, x) => { try { window.webkit.messageHandlers.native.postMessage('log:' + k + ' ' + x) } catch {} }
          window.addEventListener('error', (e) => log('error', `${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`))
          window.addEventListener('unhandledrejection', (e) => log('rejection', e.reason && (e.reason.stack || e.reason.message) || e.reason))
          for (const k of ['log', 'warn', 'error']) { const f = console[k]; console[k] = (...a) => { log(k, a.map(String).join(' ')); f.apply(console, a) } }
        })()
        """
    }

    private weak var host: WebViewController?
    private var notify = "off"
    private let prefs = UserDefaults.standard
    init(host: WebViewController) {
        self.host = host
        super.init()
        refreshNotify()
    }

    static func json(_ v: Any?) -> String {
        guard let v = v else { return "null" }
        if let s = v as? String, let d = try? JSONSerialization.data(withJSONObject: s, options: .fragmentsAllowed) { return String(decoding: d, as: UTF8.self) }
        if JSONSerialization.isValidJSONObject(v), let d = try? JSONSerialization.data(withJSONObject: v) { return String(decoding: d, as: UTF8.self) }
        if let b = v as? Bool { return b ? "true" : "false" }
        if let n = v as? NSNumber { return n.stringValue }
        return "null"
    }
    private func q(_ s: String) -> String { Bridge.json(s) }
    private func js(_ code: String) { host?.js(code) }
    private func ui(_ f: @escaping () -> Void) { DispatchQueue.main.async(execute: f) }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let s = message.body as? String else { return }
        if s.hasPrefix("log:") { NSLog("[page] %@", String(s.dropFirst(4))); return }
        _ = call(s)
    }

    /// One call from the page: {"m": name, "a": [args]} -> its result as JSON.
    func call(_ body: String) -> String {
        guard let o = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any], let m = o["m"] as? String else { return "null" }
        let a = o["a"] as? [Any] ?? []
        let s = { (i: Int) -> String in a.count > i ? (a[i] as? String ?? (a[i] as? NSNumber)?.stringValue ?? "") : "" }
        let b = { (i: Int) -> Bool in a.count > i ? (a[i] as? Bool ?? false) : false }
        switch m {
        case "lastCrash": return q("")
        case "version": return q(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
        case "store": return q("appstore") // updates come from the App Store; the page never checks GitHub
        case "downloadUpdate": return q("updates come from the App Store")
        case "batteryState": return q("ok") // iOS has no battery-optimisation switch for apps
        case "readFile": return q(Files.readable.contains(s(0)) ? Files.read(s(0)) : "{}")
        case "savePortfolio":
            guard (try? JSONSerialization.jsonObject(with: Data(s(0).utf8))) != nil else { return q("not JSON") }
            do { try Files.write(Files.portfolio, s(0)); return q("") } catch { return q(error.localizedDescription) }
        case "netLog": return q(Http.readLog())
        case "get":
            let id = s(0)
            Http.get(s(1)) { r in self.js("window.onNative(\(self.q(id)),\(r.status),\(self.q(r.body)))") }
            return "null"
        // ---- broker sync: the user's own token, in the Keychain, only ever sent to the broker ----
        case "setBroker":
            if s(0).trimmingCharacters(in: .whitespaces).isEmpty { Keychain.set("dhan", nil); Keychain.set("dhanClient", nil) }
            else { Keychain.set("dhan", Data(s(0).trimmingCharacters(in: .whitespaces).utf8)); Keychain.set("dhanClient", Data(s(1).utf8)) }
            return "null"
        case "brokerState": return q(Keychain.get("dhan") != nil ? "dhan" : "")
        case "brokerHoldings":
            let id = s(0)
            guard let tok = Keychain.get("dhan").map({ String(decoding: $0, as: UTF8.self) }) else {
                js("window.onNative(\(q(id)),0,\(q("no token")))"); return "null"
            }
            var h = ["access-token": tok, "Content-Type": "application/json"]
            if let c = Keychain.get("dhanClient").map({ String(decoding: $0, as: UTF8.self) }), !c.isEmpty { h["client-id"] = c }
            Http.get("https://api.dhan.co/v2/holdings", headers: h) { r in self.js("window.onNative(\(self.q(id)),\(r.status),\(self.q(r.body)))") }
            return "null"
        // ---- opening things ----
        case "open":
            if let u = URL(string: s(1)) { ui { UIApplication.shared.open(u) } }
            return "null"
        case "openDhan":
            UIPasteboard.general.string = s(0)
            let web = URL(string: s(1)), app = URL(string: "dhan://Login")
            ui {
                if let app = app, UIApplication.shared.canOpenURL(app) { UIApplication.shared.open(app) } else if let w = web { UIApplication.shared.open(w) }
            }
            return "null"
        case "openBattery":
            if let u = URL(string: UIApplication.openSettingsURLString) { ui { UIApplication.shared.open(u) } }
            return "null"
        case "setBars":
            let hex = s(0), light = b(1)
            ui { if let c = UIColor(hex: hex) { self.host?.setBars(c, light: light) } }
            return "null"
        case "setTextZoom":
            let pct = Double(s(0)) ?? 100
            ui { self.host?.web.pageZoom = CGFloat(pct / 100) }
            return "null"
        // ---- notifications ----
        case "notifyState": return q(notify)
        case "requestNotify":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in self.refreshNotify(tell: true) }
            return "null"
        // ---- the background check, alerts, widgets: phase 2 on iOS ----
        case "checkAlerts": return "null"
        case "checkNow": js("window.onCheckNow && window.onCheckNow('not on iPhone yet')"); return "null"
        case "testAlerts": js("window.onTestAlerts && window.onTestAlerts(\(q("{\"error\":\"Alert test is not on iPhone yet\"}")))"); return "null"
        // ---- app lock (Face ID / Touch ID / passcode) ----
        case "lockState":
            return q(!LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) ? "unavailable" : prefs.bool(forKey: "lock") ? "on" : "off")
        case "setLock":
            let on = b(0)
            LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: on ? "Turn on the app lock" : "Turn off the app lock") { ok, _ in
                if ok { self.prefs.set(on, forKey: "lock") }
                self.js("window.onLockState && window.onLockState()")
            }
            return "null"
        // ---- backups: encryption (Seal, same format as Android), the auto-backup folder ----
        case "setBackupPass":
            if s(0).isEmpty { Keychain.set("bkKey", nil); Keychain.set("bkSalt", nil); return q("") }
            let salt = Seal.salt()
            guard let key = Seal.key(s(0), salt: salt) else { return q("key derivation failed") }
            Keychain.set("bkKey", key); Keychain.set("bkSalt", salt)
            return q("")
        case "backupSealed": return Bridge.json(Keychain.get("bkKey") != nil)
        case "sealBackup":
            guard let k = Keychain.get("bkKey"), let salt = Keychain.get("bkSalt") else { return q(s(0)) }
            return q(Seal.seal(s(0), key: k, salt: salt) ?? "") // "" = never fall back to writing it in the clear
        case "openBackup": return q(Seal.open(s(0), pass: s(1)) ?? "")
        case "backupFolder": return q(BackupFolder.name() ?? "")
        case "forgetBackupFolder": BackupFolder.forget(); return "null"
        case "backupAt": return Bridge.json(prefs.double(forKey: "backupAt"))
        case "writeBackup":
            let err = BackupFolder.write(s(0), day: s(1))
            if err.isEmpty { prefs.set(Date().timeIntervalSince1970 * 1000, forKey: "backupAt") }
            return q(err)
        case "pickBackupFolder": ui { self.present(.folder) }; return "null"
        case "pickFile": pickId = s(0); ui { self.present(.file) }; return "null"
        case "exportFile":
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(s(0).isEmpty ? "stoklore.json" : (s(0) as NSString).lastPathComponent)
            do { try s(1).write(to: url, atomically: true, encoding: .utf8) } catch { js("window.onExported && window.onExported(false)"); return "null" }
            ui { self.present(.export(url)) }
            return "null"
        case "eraseAll":
            Files.eraseAll(); Keychain.eraseAll(); BackupFolder.forget()
            for k in ["lock", "backupAt"] { prefs.removeObject(forKey: k) }
            return q("")
        default: return "null"
        }
    }

    private func refreshNotify(tell: Bool = false) {
        UNUserNotificationCenter.current().getNotificationSettings { st in
            self.notify = st.authorizationStatus == .authorized || st.authorizationStatus == .provisional ? "on" : "off"
            if tell { self.js("window.onNotifyState && window.onNotifyState()") }
        }
    }

    // ---- the document pickers: a file to import, a backup to export, the auto-backup folder ----
    private enum Pick { case file, folder, export(URL) }
    private var mode: Pick = .file
    private var pickId = ""
    private func present(_ m: Pick) {
        mode = m
        let p: UIDocumentPickerViewController
        switch m {
        case .file: p = UIDocumentPickerViewController(forOpeningContentTypes: [.data], asCopy: true)
        case .folder: p = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
        case .export(let url): p = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
        }
        p.delegate = self
        host?.present(p, animated: true)
    }
    func documentPicker(_ c: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let url = urls.first else { return documentPickerWasCancelled(c) }
        switch mode {
        case .file:
            let id = pickId
            guard let d = try? Data(contentsOf: url) else { return js("window.onPicked(\(q(id)),null,null,\(q("Could not read the file")))") }
            js("window.onPicked(\(q(id)),\(q(url.lastPathComponent)),\(q(d.base64EncodedString())),null)")
        case .folder:
            let name = BackupFolder.remember(url)
            js("window.onBackupFolder && window.onBackupFolder(\(q(name ?? "")),\(BackupFolder.existing().map { q($0) } ?? "null"))")
        case .export: js("window.onExported && window.onExported(true)")
        }
    }
    func documentPickerWasCancelled(_ c: UIDocumentPickerViewController) {
        switch mode {
        case .file: js("window.onPicked(\(q(pickId)),null,null,null)")
        case .folder: js("window.onBackupFolder && window.onBackupFolder('',null)")
        case .export: js("window.onExported && window.onExported(false)")
        }
    }
}

/// The auto-backup folder the user picked (e.g. iCloud Drive or On My iPhone / Stoklore): kept as a
/// security-scoped bookmark; stoklore-backup.json is replaced on every change, plus a dated copy (7 kept).
enum BackupFolder {
    private static let key = "backupFolder", file = "stoklore-backup.json", keepDays = 7

    static func remember(_ url: URL) -> String? {
        guard url.startAccessingSecurityScopedResource() else { return nil }
        defer { url.stopAccessingSecurityScopedResource() }
        guard let bm = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) else { return nil }
        UserDefaults.standard.set(bm, forKey: key)
        return url.lastPathComponent
    }
    static func forget() { UserDefaults.standard.removeObject(forKey: key) }

    private static func folder() -> URL? {
        guard let bm = UserDefaults.standard.data(forKey: key) else { return nil }
        var stale = false
        return try? URL(resolvingBookmarkData: bm, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
    }
    static func name() -> String? { folder()?.lastPathComponent }

    static func existing() -> String? {
        guard let f = folder(), f.startAccessingSecurityScopedResource() else { return nil }
        defer { f.stopAccessingSecurityScopedResource() }
        return try? String(contentsOf: f.appendingPathComponent(file), encoding: .utf8)
    }

    static func write(_ text: String, day: String) -> String {
        guard let f = folder() else { return "no folder" }
        guard f.startAccessingSecurityScopedResource() else { return "folder access lost - pick it again" }
        defer { f.stopAccessingSecurityScopedResource() }
        do {
            _ = try JSONSerialization.jsonObject(with: Data(text.utf8)) // only ever a JSON backup
            try text.write(to: f.appendingPathComponent(file), atomically: true, encoding: .utf8)
            if day.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil {
                try text.write(to: f.appendingPathComponent("stoklore-backup-\(day).json"), atomically: true, encoding: .utf8)
                let dated = (try FileManager.default.contentsOfDirectory(atPath: f.path))
                    .filter { $0.range(of: #"^stoklore-backup-\d{4}-\d{2}-\d{2}\.json$"#, options: .regularExpression) != nil }.sorted(by: >)
                for old in dated.dropFirst(keepDays) { try? FileManager.default.removeItem(at: f.appendingPathComponent(old)) }
            }
            return ""
        } catch { return error.localizedDescription }
    }
}

extension UIColor {
    convenience init?(hex: String) {
        var h = hex.trimmingCharacters(in: .whitespaces)
        if h.hasPrefix("#") { h.removeFirst() }
        guard h.count == 6, let v = UInt32(h, radix: 16) else { return nil }
        self.init(red: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255, blue: CGFloat(v & 0xff) / 255, alpha: 1)
    }
}
