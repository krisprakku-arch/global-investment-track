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
        self.assertEqual(n.tag_of('Singapore non-oil exports growth plunges'), 'asia')     # not an oil story
        self.assertEqual(n.tag_of('Bank of Thailand keeps key rate unchanged'), 'asia')
        self.assertEqual(n.tag_of("China's record-low bond yields stoke stagnation worries"), 'asia')
        self.assertIsNone(n.tag_of('Why wealthy Asian buyers are spending millions on homes in the Swiss Alps'))
        self.assertIsNone(n.tag_of('Critics panned the new superhero film'))
        self.assertIsNone(n.tag_of('I retired at 45 with $5 million. Why do stocks scare me?'))
        self.assertIsNone(n.tag_of('Gold trading platform checklist for beginners'))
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


    HEADLINES = [dict(title='Nvidia slides 3% after the Match Act passes', link='https://www.cnbc.com/a', source='CNBC',
                      published='2026-12-22T22:00:00Z', tag='stocks'),
                 dict(title='Stock futures fall as release of Fed’s preferred inflation gauge looms', link='https://www.cnbc.com/b',
                      source='CNBC', published='2026-12-23T08:00:00Z', tag='fed')]
    MORNING = datetime(2026, 12, 23, 1, 5, tzinfo=timezone.utc)      # 08:05 in Bangkok
    EVENING = datetime(2026, 12, 23, 10, 5, tzinfo=timezone.utc)     # 17:05 in Bangkok

    @staticmethod
    def market(drop=()):
        """Two trading days of closes for every asset the briefing can use, plus the risk gauge."""
        closes = dict(SPX=(7349.16, 7318.07, 7300), IXIC=(25016.0, 24745.98, 24700), RUT=(2695.7, 2676.87, 2670),
                      VIX=(16.99, 17.34, 17.5), NI225=(61000, 61014.0, 60196.41), HSI=(22000, 22230.9, 22613.32),
                      HSTECH=(3500, 3545.9, 3598.01), CSI300=(3950, 3956.35, 3929.45), KOSPI=(5100, 5173.26, 5223.44),
                      SENSEX=(82000, 82831.5, 82889.49), SET=(1451.74, 1454.66, 1455.78), SXXP=(650, 650.58, 654.29),
                      US10Y=(5.016, 5.02, 5.011), US02Y=(4.86, 4.85, 4.846), XAUUSD=(3619.095, 3599.775, 3605.785),
                      BRENT=(90.81, 93.79, 89.6), DXY=(106.14, 106.12, 106.334), USDTHB=(34.15, 34.03, 34.08))
        days = ['2026-12-21', '2026-12-22', '2026-12-23']
        bars = {a: dict(t=days, c=list(c)) for a, c in closes.items() if a not in drop}
        return dict(risk=dict(date='2026-12-22', score=38.4, label='เอียง Risk-Off')), bars.get

    GOOD = dict(market='หุ้นสหรัฐฯ ปิดลบ โดย S&P 500 -0.42% และ Nasdaq -1.08% ขณะที่ VIX +2.06% Risk Gauge อยู่ที่ 38.4',
                assets='Brent +3.28% ส่วนทองคำ -0.53% และ US 10Y ทรงตัวที่ 5.02% ด้าน USD/THB -0.35%',
                points=['หุ้น Nvidia ร่วง 3% หลัง Match Act ผ่านสภา', 'ตลาดรอมาตรวัดเงินเฟ้อที่ Fed ให้ความสำคัญ'])

    def facts(self, session='morning'):
        return n.market_facts(session, self.MORNING.astimezone(n.BKK).date(), self.market())

    def test_rounds_start_at_eight_and_five_bangkok_time_on_trading_days_only(self):
        at = lambda text: n.due_round(datetime.fromisoformat(text).replace(tzinfo=timezone.utc))
        day = datetime(2026, 12, 23).date()
        self.assertEqual(at('2026-12-23T01:00'), (day, 'morning'))        # 08:00 Wednesday
        self.assertEqual(at('2026-12-23T05:00'), (day, 'morning'))        # the noon run may still catch up
        self.assertIsNone(at('2026-12-23T00:34'))                         # 07:34: preparation has not started
        self.assertIsNone(at('2026-12-23T08:00'))                         # 15:00: too late for the morning round
        self.assertEqual(at('2026-12-23T10:00'), (day, 'evening'))        # 17:00
        self.assertEqual(at('2026-12-26T01:00')[1], 'morning')            # Saturday reports Friday's US close
        self.assertIsNone(at('2026-12-26T10:00'))                         # no Asian session on Saturday
        self.assertIsNone(at('2026-12-28T01:00'))                         # Monday morning: no US session on Sunday
        self.assertEqual(at('2026-12-28T10:00')[1], 'evening')

    def test_early_news_job_selects_the_correct_named_round(self):
        day = self.MORNING.astimezone(n.BKK).date()
        for hour, minute, session in ((0, 35, 'morning'), (9, 35, 'evening')):
            self.assertEqual(n.due_round(self.MORNING.replace(hour=hour, minute=minute)), (day, session))
        self.assertIsNone(n.due_round(self.MORNING.replace(hour=9, minute=34)))

    def test_up_to_nine_important_points_without_a_required_minimum(self):
        points = ['ตลาดจับตานโยบายของ ' + name for name in
                  ['Fed', 'ECB', 'BOJ', 'PBOC', 'BOT', 'BOK', 'RBI', 'BOE', 'RBA']]
        for count in (1, 4, 7, 9):
            good = dict(self.GOOD, points=points[:count])
            self.assertEqual(n.check_briefing(good, self.facts(), self.HEADLINES), good)
        self.assertIsNone(n.check_briefing(dict(self.GOOD, points=points + ['ข่าวเพิ่มเติมเกี่ยวกับเศรษฐกิจ']),
                                           self.facts(), self.HEADLINES))
        self.assertIsNone(n.check_briefing(dict(self.GOOD, points=[points[0], points[0]]), self.facts(), self.HEADLINES))

    def test_research_numbers_are_scoped_to_the_sources_of_each_point(self):
        facts = self.facts()
        facts['evidence'] = [dict(id='E1', title='Japan CPI rises 2.8%', summary='Services inflation eases',
                                  source='cnbc.com', link='https://www.cnbc.com/cpi'),
                             dict(id='E2', title='Fed holds rates at 4.25%', summary='Policy decision',
                                  source='federalreserve.gov', link='https://www.federalreserve.gov/rates')]
        good = dict(self.GOOD, points=['เงินเฟ้อญี่ปุ่นอยู่ที่ 2.8% นักลงทุนติดตามทิศทางนโยบายของ BOJ'], point_sources=[['E1']])
        out = n.check_briefing(good, facts, self.HEADLINES)
        self.assertEqual(out['pointSources'], [[dict(source='cnbc.com', link='https://www.cnbc.com/cpi')]])
        for bad in [dict(good, point_sources=[]), dict(good, point_sources=[['E9']]),
                    dict(good, point_sources=[['E2']]), dict(good, point_sources=[['E1', 'E2', 'E1', 'E2']]),
                    dict(good, points=['เงินเฟ้อญี่ปุ่นอยู่ที่ 9.99% นักลงทุนจับตาทิศทางนโยบาย']),
                    dict(good, points=['เงินเฟ้อญี่ปุ่นอยู่ที่ -2.8% นักลงทุนจับตาทิศทางนโยบาย'])]:
            self.assertIsNone(n.check_briefing(bad, facts, self.HEADLINES))
        self.assertIsNone(n.check_briefing(dict(good, market=self.GOOD['market'].replace('-0.42%', '2.8%')),
                                           facts, self.HEADLINES))

    def test_search_accepts_only_recent_dated_relevant_trusted_links_without_fetching_articles(self):
        base = dict(title='Japan inflation eases', summary='Investors watch the BOJ decision',
                    date='2026-12-23T00:00:00Z', rerank_score=2, url='https://www.cnbc.com/japan')
        bad = [dict(base, url='https://evil.test/story'), dict(base, date=None),
               dict(base, date='2026-12-15T00:00:00Z'), dict(base, date='2026-12-23T02:00:00Z'),
               dict(base, rerank_score=1), dict(base, url='https://user:password@cnbc.com/story')]
        with patch.object(n, 'call', return_value=dict(results=[base, base] + bad)) as request:
            out = n.research_news('morning', self.MORNING.date(), self.MORNING, 'SECRET-KEY')
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]['id'], 'E1')
        self.assertEqual(request.call_count, 4)
        for call_ in request.call_args_list:
            self.assertEqual(call_.args[0], n.SEARCH)
            self.assertFalse(call_.args[2]['need_content'])
            self.assertIn('after:2026-12-20', call_.args[2]['query'])

    def test_search_is_once_per_round_and_failure_falls_back_to_rss(self):
        search = unittest.mock.Mock(return_value=[])
        first = n.digest_for(self.HEADLINES, None, self.MORNING, 'k', lambda *a: self.GOOD, self.market(), search)
        again = n.digest_for(self.HEADLINES, {'digest': first}, self.MORNING, 'k', lambda *a: self.GOOD, self.market(), search)
        self.assertEqual(first, again)
        search.assert_called_once()
        with contextlib.redirect_stdout(io.StringIO()):
            out = n.digest_for(self.HEADLINES, None, self.MORNING, 'k', lambda *a: self.GOOD, self.market(),
                               unittest.mock.Mock(side_effect=TimeoutError('private text')))
        self.assertEqual(out['research'], 'rss')

    def test_dead_rss_does_not_stop_independent_research_and_briefing(self):
        previous = dict(items=self.HEADLINES, sources=['CNBC'])
        search = unittest.mock.Mock(return_value=[])
        with contextlib.redirect_stdout(io.StringIO()):
            out, fresh = n.build(previous, self.MORNING, fetch=lambda _: b'bad xml', key='k',
                                 ask=lambda *a: self.GOOD, market=self.market(), search=search)
        self.assertEqual(fresh, 0)
        self.assertEqual(out['digest']['points'], self.GOOD['points'])
        search.assert_called_once()

    def test_scheduled_news_rounds_and_deployment_are_wired_together(self):
        from pathlib import Path
        import re
        root = Path(__file__).resolve().parents[1]
        text = (root / '.github/workflows/update-news.yml').read_text()
        cron = re.findall(r'cron: "([^"\n]+)"', text)
        self.assertEqual(cron, ['35 0 * * 2-6', '35 9 * * 1-5'])
        self.assertIn('group: update-data', text)
        self.assertLess(text.index('run: python scripts/update_data.py'), text.index('run: python scripts/update_news.py'))
        self.assertIn('continue-on-error: true', text)
        deploy = (root / '.github/workflows/deploy-pages.yml').read_text()
        self.assertIn('workflows: ["Update market data", "Update market news"]', deploy)
        self.assertIn("github.event.workflow_run.conclusion == 'success'", deploy)

    def test_figures_come_from_the_exact_trading_day_and_keep_their_sign(self):
        morning, evening = self.facts(), self.facts('evening')
        self.assertEqual(morning['market'][0], dict(name='S&P 500', level='7,318.07', change='-0.42%'))
        self.assertEqual(morning['market'][-1], dict(name='Risk Gauge', level='38.4', note='เอียง Risk-Off'))
        ten = next(f for f in morning['assets'] if f['name'] == 'US 10Y')
        self.assertEqual((ten['level'], ten['change']), ('5.02%', '0 bp'))                # yields move in basis points
        self.assertEqual(next(f for f in evening['market'] if f['name'] == 'Hang Seng')['change'], '+1.72%')
        self.assertEqual(next(f for f in evening['assets'] if f['name'] == 'US 2Y')['change'], '0 bp')
        self.assertNotIn('Risk Gauge', [f['name'] for f in evening['market']])
        day = self.MORNING.astimezone(n.BKK).date()
        self.assertIsNone(n.market_facts('morning', day, self.market(drop=('SPX',))))     # no US close: no morning round
        self.assertIsNone(n.market_facts('morning', day + timedelta(days=2), self.market()))   # holiday: no bar for the day
        self.assertIsNone(n.market_facts('evening', day, self.market(drop=('NI225', 'HSI', 'HSTECH', 'CSI300', 'KOSPI'))))

    def test_briefing_is_rejected_whole_when_any_text_could_mislead(self):
        facts = self.facts()
        self.assertEqual(n.check_briefing(self.GOOD, facts, self.HEADLINES), self.GOOD)
        change = lambda **over: dict(self.GOOD, **over)
        bad = [
            change(market='หุ้นสหรัฐฯ ปิดลบ โดย S&P 500 -1.08% และ Nasdaq -0.42% ขณะที่ VIX +2.06%'),     # figures swapped
            change(market='หุ้นสหรัฐฯ ปิดบวก โดย S&P 500 +0.42% และ Nasdaq -1.08% ขณะที่ VIX +2.06%'),    # sign flipped
            change(market='หุ้นสหรัฐฯ ปิดลบ โดย S&P 500 ลดลง 0.42% และ Nasdaq -1.08% ขณะที่ VIX +2.06%'), # sign dropped
            change(market='หุ้นสหรัฐฯ ปิดลบ โดย S&P 500 -0.4% และ Nasdaq -1.08% ขณะที่ VIX +2.06%'),      # rounded
            change(market='หุ้นสหรัฐฯ ปิดลบแรงที่สุดในรอบ 6 เดือน โดย S&P 500 -0.42% และ Nasdaq -1.08%'),  # 6 is nowhere
            change(assets='Brent +3.28% ส่วนทองคำ -0.53% และ US 10Y ขยับขึ้น +4 bp ด้าน USD/THB -0.35%'), # invented move
            change(market='US stocks closed lower with S&P 500 -0.42% and Nasdaq -1.08%'),                   # not Thai
            change(market='หุ้นสหรัฐฯ ปิดลบ โดย S&P 500 -0.42% และ Nasdaq -1.08% อ่านต่อ https://evil.example'),
            change(market='หุ้นสหรัฐฯ ปิดลบ โดย S&P 500 -๐.๔๒% และ Nasdaq -1.08%'),                        # digits that cannot be checked
            change(market='หุ้น' + 'ลง' * 300),                                                              # too long
            change(points=['หุ้น Nvidia ร่วง 5% หลัง Match Act ผ่านสภา']),                                   # 5 is in no headline
            change(points=[]), change(points=self.GOOD['points'] * 5), change(points='ข้อความ'),
            change(market='หุ้นสหรัฐฯ ปิดลบทั้งกระดาน', assets='สินทรัพย์อื่นเคลื่อนไหวไม่มากนักในคืนที่ผ่านมา'),   # no figures at all
            {k: v for k, v in self.GOOD.items() if k != 'assets'}, [], 'ข้อความ', None,
        ]
        for reply in bad:
            self.assertIsNone(n.check_briefing(reply, facts, self.HEADLINES), reply)

    def test_no_key_means_no_request_and_no_briefing(self):
        def ask(*args):
            raise AssertionError('must not be called')
        for key in ('', None):
            self.assertIsNone(n.digest_for(self.HEADLINES, None, self.MORNING, key, ask, self.market()))

    def build(self, previous, now, ask, key='SECRET-KEY'):
        def fetch(feed):
            stories = ('Stocks rally 3%', 'a'), ('Fed cuts rates', 'b'), ('Oil slides', 'c')
            return ('<rss><channel>' + ''.join(
                f"<item><title>{t}</title><link>https://www.cnbc.com/{l}.html</link><pubDate>{format_datetime(now - timedelta(hours=1))}"
                f"</pubDate></item>" for t, l in stories) + '</channel></rss>').encode()
        with contextlib.redirect_stdout(io.StringIO()) as log:
            out, fresh = n.build(previous, now, fetch, key=key, ask=ask, market=self.market())
        self.assertEqual((fresh, out['status'], len(out['items'])), (3, 'live', 3))
        self.assertNotIn('SECRET-KEY', str(out) + log.getvalue())
        return out, log.getvalue()

    def test_one_briefing_per_round_and_a_failure_keeps_the_last_one_with_fresh_headlines(self):
        asked = []

        def good(session, facts, headlines, key):
            asked.append((session, [sorted(h) for h in headlines][0]))
            return dict(self.GOOD, points=['หุ้นสหรัฐฯ ปรับตัวขึ้น 3% ขณะที่เฟดลดดอกเบี้ย'])
        hour = lambda h: NOW.replace(day=23, hour=h, minute=5)
        first, _ = self.build(None, hour(1), good)
        self.assertEqual({k: first['digest'][k] for k in ('generated', 'by', 'slot', 'session', 'date', 'pointsTitle')},
                         dict(generated='2026-12-23T01:05:00Z', by='DeepSeek', slot='2026-12-23-morning', session='morning',
                              date='2026-12-23', pointsTitle='ปัจจัยสำคัญ'))
        self.assertEqual([s['title'] for s in first['digest']['sections']], ['ตลาดหุ้นสหรัฐฯ เมื่อคืน', 'สินทรัพย์อื่นที่เปลี่ยนแปลง'])
        again, _ = self.build(first, hour(2), good)                       # 09:00: the morning round is already written
        late, _ = self.build(again, hour(8), good)                        # 15:00: between rounds
        self.assertEqual((len(asked), again['digest'], late['digest']), (1, first['digest'], first['digest']))
        self.assertEqual(asked[0], ('morning', ['link', 'published', 'source', 'tag', 'title']))

        def down(*args):
            raise RuntimeError('bad key SECRET-KEY')
        wrong = lambda *args: dict(self.GOOD, market='หุ้นเอเชียปิดบวกแรงถึง 9% ในวันเดียว')
        for ask, said in ((down, 'request failed (RuntimeError)'), (wrong, 'answer 2/2 failed the checks')):
            kept, log = self.build(first, hour(10), ask)                  # 17:00: the evening round fails
            self.assertEqual(kept['digest'], first['digest'])
            self.assertIn(said, log)
            none, _ = self.build(None, hour(10), ask)
            self.assertNotIn('digest', none)
        old, _ = self.build(first, NOW.replace(day=28, hour=1), down)     # five days on, the old briefing is gone
        self.assertNotIn('digest', old)

    def test_a_failed_check_is_asked_once_more(self):
        replies = [dict(self.GOOD, market='หุ้นสหรัฐฯ ปิดลบแรงถึง 9% ในวันเดียว'), self.GOOD]
        with contextlib.redirect_stdout(io.StringIO()):
            out = n.digest_for(self.HEADLINES, None, self.MORNING, 'k', lambda *a: replies.pop(0), self.market())
        self.assertEqual((out['points'], replies), (self.GOOD['points'], []))

    def test_a_closed_market_writes_no_briefing(self):
        def ask(*args):
            raise AssertionError('must not be called')
        with contextlib.redirect_stdout(io.StringIO()) as log:
            self.assertIsNone(n.digest_for(self.HEADLINES, None, self.MORNING, 'k', ask, self.market(drop=('SPX',))))
        self.assertIn('2026-12-23-morning skipped', log.getvalue())

    class Reply:
        def __init__(self, data): self.data = data
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self, size): return self.data

    def answer(self, reply=None):
        return self.Reply(json.dumps({'choices': [{'message': {'content': json.dumps(reply or self.GOOD)}}]}).encode())

    def test_only_figures_and_headlines_are_sent_and_the_key_stays_in_the_header(self):
        with patch.object(n.urllib.request, 'urlopen', return_value=self.answer()) as request, \
                patch.dict(n.os.environ, {'DEEPSEEK_MODEL': ''}):
            self.assertEqual(n.ask_deepseek('morning', self.facts(), self.HEADLINES, 'SECRET-KEY'), self.GOOD)
        sent = request.call_args.args[0]
        body = json.loads(sent.data)
        self.assertEqual((sent.full_url, sent.get_header('Authorization'), body['model']),
                         ('https://api.deepseek.com/chat/completions', 'Bearer SECRET-KEY', 'deepseek-chat'))
        self.assertNotIn('SECRET-KEY', sent.full_url + sent.data.decode())
        self.assertNotIn('cnbc.com', sent.data.decode())                  # links stay home
        data = json.loads(body['messages'][1]['content'])
        self.assertEqual((data['session'], data['market'][0], data['headlines'][0]),
                         ('morning', dict(name='S&P 500', level='7,318.07', change='-0.42%'),
                          dict(topic='stocks', source='CNBC', headline='Nvidia slides 3% after the Match Act passes')))

    def test_a_refused_request_says_why_without_the_reply_text(self):
        cases = ((401, '{"error":{"message":"key SECRET-KEY is wrong","type":"authentication_error","code":"invalid_request_error"}}',
                  'deepseek-chat: HTTP 401 authentication_error / invalid_request_error (the key was refused)'),
                 (402, 'not json SECRET-KEY', 'deepseek-chat: HTTP 402 (the DeepSeek balance is empty)'))
        for status, text, said in cases:
            error = HTTPError('https://example.test', status, 'x', None, io.BytesIO(text.encode()))
            with patch.object(n.urllib.request, 'urlopen', side_effect=error) as request, patch.object(n.time, 'sleep') as pause, \
                    patch.dict(n.os.environ, {'DEEPSEEK_MODEL': ''}), contextlib.redirect_stdout(io.StringIO()) as log:
                self.assertIsNone(n.digest_for(self.HEADLINES, None, self.MORNING, 'SECRET-KEY', market=self.market()))
            self.assertEqual(request.call_count, 1)                       # not retried, not asked again
            pause.assert_not_called()
            self.assertIn(f'digest: request failed ({said})', log.getvalue())
            self.assertNotIn('SECRET-KEY', log.getvalue())

    def test_transient_requests_retry_once_and_then_keep_the_headlines(self):
        for error in (TimeoutError('SECRET-KEY'), URLError('SECRET-KEY'),
                      HTTPError('https://example.test', 503, 'SECRET-KEY', None, io.BytesIO())):
            with patch.object(n.urllib.request, 'urlopen', side_effect=[error, self.answer()]) as request, \
                    patch.object(n.time, 'sleep') as pause, contextlib.redirect_stdout(io.StringIO()) as log:
                out = n.digest_for(self.HEADLINES, None, self.MORNING, 'SECRET-KEY', market=self.market())
            self.assertEqual(out['points'], self.GOOD['points'])
            self.assertEqual([c.kwargs['timeout'] for c in request.call_args_list], [90, 90])
            pause.assert_called_once_with(3)
            self.assertIn('retry 1/1', log.getvalue())
            self.assertNotIn('SECRET-KEY', log.getvalue())
        with patch.object(n.urllib.request, 'urlopen', side_effect=TimeoutError('SECRET-KEY')) as request, \
                patch.object(n.time, 'sleep'), contextlib.redirect_stdout(io.StringIO()) as log:
            self.assertIsNone(n.digest_for(self.HEADLINES, None, self.MORNING, 'SECRET-KEY', market=self.market()))
        self.assertEqual(request.call_count, 2)
        self.assertIn('digest: request failed (deepseek-chat: TimeoutError)', log.getvalue())


if __name__ == '__main__':
    unittest.main()
