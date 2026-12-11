import datetime, json, os, tempfile, unittest
from dashboard import build as b, sources

FIX = os.path.join(os.path.dirname(__file__), "fixtures")
def fixture(name):
    with open(os.path.join(FIX, name), encoding="utf-8") as f:
        return json.load(f)
# A fixed copy of the settings, so editing the real settings.json can never fail the tests.
SETTINGS = {
    "place": "Holstebro",
    "latitude": 56.36,
    "longitude": 8.62,
    "price_area": "DK1",
    "grid": {"owner": "L-Net A/S", "tariff_code": "3000"},
    "national": {"gln": "5790000432752", "system_code": "41000", "transmission_code": "40000", "tax_code": "EA-001"},
    "vat": 0.25,
    "supplier_markup": [{"from": "2000-01-01", "kr_per_kwh_incl_vat": 0.0}],
    "charge": {
        "kw": 10.75,
        "battery_kwh": 74,
        "loss": 0.08,
        "windows": [
            {"name": "Delvis opladning", "short": "Delvis", "hours": 4},
            {"name": "Fuld opladning", "short": "Fuld", "hours": 7},
        ],
    },
}
NOW = datetime.datetime(2026, 12, 11, 10, 43, tzinfo=datetime.timezone.utc)

def tariffs():
    t = sources.split_national(fixture("energinet.json")["records"], SETTINGS["national"])
    t["grid"] = sources.parse_periods(fixture("lnet.json")["records"])
    return t

def gapped_tariffs():
    t = tariffs()
    t["grid"] = [p for p in t["grid"] if p["from"] != "2026-10-01T00:00:00"]
    return t

def built(forecast=None, spot=None, tariff_set=None):
    return b.build(SETTINGS, fixture("prices.json")["records"] if spot is None else spot,
                   tariffs() if tariff_set is None else tariff_set,
                   sources.parse_forecast(fixture("forecast.json")) if forecast is None else forecast,
                   fixture("weather.json"), NOW, "test")

