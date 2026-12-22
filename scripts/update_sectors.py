"""Build sectors.json: price performance and yields of US equity sectors and the S&P 500.

Each sector is read through its Select Sector SPDR fund on Yahoo Finance (no key).
Dividend yield = the four most recent quarterly distributions / price. Prices and distributions are both
split-adjusted, so a share split cannot change the ratio. Earnings yield = 100 / the fund's trailing P/E as
Yahoo reports it; that figure has no free history, so each run adds the day's value to what is cached.
A fund keeps its cached series when the fetch fails, its payments stop being quarterly or a yield is implausible.
Each successful OHLC download also refreshes data/assets/<ticker>.json for the shared technical chart;
failed or invalid chart downloads leave the previously published asset file untouched.
"""
import bisect
import calendar
import json
import math
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

from technical import atr, ema, rounded as r, rsi
from update_macro import clean, compact, plausible

OUTPUT = Path(__file__).resolve().parents[1] / 'public/dashboard/data/sectors.json'
CHART_OUTPUT = OUTPUT.parent / 'assets'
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
    """Daily closes -> 1W/MTD/1M/3M/6M/12M decimal returns from verified trading-day endpoints.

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
                **{'1W': ret(last_day - timedelta(days=7))},
                MTD=ret(last_day.replace(day=1) - timedelta(days=1)),
                **{f'{m}M': ret(months_before(last_day, m)) for m in (1, 3, 6, 12)})


def technical_asset(ticker, name, rows, now=None):
    """Verified daily OHLC rows -> the same asset JSON consumed by chart.html.

    Invalid candles are omitted, at least 260 valid trading days are required, and all indicators
    use the main dashboard's formulas. Returning None leaves any previously published chart untouched.
    """
    clean_rows = []
    for row in rows or []:
        try:
            day = date.fromisoformat(str(row[0])[:10]).isoformat()
            open_, high, low, close = (float(value) for value in row[1:5])
        except (TypeError, ValueError, IndexError):
            continue
        values = (open_, high, low, close)
        if (all(math.isfinite(value) and value > 0 for value in values)
                and high >= max(open_, close) and low <= min(open_, close) and low <= high):
            clean_rows.append((day, *values))
    frame = pd.DataFrame(clean_rows, columns=['Day', 'Open', 'High', 'Low', 'Close'])
    if frame.empty:
        return None
    frame = frame.drop_duplicates('Day', keep='last').sort_values('Day')
    if len(frame) < 260:
        return None
    frame.index = pd.to_datetime(frame.pop('Day'))
    close = frame.Close
    e50, e200, rs, at = ema(close, 50), ema(close, 200), rsi(close), atr(frame)
    last = close.iloc[-1]
    trend = ('UPTREND' if last > e50.iloc[-1] > e200.iloc[-1]
             else 'DOWNTREND' if last < e50.iloc[-1] < e200.iloc[-1] else 'SIDEWAYS')
    current = now or datetime.now(timezone.utc)
    eastern = current.astimezone(ZoneInfo('America/New_York'))
    last_day = frame.index[-1]
    intraday = last_day.date() == eastern.date() and eastern.hour < 17
    bars = frame.assign(ema50=e50, ema200=e200, rsi=rs, atr=at).tail(1000)
    full_name = 'SPDR S&P 500 ETF (SPY)' if ticker == 'SPY' else f'{name} Select Sector SPDR ({ticker})'
    return {
        'id': ticker, 'name': full_name, 'group': 'S&P 500 Sectors · Select Sector SPDR',
        'kind': 'equity', 'source': f'{SOURCE}: {ticker}', 'provider': SOURCE,
        'trend': trend, 'strategy': None, 'quadrant': None, 'intraday': intraday,
        'asOf': current.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'bars': {
            't': [day.strftime('%Y-%m-%d') for day in bars.index],
            'o': [r(value) for value in bars.Open], 'h': [r(value) for value in bars.High],
            'l': [r(value) for value in bars.Low], 'c': [r(value) for value in bars.Close],
            'ema50': [r(value) for value in bars.ema50], 'ema200': [r(value) for value in bars.ema200],
            'rsi': [r(value, 2) for value in bars.rsi], 'atr': [r(value) for value in bars.atr],
        },
    }


def fetch_yahoo(ticker):
    import yfinance as yf  # imported lazily so tests run without it
    fund = yf.Ticker(ticker)
    frame = fund.history(period='max', interval='1d', auto_adjust=False)
    prices = [(str(ts)[:10], float(v)) for ts, v in frame['Close'].items()]
    dividends = [(str(ts)[:10], float(v)) for ts, v in frame['Dividends'].items() if v > 0]
    ohlc = [(str(ts)[:10], float(row.Open), float(row.High), float(row.Low), float(row.Close))
            for ts, row in frame[['Open', 'High', 'Low', 'Close']].iterrows()]
    try:
        pe = fund.info.get('trailingPE')
    except Exception:  # noqa: BLE001 - the P/E is optional; the dividend yield still publishes
        pe = None
    return prices, dividends, pe, ohlc


def build(previous, today, fetch=fetch_yahoo):
    start = date(today.year - YEARS, 1, 1).isoformat()
    old, old_earn = (previous or {}).get('series', {}), (previous or {}).get('earnings', {})
    old_perf = (previous or {}).get('performance', {})
    series, earnings, performance, charts, kept = {}, {}, {}, {}, []
    for ticker, name in FUNDS:
        cached, value, day, returns = old.get(ticker), None, None, None
        try:
            downloaded = fetch(ticker)
            prices, dividends, pe = downloaded[:3]
            ohlc = downloaded[3] if len(downloaded) > 3 else None
            points = clean(dividend_yield(prices, dividends), 1, start)
            returns = price_performance(prices)
            value, day = earnings_yield(pe), max((d for d, c in prices if c == c and c > 0), default=None)  # c == c drops NaN
            chart = technical_asset(ticker, name, ohlc)
            if chart:
                charts[ticker] = chart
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
                performance=performance, _charts=charts), fresh


def main():
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else None
    result, fresh = build(previous, date.today())
    charts = result.pop('_charts')
    if not fresh:
        print('No sector refreshed; cached sectors.json and chart assets preserved')
        return 0
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
    CHART_OUTPUT.mkdir(parents=True, exist_ok=True)
    for ticker, chart in charts.items():
        (CHART_OUTPUT / f'{ticker}.json').write_text(
            json.dumps(chart, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"sectors.json: {fresh}/{len(FUNDS)} funds refreshed, status={result['status']}, "
          f"charts={len(charts)}, kept from cache: {result['kept'] or 'none'}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
