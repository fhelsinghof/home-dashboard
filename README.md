# Home dashboard

A small web page for an old iPad that shows electricity prices and the weather. It is rebuilt every hour by GitHub and published with GitHub Pages, so the iPad only has to keep the page open.

## What the page shows

- The electricity price per kWh for each hour, all fees, grid tariffs, taxes and VAT included. Hours that are not yet officially published are shown as a forecast.
- How much a car charge would cost in the cheapest stretch of hours, for each charging window set in `settings.json` (for example a partial and a full charge), and roughly how many percent of the battery that adds.
- The weather for the next hours (temperature, feels-like, rain, wind) and a few days ahead.

## Where the data comes from

- Energi Data Service (energidataservice.dk): spot prices and grid tariffs, taxes and fees.
- elpriser.org: the price forecast for hours without an official price yet.
- Open-Meteo (open-meteo.com), using DMI's weather model: the weather.

## Settings (`settings.json`)

- `place`: name shown on the page (for example Holstebro).
- `latitude`, `longitude`: where the weather is taken from.
- `price_area`: the electricity price area, `DK1` (west) or `DK2` (east).
- `grid`: your grid company (`owner`, for example L-Net A/S) and its tariff code (`tariff_code`).
- `national`: the national charges (Energinet's company number, system and transmission tariff codes, and the electricity tax code). These rarely change.
- `vat`: VAT as a fraction, `0.25` for 25 %.
- `supplier_markup`: your supplier's markup per kWh including VAT, as a list of entries with a start date. To add a new markup that starts on a date, add a second entry:

  ```json
  "supplier_markup": [
    {"from": "2000-01-01", "kr_per_kwh_incl_vat": 0.0},
    {"from": "2027-06-01", "kr_per_kwh_incl_vat": 0.08}
  ]
  ```

  Each hour uses the latest entry whose `from` date has passed.
- `charge`: the charging calculation.
  - `kw`: the charger's power in kW.
  - `battery_kwh`: the battery size in kWh.
  - `loss`: charging loss as a fraction (`0.08` is 8 %).
  - `windows`: the charging options to show. Each has a `name`, a short name `short`, and the number of `hours` to charge.

## Run it on your own computer

You need Python 3.13 (and Node 22 for the tests).

```
py -m dashboard.build --out site/data.json
py -m http.server 8000 -d site
```

Then open http://localhost:8000 in a browser. (On Mac or Linux use `python3` instead of `py`.)

## Tests

```
py -m unittest discover -s tests
node --test tests/js/*.js
```

## Hourly updates

The workflow in `.github/workflows/update.yml` runs on the hour, with backup runs at 20 and 40 minutes past (GitHub starts scheduled runs late, or skips them, when it is busy, most often on the hour), on every push to `main`, and on demand from the Actions tab. It runs the tests, builds `site/data.json` and publishes the `site` folder. If a test or the build fails, nothing is published and the page keeps its last good data. The last step re-enables the schedule so GitHub does not pause it after 60 quiet days.

One-time setup on GitHub: in the repository, go to Settings > Pages and set Source to "GitHub Actions".

## One-time iPad setup

1. Set the iPad's date and time to automatic and to Danish time (Indstillinger > Generelt > Dato & tid > Indstil automatisk). The page picks the current hour from the iPad's own clock, so a wrong clock shows "Ingen aktuelle data" or the wrong hour.
2. Open the page address in Safari.
3. Tap Share, then "Føj til hjemmeskærm" (Add to Home Screen).
4. Open the dashboard from the new icon on the home screen.
5. Go to Indstillinger > Skærm & lysstyrke > Automatisk lås and choose "Aldrig" so the screen stays on.
6. Lower the brightness.
7. Optional: turn on Guided Access (Indstillinger > Generelt > Tilgængelighed > Forenklet brug) to lock the iPad to the page.
