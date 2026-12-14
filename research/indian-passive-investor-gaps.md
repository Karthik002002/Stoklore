# Indian passive investors: what goes wrong, and what Stoklore could fill

*Research date: 2 December 2026. Scope: long-term retail investors who hold stocks, ETFs and mutual funds, review them now and then, and do their own light analysis. Trading, F&O and HFT tooling are out of scope.*

---

## How this was researched, and how much to trust it

- I ran 15 web searches aimed at Reddit (r/IndiaInvestments, r/IndianStockMarket, r/MutualfundsIndia), Team-BHP's investing threads, ValuePickr, and the wider Indian personal-finance press. I also covered regulator sources: SEBI's Investor Survey 2025, SEBI's scam alerts, the SCORES complaints portal, and the IEPF unclaimed-shares fund.
- **Little Reddit content came back.** The search tool surfaced only a few actual Reddit threads, mostly through mirror sites, so most of the evidence comes from:
  - forum threads (Team-BHP, ValuePickr);
  - regulator data (SEBI, IEPF);
  - journalism (Business Standard, Business Today, Moneylife);
  - vendors' own pages, which are marketing.
- Each finding below is marked by evidence strength:
  - **Strong:** regulator data, several independent sources, or first-hand forum posts.
  - **Medium:** one or two credible sources, or journalism that quotes users.
  - **Weak:** vendor claims, or my inference from how tools are built.
- To strengthen this, read 20–30 recent threads on r/IndiaInvestments and r/MutualfundsIndia directly, searching for "tracker", "XIRR", "capital gains", "CAS", "bonus not credited" and "nominee". Reddit search works better logged in, in a browser.

---

## Executive summary

These are the eight biggest pain points for a passive Indian investor, ranked by how often they appear and how much they hurt:

| # | Pain point | Evidence | Stoklore today | Gap to fill |
|---|---|---|---|---|
| 1 | Holdings scattered across brokers, AMCs, EPF, PPF, NPS, FDs and gold. There's no single honest view, and the apps that do this demand data or cross-sell | Strong | Stocks, ETFs and MFs from CAS / CSV / one broker sync; multiple portfolios | Manual non-market assets (EPF, PPF, NPS, FD, gold, real estate) → a **net worth** view, still on-device |
| 2 | Capital gains for ITR: FIFO lots, the 31 Jan 2018 grandfathering, Schedule 112A scrip by scrip, bonus shares at zero cost | Strong | 3.5 tax view: FIFO, rates, set-off, exemption, harvesting ideas | **Grandfathering**, a **Schedule 112A export (CSV)**, correct **bonus-share cost**, MF-specific rules |
| 3 | Trust and privacy: trackers that sell data, paywall imports or push products; fear of handing over credentials | Medium–Strong | Core promise: no login, on device, encrypted backups | **Market it**: a "what leaves your phone" screen, open source, no account. It's the moat |
| 4 | Corporate actions and dividends: bonus/split credits lag, prices drop before shares arrive (fake P&L crash), dividends short or missed | Strong | 3.5: split/bonus apply + undo, "Needs a look" from filings, dividend log | A **"credit expected" checker** (bonus/split due by date X, still missing?), **dividend received vs expected** reconciliation |
| 5 | MF portfolio hygiene: overlap between funds, regular vs direct (hidden commission), too many funds | Strong | MF valuation at NAV only | **Fund overlap**, **regular→direct cost meter** (₹ lost per year), "too many funds" nudge |
| 6 | Behaviour: panic-stopping SIPs in falls, small-cap concentration creep, checking too often, no rebalancing discipline | Strong (SIP data) | Alerts, reports | **Target allocation + drift alerts**, a **"calm mode"** (weekly summary instead of live P&L), a fall-time context card |
| 7 | Family and succession: heirs can't find holdings; nominees missing; old physical shares and unclaimed dividends sit in IEPF (₹80–90k crore) | Strong | Multiple portfolios | **Family / estate summary** (where everything is, nominee status checklist), an **IEPF / unclaimed check** reminder, a printable "if something happens to me" sheet |
| 8 | Scams and noise: WhatsApp "multibagger" groups, finfluencers, information overload | Strong (SEBI alerts) | Feed, filings | A **"Is this tip legit?" checker** (SEBI registration lookup guidance, red-flag list), and a **filings-first feed** (what the company actually said) |

The rest of the report explains each one and ends with a prioritised build list.

---

## 1. Fragmented holdings and no honest single view

