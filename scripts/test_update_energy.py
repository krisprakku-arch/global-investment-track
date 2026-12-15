import unittest
from datetime import date, datetime, timedelta, timezone
import update_energy as e

TODAY = date(2026, 12, 15)


def daily(n, value, start=date(2026, 1, 1)):
    return [((start + timedelta(days=i)).isoformat(), value) for i in range(n)]


def sources(prices=None, stocks=None, fail=()):
    prices = prices or {'NYMEX:CL1!': 76.5, 'NYMEX:BZ1!': 83.57, 'NYMEX:NG1!': 3.911, 'NYMEX:TTF1!': 71.5, 'NYMEX:RB1!': 2.32, 'NYMEX:HO1!': 3.1432}
    stocks = stocks or {'WCESTUS1': 424555, 'WCSSTUS1': 267072, 'WGTSTUS1': 223235, 'WDISTUS1': 112703, 'WCRFPUS2': 14215, 'WPULEUS3': 97.7}

    def tv(symbol):
        if symbol in fail:
            raise RuntimeError('down')
        return daily(40, prices[symbol])

    def eia(series_id, expect):
        if series_id in fail:
            raise RuntimeError('down')
        return daily(40, stocks[series_id])
    return tv, eia


class EnergyRules(unittest.TestCase):
    def test_321_crack_is_two_gasoline_plus_one_diesel_minus_three_crude_per_barrel(self):
        out = e.crack_321([['2026-12-15', 76.5]], [['2026-12-15', 2.32]], [['2026-12-15', 3.1432]])
        self.assertEqual(out, [['2026-12-15', 32.46]])   # (2*2.32*42 + 3.1432*42 - 3*76.5) / 3

    def test_product_cracks_convert_gallons_to_barrels(self):
        self.assertEqual(e.product_crack([['2026-12-15', 76.5]], [['2026-12-15', 3.1432]]), [['2026-12-15', 55.51]])
        self.assertEqual(e.product_crack([['2026-12-15', 76.5]], [['2026-12-15', 2.32]]), [['2026-12-15', 20.94]])

    def test_cracks_and_spread_use_only_days_all_legs_traded(self):
        wti = [['2026-12-14', 76.0], ['2026-12-15', 76.5]]
        self.assertEqual(e.crack_321(wti, [['2026-12-15', 2.32]], [['2026-12-14', 3.1], ['2026-12-15', 3.1432]]), [['2026-12-15', 32.46]])
        self.assertEqual(e.spread([['2026-12-14', 83.0], ['2026-12-15', 83.57]], [['2026-12-15', 76.5]]), [['2026-12-15', 7.07]])

    def test_futures_bar_opened_the_evening_before_belongs_to_the_trading_day(self):
        self.assertEqual(e.session_day(datetime(2026, 12, 13, 23, 0, tzinfo=timezone.utc)), '2026-12-14')
        self.assertEqual(e.session_day(datetime(2026, 7, 5, 22, 0, tzinfo=timezone.utc)), '2026-07-06')

    def test_stocks_are_published_in_million_barrels(self):
        tv, eia = sources()
        result, fresh = e.build(None, TODAY, tv, eia)
        self.assertEqual(fresh, len(e.SERIES))
        self.assertEqual(result['status'], 'live')
        self.assertEqual(result['series']['WCESTUS1']['points'][-1][1], 424.555)
        self.assertEqual(result['series']['WCRFPUS2']['points'][-1][1], 14.215)
        self.assertEqual(result['series']['WPULEUS3']['points'][-1][1], 97.7)
        self.assertEqual(result['series']['BRENT_WTI']['points'][-1][1], 7.07)
        self.assertEqual(result['series']['CRACK321']['points'][-1][1], 32.46)

    def test_failed_source_keeps_cached_series(self):
        tv, eia = sources()
        first, _ = e.build(None, TODAY, tv, eia)
        tv2, eia2 = sources(fail=('WCESTUS1', 'NYMEX:CL1!'))
        second, fresh = e.build(first, TODAY, tv2, eia2)
        self.assertEqual(second['status'], 'partial')
        self.assertEqual(sorted(second['kept']), ['WCESTUS1', 'WTI'])
        self.assertEqual(second['series']['WCESTUS1'], first['series']['WCESTUS1'])
        self.assertEqual(second['series']['WTI'], first['series']['WTI'])
        self.assertEqual(fresh, len(e.SERIES) - 2)

    def test_unit_change_at_source_is_rejected(self):
        tv, eia = sources()
        first, _ = e.build(None, TODAY, tv, eia)
        tv2, eia2 = sources(stocks={'WCESTUS1': 424.555, 'WCSSTUS1': 267072, 'WGTSTUS1': 223235, 'WDISTUS1': 112703, 'WCRFPUS2': 14215, 'WPULEUS3': 97.7})
        second, _ = e.build(first, TODAY, tv2, eia2)
        self.assertIn('WCESTUS1', second['kept'])
        self.assertEqual(second['series']['WCESTUS1']['points'][-1][1], 424.555)

    def test_nothing_refreshed_reports_cache_and_keeps_timestamp(self):
        tv, eia = sources()
        first, _ = e.build(None, TODAY, tv, eia)
        every = tuple(s.get('tv', s['id']) for s in e.SERIES)
        second, fresh = e.build(first, TODAY, *sources(fail=every))
        self.assertEqual(fresh, 0)
        self.assertEqual(second['status'], 'cache')
        self.assertEqual(second['updated'], first['updated'])
        self.assertEqual(second['series']['CRACK321'], first['series']['CRACK321'])


if __name__ == '__main__':
    unittest.main()
