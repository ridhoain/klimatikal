# UTCI validation

Two checks of the Heat stress layer, run in December 2026. Scripts are in
`pipeline/validation/`; the test is `pipeline/test_validation.py`.

1. **Our UTCI code against ERA5-HEAT.** The ERA5 inputs go through our code
   (`thermal.py`), and the result is compared with the published ERA5-HEAT UTCI
   computed from the same inputs. This tests only the Tmrt and UTCI step, not the
   forecast.
2. **The forecast's inputs against weather stations.** Station 2 m temperature,
   humidity and 10 m wind are compared with the IFS HRES forecast at the station,
   after the height adjustment. We also compute UTCI from the station inputs and
   compare it with the forecast UTCI. Both use the model's Tmrt, so this
   isolates the effect of the input errors.

## Days

| Case | Region | Why |
|---|---|---|
| 2026-11-05 | Indonesia (8N to 11S, 95E to 141E) | the first test day, transition into the wet season |
| 2026-01-20 | Indonesia | wet monsoon (DJF) |
| 2026-04-15 | Indonesia | transition (MAM) |
| 2026-08-12 | Indonesia | dry season (JJA) |
| 2026-04-20 | mainland Southeast Asia (24N to 5N, 92E to 110E) | hot season before the monsoon |
| 2026-11-25 | northern Australia (10S to 25S, 120E to 150E) | hot, dry, mostly clear sky |

The days were chosen by season and region. They were not picked from the
results.

## 1. Our UTCI code against ERA5-HEAT

**Data.**
- Reference: ERA5-HEAT `derived-utci-historical` v1.1. The consolidated release
  was used for January to August. For 5 and 25 November only the intermediate
  (ERA5T) release exists.
- Inputs for our code: the ERA5 fields behind it (`2t`, `2d`, `10u`, `10v`,
  `ssrd`, `ssr`, `strd`, `str`, plus `fdir`, `tcc` and `lsm` for the groups
  below).
- For 20 January the inputs came from the Copernicus Climate Data Store. For the
  other five days they came from Google's public ARCO-ERA5 copy of the same data,
  because the CDS queue held our requests for over 10 hours. On 20 January the
  two copies agree to GRIB packing precision: radiation within 0.01 W/m²,
  temperature within 0.001 K.

**Method.** The same as the map:
- 3 h windows: instantaneous fields at the window end, mean radiation over the
  window, and the Erbs split of global radiation into direct and diffuse.
- The result is compared with the 3 h mean of hourly ERA5-HEAT, at every 0.25°
  cell and hour of the case day.
- Daytime means window-mean cos(zenith) above 0.3. Clear means ERA5 total cloud
  below 0.3, cloudy above 0.7.
- 5 November reproduces the earlier one-day result: daytime +0.81 °C, against
  +0.82 °C before.

| Daytime | Mean ERA5-HEAT UTCI (°C) | Clear share | Bias (°C) | RMSE | within 2 °C | Land bias | Sea bias | Bias with ERA5's direct beam |
|---|---|---|---|---|---|---|---|---|
| 2026-11-05 Indonesia | 32.8 | 43% | +0.81 | 1.39 | 87% | +1.62 | +0.60 | +0.52 |
| 2026-01-20 Indonesia | 30.0 | 5% | +0.60 | 1.15 | 92% | +1.42 | +0.39 | +0.39 |
| 2026-04-15 Indonesia | 31.9 | 18% | +0.82 | 1.33 | 88% | +1.71 | +0.58 | +0.54 |
| 2026-08-12 Indonesia | 30.7 | 29% | +0.78 | 1.26 | 90% | +1.55 | +0.58 | +0.62 |
| 2026-04-20 mainland SE Asia | 33.1 | 50% | +1.07 | 1.69 | 77% | +1.61 | +0.47 | +0.78 |
| 2026-11-25 northern Australia | 36.2 | 48% | +0.78 | 1.54 | 82% | +0.88 | +0.61 | +0.51 |
| **all six days** | 32.0 | 29% | **+0.78** | 1.35 | 87% | **+1.41** | +0.54 | +0.54 |

