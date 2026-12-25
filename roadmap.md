# Market news box
- [x] Add RSS headline updater with topic tags, link/age checks and cache fallback, plus workflow step.
- [x] Add the home-page news box under the market summary; tested rules and desktop/mobile in both themes.
- [x] Add the optional Thai AI digest (Google Gemini) above the headlines, with checks that drop a doubtful digest and keep the headlines.
- [x] Replace the Gemini digest with a twice-daily DeepSeek market briefing (08:00 US overnight, 17:00 Asia/Thailand, Bangkok time) built from the dashboard's own prices plus headlines, with Asian news feeds; tested figure/sign/asset checks, rounds, holidays, failure fallback and the box on mobile/desktop.
- [x] Existing live DeepSeek briefing is present in the published news data; owner has added the GitHub secret.
- [x] Add checked DeepSeek search evidence, up to 9 important sourced drivers and a short footer; source/date/number checks and RSS fallback pass.
- [x] Separate 07:35/16:35 news schedule, sharing the market writer lock and Pages deployment trigger; 23 Python tests and 7 display tests pass, with desktop/mobile and day/night checked at both mount paths.
- [x] Rebuild the briefing in the owner's sample layout: overview, per-index rows with reasons, gold/oil/baht/yield blocks, outlook, watch and sources; figures written by the updater, reasons checked; 25 Python and 10 display tests pass, checked on mobile and desktop.
- [ ] Verify the Search API with the owner’s GitHub key — the last live briefing fell back to headlines only; the log line "digest: search …" of the next Update market news run shows why.

# Gold Desk
- [x] Add gold page: driver summary, cards, driver table, five chart tabs with dual-axis comparisons, monitor table with 1-year correlation.
- [x] Add spot gold, silver, 10Y breakeven and derived gold/silver and Thai-baht gold to the macro updater with real starter data.
- [x] Add the gold link to every page's menu and the Pages deploy check; test rules and check desktop/mobile in both themes.
- [x] ETF holdings and central-bank purchases from SPDR and IMF with charts and source attribution.
- [x] Add IMF country gold history, default-China selector, monthly-change and holdings-vs-gold charts; tested exact-month changes, missing-data fallback, desktop/mobile and both themes.

# FX Desk
- [x] Move FX out of the macro page into its own page (fx.html) with a navigation button on every page.
- [x] Add the selected direct US macro Dollar Drivers monitor: 2-year and real yields, payrolls, Fed Net Liquidity and CPI, with summary and per-factor support/pressure signals.

# Bank health (FRED)
- [x] Add FX data (shown on the FX page): trade-weighted dollar indexes, Fed swap lines, daily exchange rates, FX Monitor table and three cards.
- [x] Add commercial bank tab to the macro page: reserves vs deposits, Fed lending to banks, delinquency rates, three cards and an indicator group.
- [ ] Verify the bank series through the direct FRED API on GitHub — the sandbox has no key; a unit mismatch keeps the mirror values rather than publishing wrong ones.

# Energy Desk
- [x] Phase 1: energy page with oil and gas prices, Brent-WTI spread, crack spreads, EIA stocks, production and refinery utilization; keyless updater, workflow step, Pages checks, navigation and tests.
- [x] Phase 2: Strait of Hormuz ship transits (IMF PortWatch data and AIS counts), status, chart tab, table, keyless updater, workflow step and tests.
- [x] Oil price drivers: support/pressure summary box and driver table (stocks, production, refining margin, dollar, Hormuz) with tested rules.
- [ ] Bab el-Mandeb, Suez and Cape of Good Hope history — waits on IMF PortWatch answering (its shared request quota returned 429 throughout the build); the updater fills them on the first run that gets through.

# Remove pixel cartoons
- [x] Remove floating mascot widgets and heading illustrations from all six dashboard pages, retaining data and charts.
- [x] Verify all six pages at desktop/mobile sizes: no mascot elements or asset requests, content loads, and Macro/Compare timeframe controls and charts work without page errors.

# US industry credit spreads
- [x] Research documented alternatives to unverified FRED US industry series: S&P Corporate Yield Curves provides sector credit-spread curves; ICE and LSEG also offer licensed fixed-income data.
- [x] Confirm owner constraints: no S&P Capital IQ, ICE, or LSEG access; use a free source only.
- [x] Owner accepted the free substitute: sector yield page (earnings and dividend yield of the 11 US sectors vs the 10-year Treasury, ranking, history, table) and corporate effective yields by rating on the macro page; keyless updater, workflow step, Pages checks, navigation and tests.
- [ ] True US industry OAS — still waits on a free source with public-display rights; none verified.
- [x] Add S&P 500 sector price performance to the homepage Performance tab: global/sector switch, ranking and heatmap, verified returns, missing-data fallback and desktop/mobile checks.
- [ ] Add 1W price returns to global indices and S&P 500 sectors in both the ranking and heatmap; backfill current data, test calendar endpoints and check both views.
- [x] Link homepage sector rankings/heatmaps and Sector Monitor to technical candlestick charts with EMA50/200, RSI, support/resistance and source-correct daily data; preserve cached charts on failures.
- [ ] Verify the sector updater on GitHub — Yahoo Finance can rate-limit GitHub runners; a failed fund keeps its cached series.

# Macro & Credit (FRED)
- [x] Add macro page: credit risk meter, pulse cards, four chart tabs, credit matrix and indicator table.
- [x] Add FRED updater with mirror fallback, real starter data, workflow step and Pages checks.
- [x] Test rules and check the page on desktop/mobile.
- [ ] Verify the direct FRED API path live — no FRED_API_KEY in this sandbox; add the secret on GitHub and run Update market data.

# NAV matching and comparison logo
- [x] Refresh comparison CSS/JS URLs and continuously remove chart attribution elements.
- [x] Normalize missing, blank and dash share classes consistently for NAV and fees.
- [x] Run regression tests and verify the comparison chart on desktop/mobile.

# Fund Compare
- [x] Add four-fund selector, normalized NAV chart, metrics and navigation.
- [x] Add SEC NAV history updater, verified starter history and workflow step.
- [x] Test calculations, cache preservation and desktop/mobile comparison flow.
- [ ] Verify live SEC NAV and management fees — no SEC_API_KEY is available in this sandbox; run Update market data on GitHub with Fund v2 daily NAV access.

# BBLAM fund performance
- [x] Add fund page, search, categories, table and cards.
- [x] Add SEC v2 updater, honest starter catalog and cache preservation.
- [x] Connect updater to the existing workflow and add dashboard navigation.
- [x] Test normalization, filtering, alpha, cache handling and browser flow against the stored catalog and supplementary populated fixtures.
- [ ] Verify live SEC returns — blocked on the owner adding SEC_API_KEY with Fund API v2 access to GitHub repository secrets and running the workflow.