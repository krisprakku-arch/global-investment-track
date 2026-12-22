import unittest
from datetime import date, datetime, timedelta, timezone

import update_sectors as s

QUARTERS = [('2025-12-22', 0.5), ('2026-03-23', 0.5), ('2026-06-22', 0.5), ('2026-09-21', 0.5)]


def history(days=40, close=50.0, end=date(2026, 12, 15)):
    return [((end - timedelta(days=i)).isoformat(), close) for i in range(days)]


class SectorYields(unittest.TestCase):
    def test_dividend_yield_is_the_last_four_quarterly_payments_over_price(self):
        self.assertEqual(s.dividend_yield([('2026-12-15', 50.0)], QUARTERS), [('2026-12-15', 4.0)])

    def test_a_fifth_payment_inside_one_year_does_not_inflate_the_yield(self):
        pays = QUARTERS + [('2026-12-21', 0.5)]  # this year's ex-date falls a day earlier than last year's
        self.assertEqual(s.dividend_yield([('2026-12-21', 50.0)], pays), [('2026-12-21', 4.0)])

    def test_a_one_off_special_distribution_is_not_counted_as_recurring_income(self):
        pays = [('2019-12-20', 0.3), ('2019-12-30', 0.9), ('2020-03-23', 0.3), ('2020-06-22', 0.3), ('2020-09-21', 0.3)]
        self.assertEqual(s.dividend_yield([('2020-09-25', 30.0)], pays), [('2020-09-25', 4.0)])

    def test_a_missed_or_irregular_payment_leaves_a_gap_instead_of_a_wrong_yield(self):
        self.assertEqual(s.dividend_yield([('2026-12-15', 50.0)], QUARTERS[:3]), [])            # under one year of payments
        self.assertEqual(s.dividend_yield([('2027-03-15', 50.0)], QUARTERS), [])                # the next payment never came
        monthly = [('2026-06-22', 0.5), ('2026-07-20', 0.5), ('2026-08-24', 0.5), ('2026-09-21', 0.5)]
        self.assertEqual(s.dividend_yield([('2026-10-01', 50.0)], monthly), [])                 # no longer quarterly
        self.assertEqual(s.dividend_yield([('2026-12-15', 0.01)], QUARTERS), [])                # implausible price

    def test_earnings_yield_is_the_inverse_of_the_price_earnings_ratio(self):
        self.assertEqual(s.earnings_yield(20), 5.0)
        self.assertEqual(s.earnings_yield(12.5), 8.0)
        for bad in (None, 0, -4, 900, 'n/a', True):
            self.assertIsNone(s.earnings_yield(bad))

    def test_price_performance_uses_the_last_close_on_or_before_each_calendar_target(self):
        prices = [('2025-12-15', 60), ('2026-06-15', 80), ('2026-09-15', 100),
                  ('2026-11-13', 110), ('2026-11-30', 120), ('2026-12-08', 100),
                  ('2026-12-15', 120)]
        result = s.price_performance(prices)
        self.assertEqual(result['asOf'], '2026-12-15')
        self.assertEqual(result['source'], 'Yahoo Finance')
        self.assertEqual((result['1W'], result['MTD'], result['1M'], result['3M'], result['6M'], result['12M']),
                         (0.2, 0.0, 0.0909, 0.2, 0.5, 1.0))

    def test_price_performance_leaves_unavailable_periods_null_and_ignores_bad_prices(self):
        result = s.price_performance([('2026-12-10', 100), ('2026-12-12', float('nan')),
                                      ('2026-12-13', -2), ('2026-12-15', 120)])
        self.assertEqual(result['asOf'], '2026-12-15')
        self.assertTrue(all(result[k] is None for k in ('1W', 'MTD', '1M', '3M', '6M', '12M')))
        self.assertIsNone(s.price_performance([]))

    def test_technical_asset_uses_verified_ohlc_and_shared_indicators(self):
        rows = []
        for i in range(260):
            close = 100 + i * 0.25 + (0.5 if i % 2 else -0.5)  # both up and down days exercise RSI
            rows.append(((date(2026, 1, 1) + timedelta(days=i)).isoformat(),
                         close - 0.2, close + 1, close - 1, close))
        asset = s.technical_asset('XLK', 'Information Technology', rows,
                                  datetime(2026, 12, 16, tzinfo=timezone.utc))
        self.assertEqual(asset['id'], 'XLK')
        self.assertEqual(asset['provider'], 'Yahoo Finance')
        self.assertEqual(asset['trend'], 'UPTREND')
        self.assertFalse(asset['intraday'])
        self.assertEqual(asset['bars']['c'][-1], 165.25)
        self.assertTrue(all(len(values) == 260 for values in asset['bars'].values()))
        self.assertTrue(all(isinstance(asset['bars'][key][-1], (int, float))
                            for key in ('ema50', 'ema200', 'rsi', 'atr')))

    def test_technical_asset_rejects_short_or_invalid_candle_history(self):
        self.assertIsNone(s.technical_asset('XLE', 'Energy', history(260)))
        rows = [((date(2026, 1, 1) + timedelta(days=i)).isoformat(), 10, 11, 9, 10)
                for i in range(260)]
        rows[5] = (rows[5][0], 10, 9, 8, 10)  # high below open/close is not a valid candle
        self.assertIsNone(s.technical_asset('XLE', 'Energy', rows))

    def test_publishes_each_fund_with_source_and_date_and_adds_to_the_earnings_history(self):
        fetch = lambda ticker: (history(), QUARTERS, 20)
        first, fresh = s.build(None, date(2026, 12, 16), fetch)
        self.assertEqual(fresh, len(s.FUNDS))
        self.assertEqual(first['status'], 'live')
        xle = first['series']['XLE']
        self.assertEqual((xle['name'], xle['unit'], xle['source'], xle['asOf'], xle['points'][-1]),
                         ('Energy', '%', 'Yahoo Finance', '2026-12-15', ['2026-12-15', 4.0]))
        self.assertEqual(first['earnings']['XLE']['points'], [['2026-12-15', 5.0]])
        later = lambda ticker: (history(end=date(2026, 12, 16)), QUARTERS, 25)
        second, _ = s.build(first, date(2026, 12, 17), later)
        self.assertEqual(second['earnings']['XLE']['points'], [['2026-12-15', 5.0], ['2026-12-16', 4.0]])

    def test_a_failed_fetch_keeps_the_cache_and_invents_nothing(self):
        def down(ticker):
            raise RuntimeError('offline')
        empty, fresh = s.build(None, date(2026, 12, 16), down)
        self.assertEqual((fresh, empty['status'], empty['series'], empty['earnings']), (0, 'cache', {}, {}))
        first, _ = s.build(None, date(2026, 12, 16), lambda ticker: (history(), QUARTERS, 20))
        self.assertEqual(first['performance']['XLE']['asOf'], '2026-12-15')
        self.assertEqual(first['performance']['XLE']['MTD'], 0.0)
        second, fresh = s.build(first, date(2026, 12, 17), down)
        self.assertEqual(fresh, 0)
        self.assertEqual((second['series'], second['earnings'], second['performance'], second['updated']),
                         (first['series'], first['earnings'], first['performance'], first['updated']))
        self.assertEqual(second['_charts'], {})  # no replacement is written, so published chart files stay cached

    def test_one_failed_fund_does_not_block_the_others(self):
        def flaky(ticker):
            if ticker == 'XLK':
                raise RuntimeError('rate limited')
            return history(), QUARTERS, None
        result, fresh = s.build(None, date(2026, 12, 16), flaky)
        self.assertEqual((fresh, result['status'], result['kept']), (len(s.FUNDS) - 1, 'partial', ['XLK']))
        self.assertNotIn('XLK', result['series'])
        self.assertEqual(result['earnings'], {})  # no P/E reported: no earnings yield is made up


if __name__ == '__main__':
    unittest.main()
