import LocalAuthentication
import UIKit
import WebKit

/// Hosts the shared web app. The WebView sits inside the safe area; the view behind it takes the theme's bar
/// colour (Native.setBars), which is what shows under the status bar and the home indicator - the same
/// arrangement as Android's edge-to-edge frame.
final class WebViewController: UIViewController, WKUIDelegate, WKNavigationDelegate {
    private(set) var web: WKWebView!
    private var bridge: Bridge!
    private var lightBars = false

    override var preferredStatusBarStyle: UIStatusBarStyle { lightBars ? .darkContent : .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0x10 / 255, green: 0x13 / 255, blue: 0x16 / 255, alpha: 1)
        let config = WKWebViewConfiguration()
        bridge = Bridge(host: self)
        config.userContentController.addUserScript(WKUserScript(source: Bridge.shim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(bridge, name: "native") // async calls (fire and forget)
        web = WKWebView(frame: .zero, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = view.backgroundColor
        web.scrollView.backgroundColor = view.backgroundColor
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsBackForwardNavigationGestures = false
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true } // Safari > Develop > Simulator
        #endif
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
        ])
        Http.logDir = Files.dir
        NotificationCenter.default.addObserver(self, selector: #selector(wentAway), name: UIScene.didEnterBackgroundNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(cameBack), name: UIScene.willEnterForegroundNotification, object: nil)
        if UserDefaults.standard.bool(forKey: "lock") { web.isHidden = true }
        guard let assets = Bundle.main.url(forResource: "assets", withExtension: nil) else { return }
        web.loadFileURL(assets.appendingPathComponent("index.html"), allowingReadAccessTo: assets)
    }

    // ---- app lock: Face ID / Touch ID / passcode at launch and after 30 seconds away (as on Android) ----
    private var awayAt: Date?
    private var unlocking = false
    override func viewDidAppear(_ animated: Bool) { super.viewDidAppear(animated); if web.isHidden { unlock() } }
    @objc private func wentAway() { awayAt = Date(); if UserDefaults.standard.bool(forKey: "lock") { web.isHidden = true } }
    @objc private func cameBack() {
        guard UserDefaults.standard.bool(forKey: "lock") else { web.isHidden = false; return }
        if let t = awayAt, Date().timeIntervalSince(t) < 30 { web.isHidden = false; return }
        unlock()
    }
    private func unlock() {
        guard !unlocking else { return }
        unlocking = true
        LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock Stoklore") { ok, _ in
            DispatchQueue.main.async {
                self.unlocking = false
                if ok { self.web.isHidden = false } else { self.unlock() }
            }
        }
    }

    /// The colour behind the bars and the status bar text colour (dark text on a light bar).
    func setBars(_ color: UIColor, light: Bool) {
        view.backgroundColor = color
        web.backgroundColor = color
        lightBars = light
        setNeedsStatusBarAppearanceUpdate()
    }

    func js(_ code: String) {
        DispatchQueue.main.async { self.web.evaluateJavaScript(code, completionHandler: nil) }
    }

    // ---- the synchronous half of the bridge: JS prompt("stoklore:{...}") -> the method's answer ----
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        if prompt.hasPrefix(Bridge.prefix) { completionHandler(bridge.call(String(prompt.dropFirst(Bridge.prefix.count)))); return }
        completionHandler(nil)
    }

    // plain alert() / confirm() from the page, shown natively (the page rarely uses them)
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(a, animated: true)
    }

    /// Links out of the app (TradingView, filings, Screener...) open in Safari / their app; the app itself only
    /// ever shows its own bundled pages. Web-view loads of other sites (Google Fonts) are logged like requests.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.isFileURL || url.scheme == "about" { return decisionHandler(.allow) }
        if action.targetFrame?.isMainFrame ?? true { UIApplication.shared.open(url); return decisionHandler(.cancel) }
        if let h = url.host { Http.note(host: h, status: -2, src: "app") }
        decisionHandler(.allow)
    }
}
