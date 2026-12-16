"""Shared daily technical indicators for market and sector chart builders."""
import numpy as np
import pandas as pd


def ema(series, length):
    return series.ewm(span=length, adjust=False).mean()


def rsi(series, length=14):
    delta = series.diff()
    up = delta.clip(lower=0).ewm(alpha=1 / length, adjust=False).mean()
    down = (-delta.clip(upper=0)).ewm(alpha=1 / length, adjust=False).mean()
    return 100 - 100 / (1 + up / down.replace(0, np.nan))


def atr(frame, length=14):
    previous_close = frame.Close.shift()
    true_range = pd.concat([
        frame.High - frame.Low,
        (frame.High - previous_close).abs(),
        (frame.Low - previous_close).abs(),
    ], axis=1).max(axis=1)
    return true_range.ewm(alpha=1 / length, adjust=False).mean()


def rounded(value, digits=4):
    return None if value is None or pd.isna(value) else round(float(value), digits)
