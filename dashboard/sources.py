"""Fetch the public web services and parse their answers into plain structures."""
import json
import time
import urllib.parse
import urllib.request

API = "https://api.energidataservice.dk/dataset/"


class SourceError(Exception):
    pass


def get_json(url, attempts=4, wait_seconds=65, opener=urllib.request.urlopen, sleep=time.sleep):
    """GET a URL and decode JSON. Any failure (429, 500, offline, bad JSON) is retried."""
    last = None
    for attempt in range(attempts):
        if attempt:
            sleep(wait_seconds)
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "home-dashboard"})
            with opener(request, timeout=40) as response:
                return json.loads(response.read().decode("utf-8"))
        except (OSError, ValueError) as error:  # URLError/HTTPError are OSErrors
            last = error
    raise SourceError(f"{url} failed after {attempts} attempts: {last}")


def _flat_prices(record):
    first = record["Price1"]
    prices = [first]
    for hour in range(2, 25):
        value = record.get(f"Price{hour}")
        prices.append(first if value is None else value)
    return prices


def _period(record):
    return {"from": record["ValidFrom"], "to": record.get("ValidTo"), "prices": _flat_prices(record)}


def parse_periods(records):
    return [_period(r) for r in records]


def split_national(records, national):
    codes = {"system": national["system_code"],
             "transmission": national["transmission_code"],
             "tax": national["tax_code"]}
    out = {name: [] for name in codes}
    for record in records:
        if record.get("GLN_Number") != national["gln"]:
            continue
        for name, code in codes.items():
            if record.get("ChargeTypeCode") == code:
                out[name].append(_period(record))
    return out


def parse_forecast(payload):
    try:
        out = {}
        for day in payload["days"]:
            for item in day["prices"]:
                price = item["price"]
                if isinstance(price, (int, float)) and -2 <= price <= 20:
                    out[f"{day['date']}T{int(item['hour']):02d}"] = price
        return out
    except (TypeError, KeyError, ValueError, AttributeError):
        return {}


def _url(base, params):
    return base + "?" + urllib.parse.urlencode(params, quote_via=urllib.parse.quote)


def _filter(**columns):
    return json.dumps(columns, separators=(",", ":"))


def fetch_spot(area):
    url = _url(API + "DayAheadPrices", {
        "start": "now-P1D", "filter": _filter(PriceArea=[area]),
        "sort": "TimeDK asc", "limit": 0})
    records = get_json(url).get("records")
    if not records:
        raise SourceError("no spot price records")
    return records


def fetch_tariffs(settings):
    grid = settings["grid"]
    national = settings["national"]
    grid_url = _url(API + "DatahubPricelist", {
        "filter": _filter(ChargeOwner=[grid["owner"]], ChargeTypeCode=[grid["tariff_code"]]),
        "sort": "ValidFrom desc", "limit": 12})
    national_url = _url(API + "DatahubPricelist", {
        "filter": _filter(ChargeTypeCode=[national["transmission_code"], national["system_code"], national["tax_code"]]),
        "sort": "ValidFrom desc", "limit": 30})
    tariffs = {"grid": parse_periods(get_json(grid_url).get("records") or [])}
    tariffs.update(split_national(get_json(national_url).get("records") or [], national))
    for name in ("grid", "system", "transmission", "tax"):
        if not tariffs[name]:
            raise SourceError(f"no {name} tariff found")
    return tariffs


def fetch_forecast(area):
    try:
        url = _url("https://elpriser.org/api/forecast", {"area": area, "mode": "spot_ex"})
        return parse_forecast(get_json(url, attempts=2, wait_seconds=10))
    except Exception:
        return {}


def fetch_weather(lat, lon):
    url = ("https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s"
           "&hourly=temperature_2m,apparent_temperature,precipitation,wind_speed_10m,"
           "wind_direction_10m,weather_code,is_day"
           "&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_sum,"
           "wind_speed_10m_max,wind_direction_10m_dominant"
           "&models=dmi_seamless&forecast_days=6&wind_speed_unit=ms&timezone=Europe%%2FCopenhagen"
           % (lat, lon))
    return get_json(url)
