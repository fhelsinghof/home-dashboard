"""Assemble data.json from spot prices, tariffs, the price forecast and the weather."""
import argparse
import datetime
import json
import os
import sys

from dashboard import prices, sources

HOURS_OUT = 60
DAYS_OUT = 4


def _charge(settings):
    charge = settings["charge"]
    windows = []
    for w in charge["windows"]:
        pct = w["hours"] * charge["kw"] * (1 - charge["loss"]) / charge["battery_kwh"] * 100
        windows.append({"name": w["name"], "short": w["short"], "hours": w["hours"],
                        "pct": int(round(pct / 5.0)) * 5})
    return {"kw": charge["kw"], "windows": windows}


def _at(series, index):
    return series[index] if index is not None and index < len(series) else None


def _skipped_local_hour(moment):
    """True for the local hour that does not exist when clocks spring forward (EU rule)."""
    return moment.month == 3 and moment.weekday() == 6 and moment.day >= 25 and moment.hour == 2


def build(settings, spot_records, tariffs, forecast, weather, now_utc, version):
    local_now = (now_utc + datetime.timedelta(seconds=weather["utc_offset_seconds"])).replace(tzinfo=None)
    start = local_now.replace(minute=0, second=0, microsecond=0)
    spot = prices.hourly_average([r for r in spot_records if r.get("DayAheadPriceDKK") is not None])
    vat = settings["vat"]
    markup_schedule = settings["supplier_markup"]

    def all_in(spot_price, key):
        return prices.all_in(spot_price, key, tariffs, prices.markup_at(markup_schedule, key), vat)

    hourly = weather["hourly"]
    index = {t: i for i, t in enumerate(hourly["time"])}

    hours = []
    moment = start
    while len(hours) < HOURS_OUT:
        current = moment
        moment = moment + datetime.timedelta(hours=1)
        if _skipped_local_hour(current):
            continue
        key = current.strftime("%Y-%m-%dT%H")
        price = all_in(spot[key], key) if key in spot else None
        if key in spot and price is None:
            raise ValueError(f"no tariff covers {key}")
        fc = all_in(forecast[key], key) if price is None and key in forecast else None
        i = index.get(key + ":00")

        def field(name):
            return _at(hourly[name], i) if name in hourly else None

        rain = field("precipitation")
        hours.append({"t": key + ":00", "price": price, "forecast": fc,
                      "temp": field("temperature_2m"), "feels": field("apparent_temperature"),
                      "rain": None if i is None else (rain or 0),
                      "wind": field("wind_speed_10m"), "dir": field("wind_direction_10m"),
                      "code": field("weather_code"), "day": field("is_day")})

    if hours[0]["price"] is None:
        raise ValueError(f"no official price for {hours[0]['t']}")

    daily = weather["daily"]
    today = local_now.strftime("%Y-%m-%d")
    days = []
    for i, date in enumerate(daily["time"]):
        if date > today and len(days) < DAYS_OUT:
            days.append({"date": date, "max": daily["temperature_2m_max"][i],
                         "min": daily["temperature_2m_min"][i], "code": daily["weather_code"][i],
                         "rain": daily["precipitation_sum"][i] or 0,
                         "wind": daily["wind_speed_10m_max"][i],
                         "dir": daily["wind_direction_10m_dominant"][i]})

    return {"generated": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"), "version": version,
            "place": settings["place"], "charge": _charge(settings), "hours": hours, "days": days}


def main(argv=None, fetchers=None, now=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="site/data.json")
    args = parser.parse_args(argv)
    fetch = fetchers or sources
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(root, "settings.json"), encoding="utf-8") as f:
        settings = json.load(f)

    results = {}
    for name, call in (("spot prices", lambda: fetch.fetch_spot(settings["price_area"])),
                       ("tariffs", lambda: fetch.fetch_tariffs(settings)),
                       ("weather", lambda: fetch.fetch_weather(settings["latitude"], settings["longitude"]))):
        try:
            results[name] = call()
        except sources.SourceError as error:
            print(f"FAILED: {name}: {error}")
            return 1
    try:
        forecast = fetch.fetch_forecast(settings["price_area"])
    except Exception:
        forecast = {}

    now = now or datetime.datetime.now(datetime.timezone.utc)
    version = (os.environ.get("GITHUB_SHA") or "")[:7] or "dev"
    try:
        data = build(settings, results["spot prices"], results["tariffs"], forecast,
                     results["weather"], now, version)
    except (KeyError, TypeError, ValueError, IndexError) as error:
        print(f"FAILED: build: {error!r}")
        return 1

    tmp = args.out + ".tmp"
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, args.out)
    official = sum(h["price"] is not None for h in data["hours"])
    predicted = sum(h["forecast"] is not None for h in data["hours"])
    print(f"wrote {args.out}: first hour {data['hours'][0]['t']}, {official} official, {predicted} forecast")
    return 0


if __name__ == "__main__":
    sys.exit(main())
