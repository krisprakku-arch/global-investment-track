"""Build public/dashboard/data/macro.json from FRED series (macro, liquidity, credit spreads).

Source order per series: FRED API (needs FRED_API_KEY) -> TradingView's public FRED mirror -> cached file.
The key is only read from the environment and never written to output or logs.
Published values are normalized to display units; a failed or implausible fetch keeps the cached series.
"""
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

OUTPUT = Path(__file__).resolve().parents[1] / 'public/dashboard/data/macro.json'
FRED_URL = 'https://api.stlouisfed.org/fred/series/observations'
FRED_SOURCE = 'FRED API'
TV_SOURCE = 'TradingView (FRED mirror)'
YEARS = 11          # raw history kept (10 years of charts + 1 year for YoY)
DAILY_DAYS = 730    # daily detail kept for this many days; older points are thinned to weekly
MIN_POINTS = 12

# fred_scale / tv_scale convert each source's native unit into `unit`.
# FRED: WALCL & WTREGEN in USD millions, RRPONTSYD in USD billions, PAYEMS in thousands, spreads in percent.
# TradingView publishes the same series in plain units (USD, persons). guard=True rejects >5x level jumps vs cache;
# a number sets a wider limit for series that really do move many-fold (Fed lending to banks in a bank run).
# fred=False marks a series FRED does not publish (ICE's DXY); it is read from TradingView only.
def S(id, name, group, unit, freq, fred_scale=1, tv_scale=1, tv=None, guard=False, fred=True):
    return dict(id=id, name=name, group=group, unit=unit, freq=freq, fred_scale=fred_scale,
                tv_scale=tv_scale, tv=tv or f'FRED:{id}', guard=guard, fred=fred)