**What people run into**
- Broker apps show only their own slice. Investors with two or three brokers, plus funds bought on AMC sites, plus EPF, PPF and NPS, open five apps or keep a spreadsheet. INDmoney's own pitch frames the problem as the manual sum across apps ([INDmoney](https://www.indmoney.com/stocks/track-brokers)).
- The CAS (the depositories' consolidated statement) is the usual fix because it covers every demat under one PAN. But it misses EPF, PPF, FDs and gold, and it is a monthly PDF, not live ([multibagg](https://www.multibagg.ai/feeds/track-stocks-funds-across-brokers-cmum7oy5q00090agm2q38wtqc)).
- Freefincal's author built a personal dashboard because EPF sat in EPFO, NPS was split across Tier I and II, and PPF was in a post office or bank, all in different places ([freefincal](https://freefincal.com/i-built-a-personal-portfolio-intelligence-dashboard-for-indian-investors-heres-what-it-does/)).
- An r/IndiaInvestments thread says one big tracker put automated statement import behind a paywall, and its recommendations felt like cross-selling. A commenter praised another tracker but said it rejected their listed tax-free bonds ([r/IndiaInvestments thread via mirror](https://libredd.it/r/IndiaInvestments/comments/pk9urn/how_to_track_xirr_returns_from_mfutility/)).
- Business Standard ran a piece titled *"Net Worth Tracking Is Broken"* ([Business Standard](https://www.business-standard.com/content/specials/net-worth-tracking-is-broken-here-s-how-modern-india-really-wants-to-manage-money-125111800565_1.html)). Small apps compete on the "offline, no bank linking" angle ([Traksha](https://play.google.com/store/apps/details?id=dev.traksha.app), [Richify](https://www.richify.ai/in/net-worth-tracker)).

**Why it isn't solved**
- The apps that consolidate fully (Account Aggregator, CAS fetch, email parsing) need your PAN, OTPs or email access, and they monetise through distribution.
- The privacy-first apps are manual and have no market data.

**Gap for Stoklore**
- **Net worth = market holdings (live) + manual assets.** Add EPF, PPF, NPS, FD (with maturity date and rate, so it compounds itself), gold (grams × the live rate), real estate and cash.
  - Each is a simple entry kept on the phone.
  - Interest assets update themselves from their rate. There's no linking.
- **Asset allocation across everything:** equity vs debt vs gold vs cash. This is what a passive investor actually needs and what broker apps can't show.
- Keep the CAS import as the low-trust "sync" path. Add a monthly "re-import your CAS" reminder with a **diff**: new holdings, quantity changes, holdings gone.

---

## 2. Capital gains and ITR filing

**What people run into**
- Equity gains go in ITR-2 or ITR-3 (not ITR-1). Schedule 112A needs, **for each stock or fund**:
  - the purchase date and sale date;
  - the cost of acquisition, adjusted for grandfathering;
  - the sale value.

  ([Taxmann FAQ](https://www.taxmann.com/post/blog/faqs-income-tax-returns-itr-capital-gains/), [ClearTax](https://cleartax.in/s/capital-gains-income/))
- **Grandfathering:** for shares bought before 1 Feb 2018, the cost is the higher of the actual cost and the 31 Jan 2018 fair market value (capped at the sale price). This trips people up every year ([Income Tax Dept](https://www.incometaxindia.gov.in/w/%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8Bspecial-provision-for-sale-of-shares%E2%80%8B), [Kotak](https://www.kotakneo.com/investing-guide/income-tax/what-is-grandfathering-rule/)).
- The rate changes in July 2024 mean many blogs are still wrong:
  - short-term gains taxed at 20% (up from 15%);
  - long-term gains taxed at 12.5% (up from 10%);
  - the yearly long-term exemption raised to ₹1.25 lakh (from ₹1 lakh).

  ([5paisa history](https://www.5paisa.com/blog/evolution-of-ltcg-stcg-tax-in-india), [Bajaj 112A](https://bajajfinservmarkets.in/income-tax/section-112a))
- Debt mutual funds bought after April 2023 are taxed at your slab rate with no indexation, a different rule set from equity ([Taxmann MF taxation](https://www.taxmann.com/post/blog/mutual-fund-taxation-in-india)).
- Brokers give a tax P&L only for their own account. With several brokers, the investor merges them by hand. And moving shares between demats via an off-market transfer loses the original buy date unless the investor tracks it.

**Gap for Stoklore** (3.5 covers the basics)
- **A Schedule 112A-ready CSV export:** one row per sale lot with ISIN, name, quantity, sale date and value, buy date and cost, and the FMV on 31 Jan 2018 where it applies. That turns a weekend of spreadsheet work into one tap. No other privacy-first app does this.
- **Grandfathering:** a one-time bundled table of 31 Jan 2018 closing prices by ISIN (NSE bhavcopy, about 2,000 rows, a few hundred KB). Apply it automatically to pre-2018 lots.
- **Bonus-share cost basis done right:** for tax, bonus shares cost ₹0 and date from allotment. Keep the broker-style averaged view for P&L, but let the tax view use the true split.
- **Debt-fund rule:** flag funds classed as debt and show their gains as "slab rate" separately.
- **A transfer-in marker:** "these shares came from another demat, the original buy date was …" so the holding period survives broker switches.

---

## 3. Trust, privacy and conflicted advice

**What people run into**
- r/IndiaInvestments users dislike trackers that paywall statement import and push products, and worry about where their uploaded statement data goes ([thread](https://libredd.it/r/IndiaInvestments/comments/pk9urn/how_to_track_xirr_returns_from_mfutility/)).
- Freefincal points out that linking everything builds a consolidated financial profile that never existed before, a new privacy risk ([freefincal](https://freefincal.com/?p=354537)).
- Regular mutual fund plans hide the distributor's commission inside a higher expense ratio. A Team-BHP member worked one example: about 1.45% for the regular plan vs 0.83% direct, roughly 0.62% a year in commission ([Team-BHP MF thread](https://www.team-bhp.com/forum/shifting-gears/105873-mutual-funds-thread-299.html)). Many investors don't know which plan they hold.
- In SEBI's 2025 survey, **only 36% of investors** have moderate or high knowledge of markets ([Policy Edge](https://www.policyedge.in/p/sebi-releases-2025-investor-survey)). That makes them dependent on whoever advises them.

**Gap for Stoklore**
- This is Stoklore's moat, so make it visible:
  - a **"What leaves your phone" screen**: exactly which hosts get which data (stock symbols to price feeds, nothing else);
  - the open-source repo link;
  - no account.
- **A conflict-free nudge engine:** every suggestion is rule-based and explained, with nothing to sell.
- **A regular-plan detector** (see section 5).

---

## 4. Corporate actions, dividends and "where are my shares?"

**What people run into**
- **Bonus shares arrive days or weeks after the ex-date**, but the price adjusts immediately. Apps show a scary fake loss until the shares land ([INDmoney](https://www.indmoney.com/blog/stocks/track-corporate-actions-on-indstocks)). Split shares should be credited within about 3 days of the ex-date ([Dhan support](https://dhan.co/support/portfolio-and-investments/corporate-actions/when-will-i-receive-the-additional-shares-as-per-the-new-face-value/)).
- Brokers publish FAQs such as "why are bonus shares not reflecting" ([Dhan](https://dhan.co/support/portfolio-and-investments/corporate-actions/why-are-bonus-shares-not-reflecting-on-my-dashboard/)) and "why is my dividend less than expected" (TDS, record-date holding) ([Dhan](https://dhan.co/support/portfolio-and-investments/corporate-actions/why-is-the-dividend-amount-received-lesser-than-what-it-should-be/)). Common enough to need FAQs.
- In one documented case, a bonus landed in the **old** demat because the shares moved brokers a week before the record date. Getting the 200 shares back took letters to the old broker's depository participant and the registrar ([guide](https://righttoinformation.wiki/practical-guides/corporate-action-not-credited)).
- Credits don't always trigger an SMS, so people don't notice what's missing ([same guide](https://righttoinformation.wiki/practical-guides/bonus-shares-not-reflected)). The escalation route (the exchange's investor cell, then SCORES) is unknown to most ([NSE](https://nseindia.com/invest/complaint-at-exchange)).

**Gap for Stoklore** (3.5 detects and applies these)
- **An "expected credit" tracker:** when a bonus or split is applied, record "N shares expected by date X". After X + 5 working days, ask "did they arrive?" If not, show a step-by-step: check the demat statement, then the depository participant, then the registrar, then the NSE investor cell, then SCORES. Link the official portals and add a pre-filled message template.
- **Dividend reconciliation:** expected = per-share dividend × shares held on the record date (from filings), compared with what was received (the log). Flag shortfalls, and explain TDS above ₹5,000 per company per year, so users can claim it back in their ITR.
- **A record-date warning:** "you're selling or moving TCS two days before its record date; you'll miss the ₹X dividend."

---

## 5. Mutual fund portfolio hygiene

**What people run into**
- **Overlap:** five funds holding the same 30 large caps means paying five expense ratios for one index. Guides suggest keeping overlap under about 30–35% per pair, and say it drifts as funds change holdings ([INDmoney](https://www.indmoney.com/learn/mutual-funds/portfolio-overlap), [ICICI Direct](https://www.icicidirect.com/ilearn/mutual-fund/articles/understand-mutual-fund-overlap-and-steps-to-overcome-it), [Belong](https://getbelong.com/blog/mutual-fund-portfolio-overlap.md)).
- "Please review my portfolio" threads on Reddit, Team-BHP and ValuePickr are constant, and the same questions recur: too many funds, overlap, regular vs direct ([r/MutualfundsIndia](https://lr.ggtyler.dev/r/MutualfundsIndia/comments/1fleabg/please_review_my_portfolio_and_suggest_where_i), [ValuePickr](https://forum.valuepickr.com/t/mutual-fund-portfolio-review-suggestions/147110), [Morningstar Q&A](https://morningstar.in/posts/72219/ask-ms-is-it-wise-to-switch-from-regular-to-direct.aspx)).
- **Regular → direct:** the switch counts as a sale, so capital gains apply. Forum advice is to stop new regular SIPs and redeem regular units gradually, starting with long-term units inside the exemption ([Team-BHP](https://www.team-bhp.com/forum/shifting-gears/105873-mutual-funds-thread-post5653946.html)).

**Gap for Stoklore**
- **Fund overlap:** AMFI requires funds to publish their portfolios every month. A % overlap matrix between your funds, plus "your real top 10 stocks across all funds", is a very common request.
- **A regular-plan cost meter:** detect "Regular" in the scheme name, find the matching Direct scheme code (AMFI's list pairs them), and show "₹X a year to the distributor; ₹Y over 10 years". Plan the switch with the tax view: which units are long term and fit inside the ₹1.25 lakh exemption this year.
- **A "too many funds" nudge:** for example, more than 6 equity funds with high overlap gets a gentle explanation.
- Optional: an expense-ratio total across all funds (₹ per year).

---

## 6. Behaviour: panic, drift and over-checking

**What people run into**
- Corrections trigger **SIP cancellations**. Experts call that the costliest mistake, and SIP stop counts spike during market falls ([Business Today](https://www.businesstoday.in/mutual-funds/story/market-correction-sparks-sip-cancellations-expert-warns-investors-may-be-making-a-costly-mistake-519323-2026-03-05), [Value Research](https://www.valueresearchonline.com/stories/223618/sip-discontinuation-2025-navigating-market-correction/)).
- **Small-ticket SIP accounts fell by 1.4 million in FY26.** The reported reasons were market volatility, little handholding and churn among first-time investors ([Free Press Journal](https://www.freepressjournal.in/business/small-ticket-sip-accounts-fall-by-14-million-in-fy26-as-market-volatility-hits-retail-mutual-fund-investors)).
- **Small-cap creep:** a 10% small-cap allocation grows to 25% in a bull run, and nobody rebalances. Advisers say rebalance when an allocation is well above target ([Business Standard](https://www.business-standard.com/finance/personal-finance/small-cap-funds-existing-investors-should-rebalance-continue-sips-123092701139_1.html)). Microcaps fell about 9% in October 2026 while the Nifty rose ([Business Today](https://www.businesstoday.in/mutual-funds/story/nifty-50-gains-1-91-microcaps-crash-nearly-9-in-october-should-investors-shift-sips-to-large-caps-566312-2026-11-07)).
- **Over-checking:** one Reddit user said they got "addicted to the number crunching (and then reacting)" ([thread](https://libredd.it/r/IndiaInvestments/comments/pk9urn/how_to_track_xirr_returns_from_mfutility/)). Value Research and PrimeInvestor argue most market information is noise for a long-term investor ([Value Research](https://valueresearchonline.com/stories/222401/ignore-it-all/), [PrimeInvestor](https://primeinvestor.in/reports/tuning-out-market-noise-in-digital-age/)). 5paisa calls this the "choice problem": long watchlists, no action ([5paisa](https://www.5paisa.com/blog/choice-problem-investing-too-much-choice)).
- SEBI's survey says households still put **safety before returns** ([Business Standard](https://www.business-standard.com/markets/news/indian-households-including-gen-z-remain-risk-averse-sebi-survey-125093001479_1.html)).

**Gap for Stoklore**
- **Target allocation + drift alerts:** set a target (for example equity 70 / debt 20 / gold 10, or large 60 / mid 25 / small 15). Alert when drift passes 5 points. Show the rebalance trade, made tax-aware with the existing tax view.
- **Calm mode:** hide live P&L and today's move (it pairs with "Hide amounts"). Send one weekly summary instead of hourly notifications, and say in Settings why.
- **A market-fall context card:** when holdings fall more than 10% from their peak, show a calm card with the history of past Nifty falls and recovery times, your own SIP's unit-cost averaging, and "stopping now locks in X". This is rule-based, not advice.
- **A goal tracker:** "₹50 L by 2035" with the current corpus, monthly SIP and required XIRR, so a fall gets judged against the goal, not the day.

---

## 7. Family, nominees and lost money

**What people run into**
- Heirs often **don't know what exists**. One documented case: the children of a retired father found mutual funds and demat shares but no will. Another heir made three trips to India, visiting each bank, AMC and depository participant ([Open Magazine](https://openthemagazine.com/cover-stories/the-zen-of-inheritance), [Business Standard](https://www.business-standard.com/amp/article/pf/what-happens-to-investments-when-the-holder-dies-without-nominating-anyone-121050701160_1.html)).
- With no nominee, larger amounts need a succession certificate or probate, which takes months. SEBI has proposed simplifying nominations ([SEBI board paper](https://www.sebi.gov.in/sebi_data/meetingfiles/oct-2024/1728551862562_1.pdf), [Business Standard](https://www.business-standard.com/amp/opinion/columns/simplifying-nominations-can-boost-financialisation-124021100735_1.html)).
- **Unclaimed money:**
  - IEPFA, the authority holding unclaimed shares and dividends, held **about ₹80,000–90,000 crore** of them as of March 2025.
  - Dividends unclaimed for 7 years move to the fund along with the shares.
  - The causes are address changes, forgotten folios, old physical certificates and unlinked demats.

  ([Business Standard](https://www.business-standard.com/amp/finance/personal-finance/think-you-ve-lost-old-shares-or-dividends-iepf-portal-can-help-you-reclaim-125102800513_1.html), [EAC-PM case study](https://eacpm.gov.in/wp-content/uploads/2026/05/Case-study-on-IEPFA.pdf), [Zerodha IEPF FAQ](https://support.zerodha.com/category/your-zerodha-account/your-profile/general-profile-questions/articles/iepf-faqs))

**Gap for Stoklore**
- **An estate summary (on device, exportable as an encrypted PDF):** every account and holding with its institution, folio or demat ID (user-entered), nominee set yes/no, and a contact. Plus a "what my family should do" checklist: death certificate, then a transmission form to each depository participant, AMC or bank. The encrypted backup already gives a safe place for it.
- **A nominee checklist:** a yes/no per account with a reminder until all are done. Simple, and a real gap.
- **"Find lost money" guidance:** links and steps for the IEPF search, MF Central (unclaimed MF), and DigiLocker for demat and MF statements. A yearly reminder: "Check if your parents have unclaimed dividends".
- **A family view:** a parent's holdings as a separate portfolio (already possible). Label it "Family", with its own CAS import.

---

## 8. Scams and noise

**What people run into**
- SEBI repeatedly warns that **invitation-only WhatsApp/Telegram "stock tip" groups are fraud**. They show fake profit screenshots, "astroturf" members, and ask for payment to personal UPI IDs ([Business Today, Oct 2026](https://www.businesstoday.in/personal-finance/story/sebi-warns-investors-against-fake-stock-tips-on-invitation-only-whatsapp-groups-563162-2026-10-22), [Kotak Neo](https://www.kotakneo.com/investing-guide/insights/whatsapp-stock-tip-groups-sebi-warning-astroturfing/), [Taxmann on SEBI PR 27/2025](https://www.taxmann.com/post/blog/sebi-stock-market-scam-advisory-beware-social-media-gurus)).
- Individual losses run into lakhs: ₹16 lakh in Bhuj, ₹13 lakh in Ahmedabad ([Business Today](https://www.businesstoday.in/technology/news/story/stock-tip-that-turned-into-a-cyber-trap-how-a-bhuj-man-lost-rs16-lakh-and-how-to-protect-yourself-508366-2025-12-27), [Gujarat Samachar](https://english.gujaratsamachar.com/news/gujarat/ahmedabad-tech-employee-loses-13-lakh-in-fake-stock-investment)). SEBI banned finfluencers over a ₹20-crore SME pump ([Outlook Money](https://www.outlookmoney.com/amp/story/invest/sme-stock-fraud-sebi-bans-7-unregistered-finfluencers-over-rs-20-crore-social-media-scam)).
- SEBI's survey: **most retail investors say social-media voices shape their decisions**, and fewer than 1% attended any investor-education session ([Moneylife](https://moneylife.in/article/just-1-in-10-indian-households-invests-in-stocks-finfluencers-driving-retail-trends-sebi-survey/78471.html), [SEBI press release](https://www.sebi.gov.in/media-and-notifications/press-releases/sep-2025/sebi-releases-investor-survey-2025-findings-to-guide-inclusive-and-responsible-investing_96984.html)).

**Gap for Stoklore**
- **A tip check:** paste a stock name or tip text and get, on device:
  - red flags matched (guaranteed returns, "operator", "upper circuit", pay to a UPI ID);
  - the stock's facts: SME or main board, market cap, promoter pledge, recent price run-up, surveillance (ASM/GSM) status;
  - a link to SEBI's registered-adviser search.

  A pump-and-dump check that needs no login.
- **A filings-first feed** for your stocks: what the company actually announced (results, orders, pledges) before social media spins it. Stoklore already fetches filings.
- **A promoter pledge / surveillance alert** on holdings. That is a real risk signal, unlike tips.

---

## Other things that came up, briefly

| Topic | What people run into | Fit for Stoklore |
|---|---|---|
| XIRR understanding | "My SIP shows 8% but absolute is 40%?" Confusion between XIRR, CAGR and absolute return ([freefincal XIRR](https://www.goodreads.com/author_blog_posts/16428974-what-is-xirr-a-simple-introduction)) | 3.5 shows XIRR. Add an **"explain this number"** tap with a 3-line plain-English example |
| Hidden costs | Demat AMC, DP charges per sell, regular-plan commission, STT | A **yearly cost-of-investing report** (expense ratios + DP charges entered once) |
| Research overload | 300-page annual reports and 60-minute concalls are too much for a part-timer ([guide](https://lumichats.com/blog/ai-for-stock-market-investing-india-2026)) | Later: on-device / opt-in **"what changed this quarter"** summaries from the screener data already fetched (results delta, margin trend, pledge change). It stays rule-based, so no LLM needed |
| Grievances | People don't know SCORES exists. About 43,000 complaints were filed on it in FY26, and SEBI faces criticism over complaints bounced between its portals ([Business Standard](https://www.business-standard.com/markets/news/sebi-complaint-portals-face-scrutiny-over-redirections-opaque-closures-126012201167_1.html)) | A **"Something's wrong?" help sheet** inside the app: issue → whom to contact → template |
| Non-participation | 63% know about markets, only 9.5% invest; households are risk-averse ([Business Standard](https://www.business-standard.com/amp/finance/personal-finance/risk-averse-india-only-1-in-10-invest-in-securities-despite-awareness-125100100180_1.html)) | Not the target, but a gentle **"start here" mode** (index fund + SIP explainer) could grow the user base among friends' families |

---

## Prioritised build list for Stoklore

The scoring weighs:
- **pain:** how often a passive investor hits it;
- **fit:** whether it works on device with public data;
- **effort:** with the current codebase (the 3.5 lots, tax, filings, alerts and widgets).

### Do next (high pain, good fit, low–medium effort)
1. **Schedule 112A CSV export + grandfathering (31 Jan 2018 FMV table)**. It turns the 3.5 tax view into the thing people need every July. *Effort: medium (one bundled price table, export).*
2. **Target allocation + drift alerts + tax-aware rebalance.** It slots into the alert engine and tax view. *Effort: medium.*
3. **Net worth: manual EPF / PPF / NPS / FD / gold / cash**, with auto-accrual by rate and gold at the live price, plus whole-wealth allocation. *Effort: medium.*
4. **Regular-plan cost meter + direct switch planner** (AMFI scheme pairs, tax-aware). *Effort: low–medium.*
5. **Expected-credit tracker for bonus/split + dividend reconciliation**, with a help sheet for missing credits. This builds on the 3.5 "Needs a look". *Effort: low.*

### Then
6. **MF overlap matrix + "your real top 10 stocks"**, from AMFI monthly portfolio disclosures. *Effort: medium–high (data size).*
7. **Calm mode** (weekly digest; pairs with Hide amounts) **+ market-fall context card + goals.** *Effort: low–medium.*
8. **Estate summary + nominee checklist + unclaimed-money guidance**, exported as an encrypted PDF. *Effort: low–medium.*
9. **CAS re-import diff + monthly reminder.** *Effort: low.*

### Later / exploratory
10. **Tip check** (red flags, SME, surveillance, pledge). *Effort: medium; surveillance lists may need NSE data that is often blocked.*
11. **"What changed this quarter"** rule-based company summaries from the screener data. *Effort: medium.*
12. **"Explain this number"** taps (XIRR, CAGR, LTCG) and a **"Something's wrong?"** grievance guide. *Effort: low.*

### Positioning line (from the research)
> *"All your investments, one honest view. No login, nothing sold, nothing leaves your phone — and it does your capital-gains sheet in July."*

Every complaint above traces back to one of four things: fragmentation, tax pain, a lack of trust, or behaviour. Stoklore's on-device, open-source design is the trust answer competitors can't copy cheaply.

---

## Sources

**Forums and Reddit (thin, see the note at the top)**
- [r/IndiaInvestments: tracking XIRR from MFUtility (mirror)](https://libredd.it/r/IndiaInvestments/comments/pk9urn/how_to_track_xirr_returns_from_mfutility/)
- [r/MutualfundsIndia: portfolio review (mirror)](https://lr.ggtyler.dev/r/MutualfundsIndia/comments/1fleabg/please_review_my_portfolio_and_suggest_where_i)
- [Team-BHP mutual funds thread p.299](https://www.team-bhp.com/forum/shifting-gears/105873-mutual-funds-thread-299.html), [post 5653946](https://www.team-bhp.com/forum/shifting-gears/105873-mutual-funds-thread-post5653946.html), [p.300](https://www.team-bhp.com/forum/shifting-gears/105873-mutual-funds-thread-300.html)
- [ValuePickr: MF portfolio review](https://forum.valuepickr.com/t/mutual-fund-portfolio-review-suggestions/147110), [portfolio Q&A](https://forum.valuepickr.com/c/q-a-questions-answers/portfolio-q-a/21), [layout feedback](https://forum.valuepickr.com/t/i-feel-in-control-of-my-investment-ideas/1175)
- [Product Hunt: what problems do you face as a stock market investor](https://www.producthunt.com/discussions/what-problems-do-you-face-as-an-stock-market-investor)

**Regulators and official sources**
- [SEBI Investor Survey 2025, main report](https://www.sebi.gov.in/sebi_data/commondocs/jan-2026/Investor%20Survey%202025%20Main%20Report.pdf), [press release](https://www.sebi.gov.in/media-and-notifications/press-releases/sep-2025/sebi-releases-investor-survey-2025-findings-to-guide-inclusive-and-responsible-investing_96984.html)
- [SEBI board paper on nominations (Oct 2024)](https://www.sebi.gov.in/sebi_data/meetingfiles/oct-2024/1728551862562_1.pdf)
- [SEBI investor reference: corporate actions](https://investor.sebi.gov.in/pdf/reference-material/ppt/PPT-5%20Corporate%20Actions%20-%20Dividends,%20Bonus,%20Splits,%20etc_.pdf), [SEBI pump and dump](https://investor.sebi.gov.in/pdf/Pump%20and%20Dump%20Scam%20final.pdf)
- [SCORES](https://scores.sebi.gov.in/), [NSE investor complaints](https://nseindia.com/invest/complaint-at-exchange), [NSE corporate actions PDF](https://nsearchives.nseindia.com/web/sites/default/files/inline-files/Corporate_Action_Dividends_Bonus_splits_etc.pdf)
- [Income Tax Dept: special provision for sale of shares](https://www.incometaxindia.gov.in/w/%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8B%E2%80%8Bspecial-provision-for-sale-of-shares%E2%80%8B), [capital gain](https://incometaxindia.gov.in/w/capital-gain)
- [EAC-PM case study on IEPFA](https://eacpm.gov.in/wp-content/uploads/2026/05/Case-study-on-IEPFA.pdf)
- [NISM: investor participation](https://www.nism.ac.in/blog/investor-participation-multiple-factors-at-play/)

**Journalism**
- Business Standard:
  - [risk-averse households](https://www.business-standard.com/markets/news/indian-households-including-gen-z-remain-risk-averse-sebi-survey-125093001479_1.html)
  - [1 in 10 invest](https://www.business-standard.com/amp/finance/personal-finance/risk-averse-india-only-1-in-10-invest-in-securities-despite-awareness-125100100180_1.html)
  - [IEPF reclaim](https://www.business-standard.com/amp/finance/personal-finance/think-you-ve-lost-old-shares-or-dividends-iepf-portal-can-help-you-reclaim-125102800513_1.html)
  - [no nominee](https://www.business-standard.com/amp/article/pf/what-happens-to-investments-when-the-holder-dies-without-nominating-anyone-121050701160_1.html)
  - [nominations column](https://www.business-standard.com/amp/opinion/columns/simplifying-nominations-can-boost-financialisation-124021100735_1.html)
  - [net worth tracking is broken](https://www.business-standard.com/content/specials/net-worth-tracking-is-broken-here-s-how-modern-india-really-wants-to-manage-money-125111800565_1.html)
  - [SCORES scrutiny](https://www.business-standard.com/markets/news/sebi-complaint-portals-face-scrutiny-over-redirections-opaque-closures-126012201167_1.html)
  - [small-cap rebalance](https://www.business-standard.com/finance/personal-finance/small-cap-funds-existing-investors-should-rebalance-continue-sips-123092701139_1.html)
  - [finfluencer crackdown](https://www.business-standard.com/amp/finance/personal-finance/no-more-misleading-stock-tips-sebi-cracks-down-on-fraudulent-influencers-125082700154_1.html)
- Business Today:
  - [SIP cancellations](https://www.businesstoday.in/mutual-funds/story/market-correction-sparks-sip-cancellations-expert-warns-investors-may-be-making-a-costly-mistake-519323-2026-03-05)
  - [microcaps Oct 2026](https://www.businesstoday.in/mutual-funds/story/nifty-50-gains-1-91-microcaps-crash-nearly-9-in-october-should-investors-shift-sips-to-large-caps-566312-2026-11-07)
  - [WhatsApp groups warning](https://www.businesstoday.in/personal-finance/story/sebi-warns-investors-against-fake-stock-tips-on-invitation-only-whatsapp-groups-563162-2026-10-22)
  - [Bhuj ₹16 lakh](https://www.businesstoday.in/technology/news/story/stock-tip-that-turned-into-a-cyber-trap-how-a-bhuj-man-lost-rs16-lakh-and-how-to-protect-yourself-508366-2025-12-27)
  - [9 in 10 skip markets](https://www.businesstoday.in/mutual-funds/story/sebi-finds-9-in-10-indians-skip-markets-despite-knowing-them-whats-holding-them-back-496430-2025-10-01)
- [Moneylife: finfluencers drive retail trends](https://moneylife.in/article/just-1-in-10-indian-households-invests-in-stocks-finfluencers-driving-retail-trends-sebi-survey/78471.html)
- [The Policy Edge: survey analysis](https://www.policyedge.in/p/sebi-releases-2025-investor-survey)
- [Free Press Journal: small-ticket SIPs fall 1.4M](https://www.freepressjournal.in/business/small-ticket-sip-accounts-fall-by-14-million-in-fy26-as-market-volatility-hits-retail-mutual-fund-investors)
- [Open Magazine: The Zen of Inheritance](https://openthemagazine.com/cover-stories/the-zen-of-inheritance), [inside WhatsApp stock-tip scams](https://openthemagazine.com/business/the-profits-are-fake-is-the-crowd-too-inside-whatsapp-stock-tip-scams)
- [Outlook Money: finfluencer ₹20 crore SME fraud](https://www.outlookmoney.com/amp/story/invest/sme-stock-fraud-sebi-bans-7-unregistered-finfluencers-over-rs-20-crore-social-media-scam)
- [Outlook Business: small-cap SIP flows](https://www.outlookbusiness.com/markets/indias-small-cap-market-is-changing-sip-flows-build-a-new-liquidity-floor)
- [Value Research: ignore it all](https://valueresearchonline.com/stories/222401/ignore-it-all/), [SIP discontinuation](https://www.valueresearchonline.com/stories/223618/sip-discontinuation-2025-navigating-market-correction/)
- [PrimeInvestor: tuning out noise](https://primeinvestor.in/reports/tuning-out-market-noise-in-digital-age/)
- [freefincal: portfolio intelligence dashboard](https://freefincal.com/i-built-a-personal-portfolio-intelligence-dashboard-for-indian-investors-heres-what-it-does/)

**Tax guides (verify rates against the Income Tax Dept)**
- [Taxmann ITR capital gains FAQ](https://www.taxmann.com/post/blog/faqs-income-tax-returns-itr-capital-gains/), [Taxmann MF taxation](https://www.taxmann.com/post/blog/mutual-fund-taxation-in-india)
- [ClearTax capital gains](https://cleartax.in/s/capital-gains-income/), [Kotak grandfathering](https://www.kotakneo.com/investing-guide/income-tax/what-is-grandfathering-rule/), [Bajaj 112A](https://bajajfinservmarkets.in/income-tax/section-112a), [5paisa LTCG history](https://www.5paisa.com/blog/evolution-of-ltcg-stcg-tax-in-india)

**Broker support and guides (corporate actions, IEPF)**
- Dhan support:
  - [bonus not reflecting](https://dhan.co/support/portfolio-and-investments/corporate-actions/why-are-bonus-shares-not-reflecting-on-my-dashboard/)
  - [split credit timing](https://dhan.co/support/portfolio-and-investments/corporate-actions/when-will-i-receive-the-additional-shares-as-per-the-new-face-value/)
  - [dividend less than expected](https://dhan.co/support/portfolio-and-investments/corporate-actions/why-is-the-dividend-amount-received-lesser-than-what-it-should-be/)
- [INDmoney: corporate actions](https://www.indmoney.com/blog/stocks/track-corporate-actions-on-indstocks), [right-to-information guide: corporate action not credited](https://righttoinformation.wiki/practical-guides/corporate-action-not-credited), [bonus not reflected](https://righttoinformation.wiki/practical-guides/bonus-shares-not-reflected)
- [Zerodha IEPF FAQ](https://support.zerodha.com/category/your-zerodha-account/your-profile/general-profile-questions/articles/iepf-faqs), [Navia: Aapki Punji Aapka Adhikar](https://naviamarkets.freshdesk.com/support/solutions/articles/1000333689-your-money-your-right-aapki-punji-aapka-adhikar-)

**Vendor and app pages (marketing claims, unverified)**
- [INDmoney tracker](https://www.indmoney.com/stocks/track-brokers), [multibagg](https://www.multibagg.ai/feeds/track-stocks-funds-across-brokers-cmum7oy5q00090agm2q38wtqc), [AllInvestView](https://www.allinvestview.com/articles/track-multiple-broker-accounts/), [MProfit](https://mprofit.in/investors)
- [Traksha](https://play.google.com/store/apps/details?id=dev.traksha.app), [Richify](https://www.richify.ai/in/net-worth-tracker), [Finfolio](https://play.google.com/store/apps/details?id=com.finfolio.app), [Belong](https://getbelong.com/blog/portfolio-tracker-apps-in-india.md)
- MF overlap guides: [INDmoney](https://www.indmoney.com/learn/mutual-funds/portfolio-overlap), [ICICI Direct](https://www.icicidirect.com/ilearn/mutual-fund/articles/understand-mutual-fund-overlap-and-steps-to-overcome-it), [Belong](https://getbelong.com/blog/mutual-fund-portfolio-overlap.md), [Morningstar Q&A](https://morningstar.in/posts/72219/ask-ms-is-it-wise-to-switch-from-regular-to-direct.aspx)
- [5paisa: choice problem](https://www.5paisa.com/blog/choice-problem-investing-too-much-choice), [Kotak Neo: WhatsApp groups](https://www.kotakneo.com/investing-guide/insights/whatsapp-stock-tip-groups-sebi-warning-astroturfing/), [Taxmann: SEBI scam advisory](https://www.taxmann.com/post/blog/sebi-stock-market-scam-advisory-beware-social-media-gurus), [AI for investing (guide)](https://lumichats.com/blog/ai-for-stock-market-investing-india-2026)
