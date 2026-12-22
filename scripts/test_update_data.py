import sys
import unittest
from types import ModuleType

import pandas as pd

# The calculation tests do not download prices; stub optional feed clients if not installed locally.
try:
    import yfinance  # noqa: F401
except ModuleNotFoundError:
    sys.modules['yfinance'] = ModuleType('yfinance')
try:
    import tradingview  # noqa: F401
except ModuleNotFoundError:
    tradingview = ModuleType('tradingview')
    tradingview.history = lambda *args, **kwargs: None
    sys.modules['tradingview'] = tradingview

from update_data import ret_since


class MarketPerformance(unittest.TestCase):
    def test_one_week_return_uses_the_last_close_on_or_before_seven_days_earlier(self):
        closes = pd.Series(
            [100.0, 100.0, 110.0, 120.0],
            index=pd.to_datetime(['2026-12-01', '2026-12-07', '2026-12-09', '2026-12-15']),
        )
        self.assertEqual(ret_since(closes, closes.index[-1] - pd.Timedelta(days=7)), 0.2)

    def test_one_week_return_stays_unavailable_without_an_earlier_close(self):
        closes = pd.Series(
            [100.0, 120.0],
            index=pd.to_datetime(['2026-12-10', '2026-12-15']),
        )
        self.assertIsNone(ret_since(closes, closes.index[-1] - pd.Timedelta(days=7)))


if __name__ == '__main__':
    unittest.main()
