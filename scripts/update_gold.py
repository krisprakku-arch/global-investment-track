"""Build public/dashboard/data/gold.json: gold held by SPDR Gold Shares (GLD), in tonnes.

The fund publishes its full daily history as a workbook (no key). The cache is kept when the download
fails, a column is renamed, tonnes and ounces disagree, or the level jumps implausibly, so a change at
the source can never publish a wrong magnitude. Only the tonnes series is published.
"""
import io
import json
import sys
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

from update_macro import clean, compact, plausible

OUTPUT = Path(__file__).resolve().parents[1] / 'public/dashboard/data/gold.json'
GLD_URL = 'https://api.spdrgoldshares.com/api/v1/historical-archive?product=gld&exchange=NYSE&lang=en'
GLD_SHEET = 'US GLD Historical Archive'
GLD_SOURCE = 'SPDR Gold Shares'
OUNCES_PER_TONNE = 32150.7466
YEARS = 11
SERIES = dict(id='GLD_TONNES', name='Gold held by SPDR Gold Shares (GLD)', group='etf', unit='tonnes', freq='D')


def iso_day(value):
    if isinstance(value, (datetime, date)):
        return value.strftime('%Y-%m-%d')
    return datetime.strptime(str(value).strip(), '%d-%b-%Y').strftime('%Y-%m-%d')


def tonnes_rows(rows):
    """Sheet rows (header first) -> (date, tonnes); raises when the columns or the unit are not the expected ones."""
    rows = iter(rows)
    header = [str(c or '').strip() for c in next(rows)]
    try:
        d, t, oz = header.index('Date'), header.index('Tonnes of Gold'), header.index('Total Ounces of Gold in the Trust')
    except ValueError:
        raise ValueError('unexpected GLD columns') from None
    out = []
    for row in rows:
        if len(row) <= max(d, t, oz):
            continue
        tonnes, ounces = row[t], row[oz]
        # Holidays carry text instead of numbers; skip them.
        if isinstance(tonnes, bool) or isinstance(ounces, bool) or not isinstance(tonnes, (int, float)) or not isinstance(ounces, (int, float)):
            continue
        try:
            day = iso_day(row[d])
        except ValueError:
            continue
        out.append((day, tonnes, ounces))
    if not out:
        raise ValueError('no GLD rows')
    _, tonnes, ounces = max(out)
    if tonnes <= 0 or abs(ounces / OUNCES_PER_TONNE / tonnes - 1) > 0.01:
        raise ValueError('GLD tonnes and ounces disagree')  # the unit of one column changed
    return [(day, tonnes) for day, tonnes, _ in out]


def fetch_gld():
    import openpyxl  # imported lazily so tests run without it
    request = urllib.request.Request(GLD_URL, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(request, timeout=60) as response:
        book = openpyxl.load_workbook(io.BytesIO(response.read()), read_only=True, data_only=True)
    return tonnes_rows(book[GLD_SHEET].iter_rows(values_only=True))


def build(previous, today, gld=fetch_gld):
    start = date(today.year - YEARS, 1, 1).isoformat()
    cached = (previous or {}).get('series', {}).get(SERIES['id'])
    try:
        points = clean(gld(), 1, start)
    except Exception as error:  # noqa: BLE001 - any source failure keeps the cache
        print(f"  {SERIES['id']}: fetch failed ({type(error).__name__}: {error})")
        points = []
    if not plausible(points, (cached or {}).get('points'), True):
        return dict(previous or dict(updated=None, sources=[], series={}), status='cache', kept=[SERIES['id']]), 0
    series = dict(name=SERIES['name'], group=SERIES['group'], unit=SERIES['unit'], freq=SERIES['freq'],
                  source=GLD_SOURCE, asOf=points[-1][0], points=compact(points, today))
    return dict(updated=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), status='live',
                sources=[GLD_SOURCE], kept=[], series={SERIES['id']: series}), 1


def main():
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else None
    result, fresh = build(previous, date.today())
    if not fresh:
        print('GLD holdings not refreshed; cached gold.json preserved')
        return 0
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"gold.json: GLD holdings refreshed to {result['series'][SERIES['id']]['asOf']}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
