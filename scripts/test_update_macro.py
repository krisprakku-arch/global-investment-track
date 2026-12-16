import unittest
from datetime import date
import update_macro as m

TODAY = date(2026, 12, 15)


def daily(n, value=1.0, start=date(2024, 1, 1)):
    from datetime import timedelta
    return [((start + timedelta(days=i)).isoformat(), value) for i in range(n)]


class MacroRules(unittest.TestCase):
    def test_clean_drops_missing_markers_and_scales_units(self):
        rows = [('2026-01-02', '3.80'), ('2026-01-01', '.'), ('bad', '1'), ('2026-01-03', None), ('2026-01-02', '3.81')]
        self.assertEqual(m.clean(rows, 100), [['2026-01-02', 381.0]])

    def test_clean_respects_start_date(self):
        self.assertEqual(m.clean([('2014-12-31', 1), ('2015-01-01', 2)], 1, '2015-01-01'), [['2015-01-01', 2.0]])

    def test_fred_and_tradingview_units_agree_after_scaling(self):
        spec = next(s for s in m.SERIES if s['id'] == 'WALCL')
        fred = m.clean([('2026-12-09', '6743107')], spec['fred_scale'])        # USD millions
        tv = m.clean([('2026-12-09', 6743107000000.0)], spec['tv_scale'])       # USD
        self.assertEqual(fred, tv)
        self.assertEqual(fred[0][1], 6743.107)
        rrp = next(s for s in m.SERIES if s['id'] == 'RRPONTSYD')
        self.assertEqual(m.clean([('2026-12-14', '0.329')], rrp['fred_scale']), m.clean([('2026-12-14', 329000000.0)], rrp['tv_scale']))
        hy = next(s for s in m.SERIES if s['id'] == 'BAMLH0A0HYM2')
        self.assertEqual(m.clean([('2026-12-11', '3.80')], hy['fred_scale']), [['2026-12-11', 380.0]])

    def test_compact_keeps_recent_daily_and_thins_older_to_weekly(self):
        old = [['2020-01-06', 1], ['2020-01-07', 2], ['2020-01-10', 3], ['2020-01-13', 4]]
        recent = [['2026-12-10', 5], ['2026-12-11', 6]]
        self.assertEqual(m.compact(old + recent, TODAY), [['2020-01-10', 3], ['2020-01-13', 4]] + recent)

    def test_net_liquidity_is_assets_minus_rrp_minus_tga(self):
        walcl, rrp, tga = [['2026-12-09', 6743.1]], [['2026-12-08', 0.5], ['2026-12-10', 9.0]], [['2026-12-09', 867.5]]
        self.assertEqual(m.net_liquidity(walcl, rrp, tga), [['2026-12-09', 5875.1]])

    def test_net_liquidity_skips_dates_with_stale_components(self):
        self.assertEqual(m.net_liquidity([['2026-12-09', 6743.1]], [['2026-10-01', 0.5]], [['2026-12-09', 867.5]]), [])

    def test_yoy_needs_the_same_month_one_year_earlier(self):
        self.assertEqual(m.yoy([['2025-11-01', 320.0], ['2026-10-01', 330.0], ['2026-11-01', 336.0]]), [['2026-11-01', 5.0]])

    def test_spread_uses_common_dates_only(self):
        self.assertEqual(m.spread([['2026-01-01', 380.0], ['2026-01-02', 390.0]], [['2026-01-02', 99.0]]), [['2026-01-02', 291.0]])

    def test_recession_spans(self):
        flags = [['2020-02-01', 0], ['2020-03-01', 1], ['2020-04-01', 1], ['2020-05-01', 0], ['2026-11-01', 1]]
        self.assertEqual(m.recessions(flags), [['2020-03-01', '2020-04-01'], ['2026-11-01', '2026-11-01']])

    def test_guard_rejects_unit_jump_and_short_series(self):
        cached = [['2026-12-01', 6700.0]]
        self.assertFalse(m.plausible([[f'2026-01-{i:02d}', 6743107.0] for i in range(1, 20)], cached, True))
        self.assertTrue(m.plausible([[f'2026-01-{i:02d}', 6743.0] for i in range(1, 20)], cached, True))
        self.assertFalse(m.plausible([['2026-01-01', 1.0]], None, False))

    def test_fed_lending_guard_allows_a_bank_run_jump_but_not_a_unit_change(self):
        spec = next(s for s in m.SERIES if s['id'] == 'WLCFLL')
        cached = [['2026-12-09', 8.9]]
        rows = lambda v: [[f'2026-01-{i:02d}', v] for i in range(1, 20)]
        self.assertTrue(m.plausible(rows(318.0), cached, spec['guard']))     # March 2023 style surge
        self.assertFalse(m.plausible(rows(8871.0), cached, spec['guard']))   # USD millions published as billions

    def test_bank_series_units_agree_between_sources(self):
        spec = {s['id']: s for s in m.SERIES}
        loans = spec['WLCFLL']
        self.assertEqual(m.clean([('2026-12-09', '8871')], loans['fred_scale']), m.clean([('2026-12-09', 8871000000.0)], loans['tv_scale']))
        res = spec['WRESBAL']
        self.assertEqual(m.clean([('2026-12-09', '2992295')], res['fred_scale']), m.clean([('2026-12-09', 2992295000000.0)], res['tv_scale']))

        self.assertEqual(m.clean([('2026-12-09', '2992295')], res['fred_scale']), [['2026-12-09', 2992.295]])  # FRED publishes USD millions

    def test_swap_line_units_agree_and_zero_balances_are_accepted(self):
        swaps = next(s for s in m.SERIES if s['id'] == 'SWPT')
        self.assertEqual(m.clean([('2026-12-09', '121')], swaps['fred_scale']), m.clean([('2026-12-09', 121000000.0)], swaps['tv_scale']))
        self.assertEqual(m.clean([('2026-12-09', '121')], swaps['fred_scale']), [['2026-12-09', 0.121]])
        calm = [[f'2026-01-{i:02d}', 0.0] for i in range(1, 20)]
        self.assertTrue(m.plausible(calm, [['2025-12-31', 449.0]], swaps['guard']))

    def test_fx_fallback_bars_are_dated_by_trading_day(self):
        from datetime import datetime, timezone
        evening = datetime(2026, 12, 14, 22, 0, tzinfo=timezone.utc)
        self.assertEqual(m.bar_day('FX_IDC:USDTHB', evening), '2026-12-15')
        self.assertEqual(m.bar_day('FRED:DEXCHUS', datetime(2026, 12, 11, tzinfo=timezone.utc)), '2026-12-11')

    def test_dxy_monday_bar_opening_sunday_evening_is_dated_monday(self):
        from datetime import datetime, timezone
        self.assertEqual(m.bar_day('TVC:DXY', datetime(2026, 12, 13, 22, 0, tzinfo=timezone.utc)), '2026-12-14')
        self.assertEqual(m.bar_day('TVC:DXY', datetime(2026, 12, 15, tzinfo=timezone.utc)), '2026-12-15')

    def test_dxy_is_never_requested_from_fred(self):
        asked = []
        def fred(series_id, key, start):
            asked.append(series_id)
            return daily(30, 2.0)
        result, _ = m.build(None, 'k', TODAY, fred=fred, tv=lambda s: daily(30, 105.0))
        self.assertNotIn('DXY', asked)
        self.assertEqual(result['series']['DXY']['source'], 'TradingView')

    def test_fx_pairs_without_a_fred_mirror_use_market_rates_quoted_the_same_way(self):
        spec = {s['id']: s['tv'] for s in m.SERIES}
        self.assertEqual([spec[k] for k in ('DEXTHUS', 'DEXUSEU', 'DEXJPUS', 'DEXUSUK')],
                         ['FX_IDC:USDTHB', 'FX_IDC:EURUSD', 'FX_IDC:USDJPY', 'FX_IDC:GBPUSD'])


