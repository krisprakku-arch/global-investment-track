"""Build public/dashboard/data/shipping.json: ships through the Strait of Hormuz and other oil chokepoints.

Source order: IMF PortWatch daily chokepoint data (public, no key) -> for Hormuz only, hormuz.now's stored copy
of the same PortWatch rows -> cached file. hormuz.now's own AIS crossing count adds days PortWatch has not
published yet. Daily counts are published as 7-day averages; a chokepoint whose source does not answer, returns
another passage's rows or has gaps keeps its cache, so one passage's traffic is never shown as another's.
"""
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from update_macro import MIN_POINTS, compact

OUTPUT = Path(__file__).resolve().parents[1] / 'public/dashboard/data/shipping.json'
IMF_URL = 'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query'
MIRROR_URL = 'https://hormuz.now/api/portwatch'
AIS_URL = 'https://hormuz.now/api/daily.json'
IMF_SOURCE = 'IMF PortWatch'
MIRROR_SOURCE = 'IMF PortWatch (via hormuz.now)'
AIS_SOURCE = 'hormuz.now (AIS)'
START = '2019-01-01'
REFRESH_DAYS = 90     # PortWatch revises recent days, so this much history is re-read on every run
AGENT = {'User-Agent': 'Mozilla/5.0 (market dashboard data updater)'}

# `expect` must appear in the passage name IMF returns for the id, so a renumbered id is rejected.
CHOKEPOINTS = [
    dict(key='HORMUZ', portid='chokepoint6', expect='Hormuz', name='Strait of Hormuz', mirror=True),
    dict(key='BABELMANDEB', portid='chokepoint4', expect='Mandeb', name='Bab el-Mandeb Strait'),
    dict(key='SUEZ', portid='chokepoint1', expect='Suez', name='Suez Canal'),
    dict(key='CAPE', portid='chokepoint7', expect='Good Hope', name='Cape of Good Hope'),
]
# metric suffix -> (row field, label, unit, scale)
METRICS = {
    'TANKER': ('tanker', 'tankers', 'ships/day', 1),
    'TOTAL': ('total', 'all ships', 'ships/day', 1),
    'CAP': ('capacityTanker', 'tanker capacity', 'M dwt/day', 1e-6),
}


def get_json(url, timeout=40):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=timeout) as response:
        return json.load(response)


def iso_day(value):
    """ArcGIS returns date-only fields as YYYY-MM-DD text and timestamp fields as epoch milliseconds."""
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value / 1000, timezone.utc).strftime('%Y-%m-%d')
    day = str(value)[:10]
    date.fromisoformat(day)
    return day


def fetch_imf(spec, start, attempts=3, pause=15, get=get_json):
    """Daily rows for one chokepoint from `start`; raises when IMF does not answer or returns another passage."""
    rows, offset = [], 0
    while True:
        query = urllib.parse.urlencode({
            'where': f"portid='{spec['portid']}' AND date >= DATE '{start}'",
            'outFields': 'date,portid,portname,n_tanker,n_total,capacity_tanker',
            'orderByFields': 'date ASC', 'resultOffset': offset, 'resultRecordCount': 2000,
            'returnGeometry': 'false', 'f': 'json'})
        for attempt in range(attempts):
            data = None
            try:
                data = get(f'{IMF_URL}?{query}')
            except (urllib.error.URLError, TimeoutError, ValueError):
                pass
            if data and 'features' in data:
                break
            if attempt == attempts - 1:
                raise RuntimeError('IMF PortWatch busy or unreachable')
            time.sleep(pause)   # the service shares one request quota and often answers 429
        page = [f['attributes'] for f in data['features']]
        for a in page:
            if a.get('portid') != spec['portid'] or spec['expect'] not in str(a.get('portname')):
                raise ValueError('unexpected chokepoint')
            rows.append(dict(date=iso_day(a['date']), tanker=a['n_tanker'], total=a['n_total'], capacityTanker=a['capacity_tanker']))
        offset += len(page)
        if not page or not data.get('exceededTransferLimit'):
            return rows


def fetch_mirror(spec, start, get=get_json):
    data = get(MIRROR_URL)
    if data.get('portid') != spec['portid']:
        raise ValueError('unexpected chokepoint')
    return [dict(date=iso_day(r['date']), tanker=r['tanker'], total=r['total'], capacityTanker=r['capacityTanker'])
            for r in data['days'] if r['date'] >= start]


