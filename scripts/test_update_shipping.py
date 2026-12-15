import unittest
from datetime import date, timedelta
import update_shipping as s

TODAY = date(2026, 12, 15)


def days(n, tanker, total=None, start=date(2026, 11, 1)):
    return [dict(date=(start + timedelta(days=i)).isoformat(), tanker=tanker, total=total if total is not None else tanker * 2,
                 capacityTanker=tanker * 1_000_000) for i in range(n)]


def ok(rows_by_key):
    return lambda spec, start: [r for r in rows_by_key[spec['key']] if r['date'] >= start]


def down(spec, start):
    raise RuntimeError('busy')


ALL = {c['key']: days(30, 10 + i) for i, c in enumerate(s.CHOKEPOINTS)}


class ShippingRules(unittest.TestCase):
    def test_seven_day_average_needs_seven_consecutive_days(self):
        rows = days(8, 7)
        rows[7]['tanker'] = 14
        self.assertEqual(s.average7(rows, 'tanker'), [['2026-11-07', 7.0], ['2026-11-08', 8.0]])
        gap = [r for r in rows if r['date'] != '2026-11-04']
        self.assertEqual(s.average7(gap, 'tanker'), [])

    def test_tanker_capacity_is_published_in_million_dwt(self):
        self.assertEqual(s.average7(days(7, 3), 'capacityTanker', 1e-6), [['2026-11-07', 3.0]])

    def test_merge_keeps_older_cache_and_takes_revised_recent_days(self):
        cached = [['2026-11-01', 1], ['2026-11-02', 2], ['2026-11-03', 3]]
        self.assertEqual(s.merge(cached, [['2026-11-02', 9], ['2026-11-04', 4]]), [['2026-11-01', 1], ['2026-11-02', 9], ['2026-11-04', 4]])
        self.assertEqual(s.merge(cached, []), cached)

    def test_date_only_and_epoch_dates_are_read_as_days(self):
        self.assertEqual(s.iso_day('2026-12-06'), '2026-12-06')
        self.assertEqual(s.iso_day(1796515200000), '2026-12-06')

    def test_imf_rows_for_another_passage_are_rejected(self):
        spec = s.CHOKEPOINTS[0]
        wrong = lambda url: dict(features=[dict(attributes=dict(date='2026-12-06', portid='chokepoint6', portname='Malacca Strait', n_tanker=1, n_total=2, capacity_tanker=3))])
        with self.assertRaises(ValueError):
            s.fetch_imf(spec, s.START, get=wrong)
        right = lambda url: dict(features=[dict(attributes=dict(date='2026-12-06', portid='chokepoint6', portname='Strait of Hormuz', n_tanker=1, n_total=2, capacity_tanker=39815))])
        self.assertEqual(s.fetch_imf(spec, s.START, get=right), [dict(date='2026-12-06', tanker=1, total=2, capacityTanker=39815)])

    def test_imf_busy_gives_up_after_retries(self):
        with self.assertRaises(RuntimeError):
            s.fetch_imf(s.CHOKEPOINTS[0], s.START, attempts=2, pause=0, get=lambda url: dict(error=dict(code=429)))

    def test_hormuz_falls_back_to_mirror_and_other_passages_wait_for_imf(self):
        result, fresh = s.build(None, TODAY, down, ok(ALL), lambda: days(20, 1))
        self.assertEqual(result['series']['HORMUZ_TANKER']['source'], s.MIRROR_SOURCE)
        self.assertEqual(result['series']['HORMUZ_TANKER']['points'][-1], ['2026-11-30', 10.0])
        self.assertEqual(result['series']['HORMUZ_CAP']['points'][-1][1], 10.0)
        self.assertNotIn('SUEZ_TANKER', result['series'])
        self.assertEqual(result['kept'], ['BABELMANDEB', 'SUEZ', 'CAPE'])
        self.assertEqual(result['status'], 'partial')
        self.assertEqual(fresh, 2)

    def test_busy_imf_is_tried_once_per_run(self):
        calls = []

        def busy(spec, start):
            calls.append(spec['key'])
            raise RuntimeError('busy')
        s.build(None, TODAY, busy, ok(ALL), lambda: days(20, 1))
        self.assertEqual(calls, ['HORMUZ'])

    def test_all_sources_live_then_failure_keeps_cache(self):
        first, fresh = s.build(None, TODAY, ok(ALL), down, lambda: days(20, 1))
        self.assertEqual((first['status'], fresh), ('live', 5))
        self.assertEqual(first['series']['SUEZ_TOTAL']['source'], s.IMF_SOURCE)
        self.assertEqual(first['series']['HORMUZ_AIS_TOTAL']['points'][-1], ['2026-11-20', 2.0])
        second, fresh = s.build(first, TODAY, down, down, lambda: (_ for _ in ()).throw(RuntimeError('down')))
        self.assertEqual((second['status'], fresh), ('cache', 0))
        self.assertEqual(second['series'], first['series'])
        self.assertEqual(second['updated'], first['updated'])

    def test_refresh_rereads_recent_days_and_keeps_older_history(self):
        first, _ = s.build(None, TODAY, ok({k: days(200, 10, start=date(2026, 5, 1)) for k in ALL}), down, lambda: days(20, 1))
        seen = {}

        def later(spec, start):
            seen[spec['key']] = start
            return [r for r in days(205, 20, start=date(2026, 5, 1)) if r['date'] >= start]
        second, _ = s.build(first, TODAY, later, down, lambda: days(20, 1))
        self.assertEqual(seen['SUEZ'], '2026-08-18')   # 90 days before the cached 2026-11-16
        points = dict(second['series']['SUEZ_TANKER']['points'])
        self.assertEqual(points['2026-08-01'], 10.0)
        self.assertEqual(points['2026-11-21'], 20.0)

    def test_unfinished_day_is_left_out_of_ais_count(self):
        feed = lambda url: dict(days=[dict(date='2026-12-14', total=9, tankers=4), dict(date='2026-12-15', total=5, tankers=2, partial=True)])
        self.assertEqual(s.fetch_ais(get=feed), [dict(date='2026-12-14', tanker=4, total=9)])


if __name__ == '__main__':
    unittest.main()
