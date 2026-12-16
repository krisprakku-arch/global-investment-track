import unittest
from datetime import date
import update_central_banks as cb

TODAY = date(2026, 12, 16)
OZ = cb.OUNCES_PER_TONNE


def months(first, count):
    start = cb.month_index(first)
    return [cb.month_of(start + i) for i in range(count)]


def payload(table, indicator='RGV_REVS', unit='FTO', freq='M'):
    """{code: {YYYY-MM: tonnes}} -> the IMF SDMX-JSON shape."""
    periods = sorted({m for values in table.values() for m in values})
    codes = list(table)
    series = {f'{i}:0:0:0': dict(observations={str(periods.index(m)): [str(t * OZ), None] for m, t in table[c].items()})
              for i, c in enumerate(codes)}
    return dict(dataSets=[dict(series=series)], structure=dict(dimensions=dict(
        series=[dict(id='COUNTRY', values=[dict(id=c, name=f'Name {c}') for c in codes]),
                dict(id='INDICATOR', values=[dict(id=indicator)]), dict(id='UNIT', values=[dict(id=unit)]),
                dict(id='FREQUENCY', values=[dict(id=freq)])],
        observation=[dict(id='TIME_PERIOD', values=[dict(id=m.replace('-', '-M')) for m in periods])])))


def world(span=36, late=40, buyer=None):
    """120 banks holding 280 t each over `span` months; the last `late` banks have not reported the final month."""
    all_months = months('2024-01', span)
    table = {f'C{i:03d}': {m: 280.0 for m in (all_months[:-1] if i >= 120 - late else all_months)} for i in range(120)}
    if buyer:
        table['C000'] = dict(zip(all_months, buyer(all_months)))
    table['IMF'] = {m: 2800.0 for m in all_months}
    table['BIS'] = {m: 300.0 for m in all_months}
    banks = [v for c, v in table.items() if c not in ('IMF', 'BIS')]
    table['G001'] = {m: sum(cb.at_or_before(v, m) for v in banks) + 3100.0 for m in all_months}
    return table


class CentralBankGold(unittest.TestCase):
    def test_country_history_keeps_exact_monthly_changes_and_12_month_change(self):
        values = {m: 2000.0 + i * 10 for i, m in enumerate(months('2025-09', 13))}
        out = cb.country_history({'CHN': ('China', values), 'G001': ('World', values), 'IMF': ('IMF', values)})
        self.assertEqual(list(out), ['CHN'])
        china = out['CHN']
        self.assertEqual((china['asOf'], china['tonnes'], china['m1'], china['m12']), ('2026-09', 2120.0, 10.0, 120.0))
        self.assertEqual(china['holdings'][-1], ['2026-09-30', 2120.0])
        self.assertEqual(china['net'][-1], ['2026-09-30', 10.0])
        self.assertEqual(china['source'], cb.SOURCE)

    def test_country_history_does_not_book_missing_months_as_monthly_purchases(self):
        out = cb.country_history({'CHN': ('China', {'2026-01': 2000.0, '2026-03': 2020.0, '2026-04': 2015.0})})['CHN']
        self.assertEqual(out['net'], [['2026-01-31', None], ['2026-03-31', None], ['2026-04-30', -5.0]])
        self.assertEqual((out['m1'], out['m12']), (-5.0, None))

    def test_ounces_become_tonnes_and_groups_and_institutions_are_left_out_of_purchases(self):
        table = world(buyer=lambda ms: [280.0 + 10 * i for i in range(len(ms))])
        out = cb.summarise(cb.parse(payload(table)))
        self.assertEqual(out['net'][-1], ['2026-11-30', 10.0])       # only the buyer moved; IMF, BIS and World are not banks
        self.assertEqual(out['total'][-1], ['2026-11-30', 120 * 280.0 + 340.0])
        self.assertEqual(out['movers'], [dict(code='C000', name='Name C000', asOf='2026-11', tonnes=620.0, m1=10.0, m12=120.0)])

    def test_month_with_under_three_quarters_of_last_years_reporters_is_held_back(self):
        out = cb.summarise(cb.parse(payload(world(late=40))))       # 80 of 120 reported December
        self.assertEqual((out['asOf'], out['pending'], out['net'][-1][0]), ('2026-11', [['2026-12', 80]], '2026-11-30'))
        out = cb.summarise(cb.parse(payload(world(late=30))))       # 90 of 120 is exactly three quarters
        self.assertEqual((out['asOf'], out['pending']), ('2026-12', []))

    def test_a_return_after_more_than_a_year_of_silence_is_not_booked_as_a_purchase(self):
        table = world(late=0)
        table['C001'] = {'2024-01': 280.0, '2026-06': 780.0, '2026-07': 780.0}
        table['G001'] = {m: v + (500.0 if m >= '2026-06' else 0) for m, v in world(late=0)['G001'].items()}
        out = cb.summarise(cb.parse(payload(table)))
        self.assertEqual(dict(out['net'])['2026-06-30'], 0.0)

    def test_wrong_indicator_unit_or_frequency_is_rejected(self):
        for change in (dict(indicator='RGOLDMV_REVS'), dict(unit='USD'), dict(freq='Q')):
            with self.assertRaises(ValueError):
                cb.parse(payload(world(), **change))

    def test_totals_that_do_not_match_the_imf_world_total_are_rejected(self):
        table = world(late=0)
        table['G001'] = {m: v * 1.2 for m, v in table['G001'].items()}
        with self.assertRaises(ValueError):
            cb.summarise(cb.parse(payload(table)))
        scaled = {c: {m: t * 1000 for m, t in v.items()} for c, v in world(late=0).items()}   # kilograms sent as ounces
        with self.assertRaises(ValueError):
            cb.summarise(cb.parse(payload(scaled)))

    def test_publishes_tonnes_with_source_and_month(self):
        out, fresh = cb.build(None, TODAY, lambda today: payload(world(late=0)))
        s = out['series']['CB_TONNES']
        self.assertEqual((fresh, out['status'], out['asOf'], s['source'], s['unit'], s['asOf'], s['points'][-1]),
                         (1, 'live', '2026-12', 'IMF International Liquidity', 'tonnes', '2026-12-31', ['2026-12-31', 33600.0]))
        self.assertEqual(sorted(out['series']), ['CB_NET', 'CB_TONNES'])

    def test_failure_keeps_the_cache_and_invents_nothing(self):
        cached, _ = cb.build(None, TODAY, lambda today: payload(world(late=0)))

        def down(today):
            raise RuntimeError('down')
        for source in (down, lambda today: payload(world(late=0), unit='USD'), lambda today: payload(world(span=10, late=0))):
            out, fresh = cb.build(cached, TODAY, source)
            self.assertEqual((fresh, out['status'], out['series']), (0, 'cache', cached['series']))
            self.assertEqual(out['countries'], cached['countries'])
        out, fresh = cb.build(None, TODAY, down)
        self.assertEqual((fresh, out['series']), (0, {}))


if __name__ == '__main__':
    unittest.main()
