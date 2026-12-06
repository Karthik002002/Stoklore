# Stoklore on Google Play: what has to change

Checked 3 Dec 2026 against Google Play's published requirements and the app as it is on `feat/net-worth` (3.5).

**Verdict:** the app can go on Play, and it doesn't need a new tech stack. Five blockers have to be fixed first: the target API, self-updating, the bundle format, signing, and a privacy policy. There are also a few account-side steps. Everything else already meets the rules.

---

## 1. Blockers

### 1.1 Target API level: 34 → 36

- **Rule:** new apps and updates must target **Android 16 (API 36)**. The deadline was 31 Aug 2026, extendable to 1 Nov 2026 ([Google Play](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en), [Android developers](https://developer.android.com/google/play/requirements/target-sdk)).
- **Today:** `AndroidManifest.xml` has `targetSdkVersion="34"`. `build.sh` already compiles against `platforms/android-36/android.jar`, so the toolchain stays the same.
- **Tech stack:** **no change needed.** A WebView with Java is fully supported on Android 16. Targeting 36 changes four behaviours the Java side has to handle (section 2).

### 1.2 The app updates itself (Device and Network Abuse policy)

- **Rule:** an app distributed on Play "may not modify, replace, or update itself using any method other than Google Play's update mechanism" ([policy](https://support.google.com/googleplay/android-developer/answer/9888379?hl=en)). Breaking it can get the app suspended.
- **Today:** the update card (`checkUpdate`, `devBuildCard`), `MainActivity.downloadUpdate` (DownloadManager for the APK) and the job's daily `PortfolioJob.updates` notification all download APKs from GitHub releases.
- **Change:** a **Play build variant** with all of that switched off. Play handles updates there. The GitHub (sideload) build keeps its update card for friends who install the APK directly.

### 1.3 Android App Bundle instead of APK

- **Rule:** new Play apps are uploaded as an **.aab**.
- **Today:** `build.sh` produces `build/android/stoklore.apk` (aapt2 → javac → d8 → apksigner).
- **Change:** add an `.aab` build:
  - link resources with `aapt2 link --proto-format`;
  - lay out the module as `base/` (manifest, dex, res, assets);
  - zip it;
  - run `bundletool build-bundle`, Google's free command-line tool.

  The APK build stays for GitHub.

### 1.4 Signing: debug key → your own upload key + Play App Signing

- **Rule:** Play doesn't accept debug-signed builds.
- **Today:** `build.sh` signs with `~/.android/debug.keystore`.
- **Change:** create an **upload key** (`keytool`). Keep it safe, outside the repo, with a backup. Sign the `.aab` with it and turn on Play App Signing.
- **Consequence for current users:** the Play version and the GitHub APK will have different signatures. Someone on the GitHub version can't update into the Play version in place. They'd **export a backup → uninstall → install from Play → restore**, which the app already supports (Settings → Data & backup, and auto-backup). Say this in the release notes.

### 1.5 Privacy policy and the Data safety form

- **Rule:** a public **privacy policy URL** and an accurate **Data safety** form are required.
- **Today:** neither exists outside the app. The in-app **"What leaves this phone"** screen (`NETWORK`, `NEVER_SENT` in `lib.js`) has the facts.
- **Change:**
  - publish a privacy policy page;
  - fill in Data safety honestly. There's no account and no server, but stock symbols and fund codes go to the price and filings sites, what you type in search goes to the search sites, and the broker token goes only to the broker (if broker sync is used).

---

## 2. What targeting API 36 changes in the app (the Java side)

| # | Change | Why | Work |
|---|---|---|---|
| 1 | **Edge-to-edge insets** | From API 35 the app draws under the status and navigation bars, and `setStatusBarColor` / `setNavigationBarColor` (used by `setBars`) stop working. | Read the system-bar insets in `MainActivity` and pad the WebView by them. Paint the area behind the bars with the theme's top-bar colour, so the top bar, bottom tabs and sheets clear the system bars and gesture area. HTML / CSS unchanged. |
| 2 | **Predictive back** | With API 36 the old `onBackPressed` no longer fires. | Register Android's back callback (`OnBackInvokedCallback`) and route it to the existing `window.onBack()`. The order of back steps (sheet → stock screen → sectors → feed) stays as it is. |
| 3 | **Large screens** | Android 16 ignores portrait-only locks on tablets and foldables. | Check the layout on a wide screen; it is already fluid. |
| 4 | **The target number** | | `targetSdkVersion="36"` in the manifest. |

Already fine on Android 16: notifications (the permission prompt is in place), the background check (JobScheduler), file pickers, biometric app lock. There are no native libraries, so no 16 KB page-size work.

---

## 3. Account and listing steps (no code)

- **Play developer account:** a one-time **$25**, plus identity verification.
- **Closed test first:** new personal accounts (created after 13 Nov 2023) must run a closed test with **at least 12 testers opted in for 14 days in a row** before production access ([Google](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)). The current group of friends plus a couple more covers it. Plan about **3 weeks** to a first public launch.
- **App content declarations,** including the financial features one. Stoklore is a tracker and calculator: no loans, no trading, no advice. Declare it as such.
- **Store listing:** name, short and full description, icon, screenshots, and the privacy policy link. **Keep other companies' names and logos out of the listing and screenshots.**

---

## 4. Risks that aren't blockers

- **Intellectual property / data sources.** The app shows data and headlines from ET Markets, Moneycontrol and Screener without their permission. Play usually acts on complaints; if one complains, the app can be removed.
  - Reduce the risk by moving paid features onto the user's own data and broker APIs (CAS, Dhan / Upstox / Angel One sync).
  - Treat the scraped feeds as a free extra that may break.
  - Get licensed data (an exchange-authorised vendor, or NSE / BSE end-of-day data) once there is revenue.
- **SEBI.** Stay a tool: trackers, tax computation and projections, with "not advice" kept visible. No tips or recommendations, which would need Research Analyst or Investment Adviser registration.
- **Exchange data in a paid app.** The bundled 31 Jan 2018 table (`assets/fmv2018.js`, BSE bhavcopy) and AMFI NAVs are fine for a free app. For paid features, get BSE / AMFI permission, or let users import their broker's grandfathering statement.

---

## Status (3 Dec 2026, not committed)

- [x] **1.1 Target API 36:**
  - edge-to-edge insets (system bars, cutout, keyboard), with the theme colour behind the bars;
  - predictive back via `OnBackInvokedCallback` (and `onBackPressed` below Android 13);
  - large-screen config changes; `targetSdkVersion="36"`.
  - Visual check still needed on a phone, or an emulator image.
- [x] **1.2 Play build without self-update:**
  - `STORE=play ./build.sh` turns off the update card, the update notification and the APK download, and blocks GitHub hosts;
  - the GitHub build is unchanged.
- [x] **1.3 / 1.4 App bundle and upload key:**
  - `STORE=play ./build.sh` builds and signs `build/android/stoklore.aab`, and `./play-key.sh` creates the key.
  - Proto link and module layout verified. The final `bundletool build-bundle` step needs a runnable bundletool (`brew install bundletool`), which isn't on this Mac yet.
- [x] **1.5 Privacy policy and Data safety:**
  - drafts in [PRIVACY.md](PRIVACY.md) and [PLAY_DATA_SAFETY.md](PLAY_DATA_SAFETY.md);
  - fill in the date, name and contact, and publish the policy.
- [ ] **Account:** developer account, 12-tester closed test, listing.

## 5. Order of work

1. **Code**
   1. Target API 36 with edge-to-edge insets and predictive back. Test with `test/boot.cjs` and the smoke suites, plus a real phone.
   2. A Play build variant without self-update (the GitHub build keeps it).
   3. The `.aab` build, plus upload-key signing (`build.sh play`). The key stays out of the repo.
2. **Documents:** the privacy policy page, and Data safety answers drafted from the in-app network list.
3. **Account:**
   1. Play developer account.
   2. Closed test with 12+ testers for 14 days.
   3. Production release.
4. **Later:** Play billing for a "Supporter" unlock; licensed data for paid features.

## Sources

- Target API:
  - [Google Play: target API level requirements](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en)
  - [Android developers: target SDK requirements](https://developer.android.com/google/play/requirements/target-sdk)
  - [Target API level policy](https://support.google.com/googleplay/android-developer/answer/11917020)
- Self-updating:
  - [Device and Network Abuse policy](https://support.google.com/googleplay/android-developer/answer/9888379?hl=en)
  - [Policy announcement](https://support.google.com/googleplay/android-developer/answer/14554661)
  - [A developer's suspension report](https://www.github.com/javiersantos/AppUpdater/issues/207)
- Testing and publishing:
  - [Closed testing requirement for new personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)
  - [The 12-tester rule explained](https://www.choicely.com/blog/google-play-12-tester-rule)
  - [Publishing requirements 2026](https://primetestlab.com/blog/google-play-publishing-requirements-2026)
- Data sources:
  - [NSE data policy](https://www.nseindia.com/market-data/nse-data-policy)
  - [NSE terms of use](https://www.nseindia.com/static/nse-terms-of-use)
  - [AMFI terms of use](https://www.amfiindia.com/terms-of-use)
