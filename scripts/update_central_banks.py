"""Build public/dashboard/data/central_banks.json: gold reported by central banks, in tonnes.

Source: the IMF International Liquidity dataset (gold reserves by volume, monthly, no key). Only what
central banks report to the IMF is counted; nothing is estimated. The cache is kept when the request
fails, the indicator, unit or frequency is not the expected one, or the totals do not match the IMF's
own world total, so a change at the source can never publish a wrong magnitude.
"""
import calendar
import json
import re
import sys
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

OUTPUT = Path(__file__).resolve().parents[1] / 'public/dashboard/data/central_banks.json'
API = 'https://api.imf.org/external/sdmx/2.1/data/IMF.STA,IL/.RGV_REVS..M?startPeriod={start}'
SOURCE = 'IMF International Liquidity'
EXPECTED = dict(INDICATOR='RGV_REVS', UNIT='FTO', FREQUENCY='M')
OUNCES_PER_TONNE = 32150.7466
YEARS = 11
WORLD = 'G001'
INSTITUTIONS = {'IMF', 'BIS'}                # international bodies, not central banks
GROUP = re.compile(r'^GX?\d+$')              # IMF country groups such as G001 (World)
MIN_HOLDERS, MIN_MONTHS = 100, 24
WORLD_RANGE = (25000, 45000)                 # tonnes held by all central banks; outside it the unit has changed
WORLD_TOLERANCE = 0.03                       # allowed gap between our total and the IMF world total
COMPLETE_SHARE = 0.75                        # a month counts once 75% of the banks reporting a year earlier have reported
MAX_GAP = 12                                 # months; a longer silence is not booked as one month's purchase
MOVER_MIN = 0.5                              # tonnes


def month_index(month):
    return int(month[:4]) * 12 + int(month[5:7]) - 1


def month_of(index):
    return f'{index // 12:04d}-{index % 12 + 1:02d}'


def month_end(month):
    year, mon = int(month[:4]), int(month[5:7])
    return f'{month}-{calendar.monthrange(year, mon)[1]:02d}'


def parse(payload):
    """IMF SDMX-JSON -> {code: (name, {YYYY-MM: tonnes})}; raises when it is not monthly gold volume in fine troy ounces."""
    dims = payload['structure']['dimensions']
    series_dims = {d['id']: d['values'] for d in dims['series']}
    if [d['id'] for d in dims['series']][0] != 'COUNTRY':
        raise ValueError('unexpected IMF dimensions')
    for key, code in EXPECTED.items():
        if [v['id'] for v in series_dims.get(key, [])] != [code]:
            raise ValueError(f'unexpected IMF {key.lower()}')
    periods = [v['id'] for v in dims['observation'][0]['values']]
    out = {}
    for key, series in payload['dataSets'][0]['series'].items():
        country = series_dims['COUNTRY'][int(key.split(':')[0])]
        values = {}
        for index, obs in series['observations'].items():
            period = periods[int(index)]
            if not re.fullmatch(r'\d{4}-M\d{2}', period):
                raise ValueError('unexpected IMF period')
            try:
                ounces = float(obs[0])
            except (TypeError, ValueError):
                continue
            if ounces >= 0:
                values[period.replace('-M', '-')] = ounces / OUNCES_PER_TONNE
        if values:
            out[country['id']] = (country.get('name', country['id']), values)
    return out


def at_or_before(values, month):
    hits = [m for m in values if m <= month]
    return values[max(hits)] if hits else None


