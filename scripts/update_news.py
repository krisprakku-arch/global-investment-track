"""Build public/dashboard/data/news.json: a short list of market headlines for the home page.

Public RSS feeds only (no key). Only the publisher's own headline, its link, the outlet name and the
publication time are published, never article text. A headline is kept only when it is recent, links
to the outlet's own site over https and matches a market topic; the cache is kept when too few pass,
so a feed outage or format change can never blank or pollute the box.
"""
import html
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit

OUTPUT = Path(__file__).resolve().parents[1] / 'public/dashboard/data/news.json'
UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36'
MAX_BYTES = 2_000_000
MAX_AGE = timedelta(hours=72)      # covers a weekend, when the newest stories are from Friday
MAX_ITEMS, MIN_ITEMS, PER_TAG = 6, 3, 2
CNBC = 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id='
FEEDS = [
    dict(source='CNBC', host='cnbc.com', url=CNBC + '100003114'),      # top news
    dict(source='CNBC', host='cnbc.com', url=CNBC + '15839069'),       # investing
    dict(source='CNBC', host='cnbc.com', url=CNBC + '20910258'),       # economy
    dict(source='CNBC', host='cnbc.com', url=CNBC + '10000664'),       # finance
    dict(source='CNBC', host='cnbc.com', url=CNBC + '15839135'),       # earnings
    dict(source='MarketWatch', host='marketwatch.com', url='https://feeds.content.dowjones.io/public/rss/mw_topstories'),
    dict(source='Federal Reserve', host='federalreserve.gov', url='https://www.federalreserve.gov/feeds/press_monetary.xml'),
]
# First match wins, so a Fed story about inflation is filed under the Fed.
TAGS = [
    ('fed', r"\b(fed|fomc|federal reserve|powell|rate (hike|cut)s?|interest rates?|raises? rates|cuts? rates|central banks?|ecb|boj|bank of (japan|england)|treasury yields?|bond yields?)\b"),
    ('economy', r"\b(inflation|cpi|pce|jobs report|payrolls?|unemployment|jobless|gdp|recession|tariffs?|trade (deal|war)|economy|economic|consumer (spending|confidence|sentiment)|retail sales)\b"),
    ('energy', r"(?<!non-)\b(oil|crude|brent|opec|natural gas|gasoline|gold|silver|copper|hormuz|commodit(y|ies))\b"),
    ('stocks', r"\b(stocks?|shares|s&p 500|nasdaq(-100)?|dow|wall street|rally|sell-?off|earnings|market cap|bull market|bear market|stock market|markets|ipo|record high|investors)\b"),
]
TAGS = [(tag, re.compile(pattern, re.I)) for tag, pattern in TAGS]
# Reader letters and personal-finance advice are not market news.
PERSONAL = re.compile(r"\b(I|I’m|I'm|I’ve|I've|My|my|me|We|our|you|your)\b|\?$")
BETS = re.compile(r"\b(prediction markets?|polymarket|kalshi)\b", re.I)


def tag_of(title):
    if PERSONAL.search(title) or BETS.search(title):
        return None
    return next((tag for tag, pattern in TAGS if pattern.search(title)), None)


def clean_title(text):
    text = re.sub(r'<[^>]+>', '', html.unescape(text or ''))
    return re.sub(r'\s+', ' ', text).strip()[:220]


def own_link(link, host):
    """The link is https and on the outlet's own site, so the box can never send a reader elsewhere."""
    try:
        parts = urlsplit((link or '').strip())
    except ValueError:
        return None
    name = (parts.hostname or '').lower()
    if parts.scheme != 'https' or not (name == host or name.endswith('.' + host)):
        return None
    return parts.geturl()


def parse_feed(xml_bytes, feed, now):
    """RSS bytes -> headlines that are recent, on the outlet's site and about a market topic."""
    root = ET.fromstring(xml_bytes)
    out = []
    for item in root.iter('item'):
        title, link = clean_title(item.findtext('title')), own_link(item.findtext('link'), feed['host'])
        try:
            when = parsedate_to_datetime((item.findtext('pubDate') or '').strip())
        except (TypeError, ValueError):
            continue
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        when = when.astimezone(timezone.utc)
        tag = tag_of(title)
        if not title or not link or not tag or when > now + timedelta(hours=1) or now - when > MAX_AGE:
            continue
        out.append(dict(title=title, link=link, source=feed['source'], published=when.strftime('%Y-%m-%dT%H:%M:%SZ'), tag=tag))
    return out


def select(items):
    """Newest first, one copy of each story, at most PER_TAG per topic before the rest fill the list."""
    seen, unique = set(), []
    for item in sorted(items, key=lambda i: i['published'], reverse=True):
        keys = {item['link'], re.sub(r'[^a-z0-9]', '', item['title'].lower())}
        if keys & seen:
            continue
        seen |= keys
        unique.append(item)
    picked, counts = [], {}
    for item in unique:
        if counts.get(item['tag'], 0) < PER_TAG and len(picked) < MAX_ITEMS:
            counts[item['tag']] = counts.get(item['tag'], 0) + 1
            picked.append(item)
    for item in unique:
        if len(picked) >= MAX_ITEMS:
            break
        if item not in picked:
            picked.append(item)
    return sorted(picked, key=lambda i: i['published'], reverse=True)


def download(feed):
    request = urllib.request.Request(feed['url'], headers={'User-Agent': UA})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read(MAX_BYTES)


def build(previous, now, fetch=download):
    items, used = [], []
    for feed in FEEDS:
        try:
            found = parse_feed(fetch(feed), feed, now)
        except Exception as error:  # noqa: BLE001 - one feed failing must not stop the others
            print(f"  {feed['source']}: feed failed ({type(error).__name__})")
            continue
        if found and feed['source'] not in used:
            used.append(feed['source'])
        items += found
    picked = select(items)
    if len(picked) < MIN_ITEMS:
        return dict(previous or dict(updated=None, sources=[], items=[]), status='cache'), 0
    sources = [s for s in used if any(i['source'] == s for i in picked)]
    return dict(updated=now.strftime('%Y-%m-%dT%H:%M:%SZ'), status='live', sources=sources, items=picked), len(picked)


def main():
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else None
    result, fresh = build(previous, datetime.now(timezone.utc))
    if not fresh:
        print('Too few market headlines passed the checks; cached news.json preserved')
        return 0
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f"news.json: {fresh} headlines from {', '.join(result['sources'])}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
