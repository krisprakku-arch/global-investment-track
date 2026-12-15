"""Build public/dashboard/data/energy.json: oil and gas prices, refining margins and US petroleum stocks.

Prices are front-month futures from TradingView (public, no login); stocks, production and refinery
utilization are EIA weekly series downloaded without a key. Each series keeps its cache when a fetch
fails, the source's unit label changes, or the level jumps implausibly, so wrong magnitudes are never published.
"""
import json
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from update_macro import MIN_POINTS, clean, compact, plausible

OUTPUT = Path(__file__).resolve().parents[1] / 'public/dashboard/data/energy.json'
EIA_URL = 'https://www.eia.gov/dnav/pet/hist_xls/{id}w.xls'
TV_SOURCE = 'TradingView (NYMEX futures)'
EIA_SOURCE = 'EIA Weekly Petroleum Status Report'
YEARS = 11
GALLONS_PER_BARREL = 42

# `expect` must appear in the EIA sheet title, so a unit change at the source is rejected instead of rescaled wrongly.
SERIES = [
    dict(id='WTI', name='WTI crude oil, front month', group='price', unit='USD/bbl', freq='D', tv='NYMEX:CL1!'),
    dict(id='BRENT', name='Brent crude oil, front month', group='price', unit='USD/bbl', freq='D', tv='NYMEX:BZ1!'),
    dict(id='NATGAS', name='Henry Hub natural gas, front month', group='price', unit='USD/MMBtu', freq='D', tv='NYMEX:NG1!'),
    dict(id='TTF', name='Dutch TTF natural gas, front month', group='price', unit='EUR/MWh', freq='D', tv='NYMEX:TTF1!'),
    dict(id='RBOB', name='RBOB gasoline, front month', group='raw', unit='USD/gal', freq='D', tv='NYMEX:RB1!'),
    dict(id='HO', name='NY Harbor ULSD (heating oil), front month', group='raw', unit='USD/gal', freq='D', tv='NYMEX:HO1!'),
    dict(id='WCESTUS1', name='US commercial crude oil stocks', group='stocks', unit='M bbl', freq='W', scale=1e-3, expect='Thousand Barrels)'),
    dict(id='WCSSTUS1', name='US Strategic Petroleum Reserve', group='stocks', unit='M bbl', freq='W', scale=1e-3, expect='Thousand Barrels)'),
    dict(id='WGTSTUS1', name='US total gasoline stocks', group='stocks', unit='M bbl', freq='W', scale=1e-3, expect='Thousand Barrels)'),
    dict(id='WDISTUS1', name='US distillate fuel oil stocks', group='stocks', unit='M bbl', freq='W', scale=1e-3, expect='Thousand Barrels)'),
    dict(id='WCRFPUS2', name='US crude oil field production', group='supply', unit='M b/d', freq='W', scale=1e-3, expect='Thousand Barrels per Day)'),
    dict(id='WPULEUS3', name='US refinery utilization', group='supply', unit='%', freq='W', scale=1, expect='(Percent)'),
]
DERIVED = {
    'BRENT_WTI': dict(name='Brent - WTI spread', group='price', unit='USD/bbl', freq='D'),
    'CRACK321': dict(name='3:2:1 crack spread', group='crack', unit='USD/bbl', freq='D'),
    'CRACK_GAS': dict(name='Gasoline crack spread', group='crack', unit='USD/bbl', freq='D'),
    'CRACK_DIESEL': dict(name='Diesel crack spread', group='crack', unit='USD/bbl', freq='D'),
}


def session_day(ts):
    """Futures daily bars open the evening before (22:00-23:00 UTC); label them with the trading day."""
    return (ts + timedelta(hours=6)).strftime('%Y-%m-%d')


def fetch_tradingview(symbol):
    import tradingview  # needs websocket-client; imported lazily so tests run without it
    frame = tradingview.history(symbol, 3000)
    if frame is None:
        return []
    return [(session_day(ts.to_pydatetime()), close) for ts, close in frame['Close'].items()]


