"""ETCCDI index catalog, scenarios and periods for risk.klimatikal.com.

This file is the single source of truth for what the page says about an index
(name, one-sentence definition in English and Indonesian, unit, colour ramp, how
change is drawn). build_site_data.py copies the entries it finds data for into
manifest.json and the page reads them from there, so text cannot drift from data.

Definitions follow the ETCCDI core set (Zhang et al. 2011, WIREs Clim Change 2:851;
see also climdex.org). Two differences from the full list:
  * GSL (growing season length) is left out: it is defined by hemisphere-specific
    calendar rules and has no meaning for most of the tropics.
  * Indices V3 publishes that are NOT in the ETCCDI core set (wet-bulb globe
    temperature, wind gust, drought counts, the 34.1 C warm-day count) are not
    here. Add them with etccdi=False when real V3 files show which ones exist.

Indonesian text has not been reviewed by a native speaker.
"""

# (id, scenario label) in display order. Ids are the directory names the builder expects.
SCENARIOS = [("ssp126", "SSP1-2.6"), ("ssp245", "SSP2-4.5"), ("ssp585", "SSP5-8.5")]
HISTORICAL = "historical"

# Inclusive year ranges. The baseline is the CMIP6 historical reference used by the V3
# Science Report (1995-2014). The three future slices are the IPCC AR6 near/mid/long term.
BASELINE = (1995, 2014)
FUTURE = [(2021, 2040), (2041, 2060), (2081, 2100)]


def period_id(start, end):
    return f"{start}-{end}"


def field_key(scenario, per=None):
    """File stem for one map: 'baseline' or '<scenario>_<start>-<end>'."""
    return "baseline" if scenario in (None, "baseline") else f"{scenario}_{per}"


# ramp: orange (heat) | blue (wet, or cold) | ochre (dry). A value map is one hue, light to dark.
# change: 'abs' = difference in the index unit, 'pct' = percent of the baseline.
# warm: +1 means an increase is a hotter/drier signal and is drawn red on the change map,
#       -1 means an increase is a cooler/wetter signal and is drawn blue.
# decimals: digits shown in readouts (data are 20-year means, so counts are fractional).
def _i(id, group, unit, ramp, change, warm, decimals, en, idn, den, didn):
    return {"id": id, "group": group, "unit": unit, "ramp": ramp, "change": change, "warm": warm,
            "decimals": decimals, "etccdi": True,
            "name": {"en": en, "id": idn}, "desc": {"en": den, "id": didn}}


