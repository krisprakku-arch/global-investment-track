"""Build sectors.json: price performance and yields of US equity sectors and the S&P 500.

Each sector is read through its Select Sector SPDR fund on Yahoo Finance (no key).
Dividend yield = the four most recent quarterly distributions / price. Prices and distributions are both
split-adjusted, so a share split cannot change the ratio. Earnings yield = 100 / the fund's trailing P/E as
Yahoo reports it; that figure has no free history, so each run adds the day's value to what is cached.
A fund keeps its cached series when the fetch fails, its payments stop being quarterly or a yield is implausible.
"""
import bisect
import calendar
import json
import math
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from update_macro import clean, compact, plausible

OUTPUT = Path(__file__).resolve().parents[1] / 'public/dashboard/data/sectors.json'
SOURCE = 'Yahoo Finance'
YEARS = 11
FUNDS = [
    ('XLK', 'Information Technology'), ('XLC', 'Communication Services'), ('XLY', 'Consumer Discretionary'),
    ('XLP', 'Consumer Staples'), ('XLE', 'Energy'), ('XLF', 'Financials'), ('XLV', 'Health Care'),
    ('XLI', 'Industrials'), ('XLB', 'Materials'), ('XLRE', 'Real Estate'), ('XLU', 'Utilities'),
    ('SPY', 'S&P 500'),
]
PAYMENTS = 4                    # the funds distribute quarterly
MIN_SPAN, MAX_SPAN = 240, 300   # days from the first to the fourth payment of a normal year (about 273)
MAX_STALE = 130                 # a quarter plus slack: older than this means a payment is missing
MAX_YIELD = 15                  # percent; above this the price or the payments are wrong
MIN_GAP = 45                    # a payment sooner than this after the last one is a one-off special distribution
MIN_PE, MAX_PE = 3, 150


def dividend_yield(prices, dividends):
    """[(day, close)], [(ex-day, amount)] -> [(day, percent)] from the four payments on or before each day.

    A day gets no value unless those four payments look like one year of quarterly payments, so a missed,
    or re-timed payment leaves a gap instead of a wrong yield. One-off special distributions are left out.
    """
    pays = []
    for d, a in sorted((d, a) for d, a in dividends if isinstance(a, (int, float)) and a > 0):
        # Year-end special distributions follow the regular payment within days; they are not recurring income.
        if not pays or (date.fromisoformat(d) - date.fromisoformat(pays[-1][0])).days >= MIN_GAP:
            pays.append((d, a))
    out, seen = [], 0
    for day, close in sorted(prices):
        while seen < len(pays) and pays[seen][0] <= day:
            seen += 1
        if seen < PAYMENTS or not isinstance(close, (int, float)) or not close > 0:
            continue
        recent = pays[seen - PAYMENTS:seen]
        first, latest = date.fromisoformat(recent[0][0]), date.fromisoformat(recent[-1][0])
        if not MIN_SPAN <= (latest - first).days <= MAX_SPAN or (date.fromisoformat(day) - latest).days > MAX_STALE:
            continue
        value = sum(a for _, a in recent) / close * 100
        if 0 < value <= MAX_YIELD:
            out.append((day, value))
    return out


def earnings_yield(pe):
    """Trailing P/E -> earnings yield in percent, or None when the P/E is missing or implausible."""
    if isinstance(pe, bool) or not isinstance(pe, (int, float)) or not MIN_PE <= pe <= MAX_PE:
        return None
    return round(100 / pe, 3)


def months_before(day, months):
    """Same calendar day N months earlier, clamped to that month's last day."""
    year, month = divmod(day.year * 12 + day.month - 1 - months, 12)
    month += 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def price_performance(prices):
    """Daily closes -> MTD/1M/3M/6M/12M decimal returns from verified trading-day endpoints.

    Each period uses the last close on or before its calendar target, matching the main dashboard.
    Missing baselines stay null; invalid prices are ignored rather than becoming a fabricated return.
    """
    clean_prices = {}
    for day, close in prices:
        try:
            day = date.fromisoformat(str(day)[:10]).isoformat()
            close = float(close)
        except (TypeError, ValueError):
            continue
        if math.isfinite(close) and close > 0:
            clean_prices[day] = close
    rows = sorted(clean_prices.items())
    if not rows:
        return None
    days = [d for d, _ in rows]
    last_day, last_close = date.fromisoformat(rows[-1][0]), rows[-1][1]

    def ret(target):
        i = bisect.bisect_right(days, target.isoformat()) - 1
        return round(last_close / rows[i][1] - 1, 4) if i >= 0 else None

    return dict(source=SOURCE, asOf=last_day.isoformat(),
                MTD=ret(last_day.replace(day=1) - timedelta(days=1)),
                **{f'{m}M': ret(months_before(last_day, m)) for m in (1, 3, 6, 12)})


def fetch_yahoo(ticker):
    import yfinance as yf  # imported lazily so tests run without it
    fund = yf.Ticker(ticker)
    frame = fund.history(period='max', interval='1d', auto_adjust=False)
    prices = [(str(ts)[:10], float(v)) for ts, v in frame['Close'].items()]
    dividends = [(str(ts)[:10], float(v)) for ts, v in frame['Dividends'].items() if v > 0]
    try:
        pe = fund.info.get('trailingPE')
    except Exception:  # noqa: BLE001 - the P/E is optional; the dividend yield still publishes
        pe = None
    return prices, dividends, pe


def build(previous, today, fetch=fetch_yahoo):
    start = date(today.year - YEARS, 1, 1).isoformat()
    old, old_earn = (previous or {}).get('series', {}), (previous or {}).get('earnings', {})
    old_perf = (previous or {}).get('performance', {})
    series, earnings, performance, kept = {}, {}, {}, []
    for ticker, name in FUNDS:
        cached, value, day, returns = old.get(ticker), None, None, None
        try:
            prices, dividends, pe = fetch(ticker)
            points = clean(dividend_yield(prices, dividends), 1, start)
            returns = price_performance(prices)
            value, day = earnings_yield(pe), max((d for d, c in prices if c == c and c > 0), default=None)  # c == c drops NaN
        except Exception as error:  # noqa: BLE001 - any source failure keeps the cache
            print(f'  {ticker}: fetch failed ({type(error).__name__}: {error})')
            points = []
        if plausible(points, (cached or {}).get('points'), True):
            series[ticker] = dict(name=name, unit='%', freq='D', source=SOURCE, asOf=points[-1][0],
                                  points=compact(points, today))
        else:
            kept.append(ticker)
            if cached:
                series[ticker] = cached
        if returns:
            performance[ticker] = returns
        elif old_perf.get(ticker):
            performance[ticker] = old_perf[ticker]
        history = {d: v for d, v in (old_earn.get(ticker) or {}).get('points') or []}
        if value is not None and day:
            history[str(day)[:10]] = value
        if history:
            earnings[ticker] = dict(name=name, unit='%', source=SOURCE, asOf=max(history),
                                    points=[[d, history[d]] for d in sorted(history)])
    fresh = len(FUNDS) - len(kept)
    return dict(updated=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ') if fresh else (previous or {}).get('updated'),
                status='live' if not kept else 'partial' if fresh else 'cache',
                sources=[SOURCE] if series else [], kept=kept, series=series, earnings=earnings,
                performance=performance), fresh


def main():
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else None
    result, fresh = build(previous, date.today())
    if not fresh:
        print('No sector refreshed; cached sectors.json preserved')
        return 0
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"sectors.json: {fresh}/{len(FUNDS)} funds refreshed, status={result['status']}, kept from cache: {result['kept'] or 'none'}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
