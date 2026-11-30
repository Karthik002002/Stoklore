# Stoklore Android — changelog

`release.sh` uses the section for the version being released as the GitHub release notes.
Not every build is released: builds go to the phone; a release is a deliberate `./release.sh`.

## 3.4
- **Alerts, rebuilt:**
  - Watch holdings value, holdings today %, a stock's price or a stock's today %.
  - Fire when it **is above / is below**, **crosses up / down / either way**, or **enters / leaves a zone** (from–to). Crossing alerts need a real crossing: already past the line when you set it? It waits for the next cross.
  - No spam when a price hovers on the line: an alert fires again only after it moves clearly back (0.5%, or 0.1 points for % alerts). Each alert shows its last reading.
  - Alerts are also checked whenever you open Holdings, so a crossing you can see notifies right away instead of at the next background run.
  - The alert list shows when the last check ran and warns when the phone is holding background checks back.
  - **Test** button: replays a −15% … +15% price swing over your alerts and sends real notifications marked "Test"; your alerts are not changed.
  - Fix: a holding the price feed missed for one check no longer drops out of the total (which could fire a false "holdings below" alert).
- **Auto-backup to a folder:** Settings → Data & backup → choose a folder (for example Documents/Stoklore). A backup is written after every change, with daily copies kept for 7 days. Uninstalling the app doesn't delete it; after a reinstall, Stoklore asks once and restores everything from that folder.
- **Development builds:** the update card says when you're on a development build and how to switch to the stable release (back up, uninstall, install, restore). It's a suggestion, never forced.
- **About:** a new frosted-glass credit card.

## 3.3.2
- Tapping the update notification opens the update card in the app (what's new, Later or Download) instead of going straight to the download page.
- Download on the update card now uses the phone's download manager: no more downloads stuck at "Download pending" in the browser. Tap the "download complete" notification to install.

## 3.3.1
- **Update notifications:** the app checks the project's GitHub releases. A newer version shows an update card in the app (at most every 12 hours) and a phone notification (once a day, even with the app closed). Download opens in the browser; open the file to install over the current version, and your data stays. Settings → About has "Check for updates" and an on/off switch. Dev builds aren't offered their own version.
- Stock and index charts: dragging shows the bar's date, open / high / low / close and volume as a tooltip on the chart, next to the crosshair (it moves to the other side near the edge), instead of a line under the chart that was cut off on narrow screens.

## 3.3
- **Sector heatmap:** the 450 largest stocks as a treemap (area = market cap, colour = the day's move), grouped under sector headers. The sector sort works on it, with a size switch (market cap / equal).
- **Sectors full screen:** tap a sector on any chart to see all its stocks as a zoomable heatmap: pinch, double-tap or − / + / fit; drag to move. Tap a stock for its card.
- **More sector charts:** tiles, grid, bars, bubbles (move vs breadth) and breadth.
- **Imports:**
  - Excel workbooks (every sheet);
  - brokers' holdings exports in CSV, Excel or HTML-table form;
  - depository statements;
  - password-protected consolidated account statements, read on the phone;
  - JSON pasted into the paste box.
- **Holdings:**
  - multiple portfolios with an All view;
  - mutual funds valued at NAV, and ETFs;
  - a watchlist with price alerts;
  - filings alerts (results, board meetings, dividends …);
  - app lock (fingerprint / screen lock);
  - a home-screen widget.
- **Opening files:** files can be opened with or shared to the app.
- **Reopens the last screen.** The About page links to the project's repository.
- **Fixed:**
  - background notifications and alerts never ran: a permission was missing;
  - broken sector moves for REITs / InvITs;
  - saving holdings on some phones;
  - a crash at launch (crashes are now recorded and shown on the next launch).

## 1.7 and earlier
- Feed, Markets, Sectors, Search, stock and index screens, themes and the Sector Performance view; see `README.md`.
