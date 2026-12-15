# US industry credit spreads
- [x] Research documented alternatives to unverified FRED US industry series: S&P Corporate Yield Curves provides sector credit-spread curves; ICE and LSEG also offer licensed fixed-income data.
- [ ] Confirm the owner's data access, US issuer coverage, spread definition, and permission to display derived data on the public dashboard before implementing ingestion and charts. Blocked on provider access or a licensed sample; do not substitute emerging markets or fabricate sector spreads.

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