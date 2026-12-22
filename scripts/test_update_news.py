import unittest
import contextlib
import io
import json
from unittest.mock import patch
from urllib.error import HTTPError, URLError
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


    HEADLINES = [dict(title='Anthropic soars 12% to close above $2 trillion market cap', link='https://www.cnbc.com/a', source='CNBC',
                      published='2026-12-18T22:00:00Z', tag='stocks'),
                 dict(title='Japan raises rates to fresh 31-year high', link='https://www.cnbc.com/b', source='CNBC',
                      published='2026-12-18T04:00:00Z', tag='fed')]
    GOOD = [dict(tag='stocks', text='หุ้น Anthropic พุ่งขึ้น 12% ปิดตลาดด้วยมูลค่าเหนือ 2 ล้านล้านดอลลาร์'),
            dict(tag='fed', text='ญี่ปุ่นขึ้นดอกเบี้ยสู่ระดับสูงสุดในรอบ 31 ปี')]

    def test_digest_is_rejected_whole_when_any_point_could_mislead(self):
        self.assertEqual(n.check_digest(self.GOOD, self.HEADLINES), self.GOOD)
        bad = [
            [dict(tag='stocks', text='หุ้น Anthropic พุ่งขึ้น 15% ปิดตลาดด้วยมูลค่าสูงเป็นประวัติการณ์')],   # 15 is in no headline
            [dict(tag='stocks', text='Anthropic soars 12% to close above $2 trillion market cap')],          # not Thai
            [dict(tag='energy', text='ราคาน้ำมันดิบปรับตัวขึ้นต่อเนื่องจากความกังวลด้านอุปทาน')],               # no energy headline
            [dict(tag='stocks', text='หุ้น Anthropic พุ่งขึ้น ๑๒% ปิดตลาดด้วยมูลค่าสูงเป็นประวัติการณ์')],    # digits that cannot be checked
            [dict(tag='stocks', text='หุ้น Anthropic พุ่งขึ้นแรง อ่านต่อที่ https://evil.example/x')],
            [dict(tag='stocks', text='หุ้น Anthropic พุ่งขึ้นแรง <b>มาก</b> ในการซื้อขายล่าสุด')],
            [dict(tag='stocks', text='หุ้น' + 'ขึ้น' * 100)],                                                # too long
            self.GOOD + [dict(tag='fed', text='ญี่ปุ่นขึ้นดอกเบี้ยอีก 0.25% ในการประชุมล่าสุด')],             # one bad point spoils all
            self.GOOD * 2, [], 'ข้อความ', None,
        ]
        for points in bad:
            self.assertIsNone(n.check_digest(points, self.HEADLINES), points)

    def test_no_key_means_no_request_and_no_digest(self):
        def ask(items, key):
            raise AssertionError('must not be called')
        self.assertIsNone(n.digest_for(self.HEADLINES, None, NOW, '', ask))
        self.assertIsNone(n.digest_for(self.HEADLINES, dict(items=self.HEADLINES, digest=dict(points=self.GOOD)), NOW, None, ask))

    def test_failed_or_wrong_digest_still_publishes_the_headlines_without_the_key(self):
        def fetch(feed):
            return rss(('Stocks rally 3%', 'https://www.cnbc.com/a.html', 1), ('Fed cuts rates', 'https://www.cnbc.com/b.html', 2),
                       ('Oil slides', 'https://www.cnbc.com/c.html', 3))

        def down(items, key):
            raise RuntimeError(f'bad key {key}')
        for ask in (down, lambda items, key: [dict(tag='stocks', text='หุ้นสหรัฐฯ ปรับตัวขึ้นแรงถึง 9% ในวันเดียว')]):
            out, fresh = n.build(None, NOW, fetch, key='SECRET-KEY', ask=ask)
            self.assertEqual((fresh, 'digest' in out), (3, False))
            self.assertNotIn('SECRET-KEY', str(out))
        seen = []

        def good(items, key):
            seen.append([sorted(i) for i in items])
            return [dict(tag='stocks', text='หุ้นสหรัฐฯ ปรับตัวขึ้น 3% ขณะที่เฟดลดดอกเบี้ย')]
        out, _ = n.build(None, NOW, fetch, key='SECRET-KEY', ask=good)
        self.assertEqual(out['digest'], dict(generated='2026-12-19T06:00:00Z', by='Google Gemini',
                                             points=[dict(tag='stocks', text='หุ้นสหรัฐฯ ปรับตัวขึ้น 3% ขณะที่เฟดลดดอกเบี้ย')]))
        self.assertNotIn('SECRET-KEY', str(out))
        again, _ = n.build(out, NOW + timedelta(hours=3), fetch, key='SECRET-KEY', ask=good)   # same headlines
        self.assertEqual((len(seen), again['digest']), (1, out['digest']))

    def test_only_headlines_are_sent_and_the_key_is_not_in_the_address(self):
        sent = {}

        class Reply:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, size): return b'{"candidates":[{"content":{"parts":[{"text":"{\\"points\\":[]}"}]}}]}'

        def urlopen(request, timeout):
            sent.update(url=request.full_url, body=request.data.decode(), key=request.get_header('X-goog-api-key'))
            return Reply()
        real, n.urllib.request.urlopen = n.urllib.request.urlopen, urlopen
        try:
            self.assertEqual(n.ask_gemini(self.HEADLINES, 'SECRET-KEY'), [])
        finally:
            n.urllib.request.urlopen = real
        self.assertEqual(sent['key'], 'SECRET-KEY')
        self.assertNotIn('SECRET-KEY', sent['url'] + sent['body'])
        self.assertNotIn('cnbc.com', sent['body'])           # links stay home; only tag, outlet and headline go


    def gemini(self, answers, env_model=None):
        """Run ask_gemini against scripted replies keyed by model name (or 'list'); returns (result, calls, log)."""
        import contextlib, io, os
        from urllib.error import HTTPError
        calls = []

        class Reply:
            def __init__(self, data): self.data = data
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, size): return self.data

        def urlopen(request, timeout):
            url = request.full_url
            name = 'list' if '/models?' in url else url.split('/models/')[1].split(':')[0]
            calls.append(name)
            status, data = answers[name]
            if status != 200:
                raise HTTPError(url, status, 'x', None, io.BytesIO(data.encode()))
            return Reply(data.encode())
        real, n.urllib.request.urlopen = n.urllib.request.urlopen, urlopen
        old = os.environ.pop('GEMINI_MODEL', None)
        if env_model:
            os.environ['GEMINI_MODEL'] = env_model
        log = io.StringIO()
        try:
            with contextlib.redirect_stdout(log):
                try:
                    result = n.ask_gemini(self.HEADLINES, 'SECRET-KEY')
                except n.DigestError as error:
                    result = error
        finally:
            n.urllib.request.urlopen = real
            os.environ.pop('GEMINI_MODEL', None)
            if old is not None:
                os.environ['GEMINI_MODEL'] = old
        return result, calls, log.getvalue()

    OK = (200, '{"candidates":[{"content":{"parts":[{"text":"{\\"points\\":[]}"}]}}]}')
    GONE = (404, '{"error":{"code":404,"message":"models/x is not found for SECRET-KEY","status":"NOT_FOUND"}}')

    def test_a_retired_model_falls_back_to_the_next_one(self):
        result, calls, log = self.gemini({'gemini-2.5-flash': self.GONE, 'gemini-2.0-flash': self.OK})
        self.assertEqual((result, calls), ([], ['gemini-2.5-flash', 'gemini-2.0-flash']))
        self.assertIn('answered by gemini-2.0-flash after gemini-2.5-flash: HTTP 404 NOT_FOUND', log)
        self.assertNotIn('SECRET-KEY', log)

    def test_a_refused_key_stops_at_once_and_says_why_without_the_reply_text(self):
        bad = (400, '{"error":{"code":400,"message":"API key SECRET-KEY not valid","status":"INVALID_ARGUMENT",'
                    '"details":[{"reason":"API_KEY_INVALID"},{"reason":"leak SECRET-KEY"}]}}')
        result, calls, _ = self.gemini({'gemini-2.5-flash': bad})
        self.assertEqual((str(result), calls), ('gemini-2.5-flash: HTTP 400 INVALID_ARGUMENT / API_KEY_INVALID', ['gemini-2.5-flash']))
        result, calls, _ = self.gemini({'gemini-2.5-flash': (403, 'not json SECRET-KEY')})
        self.assertEqual((str(result), calls), ('gemini-2.5-flash: HTTP 403', ['gemini-2.5-flash']))

    def test_when_every_known_model_is_retired_the_newest_listed_flash_model_is_used(self):
        listing = (200, '{"models":[{"name":"models/gemini-3.0-flash","supportedGenerationMethods":["generateContent"]},'
                        '{"name":"models/gemini-10.0-flash","supportedGenerationMethods":["generateContent"]},'
                        '{"name":"models/gemini-11.0-flash","supportedGenerationMethods":["embedContent"]},'
                        '{"name":"models/gemini-12.0-flash-image","supportedGenerationMethods":["generateContent"]}]}')
        answers = dict({m: self.GONE for m in n.GEMINI_MODELS}, **{'list': listing, 'gemini-10.0-flash': self.OK})
        result, calls, _ = self.gemini(answers)
        self.assertEqual((result, calls), ([], list(n.GEMINI_MODELS) + ['list', 'gemini-10.0-flash']))
        result, calls, _ = self.gemini(dict({m: self.GONE for m in n.GEMINI_MODELS}, list=(200, '{"models":[]}')))
        self.assertIsInstance(result, n.DigestError)
        self.assertEqual(calls.count('list'), 1)

    def test_the_model_override_is_tried_first_and_a_busy_model_moves_on(self):
        busy = (429, '{"error":{"status":"RESOURCE_EXHAUSTED"}}')
        result, calls, _ = self.gemini({'my-model': busy, 'gemini-2.5-flash': self.OK}, env_model=' my-model\n')
        self.assertEqual((result, calls), ([], ['my-model', 'gemini-2.5-flash']))

    def test_transient_requests_retry_once_with_sixty_second_timeout(self):
        class Reply:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, size): return b'{"ok":true}'

        for error in (TimeoutError('SECRET-KEY'), URLError('SECRET-KEY'),
                      HTTPError('https://example.test', 503, 'SECRET-KEY', None, io.BytesIO())):
            with patch.object(n.urllib.request, 'urlopen', side_effect=[error, Reply()]) as request, \
                    patch.object(n.time, 'sleep') as pause, contextlib.redirect_stdout(io.StringIO()) as log:
                self.assertEqual(n.call(n.GEMINI_LIST, 'SECRET-KEY'), {'ok': True})
            self.assertEqual(request.call_count, 2)
            self.assertEqual([c.kwargs['timeout'] for c in request.call_args_list], [60, 60])
            pause.assert_called_once_with(3)
            self.assertIn('retry 1/1', log.getvalue())
            self.assertNotIn('SECRET-KEY', log.getvalue())

    def test_timeout_exhaustion_switches_model_and_returns_checked_digest(self):
        class Reply:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, size):
                return json.dumps({'candidates': [{'content': {'parts': [
                    {'text': json.dumps({'points': News.GOOD})}]}}]}).encode()

        with patch.dict(n.os.environ, {'GEMINI_MODEL': ''}), \
                patch.object(n.urllib.request, 'urlopen', side_effect=[TimeoutError(), TimeoutError(), Reply()]) as request, \
                patch.object(n.time, 'sleep') as pause, contextlib.redirect_stdout(io.StringIO()) as log:
            result = n.digest_for(self.HEADLINES, None, NOW, 'SECRET-KEY')
        self.assertEqual(result['points'], self.GOOD)
        self.assertEqual([c.args[0].full_url for c in request.call_args_list],
                         [n.GEMINI.format(model=m) for m in ('gemini-2.5-flash', 'gemini-2.5-flash', 'gemini-2.0-flash')])
        pause.assert_called_once_with(3)
        self.assertIn('gemini-2.5-flash: TimeoutError', log.getvalue())
        self.assertNotIn('SECRET-KEY', log.getvalue())

    def test_all_model_timeouts_still_publish_fresh_headlines(self):
        def fetch(feed):
            return rss(('Stocks rally', 'https://www.cnbc.com/a.html', 1),
                       ('Fed cuts rates', 'https://www.cnbc.com/b.html', 2),
                       ('Oil slides', 'https://www.cnbc.com/c.html', 3))

        with patch.dict(n.os.environ, {'GEMINI_MODEL': ''}), \
                patch.object(n.urllib.request, 'urlopen', side_effect=TimeoutError('SECRET-KEY')) as request, \
                patch.object(n.time, 'sleep') as pause, contextlib.redirect_stdout(io.StringIO()) as log:
            out, fresh = n.build(None, NOW, fetch, key='SECRET-KEY')
        self.assertEqual((fresh, out['status'], len(out['items'])), (3, 'live', 3))
        self.assertNotIn('digest', out)
        self.assertEqual(request.call_count, len(n.GEMINI_MODELS) * 2)
        self.assertEqual(pause.call_count, len(n.GEMINI_MODELS))
        self.assertIn('digest: request failed', log.getvalue())
        self.assertNotIn('SECRET-KEY', log.getvalue() + str(out))

    def test_permanent_http_errors_do_not_retry(self):
        for status in (400, 401, 403, 404, 429):
            error = HTTPError('https://example.test', status, 'x', None, io.BytesIO())
            with patch.object(n.urllib.request, 'urlopen', side_effect=error) as request, \
                    patch.object(n.time, 'sleep') as pause:
                with self.assertRaises(HTTPError):
                    n.call(n.GEMINI_LIST, 'SECRET-KEY')
            self.assertEqual(request.call_count, 1)
            pause.assert_not_called()

if __name__ == '__main__':
    unittest.main()