Night is close to zero on every day except northern Australia (pooled −0.07 °C,
RMSE 0.92; northern Australia −0.87 °C).

Daytime by cloud, pooled: clear +0.74 °C, cloudy +0.79 °C.

All six days pooled, by local time of the window midpoint:

| Local time | 00–03 | 03–06 | 06–09 | 09–12 | 12–15 | 15–18 | 18–21 | 21–24 |
|---|---|---|---|---|---|---|---|---|
| all cells, bias (°C) | −0.13 | −0.03 | +0.67 | +0.98 | +0.85 | +0.30 | −0.06 | −0.07 |
| land cells, bias (°C) | −0.17 | +0.14 | +1.45 | +1.75 | +1.52 | +0.35 | −0.15 | −0.15 |

**Reading.**
- The warm daytime bias of the first day holds on all six days, in every season
  and in all three regions: +0.6 to +1.1 °C over all cells.
- It is about twice as large over land (+1.4 °C pooled, +0.9 °C in northern
  Australia) and largest from mid-morning to early afternoon.
- Daytime Tmrt is 2.1 K too warm pooled (2.4 K over land).
- The Erbs split is only part of it. With ERA5's own direct beam the bias falls
  from +0.78 to +0.54 °C over all cells, and from +1.41 to +1.09 °C over land.
- The rest comes with the 3 h window. The first day found +0.24 °C with 1 h
  windows and the direct beam, not repeated here.
- Over land the same Tmrt error probably weighs more in UTCI because winds are
  lighter. That is our reading, not tested.
- Clear and cloudy days differ little, so the bias does not depend on clear sky.

## 2. Forecast inputs against weather stations

**Data.**
- Observations: land SYNOP reports from NCAR GDEX ds461.0, "NCEP ADP Global
  Surface Observational Weather Data, October 1999 - continuing"
  (doi:10.5065/4F4P-E398, CC BY 4.0). Both message types are used: NC000001,
  SYNOP sent as text, and NC000101, SYNOP sent as BUFR.
- The files are NCEP BUFR. eccodes cannot read them, so they are decoded with
  `debufr` from NOAA NCEPLIBS-bufr v12.3.0 (built locally, pass `--debufr <path>`).
- Only reports at the full hour that match a forecast step (03 to 24 h, 3-hourly)
  are kept.
- Forecast: IFS HRES 00 UTC run of each day, ECMWF open data (CC BY 4.0), read
  from the Google Cloud copy by byte range.
- Model to station: fields interpolated bilinearly to the station. Temperature
  and dewpoint are moved to the station height with the map's own height
  adjustment (`terrain_adjust.py`).

**Quality control.**
- A report is dropped when temperature is outside −40 to 50 °C, or more than
  10 K from the height-adjusted forecast (a gross-error check).
- Dewpoint and humidity are dropped when dewpoint is more than 0.5 K above
  temperature.
- Wind is dropped when it is outside 0 to 30 m/s.
- In all, 25 reports or values were dropped out of about 5,900. Seven of them
  are one mainland station that reported a constant 60 °C.

**Results.** 464 stations and 5,883 station-steps. Bias is forecast minus
observation.