def fetch_ais(get=get_json):
    """hormuz.now's own count of commercial crossings per UTC day; the unfinished current day is left out."""
    return [dict(date=iso_day(r['date']), tanker=r['tankers'], total=r['total'])
            for r in get(AIS_URL)['days'] if not r.get('partial')]


def average7(rows, field, scale=1):
    """7-day average ending on each day; only where all seven calendar days are present and numeric."""
    by = {r['date']: r.get(field) for r in rows}
    out = []
    for day in sorted(by):
        d = date.fromisoformat(day)
        week = [by.get((d - timedelta(days=k)).isoformat()) for k in range(7)]
        if all(isinstance(v, (int, float)) for v in week):
            out.append([day, round(sum(week) / 7 * scale, 3)])
    return out


def merge(cached, fresh):
    """Cached points before the first fresh day, then the fresh points (recent days get revised at the source)."""
    if not fresh:
        return cached or []
    return [p for p in (cached or []) if p[0] < fresh[0][0]] + fresh


def load_rows(spec, start, imf=fetch_imf, mirror=fetch_mirror, state=None):
    """Rows and source name; once IMF is busy in a run the remaining chokepoints skip it instead of waiting again."""
    state = state if state is not None else {}
    attempts = ([] if state.get('imf_busy') else [(IMF_SOURCE, imf)]) + ([(MIRROR_SOURCE, mirror)] if spec.get('mirror') else [])
    for source, call in attempts:
        try:
            rows = call(spec, start)
        except Exception as error:  # noqa: BLE001 - any source failure falls through to the next source
            print(f"  {spec['key']}: {source} failed ({type(error).__name__}: {error})")
            if source == IMF_SOURCE and isinstance(error, RuntimeError):
                state['imf_busy'] = True
            continue
        if rows:
            return rows, source
    return None, None


def build(previous, today, imf=fetch_imf, mirror=fetch_mirror, ais=fetch_ais):
    old = (previous or {}).get('series', {})
    series, kept, state = {}, [], {}

    def publish(key, suffix, name, unit, rows, field, scale, source):
        sid = f'{key}_{suffix}'
        cached = (old.get(sid) or {}).get('points')
        points = merge(cached, average7(rows or [], field, scale))
        if rows and len(points) >= MIN_POINTS:
            series[sid] = dict(name=name, group='shipping', unit=unit, freq='D', source=source,
                               asOf=points[-1][0], points=compact(points, today))
            return True
        if sid in old:
            series[sid] = old[sid]
        return False

    for spec in CHOKEPOINTS:
        have = all(f"{spec['key']}_{m}" in old for m in METRICS)
        last = max((old[f"{spec['key']}_{m}"]['asOf'] for m in METRICS), default=START) if have else START
        start = max(START, (date.fromisoformat(last) - timedelta(days=REFRESH_DAYS)).isoformat()) if have else START
        rows, source = load_rows(spec, start, imf, mirror, state)
        done = [publish(spec['key'], m, f"{spec['name']}: {label}, 7-day average", unit, rows, field, scale, source)
                for m, (field, label, unit, scale) in METRICS.items()]
        if not all(done):
            kept.append(spec['key'])
    try:
        rows = ais()
    except Exception as error:  # noqa: BLE001
        print(f'  HORMUZ_AIS: {AIS_SOURCE} failed ({type(error).__name__}: {error})')
        rows = None
    done = [publish('HORMUZ_AIS', m, f'Strait of Hormuz AIS crossings: {label}, 7-day average', 'ships/day', rows, field, 1, AIS_SOURCE)
            for m, (field, label) in {'TANKER': ('tanker', 'tankers'), 'TOTAL': ('total', 'all ships')}.items()]
    if not all(done):
        kept.append('HORMUZ_AIS')
    fresh = len(CHOKEPOINTS) + 1 - len(kept)
    return dict(updated=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ') if fresh else (previous or {}).get('updated'),
                status='live' if not kept else 'partial' if fresh else 'cache',
                sources=sorted({s['source'] for s in series.values()}), kept=kept, series=series), fresh


def main():
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else None
    result, fresh = build(previous, date.today())
    if not fresh:
        print('No chokepoint refreshed; cached shipping.json preserved')
        return 0
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"shipping.json: {fresh}/{len(CHOKEPOINTS) + 1} sources refreshed, status={result['status']}, kept from cache: {result['kept'] or 'none'}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