SERIES = [
    S('BAMLH0A0HYM2', 'US High Yield OAS', 'credit', 'bps', 'D', 100, 100),
    S('BAMLC0A0CM', 'US Investment Grade OAS', 'credit', 'bps', 'D', 100, 100),
    S('BAMLH0A1HYBB', 'BB OAS', 'credit', 'bps', 'D', 100, 100),
    S('BAMLH0A2HYB', 'B OAS', 'credit', 'bps', 'D', 100, 100),
    S('BAMLH0A3HYC', 'CCC & Lower OAS', 'credit', 'bps', 'D', 100, 100),
    # Effective yields (percent) of the same ICE BofA indexes: what US companies pay to borrow, by rating.
    S('BAMLC0A0CMEY', 'US Investment Grade Effective Yield', 'credit', '%', 'D'),
    S('BAMLC0A4CBBBEY', 'BBB Effective Yield', 'credit', '%', 'D'),
    S('BAMLH0A1HYBBEY', 'BB Effective Yield', 'credit', '%', 'D'),
    S('BAMLH0A2HYBEY', 'B Effective Yield', 'credit', '%', 'D'),
    S('BAMLH0A3HYCEY', 'CCC & Lower Effective Yield', 'credit', '%', 'D'),
    S('BAMLH0A0HYM2EY', 'US High Yield Effective Yield', 'credit', '%', 'D'),
    S('NFCI', 'Chicago Fed Financial Conditions (NFCI)', 'stress', 'index', 'W'),
    S('STLFSI4', 'St. Louis Fed Financial Stress (STLFSI4)', 'stress', 'index', 'W'),
    S('WALCL', 'Fed Total Assets', 'liquidity', 'USD bn', 'W', 1e-3, 1e-9, guard=True),
    S('RRPONTSYD', 'Overnight Reverse Repo (RRP)', 'liquidity', 'USD bn', 'D', 1, 1e-9),
    S('WTREGEN', 'Treasury General Account (TGA)', 'liquidity', 'USD bn', 'W', 1e-3, 1e-9, guard=True),
    S('SP500', 'S&P 500', 'liquidity', 'index', 'D', tv='SP:SPX', guard=True),
    S('DGS10', 'US 10Y Treasury Yield', 'rates', '%', 'D'),
    S('DGS2', 'US 2Y Treasury Yield', 'rates', '%', 'D'),
    S('DGS3MO', 'US 3M Treasury Yield', 'rates', '%', 'D'),
    S('DFII10', 'US 10Y Real Yield (TIPS)', 'rates', '%', 'D'),
    S('T10Y2Y', '10Y - 2Y Spread', 'rates', 'bps', 'D', 100, 100),
    S('T10Y3M', '10Y - 3M Spread', 'rates', 'bps', 'D', 100, 100),
    S('FEDFUNDS', 'Fed Funds Effective Rate', 'inflation', '%', 'M'),
    S('CPIAUCSL', 'CPI (index)', 'raw', 'index', 'M', guard=True),
    S('PCEPILFE', 'Core PCE (index)', 'raw', 'index', 'M', guard=True),
    S('UNRATE', 'Unemployment Rate', 'labor', '%', 'M'),
    S('SAHMREALTIME', 'Sahm Rule Recession Indicator', 'labor', 'pp', 'M'),
    S('PAYEMS', 'Nonfarm Payrolls (level)', 'raw', 'thousand', 'M', 1, 1e-3, guard=True),
    S('USREC', 'NBER Recession Indicator', 'raw', 'flag', 'M'),
    # Banking system: H.4.1 reserves and Fed loans (FRED USD mn), H.8 deposits (FRED USD bn), quarterly delinquency.
    S('WRESBAL', 'Reserve Balances with Federal Reserve Banks', 'banks', 'USD bn', 'W', 1e-3, 1e-9, guard=True),
    S('DPSACBW027SBOG', 'Deposits, All Commercial Banks', 'banks', 'USD bn', 'W', 1, 1e-9, guard=True),
    S('WLCFLL', 'Fed Loans to Banks (discount window and other facilities)', 'banks', 'USD bn', 'W', 1e-3, 1e-9, guard=200),
    S('DRCRELEXFACBS', 'Delinquency Rate: Commercial Real Estate Loans', 'banks', '%', 'Q'),
    S('DRCCLACBS', 'Delinquency Rate: Credit Card Loans', 'banks', '%', 'Q'),
    S('DRALACBS', 'Delinquency Rate: All Loans', 'banks', '%', 'Q'),
    # Dollar and FX: Fed trade-weighted indexes (2006 = 100), H.4.1 swap lines (FRED USD mn) and H.10 daily rates.
    # SWPT has no level guard: it sits at zero in calm times and reaches hundreds of billions in a dollar squeeze.
    # H.10 pairs missing from the FRED mirror fall back to TradingView market rates, quoted the same way round.
    S('DTWEXBGS', 'Nominal Broad US Dollar Index', 'fx', 'index', 'D', guard=True),
    S('DTWEXEMEGS', 'Nominal Emerging Market Economies US Dollar Index', 'fx', 'index', 'D', guard=True),
    S('DTWEXAFEGS', 'Nominal Advanced Foreign Economies US Dollar Index', 'fx', 'index', 'D', guard=True),
    S('SWPT', 'Central Bank Liquidity Swaps (Fed dollar swap lines)', 'fx', 'USD bn', 'W', 1e-3, 1e-9),
    S('DEXTHUS', 'Thai Baht to One US Dollar', 'fx', 'THB per USD', 'D', tv='FX_IDC:USDTHB', guard=True),
    S('DEXUSEU', 'US Dollars to One Euro', 'fx', 'USD per EUR', 'D', tv='FX_IDC:EURUSD', guard=True),
    S('DEXJPUS', 'Japanese Yen to One US Dollar', 'fx', 'JPY per USD', 'D', tv='FX_IDC:USDJPY', guard=True),
    S('DEXUSUK', 'US Dollars to One British Pound', 'fx', 'USD per GBP', 'D', tv='FX_IDC:GBPUSD', guard=True),
    S('DEXCHUS', 'Chinese Yuan to One US Dollar', 'fx', 'CNY per USD', 'D', guard=True),
    # ICE's US Dollar Index (6 currencies, 1973 = 100) is licensed and not on FRED; market feed only.
    S('DXY', 'US Dollar Index (ICE DXY)', 'fx', 'index', 'D', tv='TVC:DXY', guard=True, fred=False),
    # Gold: FRED no longer carries the LBMA gold and silver fixes, so spot prices are market feeds only.
    # The 10-year breakeven joins the real yield (DFII10) and dollar already above as gold's main drivers.
    S('XAUUSD', 'Gold Spot (USD per troy ounce)', 'gold', 'USD/oz', 'D', tv='OANDA:XAUUSD', guard=True, fred=False),
    S('XAGUSD', 'Silver Spot (USD per troy ounce)', 'gold', 'USD/oz', 'D', tv='OANDA:XAGUSD', guard=True, fred=False),
    S('T10YIE', 'US 10Y Breakeven Inflation Rate', 'gold', '%', 'D'),
]
DERIVED = {
    'NETLIQ': dict(name='US Net Liquidity (WALCL - RRP - TGA)', group='liquidity', unit='USD bn', freq='W'),
    'HY_IG': dict(name='HY - IG Quality Spread', group='credit', unit='bps', freq='D'),
    'CPI_YOY': dict(name='CPI YoY', group='inflation', unit='%', freq='M'),
    'COREPCE_YOY': dict(name='Core PCE YoY', group='inflation', unit='%', freq='M'),
    'PAYEMS_CHG': dict(name='Nonfarm Payrolls monthly change', group='labor', unit='thousand', freq='M'),
    'GOLD_SILVER': dict(name='Gold / Silver Ratio', group='gold', unit='ratio', freq='D'),
    'GOLD_THB': dict(name='Gold 96.5% in Thai baht per baht-weight (estimate from spot and USD/THB)', group='gold',
                     unit='THB per baht-weight', freq='D'),
}
# One Thai baht-weight of 96.5% gold bar is 15.244 g; a troy ounce is 31.1034768 g.
BAHT_WEIGHT_PER_OUNCE = 15.244 / 31.1034768 * 0.965


