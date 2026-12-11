import datetime, json, os, tempfile, unittest
from dashboard import build as b, sources

FIX = os.path.join(os.path.dirname(__file__), "fixtures")
def fixture(name):
    with open(os.path.join(FIX, name), encoding="utf-8") as f:
        return json.load(f)
with open(os.path.join(os.path.dirname(__file__), "..", "settings.json"), encoding="utf-8") as f:
    SETTINGS = json.load(f)
NOW = datetime.datetime(2026, 12, 11, 10, 43, tzinfo=datetime.timezone.utc)

def tariffs():
    t = sources.split_national(fixture("energinet.json")["records"], SETTINGS["national"])
    t["grid"] = sources.parse_periods(fixture("lnet.json")["records"])
    return t

def built(forecast=None, spot=None):
    return b.build(SETTINGS, fixture("prices.json")["records"] if spot is None else spot, tariffs(),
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
        doubled = recs + [dict(r) for r in recs if r["TimeDK"].startswith("2026-12-11T14")]
        self.assertEqual(len(set(h["t"] for h in built(spot=doubled)["hours"])), 60)

    def test_spot_records_without_a_price_are_skipped(self):
        recs = fixture("prices.json")["records"]
        extra = dict(recs[0], DayAheadPriceDKK=None)
        self.assertEqual(built(spot=recs + [extra])["hours"], built()["hours"])

class Fake:
    def __init__(self, fail=None): self.fail = fail
    def fetch_spot(self, area):
        if self.fail == "spot": raise sources.SourceError("spot down")
        return fixture("prices.json")["records"]
    def fetch_tariffs(self, settings): return tariffs()
    def fetch_forecast(self, area): return {}
    def fetch_weather(self, lat, lon):
        if self.fail == "weather": raise sources.SourceError("weather down")
        return fixture("weather.json")

class Main(unittest.TestCase):
    def run_main(self, fake):
        d = tempfile.mkdtemp()
        out = os.path.join(d, "data.json")
        with open(out, "w") as f: f.write("OLD")
        code = b.main(["--out", out], fetchers=fake)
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
