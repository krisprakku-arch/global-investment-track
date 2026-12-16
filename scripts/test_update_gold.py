import unittest
from datetime import date, datetime, timedelta
import update_gold as g

TODAY = date(2026, 12, 15)
HEADER = ('Date', 'Closing Price', 'Total Ounces of Gold in the Trust', 'Tonnes of Gold')


def daily(n, tonnes, start=date(2026, 1, 1)):
    return [((start + timedelta(days=i)).isoformat(), tonnes) for i in range(n)]


class GoldHoldings(unittest.TestCase):
    def test_reads_tonnes_by_column_name_and_skips_holidays(self):
        rows = [HEADER, ('11-Dec-2026', 340.79, 33239745.98, 1033.86), ('25-Dec-2026', 'HOLIDAY', 'HOLIDAY', 'HOLIDAY'),
                (datetime(2026, 12, 14), 335.36, 33074866.54, 1028.74)]
        self.assertEqual(g.tonnes_rows(rows), [('2026-12-11', 1033.86), ('2026-12-14', 1028.74)])

    def test_renamed_column_is_rejected(self):
        with self.assertRaises(ValueError):
            g.tonnes_rows([('Date', 'Total Ounces of Gold in the Trust', 'Gold (kg)'), ('14-Dec-2026', 33074866.54, 1028740)])

    def test_tonnes_that_disagree_with_ounces_are_rejected(self):
        with self.assertRaises(ValueError):
            g.tonnes_rows([HEADER, ('14-Dec-2026', 335.36, 33074866.54, 1028740)])   # kilograms in the tonnes column

    def test_publishes_only_tonnes_with_source_and_date(self):
        out, fresh = g.build(None, TODAY, lambda: daily(40, 1028.74))
        s = out['series']['GLD_TONNES']
        self.assertEqual((fresh, out['status'], s['source'], s['unit'], s['asOf'], s['points'][-1]),
                         (1, 'live', 'SPDR Gold Shares', 'tonnes', '2026-02-09', ['2026-02-09', 1028.74]))
        self.assertEqual(list(out['series']), ['GLD_TONNES'])

    def test_failure_or_implausible_jump_keeps_the_cache(self):
        cached, _ = g.build(None, TODAY, lambda: daily(40, 1028.74))

        def down():
            raise RuntimeError('down')
        for source in (down, lambda: daily(40, 33074866.54), lambda: daily(3, 1028.74)):
            out, fresh = g.build(cached, TODAY, source)
            self.assertEqual((fresh, out['status'], out['series']), (0, 'cache', cached['series']))

    def test_nothing_is_invented_without_a_cache(self):
        out, fresh = g.build(None, TODAY, lambda: [])
        self.assertEqual((fresh, out['series']), (0, {}))


if __name__ == '__main__':
    unittest.main()