def clean(rows, scale=1, start='0000-00-00'):
    """rows: iterable of (date, value) -> sorted unique [[YYYY-MM-DD, float]] in display units."""
    values = {}
    for d, v in rows:
        d = str(d)[:10]
        try:
            date.fromisoformat(d)
            n = float(v)
        except (TypeError, ValueError):
            continue  # FRED marks missing observations with "."
        if d < start or not math.isfinite(n):
            continue
        values[d] = round(n * scale, 4)
    return [[d, values[d]] for d in sorted(values)]


def compact(points, today, daily_days=DAILY_DAYS):
    """Keep daily detail for the recent window; before it keep the last observation of each ISO week."""
    edge = (today - timedelta(days=daily_days)).isoformat()
    weekly = {}
    for d, v in points:
        if d < edge:
            weekly[tuple(date.fromisoformat(d).isocalendar()[:2])] = [d, v]
    return sorted(weekly.values()) + [p for p in points if p[0] >= edge]


def plausible(fresh, cached, guard):
    if len(fresh) < MIN_POINTS:
        return False
    if guard and cached:
        a, b = fresh[-1][1], cached[-1][1]
        limit = 5 if guard is True else guard
        if a <= 0 or b <= 0 or not 1 / limit <= a / b <= limit:
            return False  # most likely a unit change at the source; keep the verified cache
    return True


def extend(points, cached, start):
    """Put cached history in front of a fresh series that starts later (FRED serves only 3 years of ICE indexes)."""
    if not points or not cached:
        return points
    return [p for p in cached if start <= p[0] < points[0][0]] + points


def yoy(points):
    by = dict(points)
    out = []
    for d, v in points:
        prev = by.get(f'{int(d[:4]) - 1}{d[4:]}')
        if prev:
            out.append([d, round((v / prev - 1) * 100, 2)])
    return out


def diff(points):
    return [[d, round(v - points[i][1], 1)] for i, (d, v) in enumerate(points[1:])]


def asof(points, day, max_gap=10):
    """Latest value on or before `day`, or None when the series is more than max_gap days behind."""
    found = None
    for d, v in points:
        if d > day:
            break
        found = (d, v)
    if not found or (date.fromisoformat(day) - date.fromisoformat(found[0])).days > max_gap:
        return None
    return found[1]


def net_liquidity(walcl, rrp, tga):
    out = []
    for d, assets in walcl:
        r, t = asof(rrp, d), asof(tga, d)
        if r is not None and t is not None:
            out.append([d, round(assets - r - t, 1)])
    return out


def spread(a, b):
    other = dict(b)
    return [[d, round(v - other[d], 1)] for d, v in a if d in other]


def ratio(a, b):
    other = dict(b)
    return [[d, round(v / other[d], 2)] for d, v in a if other.get(d)]


def thai_gold(gold, usdthb):
    """Spot gold converted to baht per baht-weight of 96.5% gold; days without a recent USD/THB rate are skipped."""
    out = []
    for d, usd in gold:
        rate = asof(usdthb, d)
        if rate is not None:
            out.append([d, round(usd * rate * BAHT_WEIGHT_PER_OUNCE)])
    return out


def recessions(flags):
    spans, start, last = [], None, None
    for d, v in flags:
        if v >= 1 and start is None:
            start = d
        if v < 1 and start is not None:
            spans.append([start, last])
            start = None
        last = d
    if start is not None:
        spans.append([start, last])
    return spans


