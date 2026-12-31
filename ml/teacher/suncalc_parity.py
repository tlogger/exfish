"""Exact Python port of suncalc v2.1.1 (Mourner) for TS<->Python parity.

Purely UTC epoch millisecond based so timezone settings never affect outputs.
"""

from __future__ import annotations

import math

PI = math.pi
RAD = PI / 180.0
DAY_MS = 1000.0 * 60.0 * 60.0 * 24.0
J1970 = 2440588.0
J2000 = 2451545.0
J0 = 0.0009


def _js_round(x: float) -> float:
    return float(math.floor(x + 0.5))


def _from_julian_ms(j: float) -> float:
    return (j + 0.5 - J1970) * DAY_MS


def _to_days(timestamp_ms: float) -> float:
    return timestamp_ms / DAY_MS - 0.5 + J1970 - J2000


def _delta_t(d: float) -> float:
    y = 2000.0 + d / 365.2425
    if y < 1920:
        t = y - 1900.0
        return -2.79 + t * (1.494119 + t * (-0.0598939 + t * (0.0061966 - t * 0.000197)))
    if y < 1941:
        t = y - 1920.0
        return 21.20 + t * (0.84493 + t * (-0.076100 + t * 0.0020936))
    if y < 1961:
        t = y - 1950.0
        return 29.07 + t * (0.407 + t * (-1.0 / 233.0 + t / 2547.0))
    if y < 1986:
        t = y - 1975.0
        return 45.45 + t * (1.067 + t * (-1.0 / 260.0 - t / 718.0))
    if y < 2005:
        t = y - 2000.0
        return 63.86 + t * (
            0.3345
            + t * (-0.060374 + t * (0.0017275 + t * (0.000651814 + t * 0.00002373599)))
        )
    if y < 2050:
        t = y - 2000.0
        return 62.92 + t * (0.32217 + t * 0.005589)
    t = (y - 1820.0) / 100.0
    return -20.0 + 32.0 * t * t - 0.5628 * (2150.0 - y)


def _to_days_tt(d: float) -> float:
    return d + _delta_t(d) / 86400.0


def _altitude(H: float, phi: float, dec: float) -> float:
    return math.asin(math.sin(phi) * math.sin(dec) + math.cos(phi) * math.cos(dec) * math.cos(H))


def _sidereal_time(d: float, lw: float) -> float:
    return RAD * (280.46061837 + 360.98564736629 * d) - lw


def _sun_coords(d: float) -> tuple[float, float]:
    t = d / 36525.0
    L0 = RAD * (280.46646 + t * (36000.76983 + t * 0.0003032))
    M = RAD * (357.52911 + t * (35999.05029 - t * 0.0001537))
    sinM = math.sin(M)
    cosM = math.cos(M)
    C = RAD * (
        (1.914602 - t * (0.004817 + t * 0.000014)) * sinM
        + (0.019993 - 0.000101 * t) * 2.0 * sinM * cosM
        + 0.000289 * sinM * (3.0 - 4.0 * sinM * sinM)
    )
    Om = RAD * (125.04 - 1934.136 * t)
    L = L0 + C - RAD * (0.00569 + 0.00478 * math.sin(Om))
    e = (
        RAD * (23.439291 - t * (0.0130042 + t * (0.00000016 - t * 0.000000504)))
        + RAD * 0.00256 * math.cos(Om)
    )
    ra = math.atan2(math.cos(e) * math.sin(L), math.cos(L))
    dec = math.asin(math.sin(e) * math.sin(L))
    return ra, dec


def _wrap_pi(a: float) -> float:
    return a - 2.0 * PI * _js_round(a / (2.0 * PI))


def _solar_transit(dt: float, lw: float) -> float:
    for _ in range(3):
        ra, _ = _sun_coords(_to_days_tt(dt))
        H = _wrap_pi(_sidereal_time(dt, lw) - ra)
        dt -= H / (2.0 * PI)
    return dt


def _get_set_j(h0: float, dt: float, sign: float, lw: float, phi: float, dec_t: float) -> float:
    cos_h0 = (math.sin(h0) - math.sin(phi) * math.sin(dec_t)) / (math.cos(phi) * math.cos(dec_t))
    if cos_h0 < -1.0 or cos_h0 > 1.0:
        return math.nan
    d = dt + sign * math.acos(cos_h0) / (2.0 * PI)
    for _ in range(2):
        ra, dec = _sun_coords(_to_days_tt(d))
        H = _wrap_pi(_sidereal_time(d, lw) - ra)
        h = _altitude(H, phi, dec)
        sin_h = math.cos(phi) * math.cos(dec) * math.sin(H)
        if abs(sin_h) < 1e-6:
            break
        d += (h - h0) / (2.0 * PI * sin_h)
    return d


def get_times(timestamp_ms: float, lat: float, lng: float, height: float = 0.0) -> dict[str, float | None]:
    lw = RAD * -lng
    phi = RAD * lat
    dh = -2.076 * math.sqrt(height) / 60.0
    lon = J0 + lw / (2.0 * PI)
    dt = _solar_transit(_js_round(_to_days(timestamp_ms) - lon) + lon, lw)
    _, dec = _sun_coords(_to_days_tt(dt))

    out: dict[str, float | None] = {}
    for angle, rise_name, set_name in ((-0.833, "sunrise", "sunset"), (-6.0, "dawn", "dusk")):
        h0 = (angle + dh) * RAD
        jrise = _get_set_j(h0, dt, -1.0, lw, phi, dec)
        jset = _get_set_j(h0, dt, 1.0, lw, phi, dec)
        out[rise_name] = None if math.isnan(jrise) else _from_julian_ms(jrise + J2000)
        out[set_name] = None if math.isnan(jset) else _from_julian_ms(jset + J2000)
    return out
