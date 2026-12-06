# Stoklore for iPhone and iPad

The same app as Android: the screens and logic are the **shared web app in `../mobile/assets`**, bundled as the
`assets` folder. Only the native shell is iOS-specific.

| File | Role |
|---|---|
| `Stoklore/AppDelegate.swift` | Starts the one screen |
| `Stoklore/WebViewController.swift` | The WKWebView in the safe area, with the theme colour behind the bars; the app lock (Face ID / Touch ID / passcode) at launch and after 30 s away |
| `Stoklore/Bridge.swift` | `window.Native`: the same 38 methods as Android's `MainActivity`. They're synchronous through `prompt()`, so the page runs unchanged. It also holds the document pickers and the auto-backup folder (a security-scoped bookmark) |
| `Stoklore/Http.swift` | The network allowlist, headers and log. `mobile/check.mjs` keeps it equal to Android's, minus GitHub |
| `Stoklore/Seal.swift` | Backup encryption in **the same file format as Android** (cross-tested). Secrets are kept in the Keychain |
| `Stoklore/Files.swift` | `portfolio.json` / `portfolio_state.json` / `netlog.tsv` in Application Support, excluded from iCloud backup |
| `make_project.py` | Writes `Stoklore.xcodeproj`. Re-run it after adding a Swift file |

**On a real iPhone:** a Simulator build never runs on a phone, and sending a `.app` file to an iPhone only shows a
file preview. To install it:
1. Add your Apple ID in Xcode → Settings → Accounts. A free account installs on your own phone for 7 days; the paid
   Apple Developer Program ($99 a year) adds TestFlight and the App Store.
2. Plug the iPhone in, trust the Mac, and turn on Settings → Privacy & Security → Developer Mode.
3. Run `DEVICE=1 TEAM=<Team ID> ios/build.sh`. It builds a signed app into `mobile/build/ios/device/` and installs it.
4. The first time, trust your developer account on the phone: Settings → General → VPN & Device Management.

**Build:** `ios/build.sh` puts the app in **`mobile/build/ios/Stoklore.app`**, next to Android's
`mobile/build/android/`. Xcode's intermediate files go to `mobile/build/ios/DerivedData`. Use `CONFIG=Release` for a
release build, or open `Stoklore.xcodeproj` in Xcode. `make_icon.swift` regenerates the app icon from Android's
`mobile/icon/launcher.svg`.

**Store build:** `Native.store()` answers `appstore`, so the page never checks GitHub or offers a download (App
Store rules).

**Not on iPhone yet (phase 2):**
- The background check and alerts. iOS decides when background refresh runs, often only a few times a day.
- Notifications sent by the job.
- Home-screen widgets (WidgetKit).
- "Open with Stoklore" / share-to-app.