class Build(unittest.TestCase):
    def test_sixty_unique_consecutive_hours_from_local_now(self):
        hours = built()["hours"]
        self.assertEqual(len(hours), 60)
        self.assertEqual(hours[0]["t"], "2026-12-11T11:00")
        self.assertEqual(hours[13]["t"], "2026-12-12T00:00")
        self.assertEqual(len(set(h["t"] for h in hours)), 60)

    def test_official_prices_today_forecast_tomorrow_never_both(self):
        hours = built()["hours"]
        self.assertTrue(all(h["price"] is not None and h["forecast"] is None for h in hours[:13]))
        self.assertTrue(all(h["price"] is None and h["forecast"] is not None for h in hours[13:37]))
        # forecast 2026-12-12T00 spot 1.4336, night tariff: (1.4336 + 0.0471 + 0.072 + 0.043 + 0.008) * 1.25
        self.assertEqual(hours[13]["forecast"], 2.0046)

    def test_first_hour_matches_hand_calculation(self):
        recs = [r for r in fixture("prices.json")["records"] if r["TimeDK"].startswith("2026-12-11T11")]
        spot = sum(r["DayAheadPriceDKK"] for r in recs) / len(recs) / 1000
        self.assertAlmostEqual(built()["hours"][0]["price"], (spot + 0.1414 + 0.072 + 0.043 + 0.008) * 1.25, places=3)

    def test_weather_fields_and_days(self):
        d = built()
        h = d["hours"][0]
        for key in ("temp", "feels", "rain", "wind", "dir", "code", "day"):
            self.assertIn(key, h)
        self.assertEqual([x["date"] for x in d["days"]], ["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"])
        self.assertEqual(d["place"], "Holstebro")
        self.assertEqual(d["generated"], "2026-12-11T10:43:00Z")

    def test_charge_windows_get_percentages(self):
        self.assertEqual([(w["hours"], w["pct"]) for w in built()["charge"]["windows"]], [(4, 55), (7, 95)])

    def test_empty_or_partial_forecast_still_builds(self):
        self.assertTrue(all(h["forecast"] is None for h in built(forecast={})["hours"]))
        partial = built(forecast={"2026-12-12T03": 1.0})["hours"]
        self.assertEqual([h["t"] for h in partial if h["forecast"] is not None], ["2026-12-12T03:00"])

    def test_doubled_clock_change_hour_does_not_duplicate_keys(self):
        recs = fixture("prices.json")["records"]
        doubled = recs + [dict(r, DayAheadPriceDKK=r["DayAheadPriceDKK"] + 1000)
                          for r in recs if r["TimeDK"].startswith("2026-12-11T14")]
        hours = built(spot=doubled)["hours"]
        self.assertEqual(len(set(h["t"] for h in hours)), 60)
        # the doubled hour is averaged: +1000 DKK/MWh on half the rows = +0.5 kr/kWh spot, x 1.25 VAT
        self.assertAlmostEqual(hours[3]["price"], built()["hours"][3]["price"] + 0.625, places=3)

    def test_spot_records_without_a_price_are_skipped(self):
        recs = fixture("prices.json")["records"]
        extra = dict(recs[0], DayAheadPriceDKK=None)
        self.assertEqual(built(spot=recs + [extra])["hours"], built()["hours"])

    def test_tariff_gap_fails_the_build(self):
        with self.assertRaises(ValueError):
            built(tariff_set=gapped_tariffs())

    def test_missing_current_hour_price_fails_the_build(self):
        recs = [r for r in fixture("prices.json")["records"] if not r["TimeDK"].startswith("2026-12-11T11")]
        with self.assertRaises(ValueError):
            built(spot=recs)

    def test_spring_forward_hour_is_skipped(self):
        start = datetime.datetime(2027, 3, 27)
        spot = []
        for n in range(48):
            local = start + datetime.timedelta(hours=n)
            if local == datetime.datetime(2027, 3, 28, 2):
                continue
            for q in range(4):
                spot.append({"TimeDK": (local + datetime.timedelta(minutes=15 * q)).strftime("%Y-%m-%dT%H:%M:%S"),
                             "DayAheadPriceDKK": 1000.0})
        weather = fixture("weather.json")
        weather["utc_offset_seconds"] = 3600
        weather["hourly"]["time"] = [(start + datetime.timedelta(hours=n)).strftime("%Y-%m-%dT%H:%M") for n in range(144)]
        weather["daily"]["time"] = [(start + datetime.timedelta(days=n)).strftime("%Y-%m-%d")
                                    for n in range(len(weather["daily"]["time"]))]
        now = datetime.datetime(2027, 3, 27, 12, 30, tzinfo=datetime.timezone.utc)
        hours = b.build(SETTINGS, spot, tariffs(), {}, weather, now, "test")["hours"]
        keys = [h["t"] for h in hours]
        self.assertEqual(len(set(keys)), 60)
        self.assertNotIn("2027-03-28T02:00", keys)
        i = keys.index("2027-03-28T01:00")
        self.assertEqual(keys[i + 1], "2027-03-28T03:00")
        self.assertIsNotNone(hours[i]["price"])
        self.assertIsNotNone(hours[i + 1]["price"])

class Fake:
    def __init__(self, fail=None): self.fail = fail
    def fetch_spot(self, area):
        if self.fail == "spot": raise sources.SourceError("spot down")
        return fixture("prices.json")["records"]
    def fetch_tariffs(self, settings):
        return gapped_tariffs() if self.fail == "tariff gap" else tariffs()
    def fetch_forecast(self, area):
        if self.fail == "forecast": raise RuntimeError("forecast down")
        return {}
    def fetch_weather(self, lat, lon):
        if self.fail == "weather": raise sources.SourceError("weather down")
        return fixture("weather.json")

class Main(unittest.TestCase):
    def run_main(self, fake):
        d = tempfile.mkdtemp()
        out = os.path.join(d, "data.json")
        with open(out, "w") as f: f.write("OLD")
        code = b.main(["--out", out], fetchers=fake, now=NOW)
        with open(out) as f: text = f.read()
        return code, text, os.listdir(d)

    def test_success_replaces_file_and_leaves_no_temp_file(self):
        code, text, files = self.run_main(Fake())
        self.assertEqual(code, 0)
        self.assertEqual(len(json.loads(text)["hours"]), 60)
        self.assertEqual(files, ["data.json"])

    def test_failed_required_source_keeps_old_file(self):
        for src in ("spot", "weather"):
            code, text, _ = self.run_main(Fake(fail=src))
            self.assertEqual((code, text), (1, "OLD"))

    def test_tariff_gap_keeps_old_file(self):
        code, text, _ = self.run_main(Fake(fail="tariff gap"))
        self.assertEqual((code, text), (1, "OLD"))

    def test_forecast_failure_still_publishes(self):
        code, text, _ = self.run_main(Fake(fail="forecast"))
        self.assertEqual(code, 0)
        self.assertEqual(len(json.loads(text)["hours"]), 60)
