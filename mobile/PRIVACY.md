# Stoklore privacy policy

*Effective: [DATE OF FIRST PLAY RELEASE] · App: Stoklore (Android, package `com.stoklore.app`)*

Stoklore is a portfolio tracker and calculator that keeps your data on your phone. It has **no account, no sign-in and no server** run by us. We (the developer) never receive your holdings, your numbers or anything about you.

## What stays on your phone

Everything you enter or import stays in the app's private storage on your device and is never sent to us:

- holdings, buy prices, quantities, sales, dividends and tax figures;
- net worth items, loans, monthly contributions, goals, projections, your spending log, frozen wishes and games;
- your pay, spending, tax numbers, and money lent or borrowed;
- your money calendar, subscriptions and family file (a PDF of it is made only when you export one, locked with a password the app doesn't keep);
- watchlists, alerts and app settings;
- the network log and the crash record (both kept on the device only).

Imported statements (CAS PDF, broker CSV / Excel) are read on the phone. The file and its password are not stored or sent anywhere.

## What the app sends, and to whom

To show market data, the app contacts these services directly from your phone over HTTPS. The in-app screen **Settings → Privacy → What leaves this phone** lists the same, and **Network activity** shows every request the app actually made.

| Service | Used for | What the request contains |
|---|---|---|
| ET Markets (etmarketsapis.indiatimes.com, etsearch.indiatimes.com, economictimes.indiatimes.com) | sector moves, prices, indices, company search, headlines | the stock symbols or names you look up, open, hold or watch; what you type in search |
| Moneycontrol (priceapi.moneycontrol.com) | charts, index quotes, some prices | the stock symbols you open, hold or watch |
| Screener (www.screener.in) | fundamentals, results, filings | the stock symbols you open, hold or watch |
| AMFI (portal.amfiindia.com) and mfapi.in (api.mfapi.in) | mutual fund NAVs, fund search | fund scheme codes you hold or open; fund names you search, only when AMFI's list can't be read (the search otherwise runs on your phone) |
| AMFI (www.amfiindia.com), when you open Portfolio X-ray | funds' yearly fees | pages of its public list, never a fund's name |
| Zerodha (staticassets.zerodha.com), when you open Portfolio X-ray | what a fund holds | the ISINs of funds you hold |
| Dhan (api.dhan.co), **only if you turn on broker sync** | fetching your own holdings | your own access token, sent only to Dhan |
| Your own Stoklore, **only if you enter its address** in Settings | showing its Algos page | your sign-in to it and what you tap there, sent only to your own computer. That page can't read anything the app keeps on the phone |
| Google Fonts (fonts.googleapis.com, fonts.gstatic.com) | a font you choose in Settings | the font's name |

These requests **never** include your quantities, prices, values, P&L, net worth, loans, tax figures, backups or anything that identifies you. Each service receives the request like any website visit, including your device's IP address. Their own privacy policies apply to what they log.

## Backups

Backups go only where you choose: a file you export, or a folder you pick for auto-backup. You can encrypt them with a passphrase (AES-256); without it they can't be opened. A broker access token is never included in a backup.

## Permissions

| Permission | Why |
|---|---|
| Internet, network state | fetch market data as described above |
| Notifications | your alerts, holdings summaries, filing and savings reminders |
| Run at startup | keep the background price check scheduled after a restart |
| Biometric | the optional app lock |

The app shows **no ads**, uses **no analytics or tracking**, and **sells no data**.

## Your control

Everything can be deleted at any time with **Settings → Data & backup → Erase everything on this phone**, or by uninstalling the app. Files you exported or backed up to a folder stay where you put them until you delete them.

## Not advice

Stoklore shows information and calculations (prices, tax estimates, projections). It doesn't give investment, tax or legal advice.

## Children

Stoklore is not directed at children under 13 and doesn't knowingly process their data.

## Changes

If this policy changes, the new version is published at this address with a new effective date, and noted in the app's release notes.

## Contact

[DEVELOPER NAME] · [CONTACT EMAIL] · source code: https://github.com/Karthik002002/Stoklore