| Daytime (cos zenith > 0.3) | Stations | T bias (K) | T RMSE | RH bias (%) | Wind bias (m/s) | UTCI difference (°C) | UTCI RMSE |
|---|---|---|---|---|---|---|---|
| 2026-11-05 Indonesia | 99 | −1.65 | 2.46 | +2.6 | −0.43 | −1.19 | 2.36 |
| 2026-01-20 Indonesia | 100 | −1.10 | 1.85 | +0.6 | +0.46 | −1.80 | 2.66 |
| 2026-04-15 Indonesia | 100 | −1.49 | 2.19 | +1.7 | −0.22 | −1.24 | 2.19 |
| 2026-08-12 Indonesia | 99 | −1.49 | 2.04 | +2.9 | −0.22 | −1.44 | 2.37 |
| 2026-04-20 mainland SE Asia | 255 | −0.97 | 2.42 | −1.8 | +1.17 | −2.13 | 3.12 |
| 2026-11-25 northern Australia | 128 | −0.62 | 2.07 | +2.1 | −0.63 | −0.25 | 2.17 |
| **all six days, daytime** | 463 | **−1.14** | 2.22 | +0.8 | +0.20 | **−1.43** | 2.61 |

The UTCI difference is forecast UTCI minus the UTCI computed from the station's
temperature, humidity and wind, with the same model Tmrt in both. Temperatures
are height-adjusted; before the adjustment the daytime bias is −1.39 K.

All six days pooled, by local time (from longitude):

| Local time | Station-steps | T bias (K) | RH bias (%) | Wind bias (m/s) | UTCI difference (°C) | within 2 °C |
|---|---|---|---|---|---|---|
| night, 19 to 07 h | 2,833 | −0.26 | −1.0 | +0.75 | −1.07 | 68% |
| morning, 07 to 11 h | 954 | −0.38 | −1.8 | +0.42 | −1.02 | 69% |
| midday, 11 to 15 h | 882 | −1.29 | +1.1 | −0.05 | −1.43 | 60% |
| afternoon, 15 to 19 h | 1,214 | −1.47 | +2.4 | +0.45 | −1.77 | 51% |
| all hours | 5,883 | −0.69 | −0.1 | +0.51 | −1.26 | 64% |

Daytime by cloud:

| Group | Station-steps | T bias (K) | UTCI difference (°C) |
|---|---|---|---|
| observed cloud 2 oktas or less | 275 | −1.19 | −1.91 |
| observed cloud 6 oktas or more | 1,031 | −1.16 | −1.45 |
| model cloud below 0.3 | 618 | −0.96 | −1.73 |
| model cloud above 0.7 | 1,019 | −1.28 | −1.30 |

Land cells where station and model height differ by less than 300 m (4,274
station-steps): T −0.74 K, UTCI −1.18 °C. The cold bias is not caused by the
height adjustment.

**Cross-check with a second feed.**
- The same days were scored with SYNOP reports from OGIMET (getsynop, blocks 48,
  94, 96 and 97), with station positions from the NOAA ISD station list.
- Fewer stations (377), almost the same result. Pooled: T −0.69 K, UTCI −1.28 °C.
  Afternoon: T −1.48 K, UTCI −1.81 °C.
- OGIMET was used only for this check. Its terms allow reuse with a link, but
  the coded reports stay each country's property (WMO Resolution 40).

**Reading.**
- The IFS forecast is too cold at 2 m in the daytime, by about 1.1 to 1.5 K
  over Indonesia and 1.5 K pooled in the afternoon. This matches the earlier
  study of 110 Indonesian stations in 2025 (the former `pipeline/afternoon_bias.py`, removed by the correction in section 3).
- Humidity is close: RH bias is within ±3 % and RMSE is 8 to 10 %.
- Wind is too strong at night and on the mainland day (+0.8 and +1.2 m/s).
  That also lowers UTCI.
- Together these make the forecast UTCI 1.0 to 2.1 °C lower than with the
  station's own inputs (pooled daytime −1.43 °C). The afternoon difference is
  −1.8 °C. Northern Australia is the exception at −0.25 °C.

## What the two checks mean together

The two checks measure different parts of the chain, so they can be set side
by side only roughly.

1. The ERA5-HEAT check finds the UTCI step (Tmrt from the radiation, the Erbs
   split, 3 h windows) too warm by day: over land, +1.5 to +1.75 °C between 06
   and 15 h local time, +0.35 °C from 15 to 18 h, and about zero at night.
