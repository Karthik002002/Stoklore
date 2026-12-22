# Google Play: Data safety and declarations (answers for Play Console)

Drafted from the app's own network list (`lib.js` `NETWORK` / `NEVER_SENT`, Settings → Privacy → *What leaves this phone*) and [PRIVACY.md](PRIVACY.md). Fill in Play Console → **App content** with these. If the app changes what it sends, update both files and the form.

## Data safety

**Does your app collect or share any of the required user data types?** → **Yes**

Play counts data that leaves the device to a third party as "shared". Stoklore sends stock symbols and search terms to market-data sites to fetch prices, so it shares a little. Nothing is collected by the developer, because there is no developer server.

| Data type (Play's names) | Collected (to us) | Shared (third parties) | Why / notes |
|---|---|---|---|
| **Financial info → Other financial info** | No | **Yes**: the symbols of stocks you hold / watch / open, and fund scheme codes, to the price / filings sources | **App functionality.** Only identifiers, never quantities or values. Optional: you can use the app without holdings |
| **App activity → In-app search history** | No | **Yes**: what you type in stock / fund search, to ET search and mfapi.in | **App functionality.** Optional |
| **Financial info → Purchase history / credit info / user payment info** | No | No | Never sent |
| Personal info (name, email, phone, address, IDs) | No | No | There is no account |
| Location, contacts, photos, audio, messages, calendar | No | No | Not accessed |
| App info and performance (crash logs, diagnostics) | No | No | The crash record stays on the device |
| Device or other IDs | No | No | None used |

Notes for the form:
- **Broker sync (Dhan access token):** the user starts it, and the token goes only to their own broker to fetch their own data. Play treats a transfer the user initiates to a third party they choose as not "sharing" ("user-initiated action"). If in doubt, also declare *Financial info → Other financial info* as shared for **App functionality**, which is already ticked above.
- **Algos on your laptop:** the user enters the address of their own computer; the sign-in and taps go only there. User-initiated, nothing reaches the developer.
- **Is all user data encrypted in transit?** → **Yes** (HTTPS only; `Http.java` refuses anything else).
- **Can users request that their data is deleted?** → **Yes.** Everything is on the device: *Settings → Data → Erase everything on this phone*, or uninstall. No account means nothing is held anywhere else.
- **Is data processed ephemerally?** Price requests are, on our side. The third parties' logging is theirs, which is why the types above are declared as shared.
- **Independent security review:** No.

## Other App content declarations

| Declaration | Answer |
|---|---|
| Privacy policy URL | Where PRIVACY.md is published, e.g. `https://github.com/Karthik002002/Stoklore/blob/main/mobile/PRIVACY.md` (or a page on a site you own). It must be public and reachable |
| Ads | **No ads** |
| App access | **All functionality is available without special access** (no login) |
| Content rating | Questionnaire: reference / finance tool, no user-generated content shared, no gambling, no violence. Expect **Everyone / 3+** |
| Target audience | **18+** (personal finance). Not designed for children |
| News app | **No.** It shows headlines as part of a finance tool, not a news service; mark the news declaration only if Play asks |
| Financial features | It **does not** offer loans, banking, payments, insurance, crypto exchange or trading. Declare it as a personal finance / portfolio tracking and calculation tool. It gives no investment advice |
| Government app | No |
| Health | No |
| Data deletion URL (if asked) | Not required (no account). If the form insists, point to the privacy policy section "Your control" |

## Store listing reminders

- No other company's name or logo in the title, icon, screenshots or feature graphic (ET Markets, Moneycontrol, Screener, brokers). A plain "works with your broker's export / CAS" is fine.
- Screenshots on your own sample data, never real holdings.
- Short description idea: *"Your stocks, funds and net worth, live - on your phone only. Alerts, tax report, projections. No login."*