CATALOG = [
    # ---- temperature ----
    _i("TXx", "temperature", "°C", "orange", "abs", +1, 1,
       "Hottest day", "Hari terpanas",
       "The highest daily maximum temperature of the year.",
       "Suhu maksimum harian tertinggi dalam setahun."),
    _i("TXn", "temperature", "°C", "orange", "abs", +1, 1,
       "Coolest day", "Siang terdingin",
       "The lowest daily maximum temperature of the year.",
       "Suhu maksimum harian terendah dalam setahun."),
    _i("TNx", "temperature", "°C", "orange", "abs", +1, 1,
       "Warmest night", "Malam terhangat",
       "The highest daily minimum temperature of the year.",
       "Suhu minimum harian tertinggi dalam setahun."),
    _i("TNn", "temperature", "°C", "orange", "abs", +1, 1,
       "Coolest night", "Malam terdingin",
       "The lowest daily minimum temperature of the year.",
       "Suhu minimum harian terendah dalam setahun."),
    _i("SU", "temperature", "days", "orange", "abs", +1, 0,
       "Summer days", "Hari panas",
       "Days per year with a maximum temperature above 25 °C.",
       "Jumlah hari per tahun dengan suhu maksimum di atas 25 °C."),
    _i("TR", "temperature", "days", "orange", "abs", +1, 0,
       "Tropical nights", "Malam tropis",
       "Nights per year with a minimum temperature above 20 °C.",
       "Jumlah malam per tahun dengan suhu minimum di atas 20 °C."),
    _i("FD", "temperature", "days", "blue", "abs", -1, 1,
       "Frost days", "Hari beku",
       "Days per year with a minimum temperature below 0 °C. Only nonzero in high mountains.",
       "Jumlah hari per tahun dengan suhu minimum di bawah 0 °C. Hanya terjadi di pegunungan tinggi."),
    _i("ID", "temperature", "days", "blue", "abs", -1, 1,
       "Icing days", "Hari es",
       "Days per year with a maximum temperature below 0 °C. Only nonzero in high mountains.",
       "Jumlah hari per tahun dengan suhu maksimum di bawah 0 °C. Hanya terjadi di pegunungan tinggi."),
    _i("TX90p", "temperature", "%", "orange", "abs", +1, 1,
       "Warm days", "Hari hangat",
       "Share of days with a maximum temperature above the baseline 90th percentile for that time of year.",
       "Persentase hari dengan suhu maksimum di atas persentil ke-90 periode baseline pada waktu yang sama dalam setahun."),
    _i("TN90p", "temperature", "%", "orange", "abs", +1, 1,
       "Warm nights", "Malam hangat",
       "Share of days with a minimum temperature above the baseline 90th percentile for that time of year.",
       "Persentase hari dengan suhu minimum di atas persentil ke-90 periode baseline pada waktu yang sama dalam setahun."),
    _i("TX10p", "temperature", "%", "blue", "abs", -1, 1,
       "Cool days", "Hari sejuk",
       "Share of days with a maximum temperature below the baseline 10th percentile for that time of year.",
       "Persentase hari dengan suhu maksimum di bawah persentil ke-10 periode baseline pada waktu yang sama dalam setahun."),
    _i("TN10p", "temperature", "%", "blue", "abs", -1, 1,
       "Cool nights", "Malam sejuk",
       "Share of days with a minimum temperature below the baseline 10th percentile for that time of year.",
       "Persentase hari dengan suhu minimum di bawah persentil ke-10 periode baseline pada waktu yang sama dalam setahun."),
    _i("WSDI", "temperature", "days", "orange", "abs", +1, 1,
       "Warm spells", "Gelombang panas",
       "Days per year inside runs of at least 6 days with a maximum temperature above the baseline 90th percentile.",
       "Jumlah hari per tahun dalam rangkaian minimal 6 hari berturut-turut dengan suhu maksimum di atas persentil ke-90 periode baseline."),
    _i("CSDI", "temperature", "days", "blue", "abs", -1, 1,
       "Cold spells", "Gelombang dingin",
       "Days per year inside runs of at least 6 days with a minimum temperature below the baseline 10th percentile.",
       "Jumlah hari per tahun dalam rangkaian minimal 6 hari berturut-turut dengan suhu minimum di bawah persentil ke-10 periode baseline."),
    _i("DTR", "temperature", "°C", "orange", "abs", +1, 2,
       "Day-night range", "Rentang siang-malam",
       "The average gap between the daily maximum and daily minimum temperature.",
       "Selisih rata-rata antara suhu maksimum dan suhu minimum harian."),
    # ---- rainfall ----
    _i("Rx1day", "rainfall", "mm", "blue", "pct", -1, 0,
       "Wettest day", "Hari terbasah",
       "The largest 1-day rainfall total of the year.",
       "Curah hujan 1 hari terbesar dalam setahun."),
    _i("Rx5day", "rainfall", "mm", "blue", "pct", -1, 0,
       "Wettest 5 days", "5 hari terbasah",
       "The largest rainfall total over 5 consecutive days of the year.",
       "Curah hujan total terbesar selama 5 hari berturut-turut dalam setahun."),
    _i("SDII", "rainfall", "mm/day", "blue", "pct", -1, 1,
       "Rain intensity", "Intensitas hujan",
       "Average rainfall on wet days (days with at least 1 mm).",
       "Rata-rata curah hujan pada hari hujan (hari dengan minimal 1 mm)."),
    _i("R10mm", "rainfall", "days", "blue", "abs", -1, 1,
       "Heavy rain days", "Hari hujan lebat",
       "Days per year with at least 10 mm of rain.",
       "Jumlah hari per tahun dengan curah hujan minimal 10 mm."),
    _i("R20mm", "rainfall", "days", "blue", "abs", -1, 1,
       "Very heavy rain days", "Hari hujan sangat lebat",
       "Days per year with at least 20 mm of rain.",
       "Jumlah hari per tahun dengan curah hujan minimal 20 mm."),
    _i("CDD", "rainfall", "days", "ochre", "abs", +1, 1,
       "Longest dry spell", "Periode kering terpanjang",
       "The longest run of consecutive days with less than 1 mm of rain in the year.",
       "Rangkaian hari berturut-turut terpanjang dengan curah hujan kurang dari 1 mm dalam setahun."),
    _i("CWD", "rainfall", "days", "blue", "abs", -1, 1,
       "Longest wet spell", "Periode basah terpanjang",
       "The longest run of consecutive days with at least 1 mm of rain in the year.",
       "Rangkaian hari berturut-turut terpanjang dengan curah hujan minimal 1 mm dalam setahun."),
    _i("R95p", "rainfall", "mm", "blue", "pct", -1, 0,
       "Very wet days total", "Total hari sangat basah",
       "Rain per year that falls on days wetter than the baseline 95th percentile of wet-day rainfall.",
       "Curah hujan per tahun yang jatuh pada hari-hari di atas persentil ke-95 curah hujan hari hujan periode baseline."),
    _i("R99p", "rainfall", "mm", "blue", "pct", -1, 0,
       "Extremely wet days total", "Total hari ekstrem basah",
       "Rain per year that falls on days wetter than the baseline 99th percentile of wet-day rainfall.",
       "Curah hujan per tahun yang jatuh pada hari-hari di atas persentil ke-99 curah hujan hari hujan periode baseline."),
    _i("PRCPTOT", "rainfall", "mm", "blue", "pct", -1, 0,
       "Total wet-day rainfall", "Total hujan hari basah",
       "Total rainfall per year on days with at least 1 mm.",
       "Total curah hujan per tahun pada hari dengan minimal 1 mm."),
]

BY_ID = {e["id"]: e for e in CATALOG}
ORDER = {e["id"]: n for n, e in enumerate(CATALOG)}

assert len(BY_ID) == len(CATALOG), "duplicate index id"
assert all(e["ramp"] in ("orange", "blue", "ochre") for e in CATALOG)
assert all(e["change"] in ("abs", "pct") and e["warm"] in (-1, 1) for e in CATALOG)
