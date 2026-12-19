import unittest
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
import update_news as n

NOW = datetime(2026, 12, 19, 6, 0, tzinfo=timezone.utc)
CNBC = dict(source='CNBC', host='cnbc.com', url='x')


def rss(*items):
    body = ''.join(f"<item><title>{t}</title><link>{l}</link><pubDate>{format_datetime(NOW - timedelta(hours=h))}</pubDate></item>"
                   for t, l, h in items)
    return f"<rss><channel>{body}</channel></rss>".encode()


class News(unittest.TestCase):
    def test_headlines_are_filed_under_a_market_topic_or_dropped(self):
        self.assertEqual(n.tag_of('European Central Bank follows Fed with rate hike'), 'fed')
        self.assertEqual(n.tag_of('Core inflation surges to highest in a year'), 'economy')
        self.assertEqual(n.tag_of('Oil jumps as OPEC holds output'), 'energy')
        self.assertEqual(n.tag_of('Nike misses earnings and revenue estimates'), 'stocks')
        self.assertIsNone(n.tag_of('Singapore non-oil exports growth plunges'))
        self.assertIsNone(n.tag_of('Critics panned the new superhero film'))
        self.assertIsNone(n.tag_of('I retired at 45 with $5 million. Why do stocks scare me?'))
        self.assertIsNone(n.tag_of('Prediction market odds of a resignation fall after hearing'))

    def test_only_recent_https_links_on_the_outlets_own_site_are_kept(self):
        feed = rss(('Stocks rally to record high', 'https://www.cnbc.com/a.html', 2),
                   ('Stocks slide again', 'http://www.cnbc.com/b.html', 2),            # not https
                   ('Stocks slide twice', 'https://evil.example/cnbc.com/c.html', 2),  # another site
                   ('Stocks slide thrice', 'https://www.cnbc.com/d.html', 73),         # older than 72 hours
                   ('Stocks from tomorrow', 'https://www.cnbc.com/e.html', -5))        # dated in the future
        out = n.parse_feed(feed, CNBC, NOW)
        self.assertEqual([i['link'] for i in out], ['https://www.cnbc.com/a.html'])
        self.assertEqual(out[0], dict(title='Stocks rally to record high', link='https://www.cnbc.com/a.html', source='CNBC',
                                      published='2026-12-19T04:00:00Z', tag='stocks'))

    def test_markup_in_a_headline_is_stripped(self):
        out = n.parse_feed(rss(('Stocks &amp;lt;b&amp;gt;rally&amp;lt;/b&amp;gt;   &amp;amp; bonds', 'https://www.cnbc.com/a.html', 1)), CNBC, NOW)
        self.assertEqual(out[0]['title'], 'Stocks rally & bonds')

    def test_selection_is_newest_first_without_duplicates_and_capped_at_six(self):
        items = [dict(title=f'Stocks story {i}', link=f'https://www.cnbc.com/{i}', source='CNBC',
                      published=f'2026-12-18T{10 + i:02d}:00:00Z', tag='stocks') for i in range(8)]
        items.append(dict(items[7], link='https://www.cnbc.com/copy'))                  # same headline from a second feed
        items.append(dict(title='Fed holds rates', link='https://www.cnbc.com/fed', source='CNBC',
                          published='2026-12-17T01:00:00Z', tag='fed'))
        out = n.select(items)
        self.assertEqual(len(out), 6)
        self.assertEqual([i['published'] for i in out], sorted((i['published'] for i in out), reverse=True))
        self.assertEqual(len({i['title'] for i in out}), 6)
        self.assertIn('Fed holds rates', [i['title'] for i in out])                     # an older topic still gets a place

    def test_too_few_headlines_or_dead_feeds_keep_the_cache(self):
        cached = dict(updated='2026-12-18T00:00:00Z', status='live', sources=['CNBC'], items=[dict(title='old')])

        def down(feed):
            raise RuntimeError('down')
        for fetch in (down, lambda feed: rss(('Stocks rally', 'https://www.cnbc.com/a.html', 1)), lambda feed: b'<html>blocked</html>'):
            out, fresh = n.build(cached, NOW, fetch)
            self.assertEqual((fresh, out['status'], out['items']), (0, 'cache', cached['items']))

    def test_live_build_lists_only_sources_that_are_shown(self):
        def fetch(feed):
            if feed['source'] != 'CNBC':
                raise RuntimeError('down')
            return rss(('Stocks rally', 'https://www.cnbc.com/a.html', 1), ('Fed cuts rates', 'https://www.cnbc.com/b.html', 2),
                       ('Oil slides', 'https://www.cnbc.com/c.html', 3))
        out, fresh = n.build(None, NOW, fetch)
        self.assertEqual((fresh, out['status'], out['sources'], out['updated']), (3, 'live', ['CNBC'], '2026-12-19T06:00:00Z'))


if __name__ == '__main__':
    unittest.main()
