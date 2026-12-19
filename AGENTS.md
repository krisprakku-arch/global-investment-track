<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Market data pipeline
- Dashboard mascot decorations must not be mounted or referenced by page markup; keep presentation independent of market calculations so removing decorations cannot change data behavior.
- `scripts/update_data.py` rebuilds `public/dashboard/data/` (TradingView first, Yahoo fallback) and `.github/workflows/update-data.yml` runs it five times Monday–Saturday in Bangkok time and commits the result; keep the JSON shape in sync with `public/dashboard/assets/*.js`, which reads it directly.
- Fund data is fetched offline by `scripts/update_funds.py` using SEC v2 cursor pagination and a GitHub Actions secret; publish only normalized JSON so the static Pages site never handles credentials.
- Match fund returns and benchmarks by project, share class and factsheet date; preserve caches on failure and represent unverified values as null to avoid fabricated or mismatched financial data.
- NAV comparison uses the bundled Lightweight Charts engine and browser-safe calculation helpers; offline SEC updates split exact project/share classes (trim names and map absent/blank/dash to main for NAV and fees) and publish compact NAV with per-fund provenance, preserving verified starter/cache history on failure to prevent cross-class mismatches.
- Macro/credit data is built offline by `scripts/update_macro.py` (FRED API when `FRED_API_KEY` is set, TradingView's FRED mirror otherwise, cache when both fail) into `data/macro.json` in display units with per-series source; keep per-source unit scales and the level guard (a wider numeric limit only for series that truly move many-fold, such as Fed lending to banks) so a source unit change cannot publish wrong magnitudes, and keep the key out of output and logs. H.10 FX pairs absent from the mirror fall back to TradingView market rates in the same quote direction, dated by trading day, so the fallback cannot shift or invert a rate. Series FRED does not publish (ICE's DXY) are marked `fred=False` and read from TradingView only, so the key is never spent on a request that must fail.
- Energy data is built offline by `scripts/update_energy.py` (NYMEX front-month futures via TradingView, EIA weekly history workbooks, no key) into `data/energy.json`; it reuses `update_macro` cleaning/guards, checks each EIA sheet's series id and unit label, and derives crack spreads only from days all legs traded, so a source change keeps the cache instead of publishing wrong magnitudes.
- Chokepoint ship transits are built offline by `scripts/update_shipping.py` (IMF PortWatch ArcGIS query, hormuz.now's PortWatch copy as Hormuz-only fallback, hormuz.now AIS counts, no key) into `data/shipping.json` as 7-day averages merged over the cache; IMF shares one request quota and often answers 429, so keep the short retry, the once-per-run busy skip and the passage-name check rather than long waits or unverified ids. `energy.js` merges this file into the energy page and must keep working when it is missing.
- `fx.html` is a separate page that reads the `fx` group of `data/macro.json`; keep FX views there, not as a macro tab, so currencies stay one tap from the main navigation.
- `gold.html` is a separate page that reads gold spot, silver, breakeven and the `GOLD_SILVER`/`GOLD_THB` derived series from `data/macro.json` alongside the real yield, dollar and liquidity series already there; spot metals are `fred=False` market feeds dated by trading day, so no figure is invented.
- GLD holdings are built offline by `scripts/update_gold.py` (SPDR's history workbook, no key) into `data/gold.json`, publishing only tonnes; keep the column-name and tonnes-vs-ounces checks so a source change keeps the cache, and keep `gold.js` working when the file is missing. Holdings are context, not one of the scored gold drivers, so adding data cannot silently change the support/pressure verdict.
- Central bank gold is built offline by `scripts/update_central_banks.py` (IMF International Liquidity SDMX API, no key; World Gold Council files block automated download and forbid redistribution) into `data/central_banks.json` as reported tonnes only; keep the indicator/unit/frequency check, the match against the IMF world total and the held-back incomplete months so a source change or late reporters cannot publish a wrong net figure. Like GLD it is context, never a scored driver, and `gold.js` must work when the file is missing.
- Country gold history is published in that file's `countries` map with each country's own report date; compute monthly and 12-month changes only from exact month endpoints, preserve gaps and cached history, and keep the world aggregate independent so late country reports cannot distort its completeness gate.
- `scripts/update_sectors.py` key-free builds `data/sectors.json` and `data/assets/<ticker>.json` from Select Sector SPDR Yahoo data: four regular quarterly dividends (drop specials/gaps), cached earnings-yield history, calendar-endpoint price returns, and OHLC charts; `scripts/technical.py` shares EMA/RSI/ATR formulas with `update_data.py`. `sectors.html` compares yields with `DGS10`; homepage Performance links 11-sector USD price-return bars/heatmaps and Sector Monitor to `chart.html?s=…`. Preserve caches on failures and missing-file fallbacks.
- `scripts/update_news.py` builds home-page `data/news.json` from RSS: headline, link, outlet, time only; keep link/topic checks and cache fallback.
- `update_macro.extend` keeps cached history in front of a shorter fresh series, because FRED serves only three years of ICE BofA indexes.
- `energy.html`, `fx.html`, `gold.html` and `sectors.html` load `assets/macro.js` only for the shared `MacroDesk` helpers and reuses `macro.css` classes; keep macro.js's UI start guarded by its own page element so shared loading cannot run the macro page code elsewhere.
- Day/night theme is set by `assets/theme.js`, loaded in each page's `<head>` (not `pack.html`, which stays light for print): it writes `data-theme` on `<html>` and fires `themechange`; never hard-code `data-theme` in page markup, read colours from CSS variables, and redraw canvas charts on that event, so every page follows one choice without a flash.
