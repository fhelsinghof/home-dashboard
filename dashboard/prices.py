"""Pure price calculation: spot records and tariff periods to all-in kr/kWh."""


def hourly_average(records):
    """Average DKK/MWh records per local hour; return {"YYYY-MM-DDTHH": kr/kWh}."""
    buckets = {}
    for r in records:
        buckets.setdefault(r["TimeDK"][:13], []).append(r["DayAheadPriceDKK"])
    return {k: round(sum(v) / len(v) / 1000, 4) for k, v in buckets.items()}


def rate_at(periods, hour_key):
    """Price for the hour from the period where from <= hour < to, else None."""
    stamp = hour_key + ":00:00"
    for p in periods:
        if p["from"] <= stamp and (p["to"] is None or stamp < p["to"]):
            return p["prices"][int(hour_key[11:13])]
    return None


def markup_at(schedule, hour_key):
    """Latest markup whose from-date is <= the hour's date; 0.0 if none."""
    day = hour_key[:10]
    valid = [e for e in schedule if e["from"][:10] <= day]
    if not valid:
        return 0.0
    return max(valid, key=lambda e: e["from"])["kr_per_kwh_incl_vat"]


def all_in(spot, hour_key, tariffs, markup, vat):
    """All-in kr/kWh, or None when any tariff has no period for the hour."""
    parts = [rate_at(tariffs[k], hour_key) for k in ("grid", "system", "transmission", "tax")]
    if any(p is None for p in parts):
        return None
    grid, system, transmission, tax = parts
    return round((spot + grid + system + transmission + tax) * (1 + vat) + markup, 4)