2. The station check finds the forecast's inputs (2 m temperature, humidity,
   wind) too cold for UTCI: daytime −1.4 °C, afternoon −1.8 °C, night −1.1 °C
   (from wind that is too strong).

Station local time is the valid hour; the ERA5-HEAT bins use the window
midpoint, 1.5 h earlier. Adding the two by time of day gives a rough estimate of
the forecast UTCI's total error over land:

| Local time | UTCI step (ERA5-HEAT, land) | Inputs (stations) | Rough total |
|---|---|---|---|
| morning, 07 to 11 h | about +0.8 to +1.5 | −1.0 | about −0.2 to +0.5 |
| midday, 11 to 15 h | about +1.6 | −1.4 | about +0.2 |
| afternoon, 15 to 19 h | about +0.4 to +1.5 | −1.8 | about −1 |
| night | about 0 | −1.1 | about −1 |

**What this means for a fix.**
- The two errors largely cancel around midday, when heat stress peaks. In the
  late afternoon and at night the forecast UTCI is probably about 1 °C too low.
- Correcting only the warm Tmrt bias (a better direct and diffuse split, or 1 h
  radiation) would make midday about right. It would make the afternoon colder
  still: −1.5 °C or more against stations.
- The larger and more consistent error is the IFS afternoon cold bias in 2 m
  temperature. It is known from the 2025 station study and confirmed here on six
  days in three regions.
- So no change to `thermal.py` was made on this evidence alone; section 3 is the
  fix built afterwards. A fix has to treat both together, for example a station-based correction
  of 2 m temperature and wind by local time beside a Tmrt fix. It would need
  more days and a separate validation set.
- The rough total is an estimate from two different references, not a
  measurement. No station measures Tmrt.

## 3. The correction (utci_correction.py, version 1.0; refitted as 1.1 in section 4)

Built on 28 December 2026 from the findings above. It replaces the unused prototype
`afternoon_bias.py` and is on by default for IFS (`--no-utci-correction` turns it
off). It changes only the UTCI calculation. Wet-bulb, UV and the 2 m temperature
layer stay raw.

**What it does.**
- **Inputs, by local solar hour, over land:** temperature, dewpoint and 10 m wind
  offsets for the three regions with stations (Indonesia, mainland Southeast Asia,
  northern Australia), one table each. Each is tapered to zero over 3° outside its
  box and blended where the tapers overlap. Elsewhere the inputs are unchanged.
- **Sun Tmrt:** an offset by the window's mean cos(zenith) and clearness index,
  with one table for 3 h steps (to day 6) and one for 6 h steps (after). It
  applies everywhere, because it corrects our method, not a region. Shade Tmrt is
  unchanged: there is no reference to fit it to.
- **Recorded:** the run manifest carries a `utci_correction` block. The map's
  Heat stress explanation and the heat panel say the values are corrected only
  when the manifest has it.

**How it was fitted.**
- **Training days:** 12 days chosen by month and region before any result was
  seen. Eight are over Indonesia (10 February, 12 March, 20 May, 25 June,
  15 July, 10 September, 8 October, 10 December), two over the mainland (15 March,
  10 May) and two over northern Australia (20 October, 5 December).
- **Input tables:** 460 stations and 11,668 station-steps. Each value is the
  mean of observation minus height-adjusted forecast in a 3 h bin.
- **Tmrt tables:** mean ERA5-HEAT Tmrt minus ours, from ERA5 inputs, over all
  sunlit cells of the same days.
- **Test days:** the six days of sections 1 and 2, kept out of the fit.
- **Script:** `pipeline/validation/fit_utci_correction.py` reproduces the tables.

Largest offsets in the Indonesia table:
- Afternoon temperature +1.7 K at 13.5 h and +1.6 K at 16.5 h.
- Dewpoint +0.3 to +0.8 K at all hours.
- Night wind −0.6 to −0.7 m/s.