def parse_eia(raw, series_id, expect):
    """Rows of (date, value) from an EIA history workbook; raises when the sheet is not the expected series/unit."""
    import xlrd  # imported lazily so tests run without it
    book = xlrd.open_workbook(file_contents=raw)
    sheet = book.sheet_by_name('Data 1')
    if str(sheet.cell_value(1, 1)).strip() != series_id:
        raise ValueError('unexpected EIA series')
    if expect not in str(sheet.cell_value(2, 1)):
        raise ValueError('unexpected EIA unit')
    rows = []
    for r in range(3, sheet.nrows):
        day, value = sheet.cell_value(r, 0), sheet.cell_value(r, 1)
        if isinstance(day, float) and value != '':
            rows.append((xlrd.xldate_as_datetime(day, book.datemode).strftime('%Y-%m-%d'), value))
    return rows


def fetch_eia(series_id, expect):
    request = urllib.request.Request(EIA_URL.format(id=series_id), headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(request, timeout=40) as response:
        return parse_eia(response.read(), series_id, expect)


def spread(a, b):
    other = dict(b)
    return [[d, round(v - other[d], 2)] for d, v in a if d in other]


def crack_321(wti, gasoline, diesel):
    """(2 x gasoline + 1 x diesel - 3 x crude) / 3 in USD per barrel; products are quoted in USD per gallon."""
    g, h = dict(gasoline), dict(diesel)
    return [[d, round((2 * g[d] * GALLONS_PER_BARREL + h[d] * GALLONS_PER_BARREL - 3 * v) / 3, 2)]
            for d, v in wti if d in g and d in h]


def product_crack(wti, product):
    """One barrel of product minus one barrel of crude, USD per barrel."""
    p = dict(product)
    return [[d, round(p[d] * GALLONS_PER_BARREL - v, 2)] for d, v in wti if d in p]


def load_series(spec, start, tv=fetch_tradingview, eia=fetch_eia):
    try:
        if 'tv' in spec:
            return clean(tv(spec['tv']), 1, start), TV_SOURCE
        return clean(eia(spec['id'], spec['expect']), spec['scale'], start), EIA_SOURCE
    except Exception as error:  # noqa: BLE001 - any source failure keeps the cache
        print(f"  {spec['id']}: fetch failed ({type(error).__name__}: {error})")
        return None, None


def build(previous, today, tv=fetch_tradingview, eia=fetch_eia):
    start = date(today.year - YEARS, 1, 1).isoformat()
    old = (previous or {}).get('series', {})
    series, kept, full = {}, [], {}
    for spec in SERIES:
        cached = old.get(spec['id'])
        points, source = load_series(spec, start, tv, eia)
        if points and plausible(points, (cached or {}).get('points'), True):
            full[spec['id']] = points
            series[spec['id']] = dict(name=spec['name'], group=spec['group'], unit=spec['unit'], freq=spec['freq'],
                                      source=source, asOf=points[-1][0], points=compact(points, today))
        else:
            kept.append(spec['id'])
            if cached:
                series[spec['id']] = cached
    pts = lambda sid: full.get(sid) or series.get(sid, {}).get('points') or []
    derived = dict(BRENT_WTI=spread(pts('BRENT'), pts('WTI')),
                   CRACK321=crack_321(pts('WTI'), pts('RBOB'), pts('HO')),
                   CRACK_GAS=product_crack(pts('WTI'), pts('RBOB')),
                   CRACK_DIESEL=product_crack(pts('WTI'), pts('HO')))
    for sid, points in derived.items():
        if len(points) >= MIN_POINTS:
            series[sid] = dict(DERIVED[sid], source='derived', asOf=points[-1][0], points=compact(points, today))
        elif sid in old:
            series[sid] = old[sid]
    fresh = len(SERIES) - len(kept)
    return dict(updated=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ') if fresh else (previous or {}).get('updated'),
                status='live' if not kept else 'partial' if fresh else 'cache',
                sources=sorted({s['source'] for s in series.values() if s.get('source') != 'derived'}),
                kept=kept, series=series), fresh


def main():
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else None
    result, fresh = build(previous, date.today())
    if not fresh:
        print('No series refreshed; cached energy.json preserved')
        return 0
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"energy.json: {fresh}/{len(SERIES)} series refreshed, status={result['status']}, kept from cache: {result['kept'] or 'none'}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
