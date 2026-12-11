import io, json, os, unittest, urllib.error
from dashboard import sources

FIX = os.path.join(os.path.dirname(__file__), "fixtures")
def fixture(name):
    with open(os.path.join(FIX, name), encoding="utf-8") as f:
        return json.load(f)
NATIONAL = {"gln": "5790000432752", "system_code": "41000", "transmission_code": "40000", "tax_code": "EA-001"}

class ParsePeriods(unittest.TestCase):
    def test_grid_fixture_has_hourly_prices(self):
        periods = sources.parse_periods(fixture("lnet.json")["records"])
        now = [p for p in periods if p["from"] == "2026-10-01T00:00:00"][0]
        self.assertEqual(now["to"], "2027-02-01T00:00:00")
        self.assertEqual(len(now["prices"]), 24)
        self.assertEqual((now["prices"][3], now["prices"][12], now["prices"][18]), (0.0471, 0.1414, 0.4241))

class SplitNational(unittest.TestCase):
    def test_fixture_splits_into_three_flat_tariffs(self):
        out = sources.split_national(fixture("energinet.json")["records"], NATIONAL)
        tax_2026 = [p for p in out["tax"] if p["from"] == "2026-01-01T00:00:00"][0]
        self.assertEqual(tax_2026["prices"], [0.008] * 24)
        self.assertEqual([p["prices"][0] for p in out["system"] if p["from"] == "2026-01-01T00:00:00"], [0.072])
        self.assertEqual([p["prices"][0] for p in out["transmission"] if p["from"] == "2027-01-01T00:00:00"], [0.056])
    def test_rows_from_other_owners_are_ignored(self):
        rows = [{"GLN_Number": "1111111111111", "ChargeTypeCode": "41000", "ValidFrom": "2026-01-01T00:00:00", "ValidTo": None, "Price1": 9.9}]
        self.assertEqual(sources.split_national(rows, NATIONAL), {"system": [], "transmission": [], "tax": []})

class ParseForecast(unittest.TestCase):
    def test_fixture_gives_spot_per_hour(self):
        out = sources.parse_forecast(fixture("forecast.json"))
        self.assertEqual(out["2026-12-12T00"], 1.4336)
        self.assertEqual(out["2026-12-12T17"], 2.0892)
    def test_absurd_values_are_dropped(self):
        payload = {"days": [{"date": "2026-12-12", "prices": [{"hour": 0, "price": 250.0}, {"hour": 1, "price": 1.2}, {"hour": 2, "price": None}]}]}
        self.assertEqual(sources.parse_forecast(payload), {"2026-12-12T01": 1.2})
    def test_malformed_payload_gives_empty(self):
        for bad in (None, [], {"days": "soon"}, {"days": [{"date": "2026-12-12"}]}):
            self.assertEqual(sources.parse_forecast(bad), {})

class GetJson(unittest.TestCase):
    def test_retries_on_429_then_succeeds(self):
        calls, sleeps = [], []
        def opener(req, timeout=0):
            calls.append(req.full_url)
            if len(calls) < 3:
                raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {}, None)
            return io.BytesIO(b'{"ok": true}')
        self.assertEqual(sources.get_json("https://x.test/a", opener=opener, sleep=sleeps.append), {"ok": True})
        self.assertEqual(sleeps, [65, 65])
    def test_gives_up_after_four_attempts(self):
        def opener(req, timeout=0):
            raise urllib.error.URLError("offline")
        with self.assertRaises(sources.SourceError):
            sources.get_json("https://x.test/a", opener=opener, sleep=lambda s: None)
    def test_sends_generic_user_agent(self):
        seen = {}
        def opener(req, timeout=0):
            seen["ua"] = req.get_header("User-agent")
            return io.BytesIO(b"{}")
        sources.get_json("https://x.test/a", opener=opener)
        self.assertEqual(seen["ua"], "home-dashboard")