def fetch_fred(series_id, key, start):
    query = urllib.parse.urlencode(dict(series_id=series_id, api_key=key, file_type='json', observation_start=start))
    for attempt in range(3):
        try:
            with urllib.request.urlopen(f'{FRED_URL}?{query}', timeout=30) as response:
                data = json.load(response)
            return [(o.get('date'), o.get('value')) for o in data.get('observations', [])]
        except urllib.error.HTTPError as error:
            # Never echo the URL: it carries the API key.
            if error.code == 429 and attempt < 2:
                time.sleep(5 * (attempt + 1))
                continue
            raise RuntimeError(f'FRED HTTP {error.code}') from None
        except (urllib.error.URLError, TimeoutError, ValueError):
            if attempt == 2:
                raise RuntimeError('FRED unreachable') from None
            time.sleep(2)
    return []


FX_FEEDS = ('FX_IDC:', 'TVC:DXY', 'OANDA:')


def bar_day(symbol, ts):
    """FX and spot metal daily bars open at 21:00-22:00 UTC the evening before; label them with the trading day they cover."""
    return str(ts + timedelta(hours=6) if symbol.startswith(FX_FEEDS) else ts)[:10]


def fetch_tradingview(symbol):
    import tradingview  # needs websocket-client; imported lazily so tests run without it
    frame = tradingview.history(symbol, 3000)
    if frame is None:
        return []
    return [(bar_day(symbol, ts), close) for ts, close in frame['Close'].items()]


def load_series(spec, key, start, fred=fetch_fred, tv=fetch_tradingview):
    """Return (points, source) from the first source that answers, else (None, None)."""
    mirror = TV_SOURCE if spec['tv'].startswith('FRED:') else 'TradingView'
    attempts = ([(FRED_SOURCE, lambda: fred(spec['id'], key, start), spec['fred_scale'])] if key and spec['fred'] else []) + \
               [(mirror, lambda: tv(spec['tv']), spec['tv_scale'])]
    for source, call, scale in attempts:
        try:
            points = clean(call(), scale, start)
        except Exception as error:  # noqa: BLE001 - any source failure falls through to the next source
            print(f"  {spec['id']}: {source} failed ({type(error).__name__}: {error})")
            continue
        if points:
            return points, source
    return None, None


def build(previous, key, today, fred=fetch_fred, tv=fetch_tradingview):
    start = date(today.year - YEARS, 1, 1).isoformat()
    old = (previous or {}).get('series', {})
    series, kept = {}, []
    for spec in SERIES:
        cached = old.get(spec['id'])
        points, source = load_series(spec, key, start, fred, tv)
        if points and plausible(points, (cached or {}).get('points'), spec['guard']):
            points = extend(points, cached and cached.get('points'), start)
            series[spec['id']] = dict(name=spec['name'], group=spec['group'], unit=spec['unit'], freq=spec['freq'],
                                      source=source, asOf=points[-1][0], points=compact(points, today))
        elif cached:
            series[spec['id']] = cached
            kept.append(spec['id'])
        else:
            kept.append(spec['id'])
    pts = lambda sid: series.get(sid, {}).get('points') or []
    derived = dict(NETLIQ=net_liquidity(pts('WALCL'), pts('RRPONTSYD'), pts('WTREGEN')),
                   HY_IG=spread(pts('BAMLH0A0HYM2'), pts('BAMLC0A0CM')),
                   CPI_YOY=yoy(pts('CPIAUCSL')), COREPCE_YOY=yoy(pts('PCEPILFE')), PAYEMS_CHG=diff(pts('PAYEMS')),
                   GOLD_SILVER=ratio(pts('XAUUSD'), pts('XAGUSD')), GOLD_THB=thai_gold(pts('XAUUSD'), pts('DEXTHUS')))
    for sid, points in derived.items():
        if len(points) >= MIN_POINTS:
            series[sid] = dict(DERIVED[sid], source='derived', asOf=points[-1][0], points=points)
        elif sid in old:
            series[sid] = old[sid]
    fresh = len(SERIES) - len(kept)
    return dict(updated=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ') if fresh else (previous or {}).get('updated'),
                status='live' if not kept else 'partial' if fresh else 'cache',
                sources=sorted({s['source'] for s in series.values() if s.get('source') != 'derived'}),
                kept=kept, recessions=recessions(pts('USREC')), series=series), fresh


def main():
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else None
    key = os.environ.get('FRED_API_KEY', '').strip()
    print('FRED_API_KEY set: using FRED API' if key else 'FRED_API_KEY not set: using TradingView FRED mirror')
    result, fresh = build(previous, key, date.today())
    if not fresh:
        print('No series refreshed; cached macro.json preserved')
        return 0
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"macro.json: {fresh}/{len(SERIES)} series refreshed, status={result['status']}, kept from cache: {result['kept'] or 'none'}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