def summarise(table):
    """-> dict(asOf, net, total, pending, movers); raises when the data do not add up to the IMF world total."""
    banks = {c: v for c, v in table.items() if c not in INSTITUTIONS and not GROUP.match(c)}
    if len(banks) < MIN_HOLDERS:
        raise ValueError('too few central banks')
    net, reporters = {}, {}
    for _, values in banks.values():
        months = sorted(values)
        for prev, month in zip(months, months[1:]):
            if month_index(month) - month_index(prev) > MAX_GAP:
                continue
            net[month] = net.get(month, 0) + values[month] - values[prev]
            reporters[month] = reporters.get(month, 0) + 1
    months = sorted(net)

    def complete(month):
        base = reporters.get(month_of(month_index(month) - 12))
        return base is None or reporters[month] >= COMPLETE_SHARE * base
    while months and not complete(months[-1]):
        months.pop()
    if len(months) < MIN_MONTHS:
        raise ValueError('too few complete months')
    as_of = months[-1]

    def total(month):
        return sum(v for v in (at_or_before(values, month) for _, values in banks.values()) if v is not None)
    if not WORLD_RANGE[0] <= total(as_of) <= WORLD_RANGE[1]:
        raise ValueError('central bank total outside the plausible range')
    world = table.get(WORLD)
    if not world or as_of not in world[1]:
        raise ValueError('IMF world total missing')
    others = sum(at_or_before(table[c][1], as_of) or 0 for c in INSTITUTIONS if c in table)
    if abs((total(as_of) + others) / world[1][as_of] - 1) > WORLD_TOLERANCE:
        raise ValueError('central bank total does not match the IMF world total')

    year_ago, prev = month_of(month_index(as_of) - 12), month_of(month_index(as_of) - 1)
    movers = []
    for code, (name, values) in banks.items():
        now, then = at_or_before(values, as_of), at_or_before(values, year_ago)
        if now is None or then is None:
            continue
        m1 = values[as_of] - values[prev] if as_of in values and prev in values else None
        if abs(now - then) < MOVER_MIN and abs(m1 or 0) < MOVER_MIN:
            continue
        movers.append(dict(code=code, name=name, asOf=max(m for m in values if m <= as_of), tonnes=round(now, 1),
                           m1=None if m1 is None else round(m1, 1) + 0.0, m12=round(now - then, 1) + 0.0))
    movers.sort(key=lambda m: -m['m12'])
    return dict(asOf=as_of, net=[[month_end(m), round(net[m], 1) + 0.0] for m in months],
                total=[[month_end(m), round(total(m), 1)] for m in months],
                pending=[[m, reporters[m]] for m in sorted(net) if m > as_of],
                reporters=reporters[as_of], movers=movers)


def fetch(today):
    request = urllib.request.Request(API.format(start=f'{today.year - YEARS - 1}-12'),
                                     headers={'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def country_history(table):
    """Publish actual monthly observations; a missing month is never treated as zero purchases."""
    countries = {}
    for code, (name, values) in table.items():
        if code in INSTITUTIONS or GROUP.match(code):
            continue
        months = sorted(values)
        if not months:
            continue
        latest = months[-1]
        prev = month_of(month_index(latest) - 1)
        year_ago = month_of(month_index(latest) - 12)
        net = []
        for month in months:
            before = month_of(month_index(month) - 1)
            net.append([month_end(month), round(values[month] - values[before], 1) + 0.0 if before in values else None])
        countries[code] = dict(name=name, asOf=latest, source=SOURCE, tonnes=round(values[latest], 1),
                               m1=round(values[latest] - values[prev], 1) + 0.0 if prev in values else None,
                               m12=round(values[latest] - values[year_ago], 1) + 0.0 if year_ago in values else None,
                               holdings=[[month_end(m), round(values[m], 1)] for m in months], net=net)
    return countries


def build(previous, today, source=fetch):
    try:
        table = parse(source(today))
        summary = summarise(table)
    except Exception as error:  # noqa: BLE001 - any source failure keeps the cache
        print(f'  central banks: not refreshed ({type(error).__name__}: {error})')
        return dict(previous or dict(updated=None, series={}, movers=[], pending=[]), status='cache'), 0
    end = month_end(summary['asOf'])

    def series(name, points):
        return dict(name=name, group='official', unit='tonnes', freq='M', source=SOURCE, asOf=end, points=points)
    return dict(updated=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), status='live', source=SOURCE,
                asOf=summary['asOf'], reporters=summary['reporters'], pending=summary['pending'], movers=summary['movers'],
                countries=country_history(table),
                series=dict(CB_NET=series('Net gold purchases reported by central banks', summary['net']),
                            CB_TONNES=series('Gold held by central banks', summary['total']))), 1


def main():
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else None
    result, fresh = build(previous, date.today())
    if not fresh:
        print('Central bank gold not refreshed; cached central_banks.json preserved')
        return 0
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"central_banks.json: central bank gold refreshed to {result['asOf']}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