class MacroBuild(unittest.TestCase):
    def test_uses_fred_when_key_is_set_and_never_stores_the_key(self):
        calls = []
        def fred(series_id, key, start):
            calls.append(key)
            return daily(30, 2.0)
        def tv(symbol):
            self.assertIn(symbol, {x['tv'] for x in m.SERIES if not x['fred']}, 'mirror not needed')
            return daily(30, 105.0)
        result, fresh = m.build(None, 'secret-key', TODAY, fred=fred, tv=tv)
        self.assertEqual(fresh, len(m.SERIES))
        self.assertEqual(result['sources'], [m.FRED_SOURCE, 'TradingView'])
        self.assertEqual(result['status'], 'live')
        self.assertNotIn('secret-key', __import__('json').dumps(result))
        self.assertEqual(set(calls), {'secret-key'})

    def test_falls_back_to_mirror_without_key(self):
        result, fresh = m.build(None, '', TODAY, fred=lambda *a: self.fail('no key'), tv=lambda s: daily(30, 3.0))
        self.assertEqual(fresh, len(m.SERIES))
        self.assertIn(m.TV_SOURCE, result['sources'])

    def test_falls_back_to_mirror_when_fred_fails(self):
        def fred(*a):
            raise RuntimeError('FRED HTTP 500')
        result, _ = m.build(None, 'k', TODAY, fred=fred, tv=lambda s: daily(30, 3.0))
        self.assertEqual(result['series']['DGS10']['source'], m.TV_SOURCE)

    def test_preserves_cache_when_every_source_fails(self):
        cached = dict(updated='2026-12-01T00:00:00Z', series={'DGS10': dict(name='x', points=[['2026-12-01', 4.5]], asOf='2026-12-01', source=m.FRED_SOURCE)})
        def boom(*a):
            raise RuntimeError('down')
        result, fresh = m.build(cached, 'k', TODAY, fred=boom, tv=boom)
        self.assertEqual(fresh, 0)
        self.assertEqual(result['series']['DGS10'], cached['series']['DGS10'])
        self.assertEqual(result['status'], 'cache')
        self.assertEqual(result['updated'], '2026-12-01T00:00:00Z')

    def test_gold_bars_opening_the_evening_before_are_dated_by_trading_day(self):
        from datetime import datetime, timezone
        self.assertEqual(m.bar_day('OANDA:XAUUSD', datetime(2026, 12, 15, 22, tzinfo=timezone.utc)), '2026-12-16')
        self.assertEqual(m.bar_day('FRED:T10YIE', datetime(2026, 12, 15, tzinfo=timezone.utc)), '2026-12-15')

    def test_spot_gold_and_silver_are_never_requested_from_fred(self):
        for sid in ('XAUUSD', 'XAGUSD'):
            self.assertFalse(next(s for s in m.SERIES if s['id'] == sid)['fred'], sid)

    def test_gold_silver_ratio_uses_common_dates_only(self):
        gold, silver = [['2026-12-14', 3700.0], ['2026-12-15', 3690.0]], [['2026-12-15', 41.0], ['2026-12-16', 42.0]]
        self.assertEqual(m.ratio(gold, silver), [['2026-12-15', 90.0]])

    def test_thai_gold_converts_an_ounce_to_a_baht_weight_of_965_gold(self):
        # 3,110.34768 USD/oz is 100 USD/g; x 34 THB x 15.244 g x 0.965 purity = 50,015.56 THB
        self.assertEqual(m.thai_gold([['2026-12-15', 3110.34768]], [['2026-12-11', 34.0]]), [['2026-12-15', 50016]])

    def test_thai_gold_skips_days_without_a_recent_baht_rate(self):
        self.assertEqual(m.thai_gold([['2026-12-15', 3700.0]], [['2026-11-01', 34.0]]), [])

    def test_a_shorter_fresh_history_keeps_the_older_cached_points(self):
        cached = [['2014-01-03', 1.0], ['2020-01-03', 2.0], ['2024-01-05', 3.0]]
        fresh = [['2024-01-02', 9.0], ['2024-01-05', 3.5]]
        self.assertEqual(m.extend(fresh, cached, '2015-01-01'), [['2020-01-03', 2.0], ['2024-01-02', 9.0], ['2024-01-05', 3.5]])
        self.assertEqual(m.extend(fresh, None, '2015-01-01'), fresh)
        self.assertEqual(m.extend([], cached, '2015-01-01'), [])

    def test_published_file_has_every_series_the_page_reads(self):
        import json
        data = json.loads(m.OUTPUT.read_text())
        for sid in [s['id'] for s in m.SERIES] + list(m.DERIVED):
            self.assertGreaterEqual(len(data['series'][sid]['points']), m.MIN_POINTS, sid)


if __name__ == '__main__':
    unittest.main()