The mainland's wind is too strong at every hour (−0.5 to −1.1 m/s). Northern
Australia's daytime wind is too weak (+0.4 to +0.5 m/s).

**Result on the six test days, against stations** (forecast inputs against the
station's own; the same model Tmrt on both sides):

| | before | after |
|---|---|---|
| temperature bias, all hours (RMSE) | −0.69 K (1.85) | −0.20 K (1.66) |
| humidity bias (RMSE) | −0.1 % (8.9) | +0.1 % (8.9) |
| wind bias (RMSE) | +0.51 m/s (2.02) | +0.22 m/s (1.89) |
| UTCI difference, all hours (RMSE; within 2 °C) | −1.26 °C (2.37; 64 %) | −0.43 °C (1.98; 75 %) |
| UTCI difference, night 19 to 07 h | −1.07 | −0.29 |
| morning 07 to 11 h | −1.02 | −0.32 |
| midday 11 to 15 h | −1.43 | −0.60 |
| afternoon 15 to 19 h | −1.77 | −0.72 |

Daytime UTCI difference by day:

| Day | before | after |
|---|---|---|
| 5 November | −1.19 | −0.44 |
| 20 January | −1.80 | −0.99 |
| 15 April | −1.24 | −0.51 |
| 12 August | −1.44 | −0.64 |
| mainland | −2.13 | −0.85 |
| northern Australia | −0.25 | +0.09 |

**Result on the six test days, against ERA5-HEAT** (our UTCI step, ERA5 inputs):

| Daytime | before | after |
|---|---|---|
| sun Tmrt bias (RMSE) | +2.14 K (2.63) | −0.02 K (1.18) |
| UTCI bias, all cells (RMSE) | +0.78 °C (1.35) | +0.29 °C (1.11) |
| UTCI bias, land | +1.41 | +0.88 |
| UTCI bias, sea | +0.54 | +0.06 |
| 6 h windows, UTCI bias, all cells (Tmrt bias) | +1.39 (+4.41 K) | +0.40 (+0.07 K) |
| 6 h windows, UTCI bias, land | +2.05 | +1.07 |

Every test day improves: daytime bias falls to +0.14 to +0.55 °C, from +0.60 to
+1.07. Night is unchanged (−0.07 °C).

**What is left.**
- Over land, ERA5-HEAT still finds our UTCI about +0.9 °C warm by day with Tmrt
  now matching (land Tmrt +0.16 K). The remainder is largest in the morning:
  +1.2 °C at 06 to 09 h, +0.2 at 15 to 18 h.
- Part of it is timing. Our step uses temperature, humidity and wind at the step
  time, while the reference here is averaged over the 3 h window. With
  window-averaged inputs the morning peak goes, but +0.65 °C remains over land.
  We have not explained that part.
- ERA5-HEAT is itself a model product, so no offset was added for it.
- Adding the two checks by time of day, as in the section above, gives a rough
  land estimate after the correction:

| Local time | Before | After |
|---|---|---|
| morning | about 0 to +0.5 °C | about 0 to +0.9 °C |
| midday | about +0.2 | about +0.35 |
| afternoon | about −1 | about −0.2 |
| night | about −1 | about −0.4 |

- **Afternoon and night improve most; the morning may become warmer.**
- This is an estimate from two references, not a measurement.

## 4. A year-round check, and version 1.1

Done on 28 December 2026 after version 1.0 went live. Its station tables came from
12 days. To see whether they hold through the year, and whether a correction that
varies across the map would do better, we scored 58 more days.

**Days.** The 3rd, 9th, 15th, 21st and 27th of every month of 2026 up to 20 December
(`FIELD_CASES`), each moved by a day where it fell on a training or test day. Each
day covers the whole station box (25 degrees S to 24 degrees N, 92 to 150 degrees
E; SYNOP blocks 48, 94, 96 and 97) with the same IFS 00 UTC steps of 3 to 24 h and
ds461.0 reports. With the training days this makes 70 days, 473 stations and
202,250 station-steps.

**Version 1.0 on the 58 new days** (none of them used in its fit; bias / RMSE):

| | raw forecast | version 1.0 |
|---|---|---|
| UTCI difference, all hours | -1.29 / 2.50 degrees C | -0.52 / 2.16 |
| afternoon 15 to 19 h | -1.64 / 2.84 | -0.64 / 2.32 |
| night 19 to 07 h | -1.10 / 2.34 | -0.37 / 2.02 |
| temperature | -0.53 / 1.81 K | -0.11 / 1.67 |
| wind | +0.67 / 2.00 m/s | +0.41 / 1.87 |

The correction holds through the year, and each of the three regions improves. The
remaining UTCI bias is -0.4 to -0.9 degrees C in Indonesia in every month. The
mainland keeps about +0.6 m/s of wind error. Northern Australia keeps a dry-season
warm bias of +0.6 to +0.8 K (May to August) beside a cool one in February and March.

**A station field that varies across the map: not adopted.**
- The idea: each station's mean error left after its region's table is spread
  out with a Gaussian weight. The length L is 75 to 400 km. The weight is shrunk
  towards the table where stations are few (`fit_station_field.py`).
- The test: stations held out in 2 by 2 degree blocks, in five folds, which is
  how the map uses it between stations.
- The result over the 70 days:

| Held-out RMSE | none | regional tables | best field |
|---|---|---|---|
| temperature | 1.853 K | 1.655 | 1.618 (L 150 km) |
| dewpoint | 2.440 K | 2.344 | 2.345 (no gain) |
| wind | 1.933 m/s | 1.746 | 1.706 (L 250 to 400 km) |

- **Why it was not adopted:** the gain is about 2 percent for temperature and wind,
  and none for dewpoint. Spreading single-station siting errors (most stations
  are airports) over 150 to 250 km is not worth that.

**Version 1.1: the station tables refitted on all 70 days.**
- Made with `fit_utci_correction.py --field`. Stations on the year-round days go
  to the first training area that contains them (Indonesia, then the mainland,
  then northern Australia).
- The Tmrt tables are unchanged, because ERA5-HEAT was fetched for the training
  days only.
- The Indonesia table barely moves (afternoon +1.7 and +1.6 K as before). The
  mainland's wind offset grows from about -0.9 to about -1.15 m/s. Northern
  Australia's night temperature offset goes from about -0.25 to -0.6 K.

**How v1.1 was checked.** Two out-of-sample checks:
- Leave one month out (`refit_check.py`): fit on the training days and the
  other 11 months, score the left-out month. It beats version 1.0 over the 58
  days: UTCI -0.47 / 2.15 against -0.52 / 2.16, afternoon -0.49 against -0.64,
  wind bias +0.29 against +0.41 m/s. It is better in each of the three regions.
- On the six test days: UTCI -0.39 (RMSE 1.97) against -0.43 (1.98), daytime
  -0.51 against -0.58, afternoon -0.61 against -0.72, night -0.29 unchanged.
  Temperature is -0.25 K against -0.20, wind +0.12 against +0.22 m/s.

**Verdict.** A small, consistent gain, from a fit that now spans the year
instead of 12 days. About -0.4 to -0.5 degrees C of UTCI difference against the
stations' own inputs remains, although temperature and wind biases are now small.
We have not explained it.

## 5. Sun and shade under cloud (30 December 2026)

The sun Tmrt offset of section 3 lowers only the sun value. Under cloud with a high sun the
direct beam is small, so the corrected sun Tmrt could fall below the shade Tmrt: on run
2026-12-29T12Z at 13:00 WIB on 30 December, 37 of 77 cells over East and Central Java showed
shade feels-like above sun (median -0.3, worst -0.9 degC), about 0.5 % of cells between 20 S and
20 N at that hour.

`validation/sun_shade_check.py` takes every cell and step on the 18 ERA5-HEAT days where this
happens (median clearness 0.38, cos zenith 0.88) and scores the sun value against ERA5-HEAT
(bias / RMSE, six test days, 58,361 cell-steps; the training days agree):

| | raw | v1.1 | sun floored at shade |
|---|---|---|---|
| sun UTCI (degC) | +1.11 / 1.73 | +0.49 / 1.37 | +0.77 / 1.52 |
| sun Tmrt (K) | +2.91 / 3.64 | +0.20 / 1.68 | +1.43 / 2.36 |

Raising sun to shade makes the sun value worse. In the same cells our shade Tmrt is above
ERA5-HEAT's sun Tmrt 78 % of the time (by +1.43 K on average), and real shade cannot be warmer
than sun, so the shade value is what is too warm. `thermal.utci_sun_shade` therefore caps the
shade Tmrt at the corrected sun Tmrt: sun keeps the v1.1 value, shade equals it where it was
above, and nothing changes elsewhere. There is still no shade reference, so how far below sun
shade should be in these cells is not known.

## 6. A shade reference, and version 1.2 (30 December 2026)

**The reference.** ERA5-HEAT publishes Tmrt for a person in the sun only. Its method (Di Napoli,
Hogan and Pappenberger 2020, doi:10.1007/s00484-020-01900-5, read in full) is rebuilt in
`validation/era5heat_replica.py`: hourly mean fluxes, diffuse light as ERA5's global minus its
own direct beam (`fdir`), the beam on a plane facing the sun as `fdir` over the mean cos(zenith)
of the sunlit part of the hour (their eq. 12, after Hogan and Hirahara 2016), the area factor
from that sun height, and their eq. 14 with weights 0.5. Shade is eq. 14 without the beam term,
which the paper names as an option. The rebuilt sun Tmrt matches the published ERA5-HEAT on the
18 days with no bias: daytime +0.003 K (RMSE 0.88), night -0.015 K (RMSE 0.55; land 1.15, sea
0.39). Shifting the hours by one either way makes it far worse, and ERA5-HEAT is stored to
0.0001 K, so the scatter is probably a grid or interpolation difference in the published product;
it has no bias, so the shade version is taken as an ERA5-HEAT-style shade reference. It is a model
value, like ERA5-HEAT, not a measurement.

**What it found** (`validation/shade_check.py`, six test days, daytime, bias / RMSE): our shade
Tmrt was +3.77 / 4.23 K too warm (+4.35 over land), giving shade UTCI +0.86 / 0.97 degC (+1.04
over land), in clear and cloudy skies alike. With ERA5's own direct beam in place of the Erbs
split the shade error is +0.03 K, so all of it comes from the split giving too much diffuse light
(ECMWF counts light scattered forward by clouds as direct). The gap between sun and shade Tmrt
was 8.0 K against 11.6 K in the reference.

**Version 1.2.** `SHADE_TABLES` adds a shade Tmrt offset on the same cos(zenith) by clearness
grid as the sun table, fitted on the 12 training days (`shade_check.py --fit`; 3 h and 6 h
windows); every value lowers shade, by up to about 6 K at a high sun in middling cloud. On the
test days:

| daytime, bias / RMSE | before | version 1.2 |
|---|---|---|
| shade Tmrt (K) | +3.77 / 4.23 | -0.10 / 1.53 |
| shade UTCI (degC) | +0.86 / 0.97 | -0.02 / 0.35 |
| shade UTCI, land | +1.04 / 1.17 | +0.06 / 0.41 |
| shade UTCI, cloudy (clearness below 0.4) | +0.69 / 0.85 | -0.01 / 0.34 |
| shade UTCI, 6 h windows | | -0.02 / 0.30 |

The gap between sun and shade comes back to 11.7 K (reference 11.6). No test-day cell has the
corrected shade above the corrected sun any more, so the cap of section 5 no longer binds there;
it stays as a guard. The sun tables and the station tables are unchanged.

**Limits.** The shade reference is a rebuild, not a published product, and like ERA5-HEAT it
assumes an open, flat site: real shade under a tree or a roof also blocks part of the diffuse sky
and changes the thermal radiation, which no gridded product represents. The table is fitted with
ERA5 radiation; the IFS forecast radiation itself is not checked.

## Limits

- Six days, one IFS run each (00 UTC, leads 3 to 24 h), at 3-hourly steps. A
  day is not a season.
- The stations are SYNOP stations, mostly at airports, on flat open ground,
  often near the coast. They are not the streets, slopes or valleys the map
  also covers.
- No station measures Tmrt or UTCI. The radiation side of the forecast (Tmrt) is
  tested only against ERA5-HEAT, which is itself a model product. Our Tmrt is
  never compared with a measurement.
- ERA5-HEAT for 2026 is partly the intermediate (ERA5T) release. It can change
  slightly when the consolidated release comes out.
- Shade UTCI has no reference: ERA5-HEAT gives only a UTCI in the sun.
- Observed cloud is in the BUFR (NC000101) reports only, so the observed-cloud
  groups cover fewer stations.
- BMKG station data was not used (terms not cleared), and neither was Meteostat
  bulk data (CC BY-NC).
- Weather Underground was not used: its terms allow personal, non-commercial use
  only, ban derivative works and automated copying, and give API keys only to
  station owners.

## Sources and licences

| Source | Dataset | Licence |
|---|---|---|
| ECMWF IFS HRES open data | 00 UTC runs, 0.25° | CC BY 4.0 |
| ERA5 (single levels) | Copernicus Climate Data Store `reanalysis-era5-single-levels` (20 January), and the same fields from Google's public ARCO-ERA5 copy for the other days | Copernicus licence |
| ERA5-HEAT | CDS `derived-utci-historical` v1.1 | Copernicus licence |
| NCAR GDEX ds461.0 | NCEP ADP Global Surface Observational Weather Data, doi:10.5065/4F4P-E398 | CC BY 4.0 (contributor DOC/NOAA/NWS/NCEP) |
| OGIMET (cross-check only) | getsynop | reuse with a link; coded reports under WMO Resolution 40 |
| NOAA ISD station list | `isd-history.csv` (station positions, OGIMET path only) | US public domain |

Only statistics are published here. No station records are redistributed.

## How to rerun

```bash
# ERA5-HEAT for one case (needs ~/.cdsapirc; the CDS queues about three requests per user)
python -I pipeline/validation/fetch_era5heat.py <case|all> <data> heat
# ERA5 inputs: from ARCO-ERA5 (about 10 minutes a case, needs numcodecs), or from the CDS with `era5`
python -I pipeline/validation/fetch_arco.py <case|all> <data>
python -I pipeline/validation/validate_era5heat.py <data> [case ...] --json results.json

# stations: download, then score (ds461 needs NCEPLIBS-bufr debufr)
python -I pipeline/validation/synop_check.py fetch all <cache> --source ds461 --debufr <path to debufr>
python -I pipeline/validation/synop_check.py score all <cache> --source ds461 --json stations.json --csv stations.csv

# the correction: fit (version 1.1 adds --field, the year-round station days), then score the test days with it on
python -I pipeline/validation/synop_check.py fetch field <cache> --debufr <path to debufr>
python -I pipeline/validation/fit_utci_correction.py <cache> <data> --field --json fit.json
python -I pipeline/validation/refit_check.py <cache>
python -I pipeline/validation/fit_station_field.py <cache> --json field_cv.json
python -I pipeline/validation/synop_check.py score all <cache> --source ds461 --corrected
python -I pipeline/validation/validate_era5heat.py <data> --corrected
```

Case names and areas are in `pipeline/validation/era5heat_cases.py` (`CASES` are
the test days, `TRAIN_CASES` the training days, `FIELD_CASES` the year-round station
days; pass `train` or `field` instead of `all` to fetch them).
