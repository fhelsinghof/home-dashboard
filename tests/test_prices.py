import unittest
from dashboard.prices import hourly_average, rate_at, markup_at, all_in

NIGHT, DAY, PEAK = 0.0471, 0.1414, 0.4241
GRID = [{"from": "2026-10-01T00:00:00", "to": "2027-02-01T00:00:00",
         "prices": [NIGHT] * 6 + [DAY] * 11 + [PEAK] * 4 + [DAY] * 3}]
def flat(v, a, b): return {"from": a, "to": b, "prices": [v] * 24}
TARIFFS = {
    "grid": GRID,
    "system": [flat(0.072, "2026-01-01T00:00:00", "2027-01-01T00:00:00"), flat(0.049, "2027-01-01T00:00:00", "2028-01-01T00:00:00")],
    "transmission": [flat(0.043, "2026-01-01T00:00:00", "2027-01-01T00:00:00"), flat(0.056, "2027-01-01T00:00:00", "2028-01-01T00:00:00")],
    "tax": [flat(0.008, "2026-01-01T00:00:00", "2028-01-01T00:00:00")],
}

class HourlyAverage(unittest.TestCase):
    def test_quarters_become_one_hour_in_kr_per_kwh(self):
        recs = [{"TimeDK": "2026-12-11T11:%02d:00" % m, "DayAheadPriceDKK": v}
                for m, v in ((0, 1000.0), (15, 1200.0), (30, 1400.0), (45, 1600.0))]
        self.assertEqual(hourly_average(recs), {"2026-12-11T11": 1.3})

    def test_doubled_hour_on_clock_change_is_averaged_into_one_key(self):
        recs = [{"TimeDK": "2026-10-25T02:00:00", "DayAheadPriceDKK": 1000.0}] * 4 + \
               [{"TimeDK": "2026-10-25T02:00:00", "DayAheadPriceDKK": 2000.0}] * 4
        self.assertEqual(hourly_average(recs), {"2026-10-25T02": 1.5})

class RateAt(unittest.TestCase):
    def test_picks_hour_from_valid_period(self):
        self.assertEqual(rate_at(GRID, "2026-12-11T03"), NIGHT)
        self.assertEqual(rate_at(GRID, "2026-12-11T18"), PEAK)
    def test_period_end_is_exclusive_and_gaps_give_none(self):
        self.assertIsNone(rate_at(GRID, "2027-02-01T00"))
    def test_open_ended_period(self):
        self.assertEqual(rate_at([flat(0.5, "2026-01-01T00:00:00", None)], "2031-06-01T12"), 0.5)

class MarkupAt(unittest.TestCase):
    SCHEDULE = [{"from": "2000-01-01", "kr_per_kwh_incl_vat": 0.0}, {"from": "2027-05-01", "kr_per_kwh_incl_vat": 0.08}]
    def test_before_and_after_the_change(self):
        self.assertEqual(markup_at(self.SCHEDULE, "2027-04-30T23"), 0.0)
        self.assertEqual(markup_at(self.SCHEDULE, "2027-05-01T00"), 0.08)

class AllIn(unittest.TestCase):
    def test_night_and_peak_december_2026(self):
        self.assertEqual(all_in(1.0, "2026-12-11T03", TARIFFS, 0.0, 0.25), 1.4626)
        self.assertEqual(all_in(1.0, "2026-12-11T18", TARIFFS, 0.0, 0.25), 1.9339)
    def test_national_tariffs_change_at_new_year(self):
        self.assertEqual(all_in(1.0, "2027-01-15T03", TARIFFS, 0.0, 0.25), 1.4501)
    def test_markup_is_added_after_vat(self):
        self.assertEqual(all_in(1.0, "2026-12-11T03", TARIFFS, 0.08, 0.25), 1.5426)
    def test_negative_spot_is_allowed(self):
        self.assertEqual(all_in(-0.5, "2026-12-11T03", TARIFFS, 0.0, 0.25), -0.4124)
    def test_none_when_a_tariff_has_no_period(self):
        self.assertIsNone(all_in(1.0, "2027-03-01T03", TARIFFS, 0.0, 0.25))
