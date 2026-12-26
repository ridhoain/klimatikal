(function(){
"use strict";
/* ---------- data ---------- */
// [id, name, type(p|d), h0h, h1h, horizonLabel, s0km, s1km, scaleLabel, a0, a1, abstractionLabel, maturity(e|x), evidence regions (letters: I Indonesia or SE Asia, T other tropics, M mid-latitude regions, G global studies; N no skill figure found; P not verifiable projection or loss model), note, skill, sources, variables [group, text], use cases [[text, source label, url], ...], products [[name, organisation, url], ...]]
// Numbering follows the diagonal from small and short-range to large and long-range: the mean of the normalised log centres of spatial extent and planning horizon.
function I(id,name,type,h0,h1,hl,s0,s1,sl,a0,a1,al,m,c,note,skill,src,vars,uc,prod){return {id:id,name:name,type:type,h:[h0,h1],hl:hl,s:[s0,s1],sl:sl,a:[a0,a1],al:al,m:m,c:c,note:note,skill:skill,src:src,vars:vars,uc:uc,prod:prod};}
var ITEMS=[
I(1,`Microscale (terrain-aware) forecasts`,'p',1,48,`1-48 h`,0.05,0.5,`50-500 m`,3.5,4.5,`3.5-4.5, physical`,'x','N',`Vendor product; no independent verification found.`,
 `No skill figure found that is independent of the vendor. The vendor describes a hybrid of a numerical model, statistical AI trained on observations and physics-based rules. It reports, from internal testing against HRRR model output at surface stations in complex terrain, 27% lower wind speed error, 20% better wind direction and 29% better temperature and dewpoint for its 90 m product. No sample size, period or lead times are given, and the base model and update frequency are not stated.`,
 [[`The Weather Company, Proximity (vendor blog, 9 November 2026)`,`https://www.weathercompany.com/blog/microscale-weather-forecasting/`]],
 [[`T`,`Temperature and dewpoint at 90 m resolution`],[`W`,`Wind speed, direction and gusts at 90 m resolution`],[`R`,`Precipitation type: rain, snow, freezing rain or mixed`]],
 [[`Vendor material: The Weather Company describes its Proximity forecast at 90 m resolution, with a 48-hour outlook over the Continental United States and densely populated parts of Canada. It cites valley frost and cold-air pooling, mountain gusts, coastal and port winds, Santa Ana wind events and power-line sag as uses, and names no customers.`,`The Weather Company Proximity (vendor)`,`https://www.weathercompany.com/blog/microscale-weather-forecasting/`]],
 [[`Proximity`,`The Weather Company`,`https://www.weathercompany.com/blog/microscale-weather-forecasting/`]]),
I(2,`Urban microclimate (street-level) forecasts`,'p',1,168,`1 h-7 d`,0.01,1,`10 m-1 km`,4.5,6.5,`4.5-6.5, physical`,'x','N',`Vendor product; no independent verification found.`,
 `No skill figure found. The vendor says its city models combine its own forecast models, station measurements and remote sensing, and publishes no verification statistics on the pages seen. Street-level (10 m) heat and (2 m) wind estimates are the vendor's own claims; independent evaluation was not found.`,
 [[`meteoblue Urban Maps (vendor)`,`https://business.meteoblue.com/products/climate-assessment/urban-maps`],[`meteoblue City Climate API (vendor)`,`https://business.meteoblue.com/products/weather-apis/city-climate-api`]],
 [[`T`,`Air temperature at 10 m resolution, hour by hour`],[`T`,`Thermal comfort (Physiological Equivalent Temperature, PET)`],[`W`,`Wind flow, channelling and eddies at down to 2 m resolution`],[`H`,`Pluvial flooding (surface water during heavy rain)`]],
 [[`Vendor material: meteoblue states that its Urban Maps are live data for the past 3 days and the forecast up to 7 days ahead, and that more than 100 cities worldwide rely on it for continuous urban climate monitoring.`,`meteoblue Urban Maps (vendor)`,`https://business.meteoblue.com/products/climate-assessment/urban-maps`]],
 [[`Urban Maps`,`meteoblue`,`https://business.meteoblue.com/products/climate-assessment/urban-maps`],[`City Climate API`,`meteoblue`,`https://business.meteoblue.com/products/weather-apis/city-climate-api`]]),
I(3,`Nowcasting (radar, satellite)`,'p',0.5,6,`0-6 h`,1,10,`1-10 km`,3.5,4.5,`3.5-4.5, physical`,'e','TM',`Extrapolation is routine; machine-learning versions are newer.`,
 `Forecasters judged a deep generative radar model more useful than older methods at 0-2 h (UK radar, not the tropics). Extrapolation is useful for about 1-4 h for convective rain. In Zambia a machine-learning satellite product beat two alternatives for rain occurrence, but all lose skill for extreme rain. A 2026 preprint says skill at 2-6 h falls quickly.`,
 [[`Ravuri 2021`,`https://pmc.ncbi.nlm.nih.gov/articles/PMC8481123`],[`Zambia verification`,`https://nora.nerc.ac.uk/id/eprint/542583/1/N542583JA.pdf`]],
 [[`R`,`Rain rate and rain occurrence on a radar grid, 0-6 h`],[`R`,`Rain-cell position and movement`]],
 [[`The Meteorological Service Singapore issues a 2-hour weather nowcast for 42 sectors of the island and operates its own S-band and C-band radars.`,`Singapore NEA weather overview`,`https://www.nea.gov.sg/weather/overview`]],
 [[`Nowcast, 2 hours`,`Meteorological Service Singapore`,`https://www.nea.gov.sg/weather/overview`]]),
I(4,`Convection-permitting models`,'p',1,72,`0-3 d`,1,5,`1-5 km`,3,4.5,`3-4.5, physical`,'e','I',`Not yet run by every tropical weather service.`,
 `Met Office convection-permitting ensembles over Malaysia, Indonesia and the Philippines: skilful for 3-hour rain at scales above 200 km during the first day; skill falls with lead time and is largest in the daytime over land. Convection representation mattered more than grid spacing. A Maritime Continent system (SINGV_NG MPAS) beat global ECMWF rain forecasts, especially for intense rain (initial evaluation).`,
 [[`Ferrett et al. 2021`,`https://centaur.reading.ac.uk/96819`],[`SINGV_NG(MPAS)`,`https://impacts.ucar.edu/en/publications/performance-evaluation-of-regional-weather-predictions-with-the-m/`]],
 [[`R`,`Hourly and 3-hourly rainfall`],[`W`,`Convective wind gusts`],[`R`,`Heavy-rain probability at kilometre scale`]],
 [[`Germany's DWD runs ICON-D2, a 20-member ensemble at 2 km; the Baden-Wuerttemberg flood forecasting centre tested its products for hourly river discharge forecasts with the LARSIM model.`,`EMS 2026 abstract`,`https://meetingorganizer.copernicus.org/EMS2026/EMS2026-406.html`]],
 []),
I(5,`Ensemble post-processing`,'p',24,240,`1-10 d`,1,5,`station-5 km`,2.5,4,`2.5-4, mathematical to physical`,'e','GM',`Routine.`,
 `Calibrating UK MOGREPS-UK temperature forecasts with EMOS improved probabilistic skill by about 20% and deterministic skill by about 10%. For global ECMWF 2 m temperature it cut CRPS at most stations at all lead times, with gains shrinking as lead time grows. No tropical or Indonesian verification found.`,
 [[`Rapid adjustment, arXiv`,`https://arxiv.org/pdf/1910.05101`],[`ECMWF multivariate comparison`,`https://arxiv.org/pdf/2206.10237`]],
 [[`T`,`Calibrated 2 m temperature at stations, as probabilities`],[`W`,`Calibrated 10 m wind speed at stations`],[`R`,`Probability of precipitation at stations`]],
 [[`The UK Met Office calibrates site forecasts of temperature and wind with ensemble model output statistics in its IMPROVER system, which produces its operational public forecasts.`,`Met Office IMPROVER, EGU 2022`,`https://meetingorganizer.copernicus.org/EGU22/EGU22-8706.html`]],
 [[`IMPROVER (open source)`,`UK Met Office`,`https://github.com/metoppv/improver`]]),
I(6,`Flood forecasting (hydrological)`,'p',24,240,`1-10 d`,1,10,`1-10 km`,5,7,`5-7, physical`,'e','TG',`Needs gauges and models.`,
 `GloFAS ensemble: skilful (CRPSS vs persistence) in over 93% of catchments at days 1-15 and over 80% out to day 30, but no or negative skill at longer leads in tropical Africa and the west coast of South America. Global median CRPSS is 0.78 at 3 days, falling to 0.47 at 10 days. No Indonesia-specific number found.`,
 [[`Harrigan et al. 2021`,`https://centaur.reading.ac.uk/106766`]],
 [[`H`,`River discharge`],[`H`,`Probability of exceeding flood-threshold discharge`],[`H`,`River water level (where local models exist)`]],
 [[`In July 2020 a GloFAS forecast of more than 50% chance of severe flooding on the Jamuna River triggered a US$5.2 million release from the UN Central Emergency Response Fund in Bangladesh; a second trigger used the national Flood Forecasting and Warning Centre forecast.`,`Centre for Humanitarian Data`,`https://centre.humdata.org/anticipatory-action-in-bangladesh-before-peak-monsoon-flooding/`]],
 [[`GloFAS`,`Copernicus Emergency Management Service`,`https://global-flood.emergency.copernicus.eu`]]),
I(7,`Heat stress forecasts`,'p',6,120,`6 h-5 d`,3,20,`3-20 km`,4.5,6.5,`4.5-6.5, physical`,'e','M',`Less established for tropical WBGT.`,
 `Post-processed WBGT from ECMWF extended-range forecasts beat climatology up to 15-20 days over Europe; WBGT skill matched or beat its component variables. A US WBGT forecast was close to observations on average but gave more false alarms for the most dangerous conditions. No tropical or Indonesian verification found. The 15-20 day skill is for extended-range products, beyond the 5-day range shown.`,
 [[`ECMWF S2S WBGT poster`,`https://events.ecmwf.int/event/95/contributions/363/contribution.pdf`],[`US WBGT accuracy`,`https://repository.library.noaa.gov/view/noaa/65112`]],
 [[`T`,`Wet bulb globe temperature (WBGT)`],[`T`,`Heat index`],[`T`,`Heat-stress category`]],
 [[`The Meteorological Service Singapore publishes a national heat stress advisory based on WBGT, with high at 33 degrees C or above, moderate from 31 to below 33 and low below 31.`,`Asia News Network`,`https://asianews.network/singapore-launches-national-heat-stress-advisory-as-world-hots-up`]],
 [[`HeatRisk`,`US National Weather Service`,`https://www.wpc.ncep.noaa.gov/heatrisk/`],[`National heat stress advisory`,`Meteorological Service Singapore`,`https://asianews.network/singapore-launches-national-heat-stress-advisory-as-world-hots-up`]]),
I(8,`Impact-based forecasting`,'p',24,168,`1-7 d`,1,30,`1-30 km`,5,8,`5-8, physical to socioeconomic`,'e','IG',`Used by several weather services; BMKG is rolling out impact-based warnings from 2026.`,
 `Verification is still thin. For Indonesia, a BMKG-Exeter study of flood impact forecasts for Java (2014-2023, GPM-IMERG rain with InaRISK vulnerability data) reports promising skill for significant and severe floods but needs improvement for minor ones (conference abstract). The Met Office Global Hazard Map, checked against recorded impacts, had hit rates of 40-60% for days 1-3, falling to 10-20% for days 6-7 (global, rainfall impacts). Reviews note that methods for evaluating impact-based warnings, including behaviour and avoided losses, are still being developed.`,
 [[`UT Twente topic note`,`https://mscresearch.itc.utwente.nl/node/707`],[`Wyatt and Robbins, EMS 2023`,`https://meetingorganizer.copernicus.org/EMS2023/EMS2023-28.html`],[`BMKG-Exeter flood impact forecasts for Java (EGU 2025 abstract)`,`https://meetingorganizer.copernicus.org/EGU25/EGU25-7271.html`],[`Advances in Science and Research 2025 (impact-based warning evaluation)`,`https://asr.copernicus.org/articles/22/87/2025/`],[`Met Office Global Hazard Map evaluation (abstract record)`,`https://Bibsonomy.org/bibtex/76778e2be0f16b9f6ede3f27ae9b5c47`],[`BMKG impact-based warning rollout (Antara News)`,`https://en.antaranews.com/news/397474/homepage-v2.html`]],
 [[`I`,`Expected damage to housing and infrastructure`],[`I`,`Population exposed to the hazard`],[`I`,`Impact level for each area (warning category)`]],
 [[`The Philippine Red Cross and UN OCHA built typhoon protocols that trigger early actions, such as house-strengthening kits, 120 to 72 hours before landfall, using an impact model from the Netherlands Red Cross (510).`,`UNDRR PreventionWeb case`,`https://www.preventionweb.net/quick/95780`],[`The EU Horizon 2020 project ANYWHERE (grant agreement 700099) built multi-hazard early warning platforms and impact forecasting for civil protection across Europe, with pilot sites in several regions; meteoblue is listed as a project partner.`,`CORDIS; ANYWHERE project site`,`https://cordis.europa.eu/project/id/700099`]],
 []),
I(9,`Drought index and yield outlook`,'p',730,4380,`1-6 mo`,1,10,`1-10 km`,5,7.5,`5-7.5, physical to socioeconomic`,'e','M',`Indices routine; yield outlooks vary.`,
 `SPI forecast skill declines with lead time; SPEI shows more coherent skill than SPI in Europe. In the US, persistence gives most seasonal skill and dynamical models add little. For Australian indicators driven by ACCESS-S2, antecedent (earlier) conditions raise skill for crop yield and pasture. No tropical or Indonesian yield-outlook verification found.`,
 [[`Drought forecasting review`,`https://iris.polito.it/retrieve/handle/11583/3005898/954441`],[`AADI, NHESS 2025`,`https://nhess.copernicus.org/articles/25/4053/2025/`]],
 [[`H`,`Standardised Precipitation Index (SPI)`],[`H`,`Standardised Precipitation Evapotranspiration Index (SPEI)`],[`H`,`Soil moisture anomaly`],[`H`,`Crop water stress (water requirement satisfaction index)`],[`I`,`Crop yield or pasture outlook`]],
 [[`FEWS NET couples seasonal climate forecasts with a hydrological model and the water requirement satisfaction index to estimate crop stress; in December 2025 it linked a possible below-average March to May season to worsening food insecurity in Somalia, Ethiopia and Kenya.`,`USGS publication; FEWS NET alert`,`https://www.usgs.gov/publications/a-seasonal-agricultural-drought-forecast-system-food-insecure-regions-east-africa`],[`Related example: the EU Horizon 2020 project STARGATE (grant agreement 818187) developed a climate-smart agriculture methodology built on microclimate and weather risk management; meteoblue is listed as a partner contributing to work packages 4 and 5.`,`CORDIS; STARGATE project site`,`https://cordis.europa.eu/project/id/818187`]],
 [[`FEWS NET outlooks and seasonal monitors`,`Famine Early Warning Systems Network`,`https://fews.net`]]),
I(10,`AI weather models`,'p',6,360,`6 h-15 d`,25,100,`25-100 km`,3,4.5,`3-4.5, physical`,'x','TG',`Operational at ECMWF since 2025 (AIFS Single from February, ensemble from July); under two years of operation. Tropical rain and extremes still being verified.`,
 `GraphCast beat ECMWF HRES on 90% of 1,380 verification targets (global, scored against reanalysis, medium range). In Ecuador (station data) ML models had better broad-scale scores and physical models were better for extreme rain. For record-breaking heat, cold and wind, HRES still beat GraphCast, Pangu and FuXi. Google's NeuralGCM, a hybrid of a conventional dynamical core and machine-learned physics, reports matching the best models to 5 days at 0.7 degrees and its 1.4 degree ensemble beating ECMWF ENS in 95% of 2-15 day comparisons (WeatherBench 2; self-reported by Google, no independent evaluation found).`,
 [[`GraphCast`,`https://arxiv.org/pdf/2212.12794`],[`ECMWF Ecuador blog`,`https://www.ecmwf.int/en/about/media-centre/science-blog/2025/evaluating-rainfall-forecasts-ecuador`],[`Zhang et al. records`,`https://publikationen.bibliothek.kit.edu/1000192852/180384477`],[`NeuralGCM, Google Research blog`,`https://research.google/blog/fast-accurate-climate-modeling-with-neuralgcm/`]],
 [[`T`,`2 m temperature`],[`W`,`10 m wind speed and direction`],[`R`,`Accumulated precipitation`],[`C`,`Mean sea-level pressure and 500 hPa geopotential height`]],
 [[`ECMWF made its AI ensemble (AIFS ENS, 51 members) operational on 1 July 2025, running alongside its physics-based forecast.`,`ECMWF news, 2025`,`https://www.ecmwf.int/en/about/media-centre/news/2025/ecmwfs-ensemble-ai-forecasts-become-operational`]],
 [[`AIFS data-driven forecasts`,`ECMWF`,`https://www.ecmwf.int/en/forecasts/dataset/aifs-machine-learning-data`]]),
I(11,`Fire danger rating`,'p',24,336,`1-14 d`,10,100,`10-100 km`,4.5,6,`4.5-6, physical`,'e','ITG',`Built on the Fire Weather Index (FWI).`,
 `ECMWF ensemble FWI forecasts beat climatology for more than 10 days, but an accurate FWI does not translate into accurate fire activity. An earlier assessment found skill peaking in boreal forests, the Mediterranean, the Amazon and Southeast Asia. Seasonal FWI anomalies are predictable about 1 month ahead, sometimes 2.`,
 [[`Di Giuseppe et al. 2020`,`https://doaj.org/article/bae2477232a943aca3d15c42263a5c57`],[`Di Giuseppe et al. 2024`,`https://doaj.org/article/8375430e28cb4b73b2638d248ebffc13`]],
 [[`F`,`Fire Weather Index and its moisture-code components`],[`F`,`Fire danger class for each area`]],
 [[`Indonesia's BMKG publishes Fire Weather Index forecasts for the country up to 7 days ahead, based on the Canadian Fire Weather Index system adapted to local conditions.`,`BMKG Fire Weather Index`,`https://www.bmkg.go.id/cuaca/karhutla/fwi`]],
 [[`Fire Weather Index forecast`,`BMKG`,`https://www.bmkg.go.id/cuaca/karhutla/fwi`]]),
I(12,`Atmospheric transport and dispersion forecasts`,'p',6,168,`6 h-7 d`,10,2000,`10-2,000 km`,5,7,`5-7, physical`,'e','IG',`Run on top of weather-model winds; errors in those winds carry into the result.`,
 `No skill figure for plume or haze concentration found. Hertwig et al. 2015 (Met Office and Meteorological Service Singapore) compared NAME haze simulations with surface PM10 for three severe episodes in 2013-2014. The overall spatial and temporal evolution was captured qualitatively; matching PM10 levels quantitatively needed the results to be scaled, and a real-time bias correction reduced mean bias and gross error. Some error came from the resolution of the driving weather data. For trajectories, NOAA's Air Resources Laboratory cites a total error from the literature of roughly 15 to 30% of the travel distance, and says the physical part of that error cannot be known without independent verification data. The result depends on the weather model that supplies the winds.`,
 [[`NOAA ARL, trajectory error guidance`,`https://www.arl.noaa.gov/documents/workshop/Spring2007/HTML_Docs/trajerro.html`],[`Stein et al. 2015, BAMS (HYSPLIT)`,`https://repository.library.noaa.gov/view/noaa/54765`],[`Hertwig et al. 2015, J. Geophys. Res. (NAME haze)`,`https://centaur.reading.ac.uk/76901/1/Hertwig_et_al-2015-Journal_of_Geophysical_Research%253A_Atmospheres.pdf`]],
 [[`F`,`Smoke haze concentration (PM10) over the ASEAN region, 24 hours ahead`],[`F`,`Path of smoke plumes from fire hotspots`],[`W`,`Air-parcel trajectories: where an air mass came from or is going`],[`W`,`Volcanic ash cloud position and extent for aviation`]],
 [[`The ASEAN Specialised Meteorological Centre, hosted by Singapore, runs the NAME dispersion model for smoke haze and publishes a 24-hour look-ahead PM10 map for the ASEAN region, normally updated by 00 UTC each day.`,`ASMC Smoke Haze Dispersion Model`,`https://wis2.asmc.asean.org/smoke-haze-dispersion-model/`],[`The Darwin Volcanic Ash Advisory Centre, which covers the area from the Andaman Islands to the Solomon Islands, uses the HYSPLIT dispersion model to predict near-term ash cloud positions. Its advisories have frequently covered Indonesian volcanoes.`,`Bureau of Meteorology, volcanic ash prediction (AMS 2018)`,`https://ams.confex.com/ams/98Annual/webprogram/Paper334907.html`]],
 [[`Smoke Haze Dispersion Model`,`ASEAN Specialised Meteorological Centre`,`https://wis2.asmc.asean.org/smoke-haze-dispersion-model/`],[`HYSPLIT`,`NOAA Air Resources Laboratory`,`https://ready2.arl.noaa.gov/hysplitusersguide/S000.htm`]]),
I(13,`Regional NWP (limited-area models)`,'p',6,120,`6 h-5 d`,10,2000,`10-2,000 km`,4,6,`4-6, physical`,'e','I',`Routine; depends on domain and boundary data.`,
 `Indonesia (BMKG, 34 stations, 24-hour rain, 2017-2020): WRF was the best reference model in 21% of monthly comparisons, behind IFS (37%) and GFS (22%), and the paper reports the best standard-deviation value for WRF. The figure counts how often a model ranked best, not an error value. WRF takes global model data as boundary conditions, so it inherits their errors; no verification of the gain from regional over global models for Indonesia was found in the sources seen.`,
 [[`Kiki and Alam 2021, Megasains (BMKG)`,`https://megasains.gawbkt.id/index.php/megasains/article/download/54/26`],[`WMO INFCOM-3, BMKG presentation`,`https://meetings.wmo.int/INFCOM-3/Presentations/Pre-INFCOM-3%20InfoSession-20240403%20-%20WIPPS%20-%2003%20-%20Unlocking%20WIPPS%20products%20-%20PUTRA.pdf`]],
 [[`R`,`Accumulated precipitation`],[`T`,`2 m temperature and humidity`],[`W`,`10 m wind speed and direction`]],
 [[`Indonesia's BMKG runs limited-area WRF models on global NWP data: WRF-DY (without assimilation), INANWP (with assimilation of its surface, upper-air and remote-sensing observations) and INACAWO (atmosphere-ocean coupled); its WRF 0.3 SEA forecast runs to +120 h at 3-hour resolution.`,`WMO INFCOM-3, BMKG presentation, 2024`,`https://meetings.wmo.int/INFCOM-3/Presentations/Pre-INFCOM-3%20InfoSession-20240403%20-%20WIPPS%20-%2003%20-%20Unlocking%20WIPPS%20products%20-%20PUTRA.pdf`]],
 [[`WRF model`,`NCAR`,`https://www.mmm.ucar.edu/models/wrf`]]),
I(14,`Tropical cyclone forecasts (physics-based)`,'p',6,360,`6 h-15 d`,25,1000,`25-1,000 km`,3.5,6,`3.5-6, physical`,'e','T',`Track good, intensity harder.`,
 `US National Hurricane Center (Atlantic): 2024 track errors at all lead times were record lows; intensity errors keep falling slowly and rapid intensification stays hard. Older averages for scale: track about 160 km at 24 h and 370 km at 72 h. Atlantic evidence only; not verified for the basins around Indonesia. The evidence below covers lead times to about 5 days; days 6-15 are ensemble guidance.`,
 [[`NHC verification preview 2024`,`https://nhc.noaa.gov/pdf/NHC_Verification_Report_Preview.pdf`],[`AOML FAQ (dated)`,`https://www.aoml.noaa.gov/hrd/tcfaq/F6.html`]],
 [[`W`,`Cyclone track`],[`W`,`Cyclone intensity (maximum wind)`],[`W`,`Size (radius of winds)`],[`R`,`Storm rainfall`]],
 [[`The Hong Kong Observatory verifies its tropical cyclone track forecasts each year; in 2024 its average error was about 63 km at 24 h and about 307 km at 120 h.`,`Hong Kong Observatory, 2024`,`https://www.hko.gov.hk/en/publica/tc/tc2024/table412.html`]],
 [[`Tropical cyclone forecasts`,`US National Hurricane Center`,`https://www.nhc.noaa.gov/`]]),
I(15,`Tropical cyclone forecasts (AI)`,'p',12,360,`12 h-15 d`,25,1000,`25-1,000 km`,3.5,6,`3.5-6, physical`,'x','T',`Evidence mostly for NHC basins.`,
 `WeatherNext Cyclones (Nature, 2026): about 24 h average lead-time gain on 2023-2025 storms against leading operational systems, as reported by coverage of the paper (not checked against the paper itself); ran alongside NHC's workflow in the 2025 Atlantic season. Ensemble forecasts run to 15 days. Limits: a model trained without Category 3-5 storms could not forecast unseen Category 5 storms, and AI models tend to underpredict the intensity of the strongest storms.`,
 [[`Gray swan study`,`https://climate.uchicago.edu/working-papers/can-ai-weather-models-predict-out-of-distribution-gray-swan-tropical-cyclones-2/`],[`Alet et al. 2026, Nature, Operational Tropical Cyclone Forecasting with AI`,`https://doi.org/10.1038/s41586-026-10953-2`],[`Google, June 2025 write-up (PreventionWeb)`,`https://www.preventionweb.net/news/how-google-supporting-better-tropical-cyclone-prediction-ai`]],
 [[`W`,`Cyclone track`],[`W`,`Cyclone intensity`],[`W`,`Size and shape of the storm`]],
 [[`Google DeepMind worked with the US National Hurricane Center in the 2025 season, and says its cyclone model helped the Center anticipate Hurricane Melissa's rapid intensification before the Jamaica landfall (company claim).`,`Google DeepMind`,`https://deepmind.google/discover/blog/weather-lab-cyclone-predictions-with-ai/`]],
 [[`Weather Lab cyclone predictions`,`Google DeepMind`,`https://deepmind.google/discover/blog/weather-lab-cyclone-predictions-with-ai/`]]),
I(16,`Season onset, cessation and dry-spell forecasts`,'p',730,2920,`1-4 mo`,10,50,`10-50 km`,4.5,6,`4.5-6, physical`,'e','I',`Skill varies by region.`,
 `Indonesian studies: (1) Indramayu and Bone: ensemble seasonal rainfall and dry-spell frequency verified with ROC; an optimal probability threshold raised skill 5-17% (first dry-season planting) and 3-24% (second). (2) Sulawesi 1991-2020: bias-corrected SEAS5 predicted rainy-season and dry-season onset better than CFSv2 in most climate zones, scored with the Heidke skill score. Onset accuracy peaked at 90-100% (rainy season) and 80-90% (dry season) in the best zones with September initialisation, and skill was better at shorter leads (regional journal article; the peaks are for the best zones only). Outside Indonesia: in 2025 the Human-Centered Weather Forecasts (HCWF) Initiative at the University of Chicago produced a probabilistic monsoon-onset forecast for India with a lead time of about 30 days, blending NeuralGCM and ECMWF AIFS with IMD historical rainfall statistics; the ministry sent it by SMS to about 38 million farmers. The initiative reports that it predicted the unusual 2025 pause in the monsoon; no skill scores or independent evaluation were found (self-reported).`,
 [[`Surmaini and Hadi, BMKG journal`,`https://jmg.bmkg.go.id/jmg/index.php/jmg/article/view/618`],[`Onset prediction in Sulawesi, SEAS5 (regional journal, abstract page only)`,`https://jurnal.unismuhpalu.ac.id/index.php/JKS/article/view/12040`],[`HCWF monsoon onset forecast for India (initiative's own page)`,`https://humancenteredforecasts.climate.uchicago.edu/forecasting-the-onset-of-the-indian-monsoon/`]],
 [[`R`,`Rainy-season onset date`],[`R`,`Rainy-season end (cessation) date`],[`R`,`Dry-spell length and frequency`],[`R`,`Seasonal rainfall amount`]],
 [[`Closest example found: Ethiopia's Digital AgroClimate Advisory Platform (EDACaP) combines seasonal climate forecasts and crop modelling and delivers advisories to farmers by phone and web. The sources seen do not confirm onset or cessation advisories specifically.`,`EDACaP technical document`,`https://landportal.org/node/127136`]],
 []),
I(17,`Subseasonal (S2S) hazard outlooks`,'p',336,1008,`2-6 wk`,25,100,`25-100 km`,4,6,`4-6, physical`,'x','M',`Few services, no common standard.`,
 `S2S models give probabilities of some large-scale extremes weeks ahead: for the 2010 Russian heat wave, skill up to 3 weeks. European summer warm extremes were more predictable at 3-4 weeks than average conditions. Extreme rain skill over Europe is higher in winter than summer. No Indonesia-specific hazard verification found.`,
 [[`Vitart and Robertson 2018`,`https://www.nature.com/articles/s41612-018-0013-0`],[`Rivoire et al. 2023`,`https://doaj.org/article/1ec0b9a3c86e463db874e7fbee25e67e`]],
 [[`T`,`Probability of heatwave conditions (weekly mean temperature)`],[`R`,`Probability of extreme weekly rainfall`],[`T`,`Probability of a cold spell`]],
 [[`Research example, not an operational service: Korhonen and Gregow (EGU 2026) are building forecast and alert logic for extended-range heatwaves from ECMWF ensembles, using 5-day mean temperature thresholds.`,`EGU 2026 abstract`,`https://meetingorganizer.copernicus.org/EGU26/EGU26-5602.html`]],
 []),
I(18,`Global NWP (medium-range, ensemble)`,'p',6,360,`6 h-15 d`,10,10000,`10-10,000 km`,4.5,6,`4.5-6, physical`,'e','IG',`Routine; weakest for tropical rain.`,
 `ECMWF's 2024 evaluation: for upper-air variables ECMWF has a clear lead among global centres; for surface variables some centres have overtaken it at shorter ranges. In the tropics ECMWF has the smallest wind error when verified against observations, but not always against each centre's own analysis. Indonesia (BMKG, 34 stations, 24-hour rain, 2017-2020): IFS was the best reference model most often (37% of monthly comparisons), ahead of GFS (22%), WRF (21%) and ARPEGE (20%); the figure counts how often a model ranked best, not an error value. Global models are known to miss Maritime Continent rainfall (convection-permitting ensembles do better there, see item 4).`,
 [[`ECMWF Technical Memorandum 918, 2024`,`https://ecmwf.int/sites/default/files/elibrary/092024/81582-evaluation-of-ecmwf-forecasts.pdf`],[`Kiki and Alam 2021, Megasains (BMKG)`,`https://megasains.gawbkt.id/index.php/megasains/article/download/54/26`],[`Reading blog, FORSEA`,`https://blogs.reading.ac.uk/weather-and-climate-at-reading/2020/finding-the-skill-of-forecasts-of-extreme-precipitation-in-southeast-asia`]],
 [[`T`,`2 m temperature and 10 m wind speed and direction`],[`R`,`Accumulated precipitation`],[`W`,`Mean sea-level pressure and 500 hPa geopotential height`],[`W`,`Ensemble probabilities of extremes`]],
 [[`Indonesia's BMKG uses global NWP from ECMWF (IFS HRES to +240 h, ENS to +360 h), NOAA/NCEP (GFS and GEFS to +384 h) and other centres, issued every 12 hours, to initialise and analyse its National Digital Forecast, and runs WRF limited-area models on top of them.`,`WMO INFCOM-3, BMKG presentation, 2024`,`https://meetings.wmo.int/INFCOM-3/Presentations/Pre-INFCOM-3%20InfoSession-20240403%20-%20WIPPS%20-%2003%20-%20Unlocking%20WIPPS%20products%20-%20PUTRA.pdf`]],
 [[`IFS HRES and ENS`,`ECMWF`,`https://www.ecmwf.int/en/forecasts/datasets/set-i`],[`GFS and GEFS`,`NOAA/NCEP`,`https://www.nco.ncep.noaa.gov/pmb/products/gfs/`],[`ICON global`,`DWD open data`,`https://opendata.dwd.de/weather/nwp/`]]),
I(19,`Catastrophe modelling`,'p',4380,17520,`6 mo-2 yr`,1,100,`1-100 km`,6,10,`6-10, physical to socioeconomic`,'e','M',`Probability of loss, not a forecast for a date; climate-conditioned versions not mature.`,
 `Validation is thin and public evidence shows wide disagreement. In a Chile case three vendor models gave 250-year loss estimates differing by up to 60%. For US flood, Verisk, Moody's RMS and KatRisk were within 4% of historical NFIP losses while Karen Clark was about 13 times lower and First Street about twice as high. No tropical Asia validation found.`,
 [[`Dusseau et al. 2026`,`https://journalofcrr.com/research/04-01-Dusseau-et-al/`],[`Styles, ESC 2016`,`https://meetingorganizer.copernicus.org/ESC2016/ESC2016-204.pdf`]],
 [[`I`,`Average annual loss`],[`I`,`Loss for a given return period (for example 1-in-250 years)`],[`I`,`Event loss estimate`]],
 [[`Verisk estimated insured industry losses from Hurricane Milton (2024) at US$30 billion to US$50 billion for onshore property.`,`Claims Journal, 2024`,`https://amp.claimsjournal.com/news/national/2024/10/16/326859.htm`],[`Research example: Eberenz, Luethi and Bresch (2021) calibrated tropical cyclone impact functions in the open-source CLIMADA platform at 10 km worldwide and used the Philippines as an event-level case study; a single function calibrated for the USA biased simulated damages by up to a factor of 36 in the north-west Pacific.`,`Eberenz et al. 2021, NHESS`,`https://nhess.copernicus.org/articles/21/393/2021/`]],
 [[`CLIMADA (open source)`,`ETH Zurich`,`https://climada.ethz.ch`]]),
I(20,`Regional/synoptic rain-bearing system forecasts`,'d',24,336,`1-14 d`,100,1000,`100-1,000 km`,3,4.5,`3-4.5, physical`,'e','N',`Used by regional weather services; the examples here are from Southeast Asia only.`,
 `No forecast-skill figure found. Borneo vortices need model resolution of at least about 65 km to be simulated; CMIP6 models at 100-300 km cannot adequately resolve them. A WRF sensitivity study of rainfall during a Borneo vortex over West Kalimantan was verified point by point, spatially and by event categories, but gives no skill figure for forecasting the vortex itself (case study). Equatorial waves, which interact with these systems, are relatively well forecast in Southeast Asia (see item 33).`,
 [[`Borneo Vortices in a warmer climate, npj 2023`,`https://www.nature.com/articles/s41612-023-00326-1`],[`WRF rainfall sensitivity, Borneo vortex over West Kalimantan (case study)`,`https://www.research.ed.ac.uk/en/publications/sensitivity-of-rainfall-to-microphysics-and-cumulus-parameterizat/`]],
 [[`W`,`Cold-surge strength (lower-level northerly wind)`],[`R`,`Heavy-rain probability over Borneo, Peninsular Malaysia and the South China Sea coast`],[`W`,`Presence and position of a Borneo vortex (low-level circulation)`]],
 [[`After MetMalaysia forecast a monsoon surge in December 2021 and January 2022, Malaysia's disaster agency NADMA ordered its disaster control centres in Sabah and Sarawak to prepare for floods.`,`Malay Mail, 5 January 2022`,`https://www.malaymail.com/news/malaysia/2022/01/05/nadma-orders-disaster-control-centres-in-sabah-sarawak-to-brace-for-floods/2033197`]],
 []),
I(21,`Subseasonal (S2S) rain and temperature outlooks`,'p',336,1008,`2-6 wk`,50,200,`50-200 km`,2,4,`2-4, mathematical to physical`,'e','IT',`Modest skill in the tropics.`,
 `A multimodel week 3-4 system showed moderate rain skill over many tropical land regions including Southeast Asia, with gains over single models over Indonesia. ECMWF reforecasts for East Nusa Tenggara: anomaly correlation peaks at weeks 2-3 in Jan-Feb, week 6 not significant (conference poster, not peer reviewed). Treat rain skill over Indonesia as modest.`,
 [[`Multimodel week 3-4`,`https://repository.library.noaa.gov/view/noaa/54496/noaa_54496_DS1.pdf`],[`NTT poster 2026`,`https://epic.noaa.gov/wp-content/uploads/2026/07/8.-UIFCW26_VirtualPosterSlam_MuhammadIndraBendi.pdf`],[`Frontiers 2022`,`https://www.frontiersin.org/journals/earth-science/articles/10.3389/feart.2022.970791/text`]],
 [[`R`,`Weekly rainfall anomaly, tercile probabilities`],[`T`,`Weekly 2 m temperature anomaly, tercile probabilities`]],
 [[`The US NOAA Climate Prediction Center issues operational week 3-4 temperature and precipitation outlooks, which began as experimental products in 2015.`,`NOAA CPC presentation, 2026`,`https://www.weather.gov/media/climateservices/S2S-CDPW49th-W34-20260429-Gottschalck.pdf`]],
 [[`Week 3-4 outlooks`,`NOAA Climate Prediction Center`,`https://www.cpc.ncep.noaa.gov/products/predictions/WK34/`]]),
I(22,`Soil moisture and land-surface conditions`,'d',120,4380,`5 d-6 mo`,25,300,`25-300 km`,3,4.5,`3-4.5, physical`,'e','TM',`Monitoring is routine; use as a tropical S2S predictor is still being tested.`,
 `CESM2 subseasonal experiments (US): land initialisation gives 91 ± 3% of root-zone soil moisture forecast skill, mostly from soil moisture memory. Sri Lanka: soil moisture initialisation adds streamflow skill at the monthly timescale, up to 2 months.`,
 [[`Duan et al. 2025`,`https://impacts.ucar.edu/en/publications/enhancing-sub-seasonal-soil-moisture-forecasts-through-land-initi/`],[`Sri Lanka streamflow`,`https://core.ac.uk/download/161438538.pdf`]],
 [[`H`,`Root-zone soil moisture`],[`H`,`Evapotranspiration`],[`H`,`Monthly streamflow`]],
 [[`NOAA runs the North American Land Data Assimilation System (NLDAS), whose land surface model soil moisture is among the datasets used to inform the US Drought Monitor.`,`drought.gov NLDAS page`,`https://drought.gov/data-maps-tools/north-american-land-data-assimilation-system-nldas`]],
 [[`NLDAS`,`NOAA`,`https://drought.gov/data-maps-tools/north-american-land-data-assimilation-system-nldas`]]),
I(23,`Downscaled seasonal forecasts`,'p',730,5110,`1-7 mo`,25,100,`25-100 km`,3,4.5,`3-4.5, physical`,'e','I',`Dynamical downscaling less common.`,
 `NMME over Indonesia: good skill in the monsoonal region, modest in the equatorial region, very low in the third; skill drops after about 4 months lead, and the dry season is better than the rainy season. SEAS5 in Java: bias correction improved scores mainly for the first 2 lead months.`,
 [[`NMME Indonesia abstract`,`https://ui.adsabs.harvard.edu/abs/2018AGUFM.H41I2161K`],[`SEAS5 Java bias correction`,`https://meetingorganizer.copernicus.org/EGU2018/EGU2018-17339.pdf`]],
 [[`R`,`Monthly and seasonal rainfall, tercile probabilities`],[`T`,`Seasonal mean temperature anomaly`],[`R`,`Rainy-season rainfall total`]],
 [[`The IGAD Climate Prediction and Applications Centre (ICPAC) offers a seasonal rainfall forecast Maproom where a user selects a grid cell to see downscaled forecast information for that location; the system was launched in 2019 with CCAFS and IRI.`,`CGIAR news`,`https://www.cgiar.org/news-events/news/a-new-seasonal-climate-forecast-system-supports-east-african-agriculture`]],
 [[`Seasonal rainfall forecast`,`IGAD Climate Prediction and Applications Centre`,`https://www.icpac.net/seasonal-forecast/`]]),
I(24,`Catastrophe models conditioned on near-term climate`,'p',17520,43800,`2-5 yr`,1,100,`1-100 km`,6,10,`6-10, physical to socioeconomic`,'x','N',`Few validated examples.`,
 `No independent skill figure. Vendor and industry material only: a climate-conditioned hurricane model raised US average annual loss about 20% versus historical rates (conference abstract); a Reask/LGT backtest of seasonally conditioned event sets over 1985-2024 beat a static benchmark in simulated reinsurance pricing (industry write-up). No tropical Asia example.`,
 [[`EGU 2025 abstract`,`https://meetingorganizer.copernicus.org/EGU25/EGU25-9927.html`],[`Inigo/Reask write-up`,`https://inigoinsurance.com/catastrophe-research/insight-to-action-making-seasonal-hurricane-forecasts-pay-off-in-risk-transfer-markets/`]],
 [[`I`,`Tropical cyclone landfall rate over the next 5 years`],[`I`,`Expected loss conditioned on warm sea-surface temperature`],[`I`,`Hazard event frequency for risk pricing`]],
 [[`Risk Management Solutions (now part of Moody's) has offered a medium-term rate since 2006, a rolling 5-year hurricane frequency forecast from 13 statistical models that use sea-surface temperature and other inputs.`,`RMS blog, 2019`,`https://rms.com/blog/2019/07/09/how-did-the-2017-2018-hurricanes-affect-medium-term-rates`]],
 []),
I(25,`Marine heatwave and ocean-state forecasts`,'p',1008,4380,`6 wk-6 mo`,25,300,`25-300 km`,3.5,6,`3.5-6, physical`,'x','TG',`Few centres; not routine for Indonesia.`,
 `Six seasonal systems, 1991-2020: significant skill everywhere out to about 2 months; at 3-6 months in large areas; at 10.5 months only in parts of the eastern tropical Pacific, Indian Ocean and Indo-Pacific. Skill is highest in the tropics and poor in the Southern Ocean and western boundary currents.`,
 [[`Jacox et al. 2022`,`https://repository.library.noaa.gov/view/noaa/45151/noaa_45151_DS1.pdf`],[`Carbon Brief summary`,`https://www.carbonbrief.org/marine-heatwaves-can-be-predicted-up-to-a-year-ahead`]],
 [[`O`,`Sea-surface and subsurface temperature anomaly`],[`O`,`Marine heatwave occurrence and category`],[`O`,`Probability of exceeding the 90th-percentile temperature`]],
 [[`Australia's Bureau of Meteorology and CSIRO run operational marine heatwave category and probability forecasts from the ACCESS-S2 seasonal model, updated three times weekly.`,`CSIRO, December 2025`,`https://www.csiro.au/en/news/all/articles/2025/december/marine-heatwave-planning`]],
 [[`Marine heatwave forecasts`,`NOAA Physical Sciences Laboratory`,`https://psl.noaa.gov/marine-heatwaves/`],[`Coral Reef Watch`,`NOAA`,`https://coralreefwatch.noaa.gov/`],[`Marine heatwave outlooks`,`Bureau of Meteorology and CSIRO`,`https://www.csiro.au/en/news/all/articles/2025/december/marine-heatwave-planning`]]),
I(26,`Updated baselines, trend-adjusted climatology`,'p',8760,87600,`1-10 yr`,5,50,`5-50 km`,3.5,6,`3.5-6, physical`,'e','M',`Simple; rarely used in the tropics.`,
 `The US Climate Prediction Center says trend can beat ENSO as a seasonal temperature predictor. Scoring week 3-4 forecasts against the fixed 30-year normal can inflate skill; against a sliding 20-year climate, much of the apparent skill is the trend. All US evidence; no tropical or Indonesian test found.`,
 [[`Climate.gov on trends`,`https://www.climate.gov/news-features/blogs/enso/another-non-enso-thing-affects-seasonal-forecasts`],[`Livezey et al. 2007`,`https://efis.psc.mo.gov/Document/Display/165163`]],
 [[`T`,`Trend-adjusted expected temperature`],[`R`,`Updated rainfall normals`],[`T`,`Probability of exceeding the updated normal`]],
 [[`Research example: ETH Zurich researchers (Kapphan and colleagues, 2012) showed that weather insurance contracts priced on unadjusted historical data can leave insurers with smaller profits or substantial losses when the weather distribution has shifted.`,`Kapphan et al., Geneva Association`,`https://www.genevaassociation.org/sites/default/files/2022-01/ga2012_gp37-2-_kapphan-calancaholzkaemper_0.pdf`]],
 []),
I(27,`AI subseasonal (S2S) forecasts`,'p',336,1008,`2-6 wk`,100,500,`100-500 km`,3,4.5,`3-4.5, physical`,'x','G',`Early trials, limited verification.`,
 `FuXi-S2S beat the ECMWF S2S model for total rain and OLR, was slightly worse for 2 m temperature, and extended skilful MJO prediction from 30 to 36 days (global, scored against ERA5). In the 2025-26 AI Weather Quest, ECMWF IFS was best for temperature at weeks 3-4 and FuXi-S2S had the highest central rain score (preprint). Google's published blog gives no subseasonal evaluation of NeuralGCM; the only use found at this range is the HCWF Initiative's India monsoon-onset forecast with a 30-day lead (see item 16; self-reported). None verified for Indonesia.`,
 [[`FuXi-S2S, Nature Comms 2024`,`https://doaj.org/article/4fb0d812e0774d9faa1648e9dc01dcf4`],[`AIFS-SUBS preprint`,`https://arxiv.org/pdf/2607.05100`],[`HCWF monsoon onset forecast (uses NeuralGCM)`,`https://humancenteredforecasts.climate.uchicago.edu/forecasting-the-onset-of-the-indian-monsoon/`]],
 [[`R`,`Weekly rainfall`],[`T`,`Weekly mean 2 m temperature`],[`C`,`MJO index`]],
 [[`ECMWF developed an AI subseasonal system, AIFS-SUBS, and runs the AI Weather Quest; a preprint reports it matching ECMWF's physics-based system in probabilistic skill for weeks 2-6. This is a trial, not a routine service.`,`AIFS-SUBS preprint`,`https://arxiv.org/abs/2607.05100`]],
 [[`AI Weather Quest`,`ECMWF`,`https://aiweatherquest.ecmwf.int/`]]),
I(28,`Near-term downscaled projections`,'p',43800,175200,`5-20 yr`,5,25,`5-25 km`,3,4.5,`3-4.5, physical`,'x','P',`Signal small against variability.`,
 `No skill figure; the evidence is about signal against noise. Downscaled 2026-2035 rainfall for Hawai'i: natural variability will keep masking the forced climate-change signal. For monsoon regions, internal variability dominates uncertainty before about 2050.`,
 [[`Hawai'i downscaling`,`https://researchconnect.suny.edu/en/publications/dynamical-downscaling-of-near-term-20262035-climate-variability-a/`],[`Monsoon emergence, CAS 2026`,`https://english.cas.cn/newsroom/research-news/202603/t20260304_1151431.shtml`]],
 [[`T`,`Temperature change, 5-20 years`],[`R`,`Rainfall change, 5-20 years`],[`T`,`Frequency of hot days`]],
 [[`Closest example found: the NGFS five-year-horizon short-term scenarios for central banks and supervisors model compound hazards and cross-border supply-chain effects. They are not downscaled.`,`Sustainability Online on NGFS`,`https://sustainabilityonline.net/news/ngfs-explores-short-term-climate-scenarios-for-financial-policymakers/`]],
 []),
I(29,`Projected climate risk (hazard and exposure)`,'p',87600,876000,`10-100 yr`,1,30,`1-30 km`,6.5,9.5,`6.5-9.5, physical to socioeconomic`,'x','P',`Methods and data not standardised.`,
 `No skill figure found. Risk combines hazard, exposure and vulnerability, each with its own uncertainty. Commercial climate risk metrics under-represent uncertainty, and one analysis (Aon) says financial decisions based on a single address are almost always misguided. Exposure data is often coarser than hazard grids.`,
 [[`Meiler et al. 2025`,`https://texmex.mit.edu/pub/emanuel/PAPERS/Meiler_etal_2025.pdf`],[`Aon`,`https://aon.com/apac/insights/blog/embracing-uncertainty-why-climate-risk-modelling-needs-to-change`]],
 [[`I`,`Expected annual loss`],[`I`,`Assets and population exposed to each hazard`],[`I`,`Combined hazard, exposure and vulnerability risk score`]],
 [[`CLIMADA, the open-source risk platform from ETH Zurich, combines hazard, exposure and vulnerability. Bresch and Aznar-Siguan (2021) describe it, including its cost-benefit method for adaptation measures, and apply it to a tropical cyclone case study in the Caribbean.`,`CLIMADA v1, Geosci. Model Dev. 2021`,`https://gmd.copernicus.org/articles/14/351/2021/`],[`Vendor document: Jupiter Intelligence describes a major US bank that added physical climate risk data to its enterprise risk models and to TCFD-aligned disclosure. The bank is not named.`,`Jupiter Intelligence case study`,`https://global-uploads.webflow.com/637363e30109aed43f692b05/63b88cd4d5dfaa494940e252_Jupiter-Use-Case-Banks-and-Financial.pdf`]],
 [[`CLIMADA (open source)`,`ETH Zurich`,`https://climada.ethz.ch`]]),
I(30,`Downscaled projections`,'p',87600,876000,`10-100 yr`,5,25,`5-25 km`,3,4.5,`3-4.5, physical`,'e','I',`Methods differ; bias persists.`,
 `CORDEX-Southeast Asia (21 members): reasonable rain pattern but substantial wet bias; members from the same regional model share bias structure. Sumatra: raw CMIP6 underestimates rain, especially Dec-Feb and Sep-Nov; bias correction is needed.`,
 [[`CORDEX-SEA ensemble`,`https://www.apn-gcr.org/?p=36591`],[`Sumatra bias correction`,`https://journal.ipb.ac.id/agromet/article/download/63609/30845/342585`]],
 [[`T`,`Change in daily maximum and minimum temperature`],[`R`,`Change in daily rainfall`],[`R`,`Change in rainfall seasonality`]],
 [[`The City of London Corporation used UK Climate Projections (UKCP18) in its climate risk assessment and built adaptation pathways for six priority risks.`,`City of London technical report`,`https://www.cityoflondon.gov.uk/assets/Services-Environment/260630-CAS-2027-Climate-Resilience-Technical-Report-Public-Version-P03-with-accessibility.pdf`]],
 []),
I(31,`Urban climate projections (city scale, 100 m)`,'p',87600,876000,`10-100 yr`,0.1,30,`100 m-30 km`,4.5,6.5,`4.5-6.5, physical`,'x','P',`City-specific services only; 100 m resolution over one metropolitan area.`,
 `No skill figure possible (projections cannot be verified against the future). The method is a physics-based urban boundary-layer model (UrbClim) that downscales large-scale climate information to a city and its surroundings at 100 m. Independent evaluation of these projections was not checked.`,
 [[`Souverijns et al. 2026, Data in Brief (142 cities)`,`https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12874795/`],[`DestinE Urban Heat use case (Lisbon, Prague)`,`https://destine.ecmwf.int/use-case/urban-heat-island-effect/`]],
 [[`T`,`Heat stress indicators (34 in the PROVIDE dataset), including heatwave days and days above 25, 30 and 35 degrees C`],[`T`,`Urban heat island effect, day and night`],[`T`,`Effect of five adaptation scenarios (Lisbon and Prague)`]],
 [[`The PROVIDE dataset gives 100 m climate and heat stress information for each decade up to 2100 for 142 cities, under three scenarios, with ensemble median and 5th/95th percentile bounds.`,`Souverijns et al. 2026, Data in Brief`,`https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12874795/`],[`DestinE Urban Heat produces 100 m maps of the metropolitan areas of Lisbon and Prague for the current climate, future projections and 5 adaptation scenarios. Its users include DG REGIO, the City of Prague and the Lisbon Metropolitan Area.`,`DestinE Urban Heat use case`,`https://destine.ecmwf.int/use-case/urban-heat-island-effect/`]],
 [[`100 m climate and heat stress data, 142 cities`,`Climate Centre data portal (PROVIDE)`,`https://data-portal.climatecentre.be/dataset/100m-climate-and-heat-stress-information-up-to-2100-for-142-cities-around-the-globe1`],[`Urban Heat use case`,`VITO, Destination Earth`,`https://destine.ecmwf.int/use-case/urban-heat-island-effect/`]]),
I(32,`Projected hazard indices`,'p',87600,876000,`10-100 yr`,10,50,`10-50 km`,4.5,6.5,`4.5-6.5, physical`,'e','P',`ETCCDI-type indices. Future skill cannot be tested; historical evaluation in Southeast Asia only.`,
 `No skill figure possible (projections cannot be verified against the future). Ensemble medians characterised historical precipitation extremes in Southeast Asia better than individual models; extremes are projected to increase over Indochina and the Maritime Continent. For compound wind and rain extremes, model uncertainty in rain falls from 73.9% to 42.7% over the century while scenario uncertainty rises from 20.3% to 55.0%.`,
 [[`Ge et al. 2021`,`https://doaj.org/article/bb8d49186bbb4659b6bf5ca7e35dfc8b`],[`Jiang et al. 2025`,`https://doaj.org/article/3d9cbd2dfbcc47cbbbfdca1be76173f6`],[`Hariadi et al. 2024`,`https://edepot.wur.nl/658981`]],
 [[`T`,`Number of hot days and heatwave days`],[`R`,`Maximum 1-day and 5-day rainfall`],[`H`,`Consecutive dry days`]],
 [[`The World Bank Climate Change Knowledge Portal provides CMIP6-based projections of heat waves, droughts and floods at country and subnational level, and World Bank country climate and development reports map each hazard to indices such as maximum 5-day precipitation.`,`World Bank CCDR tools`,`https://gfdrr.github.io/CCDR-tools/docs/climate-risk.html`]],
 [[`Climate extreme indices from CMIP6`,`Copernicus Climate Data Store`,`https://cds.climate.copernicus.eu/datasets/sis-extreme-indices-cmip6`]]),
I(33,`Equatorial waves`,'d',48,336,`2 d-2 wk`,2000,10000,`2,000-10,000 km`,1,3.5,`1-3.5, mathematical to physical`,'x','TG',`Wave-phase diagnostics are monitored; forecast use is still maturing.`,
 `Skill falls quickly with lead time and differs by wave type. In NOAA's UFS tests Kelvin and mixed Rossby-gravity wave skill drops below 0.5 within about 2 days, while equatorial Rossby wave skill lasts about 4-6 days (presentations, not peer reviewed). A 2025 study over Australia put wind-based predictability at about 11 days for equatorial Rossby waves against 18 days for the MJO (conference abstract). Heavy rain in Southeast Asia is 2-4 times more likely in certain wave phases, as in item 34. No Indonesia-specific verification found.`,
 [[`UFS wave skill, UIFCW 2023`,`https://epic.noaa.gov/wp-content/uploads/2023/08/UIFCW-2023-Tue-5.-Gehne_UIFCW2023_CCEWs_in_UFS.pdf`],[`EGU 2025 abstract`,`https://meetingorganizer.copernicus.org/EGU25/EGU25-5407.html`]],
 [[`C`,`Phase and amplitude of Kelvin, equatorial Rossby and mixed Rossby-gravity waves`],[`R`,`Rainfall probability conditioned on wave phase`],[`W`,`Lower-level wind (850 hPa zonal wind)`]],
 [[`BMKG's late August 2024 weekly outlook cited active Kelvin waves and equatorial Rossby waves, together with the MJO, as reasons for higher rainfall potential in Indonesia.`,`Tempo, BMKG weekly outlook`,`https://en.tempo.co/read/1909409/bmkg-warns-of-rainfall-potential-in-several-parts-of-indonesia-this-week`]],
 []),
I(34,`Weather regimes`,'d',120,730,`5 d-1 mo`,1000,10000,`1,000-10,000 km`,1,3.5,`1-3.5, mathematical to physical`,'e','I',`Standard in Europe; less tested for Indonesian rain.`,
 `Southeast Asia weather patterns (Met Office GloSea5): pattern-conditioned forecasts of high-impact weather gave a small but significant gain over direct forecasts (conference abstract). Heavy rain is 2-4 times more likely in Indonesia, Malaysia, Vietnam and the Philippines when conditioned on equatorial wave phase. The gain is modest.`,
 [[`Gonzalez et al. 2022`,`https://centaur.reading.ac.uk/107599/`],[`Equatorial waves, MWR`,`https://reading-clone.eprints-hosting.org/111329/9/mwre-MWR-D-22-0300.1.pdf`]],
 [[`C`,`Probability of each regime (large-scale circulation pattern)`],[`R`,`Heavy-rain probability conditioned on regime or wave phase`],[`T`,`Warm or cold spell likelihood conditioned on regime`]],
 [[`The UK Met Office assigns ensemble members to 30 weather patterns in its Decider tool. Coastal Decider is used by the Flood Forecasting Centre to support decisions on coastal flood risk.`,`Met Office, 2018`,`https://acct.metoffice.gov.uk/research/news/2018/forecasting-the-likelihood-of-coastal-flooding-using-weather-patterns`]],
 []),
I(35,`Multi-year risk conditioned on ENSO phase`,'p',8760,43800,`1-5 yr`,100,1000,`100-1,000 km`,2,5,`2-5, mathematical to physical`,'x','G',`Rain skill weak.`,
 `Multi-year predictions started from El Niño or La Niña show higher skill for temperature and precipitation than those from neutral years. In idealised experiments over 80% of the area has significant temperature skill for years 2-3 after El Niño against about 50% from neutral years; real hindcasts show the effect to a lesser extent. No fine-scale or Indonesian rain verification found.`,
 [[`Liu et al. 2023`,`https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10567839/`]],
 [[`T`,`Multi-year temperature anomaly probability by ENSO phase`],[`R`,`Multi-year rainfall anomaly probability by ENSO phase`]],
 [],
 []),
I(36,`Intraseasonal variability (MJO, BSISO, moisture mode)`,'d',168,1008,`1-6 wk`,1000,20000,`1,000-20,000 km`,1,3.5,`1-3.5, mathematical to physical`,'e','IT',`Skill depends on season and phase. Grouped as one tropical intraseasonal family; equatorial waves are item 33.`,
 `In S2S models the OLR-based MJO index stays skilful (correlation above 0.6) for about 15-36 days in boreal winter, 5-10 days less in summer. The RMM index gives about 3 weeks (ACC above 0.5) against potential predictability of 6-7 weeks. The Maritime Continent barrier, where the MJO often weakens as it crosses the islands, costs about 10 days. ECMWF reached about 27 days (older study). No skill figure found for BSISO or for moisture-mode forecasts as such. Moisture modes are a way of classifying systems, not a forecast product: in 1984-2016 observations they are associated with about 45-75% of extreme 3-hourly rainfall events at 15-20 degrees N/S, where extreme means above the local 99th percentile and association means within 1,000 km of the system centre (diagnostic study, no forecast skill).`,
 [[`Kim et al. 2018 (ROMI)`,`https://link.springer.com/doi/10.1007/s00382-018-4492-9`],[`Roy et al. 2026`,`https://wcd.copernicus.org/articles/7/1385/2026/`],[`Respati et al. 2026`,`https://wcd.copernicus.org/articles/7/2171/2026/`]],
 [[`C`,`MJO phase and amplitude (RMM and OLR-based indices)`],[`C`,`BSISO phase and amplitude (boreal summer)`],[`R`,`Weekly rainfall anomaly linked to MJO phase`]],
 [[`Indonesia's BMKG tied the rise in rainfall potential in its late August 2024 weekly outlook to the MJO, expected in phase 3 over the Indian Ocean and phase 4 over Indonesia.`,`Tempo, BMKG weekly outlook`,`https://en.tempo.co/read/1909409/bmkg-warns-of-rainfall-potential-in-several-parts-of-indonesia-this-week`]],
 [[`MJO monitoring and forecasts`,`NOAA Climate Prediction Center`,`https://www.cpc.ncep.noaa.gov/products/precip/CWlink/MJO/mjo.shtml`]]),
I(37,`Stratosphere and mid-latitude links`,'d',336,1344,`2-8 wk`,3000,10000,`3,000-10,000 km`,1.5,3.5,`1.5-3.5, mathematical to physical`,'e','M',`Little skill gain for Indonesia.`,
 `Skill for stratospheric events is generally limited to 1-2 weeks; weak and strong polar vortex events add surface skill 3-4 weeks later over the US, Russia and the Middle East but not Europe. For Indonesia the link runs through the QBO-MJO connection: MJO skill is higher in easterly QBO phases (see item 36).`,
 [[`Domeisen et al. 2020`,`https://impacts.ucar.edu/en/publications/the-role-of-the-stratosphere-in-subseasonal-to-seasonal-predictio-2/`],[`Lawrence et al. 2022`,`https://wcd.copernicus.org/articles/3/977/2022/`]],
 [[`C`,`Polar vortex strength and sudden stratospheric warming occurrence`],[`T`,`Cold-spell likelihood in mid-latitudes`],[`C`,`QBO phase`]],
 [[`The weather consultancy MetDesk gave Argus Media a 75% probability of a sudden stratospheric warming in a winter outlook, which it linked to temperatures 1-2 degrees C below normal in north-west Europe for energy markets.`,`Argus Media`,`https://www.argusmedia.com/es/news-and-insights/latest-market-news/2743636-higher-risk-of-cold-spells-this-winter-in-nwe-metdesk`]],
 []),
I(38,`Global climate models (CMIP)`,'p',87600,876000,`10-100 yr`,50,200,`50-200 km`,3,4,`3-4, physical`,'e','I',`Standard reference; current generation is CMIP6.`,
 `27 CMIP6 models over Southeast Asia: most overestimate rain in Thailand, Cambodia and the maritime countries and underestimate it in Indonesia and Laos; the ensemble mean has limited skill. A benchmark found wet biases over Maritime Continent terrain; 19 of 32 models passed minimum rainfall criteria.`,
 [[`Pimonsree et al. 2023`,`https://repository.li.mahidol.ac.th/handle/123456789/81833`],[`GMD 2024 benchmarking`,`https://gmd.copernicus.org/articles/17/7285/2024/`]],
 [[`T`,`Change in mean temperature`],[`R`,`Change in mean rainfall`],[`O`,`Change in sea-surface temperature`]],
 [[`The Network for Greening the Financial System (NGFS) moved its Climate Impact Explorer, which covers 43 physical-risk indicators for central banks and supervisors, to ISIMIP3 and CMIP6 data.`,`NGFS, 2025`,`https://www.ngfs.net/system/files/2025-11/Physical%20risks%20in%20the%20updated%20Climate%20Impact%20Explorer.pdf`]],
 []),
I(39,`ENSO and IOD outlooks`,'d',730,6570,`1-9 mo`,1000,10000,`1,000-10,000 km`,1,3.5,`1-3.5, mathematical to physical`,'e','T',`Long-running operational outlooks.`,
 `ENSO: the operational outlook covers nine overlapping seasons (about 9 months). Dynamical systems have shown skill to about 12 months; a deep-learning model reported correlation above 0.5 out to 17 months in research hindcasts (not operational). One coupled model had ACC above 0.7 at 12 months (older study). IOD: skill historically about one season; in four seasonal systems ACC of 0.6 or more held to 3-4 months, and the hit rate for events fell below 50% after about 2 months.`,
 [[`Luo et al. 2005`,`https://www.jamstec.go.jp/aplinfo/sintexf/luo.prediction.jcli.2005.pdf`],[`Multi-year IOD, Frontiers 2021`,`https://www.frontiersin.org/article/10.3389/fclim.2021.736759`]],
 [[`C`,`Nino 3.4 sea-surface temperature anomaly (ENSO)`],[`C`,`Dipole Mode Index (IOD)`],[`R`,`Seasonal rainfall tendency linked to ENSO and IOD`]],
 [[`BMKG's ten-day (dasarian) climate analysis reports ENSO and IOD indices next to its rainfall outlook; the early September 2026 issue gave an IOD index of +0.394 and a strongly positive ENSO trend.`,`BMKG dasarian analysis, September 2026`,`https://www.bmkg.go.id/iklim/analisis-dinamika-atmosfer-dasarian-i-september-2026`]],
 [[`ENSO diagnostic discussion`,`NOAA Climate Prediction Center`,`https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso_advisory/`],[`ENSO outlook`,`Australian Bureau of Meteorology`,`https://www.bom.gov.au/climate/enso/`]]),
I(40,`Decadal predictions`,'p',8760,87600,`1-10 yr`,500,5000,`500-5,000 km`,3,4,`3-4, physical`,'x','G',`Skill limited to large regions.`,
 `High skill for surface temperature; with a larger ensemble, also significant skill for land rain and circulation (forecast years 2-9, mostly large scale). Regional rain skill at fine scale is not shown.`,
 [[`Smith et al. 2019`,`https://impacts.ucar.edu/en/publications/robust-skill-of-decadal-climate-predictions/`],[`WMO Lead Centre for Annual to Decadal Climate Prediction`,`https://hadleyserver.metoffice.gov.uk/wmolc/`],[`Decadal prediction verification (NOAA repository)`,`https://repository.library.noaa.gov/view/noaa/63757`]],
 [[`T`,`Annual mean temperature`],[`R`,`Multi-year rainfall anomaly (large regions)`],[`C`,`Probability that a year exceeds the previous record`]],
 [[`The WMO Global Annual to Decadal Climate Update, led by the UK Met Office as WMO Lead Centre, reported in its 2026-2035 edition an 86% chance that one year in 2026-2030 will exceed 2024 as the warmest on record.`,`WMO, 2026`,`https://wmo.int/ar/node/38647`]],
 [[`Global Annual to Decadal Climate Update`,`WMO`,`https://wmo.int/ar/node/38647`]])
];
var COV={I:{n:`Evidence from Indonesia or Southeast Asia`,c:'#8FAF1A'},T:{n:`Evidence from other tropical regions`,c:'#2E9C8A'},M:{n:`Evidence from mid-latitude regions`,c:'#A0785A'},G:{n:`Evidence from global studies`,c:'#6B7FB8'},N:{n:`No skill figure found`,c:'#D9568F'},P:{n:`Not verifiable: projection or loss model`,c:'#8E6BBF'}};
var COVLEG={I:`Indonesia or Southeast Asia`,T:`Other tropics (no Indonesian evidence)`,M:`Mid-latitude regions only`,G:`Global studies only`,N:`No skill figure found`,P:`Not verifiable (projection or loss model)`};
function covOf(it){return ['I','T','M','G','N','P'].filter(function(k){return it.c.indexOf(k)>=0;})[0];}
var IV={R:`Rainfall`,T:`Temperature and heat`,W:`Wind and storms`,H:`Water and land`,O:`Ocean`,F:`Fire`,C:`Modes and indices`,I:`Losses and exposure`};
var MAT={e:{n:`Established`,c:'#5E9C94'},x:{n:`Experimental`,c:'#C9A46E'}};
/* ---------- language: Indonesian text by English key; anything without an entry stays English ---------- */
var LANG=document.documentElement.getAttribute('data-lang')==='id'?'id':'en';
var ID={
"Tercile": "Tersil",
"Post-processing": "Pascapemrosesan (post-processing)",
"Maritime Continent": "Benua Maritim (Maritime Continent)",
"Urban microclimate (street-level) forecasts": "Prakiraan iklim mikro perkotaan (tingkat jalan)",
"Hyper-local forecasts of temperature, heat comfort, wind and surface flooding at street scale in cities.": "Prakiraan hiperlokal suhu, kenyamanan panas, angin, dan genangan permukaan pada skala jalan di perkotaan.",
"Vendor product; no independent verification found.": "Produk vendor; verifikasi independen tidak ditemukan.",
"No skill figure found. The vendor says its city models combine its own forecast models, station measurements and remote sensing, and publishes no verification statistics on the pages seen. Street-level (10 m) heat and (2 m) wind estimates are the vendor's own claims; independent evaluation was not found.": "Angka skill tidak ditemukan. Vendor menyebut model kotanya menggabungkan model prakiraan, pengukuran stasiun, dan penginderaan jauh miliknya, dan tidak menerbitkan statistik verifikasi pada halaman yang dilihat. Estimasi panas tingkat jalan (10 m) dan angin (2 m) adalah klaim vendor sendiri; evaluasi independen tidak ditemukan.",
"Air temperature at 10 m resolution, hour by hour": "Suhu udara pada resolusi 10 m, per jam",
"Thermal comfort (Physiological Equivalent Temperature, PET)": "Kenyamanan termal (Physiological Equivalent Temperature, PET)",
"Wind flow, channelling and eddies at down to 2 m resolution": "Aliran angin, penyaluran, dan pusaran pada resolusi hingga 2 m",
"Microscale (terrain-aware) forecasts": "Prakiraan skala mikro (peka medan)",
"Hyper-local forecasts of temperature, wind and rain type at about 90 m, made by refining a regional model with terrain data, for valleys, ridges, coasts and mountain passes.": "Prakiraan hiperlokal suhu, angin, dan jenis hujan pada sekitar 90 m, dibuat dengan memperhalus model regional memakai data medan, untuk lembah, punggung bukit, pesisir, dan celah pegunungan.",
"No skill figure found that is independent of the vendor. The vendor describes a hybrid of a numerical model, statistical AI trained on observations and physics-based rules. It reports, from internal testing against HRRR model output at surface stations in complex terrain, 27% lower wind speed error, 20% better wind direction and 29% better temperature and dewpoint for its 90 m product. No sample size, period or lead times are given, and the base model and update frequency are not stated.": "Tidak ditemukan angka skill yang independen dari vendor. Vendor menjelaskan pendekatan hibrida dari model numerik, AI statistik yang dilatih dengan pengamatan, dan aturan berbasis fisika. Vendor melaporkan, dari pengujian internal terhadap keluaran model HRRR di stasiun permukaan pada medan kompleks, galat kecepatan angin 27% lebih rendah, arah angin 20% lebih baik, serta suhu dan titik embun 29% lebih baik untuk produk 90 m miliknya. Ukuran sampel, periode, dan lead time tidak diberikan, dan model dasar serta frekuensi pembaruan tidak disebutkan.",
"Temperature and dewpoint at 90 m resolution": "Suhu dan titik embun pada resolusi 90 m",
"Wind speed, direction and gusts at 90 m resolution": "Kecepatan, arah, dan hembusan angin pada resolusi 90 m",
"Precipitation type: rain, snow, freezing rain or mixed": "Jenis presipitasi: hujan, salju, hujan beku, atau campuran",
"Vendor material: The Weather Company describes its Proximity forecast at 90 m resolution, with a 48-hour outlook over the Continental United States and densely populated parts of Canada. It cites valley frost and cold-air pooling, mountain gusts, coastal and port winds, Santa Ana wind events and power-line sag as uses, and names no customers.": "Materi vendor: The Weather Company menjelaskan prakiraan Proximity-nya pada resolusi 90 m, dengan outlook 48 jam di seluruh Amerika Serikat daratan dan bagian padat penduduk Kanada. Penggunaan yang disebut mencakup embun beku lembah dan genangan udara dingin, hembusan angin pegunungan, angin pesisir dan pelabuhan, kejadian angin Santa Ana, dan kendurnya kabel listrik, tanpa menyebut pelanggan.",
"Atmospheric transport and dispersion forecasts": "Prakiraan transpor dan dispersi atmosfer",
"Forecasts of where smoke, haze, ash or an air mass will travel, calculated by running a particle model on top of weather-model winds.": "Prakiraan ke mana asap, kabut asap, abu, atau massa udara akan bergerak, dihitung dengan menjalankan model partikel di atas angin dari model cuaca.",
"Run on top of weather-model winds; errors in those winds carry into the result.": "Dijalankan di atas angin dari model cuaca; galat pada angin tersebut terbawa ke hasilnya.",
"No skill figure for plume or haze concentration found. For trajectories, NOAA's Air Resources Laboratory cites a total error from the literature of roughly 15 to 30% of the travel distance, and says the physical part of that error cannot be known without independent verification data. Hertwig et al. 2015 report that the NAME dispersion model, driven by emissions from satellite fire detections, gives reliable haze forecasts for Southeast Asia, where fires in Sumatra and Kalimantan drive the haze. The result depends on the weather model that supplies the winds.": "Angka skill untuk konsentrasi plum atau kabut asap tidak ditemukan. Untuk lintasan, Air Resources Laboratory NOAA mengutip galat total dari literatur sekitar 15 hingga 30% dari jarak tempuh, dan menyatakan bagian fisik dari galat itu tidak dapat diketahui tanpa data verifikasi independen. Hertwig et al. 2015 melaporkan bahwa model dispersi NAME, yang digerakkan oleh emisi dari deteksi api satelit, menghasilkan prakiraan kabut asap yang andal untuk Asia Tenggara, tempat kebakaran di Sumatra dan Kalimantan menjadi penyebab kabut asap. Hasilnya bergantung pada model cuaca yang menyediakan angin.",
"Smoke haze concentration (PM10) over the ASEAN region, 24 hours ahead": "Konsentrasi kabut asap (PM10) di kawasan ASEAN, 24 jam ke depan",
"Path of smoke plumes from fire hotspots": "Jalur plum asap dari titik panas kebakaran",
"Air-parcel trajectories: where an air mass came from or is going": "Lintasan parsel udara: dari mana massa udara datang atau ke mana ia pergi",
"Volcanic ash cloud position and extent for aviation": "Posisi dan sebaran awan abu vulkanik untuk penerbangan",
"The ASEAN Specialised Meteorological Centre, hosted by Singapore, runs the NAME dispersion model for smoke haze and publishes a 24-hour look-ahead PM10 map for the ASEAN region, normally updated by 00 UTC each day.": "ASEAN Specialised Meteorological Centre, yang berpusat di Singapura, menjalankan model dispersi NAME untuk kabut asap dan menerbitkan peta PM10 24 jam ke depan untuk kawasan ASEAN, biasanya diperbarui pada pukul 00 UTC setiap hari.",
"The Darwin Volcanic Ash Advisory Centre, which covers the area from the Andaman Islands to the Solomon Islands, uses the HYSPLIT dispersion model to predict near-term ash cloud positions. Its advisories have frequently covered Indonesian volcanoes.": "Darwin Volcanic Ash Advisory Centre, yang mencakup wilayah dari Kepulauan Andaman hingga Kepulauan Solomon, memakai model dispersi HYSPLIT untuk memprediksi posisi awan abu dalam waktu dekat. Advisori pusat ini sering mencakup gunung api Indonesia.",
"ENSO: the operational outlook covers nine overlapping seasons (about 9 months). Dynamical systems have shown skill to about 12 months; a deep-learning model reported correlation above 0.5 out to 17 months in research hindcasts (not operational). One coupled model had ACC above 0.7 at 12 months (older study). IOD: skill historically about one season; in four seasonal systems ACC of 0.6 or more held to 3-4 months, and the hit rate for events fell below 50% after about 2 months.": "ENSO: outlook operasional mencakup sembilan musim yang tumpang tindih (sekitar 9 bulan). Sistem dinamis menunjukkan skill hingga sekitar 12 bulan; sebuah model deep learning melaporkan korelasi di atas 0,5 hingga 17 bulan pada hindcast riset (bukan operasional). Satu model terkopel memiliki ACC di atas 0,7 pada 12 bulan (studi lama). IOD: skill secara historis sekitar satu musim; pada empat sistem musiman, ACC 0,6 atau lebih bertahan hingga 3-4 bulan, dan hit rate untuk kejadian turun di bawah 50% setelah sekitar 2 bulan.",
"Operational at ECMWF since 2025 (AIFS Single from February, ensemble from July); under two years of operation. Tropical rain and extremes still being verified.": "Operasional di ECMWF sejak 2025 (AIFS Single sejak Februari, ensemble sejak Juli); kurang dari dua tahun beroperasi. Hujan tropis dan kejadian ekstrem masih diverifikasi.",
"US National Hurricane Center (Atlantic): 2024 track errors at all lead times were record lows; intensity errors keep falling slowly and rapid intensification stays hard. Older averages for scale: track about 160 km at 24 h and 370 km at 72 h. Atlantic evidence only; not verified for the basins around Indonesia. The evidence below covers lead times to about 5 days; days 6-15 are ensemble guidance.": "US National Hurricane Center (Atlantik): galat lintasan 2024 pada semua lead time mencapai rekor terendah; galat intensitas terus menurun perlahan dan penguatan cepat tetap sulit diprakirakan. Rata-rata lama sebagai pembanding: lintasan sekitar 160 km pada 24 jam dan 370 km pada 72 jam. Bukti hanya untuk Atlantik; belum diverifikasi untuk cekungan di sekitar Indonesia. Bukti di bawah mencakup lead time hingga sekitar 5 hari; hari ke-6 hingga 15 merupakan panduan ensemble.",
"Post-processed WBGT from ECMWF extended-range forecasts beat climatology up to 15-20 days over Europe; WBGT skill matched or beat its component variables. A US WBGT forecast was close to observations on average but gave more false alarms for the most dangerous conditions. No tropical or Indonesian verification found. The 15-20 day skill is for extended-range products, beyond the 5-day range shown.": "WBGT hasil pascapemrosesan dari prakiraan extended-range ECMWF mengungguli klimatologi hingga 15-20 hari di Eropa; skill WBGT setara atau lebih baik daripada variabel penyusunnya. Prakiraan WBGT AS dekat dengan pengamatan secara rata-rata tetapi memberi lebih banyak alarm palsu untuk kondisi paling berbahaya. Verifikasi untuk wilayah tropis atau Indonesia tidak ditemukan. Skill 15-20 hari berlaku untuk produk extended-range, di luar rentang 5 hari yang ditampilkan.",
"Issued annually by the WMO Lead Centre since 2017; skill limited to large regions.": "Diterbitkan setiap tahun oleh WMO Lead Centre sejak 2017; skill terbatas pada wilayah luas.",
"Used by several weather services; BMKG is rolling out impact-based warnings from 2026.": "Digunakan oleh beberapa layanan cuaca; BMKG mulai meluncurkan peringatan berbasis dampak pada 2026.",
"Verification is still thin. For Indonesia, a BMKG-Exeter study of flood impact forecasts for Java (2014-2023, GPM-IMERG rain with InaRISK vulnerability data) reports promising skill for significant and severe floods but needs improvement for minor ones (conference abstract). The Met Office Global Hazard Map, checked against recorded impacts, had hit rates of 40-60% for days 1-3, falling to 10-20% for days 6-7 (global, rainfall impacts). Reviews note that methods for evaluating impact-based warnings, including behaviour and avoided losses, are still being developed.": "Verifikasi masih terbatas. Untuk Indonesia, studi BMKG-Exeter tentang prakiraan dampak banjir untuk Jawa (2014-2023, hujan GPM-IMERG dengan data kerentanan InaRISK) melaporkan skill yang menjanjikan untuk banjir signifikan dan parah tetapi perlu perbaikan untuk banjir kecil (abstrak konferensi). Met Office Global Hazard Map, diperiksa terhadap dampak yang tercatat, memiliki hit rate 40-60% untuk hari ke-1 hingga 3, turun menjadi 10-20% untuk hari ke-6 hingga 7 (global, dampak hujan). Tinjauan menyebut bahwa metode untuk mengevaluasi peringatan berbasis dampak, termasuk perilaku dan kerugian yang dihindari, masih dikembangkan.",
"No skill figure for plume or haze concentration found. Hertwig et al. 2015 (Met Office and Meteorological Service Singapore) compared NAME haze simulations with surface PM10 for three severe episodes in 2013-2014. The overall spatial and temporal evolution was captured qualitatively; matching PM10 levels quantitatively needed the results to be scaled, and a real-time bias correction reduced mean bias and gross error. Some error came from the resolution of the driving weather data. For trajectories, NOAA's Air Resources Laboratory cites a total error from the literature of roughly 15 to 30% of the travel distance, and says the physical part of that error cannot be known without independent verification data. The result depends on the weather model that supplies the winds.": "Angka skill untuk konsentrasi plum atau kabut asap tidak ditemukan. Hertwig et al. 2015 (Met Office dan Meteorological Service Singapore) membandingkan simulasi kabut asap NAME dengan PM10 permukaan untuk tiga episode parah pada 2013-2014. Evolusi spasial dan temporal secara keseluruhan tertangkap secara kualitatif; mencocokkan kadar PM10 secara kuantitatif memerlukan hasil yang diskalakan, dan koreksi bias waktu nyata mengurangi bias rata-rata dan galat kotor. Sebagian galat berasal dari resolusi data cuaca penggerak. Untuk lintasan, Air Resources Laboratory NOAA mengutip galat total dari literatur sekitar 15 hingga 30% dari jarak tempuh, dan menyatakan bagian fisik dari galat itu tidak dapat diketahui tanpa data verifikasi independen. Hasilnya bergantung pada model cuaca yang menyediakan angin.",
"Indonesian studies: (1) Indramayu and Bone: ensemble seasonal rainfall and dry-spell frequency verified with ROC; an optimal probability threshold raised skill 5-17% (first dry-season planting) and 3-24% (second). (2) Sulawesi 1991-2020: bias-corrected SEAS5 predicted rainy-season and dry-season onset better than CFSv2 in most climate zones, scored with the Heidke skill score. Onset accuracy peaked at 90-100% (rainy season) and 80-90% (dry season) in the best zones with September initialisation, and skill was better at shorter leads (regional journal article; the peaks are for the best zones only). Outside Indonesia: in 2025 the Human-Centered Weather Forecasts (HCWF) Initiative at the University of Chicago produced a probabilistic monsoon-onset forecast for India with a lead time of about 30 days, blending NeuralGCM and ECMWF AIFS with IMD historical rainfall statistics; the ministry sent it by SMS to about 38 million farmers. The initiative reports that it predicted the unusual 2025 pause in the monsoon; no skill scores or independent evaluation were found (self-reported).": "Studi Indonesia: (1) Indramayu dan Bone: curah hujan musiman ensemble dan frekuensi periode kering diverifikasi dengan ROC; ambang probabilitas optimal meningkatkan skill 5-17% (tanam pertama musim kemarau) dan 3-24% (tanam kedua). (2) Sulawesi 1991-2020: SEAS5 yang dikoreksi bias memprediksi awal musim hujan dan musim kemarau lebih baik daripada CFSv2 di sebagian besar zona iklim, dinilai dengan Heidke skill score. Akurasi awal musim memuncak pada 90-100% (musim hujan) dan 80-90% (musim kemarau) di zona terbaik dengan inisialisasi September, dan skill lebih baik pada lead yang lebih pendek (artikel jurnal regional; puncak tersebut hanya untuk zona terbaik). Di luar Indonesia: pada 2025 Human-Centered Weather Forecasts (HCWF) Initiative di University of Chicago menghasilkan prakiraan probabilistik awal monsun untuk India dengan lead time sekitar 30 hari, memadukan NeuralGCM dan ECMWF AIFS dengan statistik hujan historis IMD; kementerian mengirimkannya melalui SMS kepada sekitar 38 juta petani. Inisiatif ini melaporkan bahwa prakiraan tersebut memprediksi jeda monsun 2025 yang tidak biasa; tidak ditemukan skor skill maupun evaluasi independen (dilaporkan sendiri).",
"No forecast-skill figure found. Borneo vortices need model resolution of at least about 65 km to be simulated; CMIP6 models at 100-300 km cannot adequately resolve them. A WRF sensitivity study of rainfall during a Borneo vortex over West Kalimantan was verified point by point, spatially and by event categories, but gives no skill figure for forecasting the vortex itself (case study). Equatorial waves, which interact with these systems, are relatively well forecast in Southeast Asia (see item 33).": "Angka skill prakiraan tidak ditemukan. Vorteks Borneo memerlukan resolusi model setidaknya sekitar 65 km untuk disimulasikan; model CMIP6 pada 100-300 km tidak dapat meresolusinya dengan memadai. Studi sensitivitas WRF untuk hujan selama vorteks Borneo di Kalimantan Barat diverifikasi titik demi titik, secara spasial, dan menurut kategori kejadian, tetapi tidak memberikan angka skill untuk memprakirakan vorteks itu sendiri (studi kasus). Gelombang ekuator, yang berinteraksi dengan sistem ini, relatif baik diprakirakan di Asia Tenggara (lihat item 33).",
"WeatherNext Cyclones (Nature, 2026): about 24 h average lead-time gain on 2023-2025 storms against leading operational systems, as reported by coverage of the paper (not checked against the paper itself); ran alongside NHC's workflow in the 2025 Atlantic season. Ensemble forecasts run to 15 days. Limits: a model trained without Category 3-5 storms could not forecast unseen Category 5 storms, and AI models tend to underpredict the intensity of the strongest storms.": "WeatherNext Cyclones (Nature, 2026): keunggulan lead time rata-rata sekitar 24 jam pada badai 2023-2025 dibanding sistem operasional terkemuka, sebagaimana dilaporkan liputan atas makalah itu (belum diperiksa terhadap makalahnya sendiri); dijalankan berdampingan dengan alur kerja NHC pada musim Atlantik 2025. Prakiraan ensemble berjalan hingga 15 hari. Keterbatasan: model yang dilatih tanpa badai Kategori 3-5 tidak dapat memprakirakan badai Kategori 5 yang belum pernah dilihatnya, dan model AI cenderung meremehkan intensitas badai terkuat.",
"ETCCDI-type indices. Future skill cannot be tested; historical evaluation in Southeast Asia only.": "Indeks bertipe ETCCDI. Skill masa depan tidak dapat diuji; evaluasi historis hanya di Asia Tenggara.",
"Catastrophe model": "Model katastrofe",
"A model that simulates many possible hazard events and the damage they cause, to estimate the probability and size of losses. It is not a forecast for a particular date.": "Model yang mensimulasikan banyak kemungkinan kejadian bahaya dan kerusakan yang ditimbulkannya, untuk memperkirakan peluang dan besar kerugian. Ini bukan prakiraan untuk tanggal tertentu.",
"Convection-permitting model": "Model yang meresolusi konveksi (convection-permitting)",
"A weather model with grid spacing of a few kilometres, fine enough to simulate thunderstorms directly instead of approximating them.": "Model cuaca dengan jarak grid beberapa kilometer, cukup halus untuk mensimulasikan badai petir secara langsung, bukan hanya memperkirakannya secara kasar.",
"CORDEX": "CORDEX",
"Coordinated Regional Climate Downscaling Experiment: regional climate model runs for different parts of the world, including Southeast Asia.": "Coordinated Regional Climate Downscaling Experiment: simulasi model iklim regional untuk berbagai bagian dunia, termasuk Asia Tenggara.",
"EMOS": "EMOS",
"Ensemble model output statistics: a statistical method that turns ensemble output into a calibrated probability forecast using past forecasts and observations.": "Ensemble model output statistics: metode statistik yang mengubah keluaran ensemble menjadi prakiraan probabilitas terkalibrasi memakai prakiraan dan pengamatan masa lalu.",
"Large-scale disturbances that travel along the equator (such as Kelvin and Rossby waves) and raise or lower rain chances over a region for days.": "Gangguan skala besar yang bergerak di sepanjang ekuator (seperti gelombang Kelvin dan Rossby) dan menaikkan atau menurunkan peluang hujan di suatu wilayah selama berhari-hari.",
"ERA5": "ERA5",
"ECMWF's reanalysis of past weather, widely used to train and score forecast models.": "Reanalisis cuaca masa lalu dari ECMWF, banyak dipakai untuk melatih dan menilai model prakiraan.",
"GloFAS": "GloFAS",
"Global Flood Awareness System: a global river-flow forecasting system run with ECMWF.": "Global Flood Awareness System: sistem prakiraan aliran sungai global yang dijalankan bersama ECMWF.",
"HRES / IFS": "HRES / IFS",
"ECMWF's Integrated Forecasting System (IFS) and its high-resolution single forecast (HRES). GFS is the US equivalent global model.": "Integrated Forecasting System (IFS) milik ECMWF dan prakiraan tunggal beresolusi tinggi (HRES). GFS adalah model global setara dari Amerika Serikat.",
"HRRR": "HRRR",
"High-Resolution Rapid Refresh: a US forecast model with about 3 km grid spacing, updated hourly.": "High-Resolution Rapid Refresh: model prakiraan Amerika Serikat dengan jarak grid sekitar 3 km, diperbarui setiap jam.",
"Moisture mode": "Moisture mode",
"Human-centered forecast": "Prakiraan berpusat pada manusia",
"A forecast designed around what a decision-maker needs to know and can act on, rather than around the variables a model produces.": "Prakiraan yang dirancang berdasarkan apa yang perlu diketahui dan dapat ditindaklanjuti oleh pengambil keputusan, bukan berdasarkan variabel yang dihasilkan model.",
"A slowly evolving tropical disturbance driven mainly by changes in atmospheric moisture rather than by waves.": "Gangguan tropis yang berkembang lambat, terutama digerakkan oleh perubahan kelembapan atmosfer, bukan oleh gelombang.",
"NHC": "NHC",
"US National Hurricane Center.": "National Hurricane Center Amerika Serikat.",
"NMME": "NMME",
"North American Multi-Model Ensemble: seasonal forecast models from US and Canadian centres.": "North American Multi-Model Ensemble: model prakiraan musiman dari pusat-pusat di Amerika Serikat dan Kanada.",
"Nowcasting": "Nowcasting",
"Very short-range forecasting, from minutes to a few hours, mostly by projecting radar and satellite observations forward.": "Prakiraan jangka sangat pendek, dari menit hingga beberapa jam, kebanyakan dengan memproyeksikan pengamatan radar dan satelit ke depan.",
"RMM": "RMM",
"Real-time Multivariate MJO index, a standard measure of MJO phase and strength.": "Real-time Multivariate MJO index, ukuran standar fase dan kekuatan MJO.",
"SEAS5": "SEAS5",
"ECMWF's fifth-generation seasonal forecast system.": "Sistem prakiraan musiman generasi kelima dari ECMWF.",
"SPI / SPEI": "SPI / SPEI",
"Standardised Precipitation Index / Standardised Precipitation-Evapotranspiration Index: drought measures comparing recent rain (and, for SPEI, evaporation) with normal.": "Standardised Precipitation Index / Standardised Precipitation-Evapotranspiration Index: ukuran kekeringan yang membandingkan hujan terkini (dan, untuk SPEI, penguapan) dengan kondisi normal.",
"Recurring large-scale weather patterns that last from several days to weeks.": "Pola cuaca skala besar yang berulang dan bertahan dari beberapa hari hingga berminggu-minggu.",
"WRF": "WRF",
"Weather Research and Forecasting model, a regional model widely used in Indonesia.": "Weather Research and Forecasting model, model regional yang banyak dipakai di Indonesia.",
"Intraseasonal variability (MJO, BSISO, moisture mode)": "Variabilitas intramusiman (MJO, BSISO, moisture mode)",
"Standard reference; current generation is CMIP6.": "Acuan standar; generasi saat ini adalah CMIP6.",
"Now": "Kini",
"0 to 2 hours ahead: tracking storms and heavy rain already under way.": "0 hingga 2 jam ke depan: melacak badai dan hujan lebat yang sedang berlangsung.",
"Very short-range": "Jangka sangat pendek",
"VSR": "JSP",
"About 2 hours to a day ahead: where and when storms and heavy rain will form today.": "Sekitar 2 jam hingga sehari ke depan: di mana dan kapan badai serta hujan lebat akan terbentuk hari ini.",
"Short-range": "Jangka pendek",
"SR": "JP",
"1 to 7 days ahead: the daily and weekly forecasts most operations plan around.": "1 hingga 7 hari ke depan: prakiraan harian dan mingguan yang menjadi dasar sebagian besar rencana operasi.",
"Medium-range": "Jangka menengah",
"MR": "JM",
"About 8 to 15 days ahead: day-to-day detail fades, and ensembles give the likely range.": "Sekitar 8 hingga 15 hari ke depan: detail harian memudar, dan prakiraan ensemble memberi kisaran yang mungkin terjadi.",
"Extended-range": "Jangka lanjutan",
"ER": "JL",
"About 2 weeks to a month ahead: weekly tendencies given as probabilities, not daily weather.": "Sekitar 2 minggu hingga sebulan ke depan: kecenderungan mingguan dalam bentuk peluang, bukan cuaca harian.",
"Seasonal and sub-seasonal": "Musiman dan submusiman",
"S/S": "M/S",
"About 1 to 12 months, most products 1 to 6: whether the coming season will be warmer, colder, wetter or drier than average, for example during El Niño or La Niña.": "Sekitar 1 hingga 12 bulan, kebanyakan produk 1 hingga 6: apakah musim mendatang akan lebih hangat, lebih dingin, lebih basah, atau lebih kering dari rata-rata, misalnya saat El Niño atau La Niña.",
"Decadal": "Dekadal",
"Dec": "Dek",
"1 to 10 years: multi-year climate variability, used for infrastructure, energy planning and resource management.": "1 hingga 10 tahun: variabilitas iklim multitahun, dipakai untuk infrastruktur, perencanaan energi, dan pengelolaan sumber daya.",
"Long-term projections": "Proyeksi jangka panjang",
"LT": "PJP",
"Beyond about 10 years: climate projections under emission scenarios, typically to 2100. These are projections, not forecasts.": "Lebih dari sekitar 10 tahun: proyeksi iklim menurut skenario emisi, umumnya hingga 2100. Ini proyeksi, bukan prakiraan.",
"Microscale": "Mikroskala",
"Micro": "Mikro",
"Below about 2 km: turbulence, airflow between buildings, single clouds and small smoke plumes.": "Di bawah sekitar 2 km: turbulensi, aliran udara di antara bangunan, awan tunggal, dan kepulan asap kecil.",
"Meso-γ": "Meso-γ",
"γ": "γ",
"2 to 20 km: individual thunderstorm cells and local slope and valley winds.": "2 hingga 20 km: sel badai petir tunggal serta angin lereng dan lembah setempat.",
"Meso-β": "Meso-β",
"β": "β",
"20 to 200 km: squall lines, sea breezes, mountain waves and rain bands.": "20 hingga 200 km: garis badai, angin laut, gelombang pegunungan, dan pita hujan.",
"Meso-α": "Meso-α",
"α": "α",
"200 to 1,000 km: mesoscale convective complexes, tropical cyclones and monsoon vortices.": "200 hingga 1.000 km: kompleks konvektif skala meso, siklon tropis, dan vorteks monsun.",
"Synoptic": "Sinoptik",
"Syn": "Sin",
"1,000 to 10,000 km: the highs, lows and fronts of a weather map, and equatorial waves.": "1.000 hingga 10.000 km: tekanan tinggi, tekanan rendah, dan front pada peta cuaca, serta gelombang ekuator.",
"Planetary": "Planeter",
"Pl": "Pl",
"Above about 10,000 km: the global circulation, jet-stream waves, and ENSO and MJO patterns.": "Di atas sekitar 10.000 km: sirkulasi global, gelombang arus jet, serta pola ENSO dan MJO.",
"Pluvial flooding (surface water during heavy rain)": "Banjir pluvial (genangan permukaan saat hujan lebat)",
"Vendor material: meteoblue states that its Urban Maps are live data for the past 3 days and the forecast up to 7 days ahead, and that more than 100 cities worldwide rely on it for continuous urban climate monitoring.": "Materi vendor: meteoblue menyatakan bahwa Urban Maps-nya berupa data langsung untuk 3 hari terakhir dan prakiraan hingga 7 hari ke depan, dan bahwa lebih dari 100 kota di seluruh dunia mengandalkannya untuk pemantauan iklim perkotaan berkelanjutan.",
"The EU Horizon 2020 project ANYWHERE (grant agreement 700099) built multi-hazard early warning platforms and impact forecasting for civil protection across Europe, with pilot sites in several regions; meteoblue is listed as a project partner.": "Proyek Horizon 2020 Uni Eropa ANYWHERE (perjanjian hibah 700099) membangun platform peringatan dini multi-bahaya dan prakiraan berbasis dampak untuk perlindungan sipil di Eropa, dengan lokasi percontohan di beberapa wilayah; meteoblue tercantum sebagai mitra proyek.",
"Related example: the EU Horizon 2020 project STARGATE (grant agreement 818187) developed a climate-smart agriculture methodology built on microclimate and weather risk management; meteoblue is listed as a partner contributing to work packages 4 and 5.": "Contoh terkait: proyek Horizon 2020 Uni Eropa STARGATE (perjanjian hibah 818187) mengembangkan metodologi pertanian cerdas iklim berbasis manajemen iklim mikro dan risiko cuaca; meteoblue tercantum sebagai mitra yang berkontribusi pada paket kerja 4 dan 5.",
"Nowcasting (radar, satellite)": "Nowcasting (radar, satelit)",
"Extrapolation is routine; machine-learning versions are newer.": "Ekstrapolasi sudah rutin; versi pembelajaran mesin lebih baru.",
"Forecasters judged a deep generative radar model more useful than older methods at 0-2 h (UK radar, not the tropics). Extrapolation is useful for about 1-4 h for convective rain. In Zambia a machine-learning satellite product beat two alternatives for rain occurrence, but all lose skill for extreme rain. A 2026 preprint says skill at 2-6 h falls quickly.": "Prakirawan menilai model generatif deep learning untuk radar lebih berguna daripada metode lama pada 0-2 jam (radar Inggris, bukan wilayah tropis). Ekstrapolasi berguna sekitar 1-4 jam untuk hujan konvektif. Di Zambia, produk satelit berbasis pembelajaran mesin mengungguli dua alternatif untuk kejadian hujan, tetapi semuanya kehilangan skill untuk hujan ekstrem. Sebuah preprint 2026 menyebut skill pada 2-6 jam turun dengan cepat.",
"Rain rate and rain occurrence on a radar grid, 0-6 h": "Laju hujan dan kejadian hujan pada grid radar, 0-6 jam",
"Rain-cell position and movement": "Posisi dan pergerakan sel hujan",
"The Meteorological Service Singapore issues a 2-hour weather nowcast for 42 sectors of the island and operates its own S-band and C-band radars.": "Meteorological Service Singapore menerbitkan nowcast cuaca 2 jam untuk 42 sektor di pulau itu dan mengoperasikan radar S-band dan C-band sendiri.",
"Convection-permitting models": "Model yang meresolusi konveksi (convection-permitting)",
"Not yet run by every tropical weather service.": "Belum dijalankan oleh semua layanan cuaca tropis.",
"Met Office convection-permitting ensembles over Malaysia, Indonesia and the Philippines: skilful for 3-hour rain at scales above 200 km during the first day; skill falls with lead time and is largest in the daytime over land. Convection representation mattered more than grid spacing. A Maritime Continent system (SINGV_NG MPAS) beat global ECMWF rain forecasts, especially for intense rain (initial evaluation).": "Ensemble convection-permitting Met Office di atas Malaysia, Indonesia, dan Filipina memiliki skill untuk hujan 3 jam pada skala di atas 200 km selama hari pertama; skill menurun seiring lead time dan paling besar pada siang hari di daratan. Cara konveksi direpresentasikan lebih berpengaruh daripada jarak grid. Sistem untuk Benua Maritim (SINGV_NG MPAS) mengungguli prakiraan hujan ECMWF global, terutama untuk hujan lebat (evaluasi awal).",
"Hourly and 3-hourly rainfall": "Hujan per jam dan per 3 jam",
"Convective wind gusts": "Hembusan angin konvektif",
"Heavy-rain probability at kilometre scale": "Probabilitas hujan lebat pada skala kilometer",
"Germany's DWD runs ICON-D2, a 20-member ensemble at 2 km; the Baden-Wuerttemberg flood forecasting centre tested its products for hourly river discharge forecasts with the LARSIM model.": "DWD Jerman menjalankan ICON-D2, ensemble 20 anggota pada resolusi 2 km; pusat prakiraan banjir Baden-Wuerttemberg menguji produknya untuk prakiraan debit sungai per jam dengan model LARSIM.",
"Ensemble post-processing": "Pascapemrosesan ensemble",
"Routine.": "Rutin.",
"Calibrating UK MOGREPS-UK temperature forecasts with EMOS improved probabilistic skill by about 20% and deterministic skill by about 10%. For global ECMWF 2 m temperature it cut CRPS at most stations at all lead times, with gains shrinking as lead time grows. No tropical or Indonesian verification found.": "Kalibrasi prakiraan suhu MOGREPS-UK Inggris dengan EMOS meningkatkan skill probabilistik sekitar 20% dan skill deterministik sekitar 10%. Untuk suhu 2 m ECMWF global, CRPS turun di sebagian besar stasiun pada semua lead time, dengan perbaikan yang menyusut seiring lead time. Verifikasi untuk wilayah tropis atau Indonesia tidak ditemukan.",
"Calibrated 2 m temperature at stations, as probabilities": "Suhu 2 m terkalibrasi di stasiun, sebagai probabilitas",
"Calibrated 10 m wind speed at stations": "Kecepatan angin 10 m terkalibrasi di stasiun",
"Probability of precipitation at stations": "Probabilitas presipitasi di stasiun",
"The UK Met Office calibrates site forecasts of temperature and wind with ensemble model output statistics in its IMPROVER system, which produces its operational public forecasts.": "Met Office Inggris mengkalibrasi prakiraan lokasi untuk suhu dan angin dengan ensemble model output statistics dalam sistem IMPROVER, yang menghasilkan prakiraan publik operasionalnya.",
"Flood forecasting (hydrological)": "Prakiraan banjir (hidrologi)",
"Needs gauges and models.": "Memerlukan stasiun pengukur dan model.",
"GloFAS ensemble: skilful (CRPSS vs persistence) in over 93% of catchments at days 1-15 and over 80% out to day 30, but no or negative skill at longer leads in tropical Africa and the west coast of South America. Global median CRPSS is 0.78 at 3 days, falling to 0.47 at 10 days. No Indonesia-specific number found.": "Ensemble GloFAS: memiliki skill (CRPSS terhadap persistensi) di lebih dari 93% daerah tangkapan air pada hari ke-1 hingga 15 dan di lebih dari 80% hingga hari ke-30, tetapi tanpa skill atau skill negatif pada lead time lebih panjang di Afrika tropis dan pesisir barat Amerika Selatan. Median CRPSS global adalah 0,78 pada 3 hari, turun menjadi 0,47 pada 10 hari. Angka khusus Indonesia tidak ditemukan.",
"River discharge": "Debit sungai",
"Probability of exceeding flood-threshold discharge": "Probabilitas debit melampaui ambang banjir",
"River water level (where local models exist)": "Tinggi muka air sungai (jika ada model lokal)",
"In July 2020 a GloFAS forecast of more than 50% chance of severe flooding on the Jamuna River triggered a US$5.2 million release from the UN Central Emergency Response Fund in Bangladesh; a second trigger used the national Flood Forecasting and Warning Centre forecast.": "Pada Juli 2020, prakiraan GloFAS dengan peluang lebih dari 50% banjir parah di Sungai Jamuna memicu pencairan US$5,2 juta dari UN Central Emergency Response Fund di Bangladesh; pemicu kedua menggunakan prakiraan Flood Forecasting and Warning Centre nasional.",
"Heat stress forecasts": "Prakiraan tekanan panas",
"Less established for tropical WBGT.": "WBGT untuk wilayah tropis belum mapan.",
"Post-processed WBGT from ECMWF extended-range forecasts beat climatology up to 15-20 days over Europe; WBGT skill matched or beat its component variables. A US WBGT forecast was close to observations on average but gave more false alarms for the most dangerous conditions. No tropical or Indonesian verification found.": "WBGT hasil post-processing dari prakiraan extended-range ECMWF mengungguli klimatologi hingga 15-20 hari di Eropa; skill WBGT setara atau lebih baik daripada variabel penyusunnya. Prakiraan WBGT AS dekat dengan pengamatan secara rata-rata tetapi memberi lebih banyak alarm palsu untuk kondisi paling berbahaya. Verifikasi untuk wilayah tropis atau Indonesia tidak ditemukan.",
"Heat index": "Indeks panas",
"Heat-stress category": "Kategori tekanan panas",
"The Meteorological Service Singapore publishes a national heat stress advisory based on WBGT, with high at 33 degrees C or above, moderate from 31 to below 33 and low below 31.": "Meteorological Service Singapore menerbitkan imbauan tekanan panas nasional berbasis WBGT, dengan kategori tinggi pada 33 derajat C atau lebih, sedang dari 31 hingga di bawah 33, dan rendah di bawah 31.",
"Impact-based forecasting": "Prakiraan berbasis dampak",
"Patchy across the tropics.": "Tidak merata di wilayah tropis.",
"No skill figure found. Sources describe the gap: how well forecast impacts match observed damage is an open question, and verification is limited by fragmented, biased impact data.": "Angka skill tidak ditemukan. Sumber menggambarkan celahnya: seberapa baik dampak yang diprakirakan sesuai dengan kerusakan teramati masih merupakan pertanyaan terbuka, dan verifikasi dibatasi oleh data dampak yang terfragmentasi dan bias.",
"Expected damage to housing and infrastructure": "Perkiraan kerusakan rumah dan infrastruktur",
"Population exposed to the hazard": "Penduduk yang terpapar bahaya",
"Impact level for each area (warning category)": "Tingkat dampak untuk setiap wilayah (kategori peringatan)",
"The Philippine Red Cross and UN OCHA built typhoon protocols that trigger early actions, such as house-strengthening kits, 120 to 72 hours before landfall, using an impact model from the Netherlands Red Cross (510).": "Palang Merah Filipina dan UN OCHA menyusun protokol topan yang memicu tindakan dini, seperti kit penguatan rumah, 120 hingga 72 jam sebelum topan mendarat, menggunakan model dampak dari Palang Merah Belanda (510).",
"Drought index and yield outlook": "Indeks kekeringan dan prospek hasil panen",
"Indices routine; yield outlooks vary.": "Indeks sudah rutin; prospek hasil panen bervariasi.",
"SPI forecast skill declines with lead time; SPEI shows more coherent skill than SPI in Europe. In the US, persistence gives most seasonal skill and dynamical models add little. For Australian indicators driven by ACCESS-S2, antecedent (earlier) conditions raise skill for crop yield and pasture. No tropical or Indonesian yield-outlook verification found.": "Skill prakiraan SPI menurun seiring lead time; SPEI menunjukkan skill yang lebih koheren daripada SPI di Eropa. Di AS, persistensi memberi sebagian besar skill musiman dan model dinamis hanya menambah sedikit. Untuk indikator Australia berbasis ACCESS-S2, kondisi sebelumnya meningkatkan skill untuk hasil panen dan padang rumput. Verifikasi prospek hasil panen untuk wilayah tropis atau Indonesia tidak ditemukan.",
"Soil moisture anomaly": "Anomali kelembapan tanah",
"Crop water stress (water requirement satisfaction index)": "Cekaman air tanaman (water requirement satisfaction index)",
"Crop yield or pasture outlook": "Prospek hasil panen atau padang rumput",
"FEWS NET couples seasonal climate forecasts with a hydrological model and the water requirement satisfaction index to estimate crop stress; in December 2025 it linked a possible below-average March to May season to worsening food insecurity in Somalia, Ethiopia and Kenya.": "FEWS NET memadukan prakiraan iklim musiman dengan model hidrologi dan water requirement satisfaction index untuk memperkirakan cekaman tanaman; pada Desember 2025 FEWS NET mengaitkan kemungkinan musim Maret-Mei di bawah normal dengan memburuknya kerawanan pangan di Somalia, Ethiopia, dan Kenya.",
"AI weather models": "Model cuaca AI",
"Operational at ECMWF since 2025; tropical rain and extremes still being verified.": "Operasional di ECMWF sejak 2025; hujan tropis dan kejadian ekstrem masih diverifikasi.",
"GraphCast beat ECMWF HRES on 90% of 1,380 verification targets (global, scored against reanalysis, medium range). In Ecuador (station data) ML models had better broad-scale scores and physical models were better for extreme rain. For record-breaking heat, cold and wind, HRES still beat GraphCast, Pangu and FuXi. Google's NeuralGCM, a hybrid of a conventional dynamical core and machine-learned physics, reports matching the best models to 5 days at 0.7 degrees and its 1.4 degree ensemble beating ECMWF ENS in 95% of 2-15 day comparisons (WeatherBench 2; self-reported by Google, no independent evaluation found).": "GraphCast mengungguli ECMWF HRES pada 90% dari 1.380 target verifikasi (global, dinilai terhadap reanalisis, jangka menengah). Di Ekuador (data stasiun), model ML memiliki skor skala luas yang lebih baik, sedangkan model fisika lebih baik untuk hujan ekstrem. Untuk panas, dingin, dan angin pemecah rekor, HRES masih mengungguli GraphCast, Pangu, dan FuXi. NeuralGCM milik Google, hibrida antara inti dinamika konvensional dan fisika berbasis pembelajaran mesin, melaporkan setara dengan model terbaik hingga 5 hari pada 0,7 derajat, dan ensemble 1,4 derajatnya mengungguli ECMWF ENS pada 95% perbandingan 2-15 hari (WeatherBench 2; dilaporkan sendiri oleh Google, evaluasi independen tidak ditemukan).",
"2 m temperature": "Suhu 2 m",
"10 m wind speed and direction": "Kecepatan dan arah angin 10 m",
"Accumulated precipitation": "Presipitasi akumulasi",
"Mean sea-level pressure and 500 hPa geopotential height": "Tekanan permukaan laut rata-rata dan ketinggian geopotensial 500 hPa",
"ECMWF made its AI ensemble (AIFS ENS, 51 members) operational on 1 July 2025, running alongside its physics-based forecast.": "ECMWF mengoperasikan ensemble AI-nya (AIFS ENS, 51 anggota) pada 1 Juli 2025, berjalan berdampingan dengan prakiraan berbasis fisikanya.",
"Fire danger rating": "Peringkat bahaya kebakaran",
"Built on the Fire Weather Index (FWI).": "Dibangun di atas Fire Weather Index (FWI).",
"ECMWF ensemble FWI forecasts beat climatology for more than 10 days, but an accurate FWI does not translate into accurate fire activity. An earlier assessment found skill peaking in boreal forests, the Mediterranean, the Amazon and Southeast Asia. Seasonal FWI anomalies are predictable about 1 month ahead, sometimes 2.": "Prakiraan FWI ensemble ECMWF mengungguli klimatologi hingga lebih dari 10 hari, tetapi FWI yang akurat tidak otomatis berarti aktivitas kebakaran yang akurat. Penilaian sebelumnya menemukan skill tertinggi di hutan boreal, Mediterania, Amazon, dan Asia Tenggara. Anomali FWI musiman dapat diprediksi sekitar 1 bulan ke depan, kadang 2.",
"Fire Weather Index and its moisture-code components": "Fire Weather Index dan komponen kode kelembapannya",
"Fire danger class for each area": "Kelas bahaya kebakaran untuk setiap wilayah",
"Indonesia's BMKG publishes Fire Weather Index forecasts for the country up to 7 days ahead, based on the Canadian Fire Weather Index system adapted to local conditions.": "BMKG Indonesia menerbitkan prakiraan Fire Weather Index untuk seluruh negeri hingga 7 hari ke depan, berdasarkan sistem Canadian Fire Weather Index yang disesuaikan dengan kondisi lokal.",
"Tropical cyclone forecasts (physics-based)": "Prakiraan siklon tropis (berbasis fisika)",
"Track good, intensity harder.": "Lintasan baik, intensitas lebih sulit.",
"US National Hurricane Center (Atlantic): 2024 track errors at all lead times were records low; intensity errors keep falling slowly and rapid intensification stays hard. Older averages for scale: track about 160 km at 24 h and 370 km at 72 h. Atlantic evidence only; not verified for Indonesia's surrounding basins.": "US National Hurricane Center (Atlantik): galat lintasan 2024 pada semua lead time mencapai rekor terendah; galat intensitas terus menurun perlahan dan penguatan cepat tetap sulit. Rata-rata lama sebagai pembanding: lintasan sekitar 160 km pada 24 jam dan 370 km pada 72 jam. Bukti hanya untuk Atlantik; belum diverifikasi untuk cekungan di sekitar Indonesia.",
"Cyclone track": "Lintasan siklon",
"Cyclone intensity (maximum wind)": "Intensitas siklon (angin maksimum)",
"Size (radius of winds)": "Ukuran (radius angin)",
"Storm rainfall": "Curah hujan akibat badai",
"The Hong Kong Observatory verifies its tropical cyclone track forecasts each year; in 2024 its average error was about 63 km at 24 h and about 307 km at 120 h.": "Hong Kong Observatory memverifikasi prakiraan lintasan siklon tropisnya setiap tahun; pada 2024 galat rata-ratanya sekitar 63 km pada 24 jam dan sekitar 307 km pada 120 jam.",
"Tropical cyclone forecasts (AI)": "Prakiraan siklon tropis (AI)",
"Evidence mostly for NHC basins.": "Bukti sebagian besar untuk cekungan NHC.",
"DeepMind WeatherNext Cyclones: about 24 h average lead-time gain on 2023-2025 storms, run alongside NHC in 2025. Limits: a model trained without Category 3-5 storms could not forecast unseen Category 5 storms; AI models tend to underpredict intensity of the strongest storms.": "DeepMind WeatherNext Cyclones: keunggulan lead time rata-rata sekitar 24 jam pada badai 2023-2025, dijalankan berdampingan dengan NHC pada 2025. Keterbatasan: model yang dilatih tanpa badai Kategori 3-5 tidak dapat memprakirakan badai Kategori 5 yang belum pernah dilihat; model AI cenderung meremehkan intensitas badai terkuat.",
"Cyclone intensity": "Intensitas siklon",
"Size and shape of the storm": "Ukuran dan bentuk badai",
"Google DeepMind worked with the US National Hurricane Center in the 2025 season, and says its cyclone model helped the Center anticipate Hurricane Melissa's rapid intensification before the Jamaica landfall (company claim).": "Google DeepMind bekerja sama dengan US National Hurricane Center pada musim 2025, dan menyatakan model siklonnya membantu pusat itu mengantisipasi penguatan cepat Badai Melissa sebelum badai mendarat di Jamaika (klaim perusahaan).",
"Season onset, cessation and dry-spell forecasts": "Prakiraan awal dan akhir musim serta periode kering",
"Skill varies by region.": "Skill bervariasi menurut wilayah.",
"Indonesian study (Indramayu, Bone): ensemble seasonal rainfall and dry-spell frequency verified with ROC; using an optimal probability threshold raised skill 5-17% (first dry-season planting) and 3-24% (second). It covers seasonal rain amount and long dry spells, not onset dates directly.": "Studi Indonesia (Indramayu, Bone): curah hujan musiman ensemble dan frekuensi periode kering diverifikasi dengan ROC; penggunaan ambang probabilitas optimal meningkatkan skill 5-17% (tanam pertama musim kemarau) dan 3-24% (tanam kedua). Studi ini mencakup jumlah hujan musiman dan periode kering panjang, bukan tanggal awal musim secara langsung.",
"Rainy-season onset date": "Tanggal awal musim hujan",
"Rainy-season end (cessation) date": "Tanggal akhir musim hujan",
"Dry-spell length and frequency": "Panjang dan frekuensi periode kering",
"Seasonal rainfall amount": "Jumlah curah hujan musiman",
"Closest example found: Ethiopia's Digital AgroClimate Advisory Platform (EDACaP) combines seasonal climate forecasts and crop modelling and delivers advisories to farmers by phone and web. The sources seen do not confirm onset or cessation advisories specifically.": "Contoh terdekat yang ditemukan: Digital AgroClimate Advisory Platform (EDACaP) Ethiopia memadukan prakiraan iklim musiman dan pemodelan tanaman, dan menyampaikan advisori kepada petani melalui telepon dan web. Sumber yang dilihat tidak mengonfirmasi advisori awal atau akhir musim secara khusus.",
"Subseasonal (S2S) hazard outlooks": "Outlook bahaya submusiman (S2S)",
"Few services, no common standard.": "Sedikit layanan, tanpa standar bersama.",
"S2S models give probabilities of some large-scale extremes weeks ahead: for the 2010 Russian heat wave, skill up to 3 weeks. European summer warm extremes were more predictable at 3-4 weeks than average conditions. Extreme rain skill over Europe is higher in winter than summer. No Indonesia-specific hazard verification found.": "Model S2S memberikan probabilitas beberapa ekstrem skala besar beberapa minggu sebelumnya: untuk gelombang panas Rusia 2010, skill hingga 3 minggu. Ekstrem hangat musim panas Eropa lebih dapat diprediksi pada 3-4 minggu dibanding kondisi rata-rata. Skill hujan ekstrem di Eropa lebih tinggi pada musim dingin daripada musim panas. Verifikasi bahaya khusus Indonesia tidak ditemukan.",
"Probability of heatwave conditions (weekly mean temperature)": "Probabilitas kondisi gelombang panas (suhu rata-rata mingguan)",
"Probability of extreme weekly rainfall": "Probabilitas curah hujan mingguan ekstrem",
"Probability of a cold spell": "Probabilitas periode dingin",
"Research example, not an operational service: Korhonen and Gregow (EGU 2026) are building forecast and alert logic for extended-range heatwaves from ECMWF ensembles, using 5-day mean temperature thresholds.": "Contoh riset, bukan layanan operasional: Korhonen dan Gregow (EGU 2026) sedang menyusun logika prakiraan dan peringatan untuk gelombang panas extended-range dari ensemble ECMWF, menggunakan ambang suhu rata-rata 5 hari.",
"Catastrophe modelling": "Pemodelan katastrofe",
"Probability of loss, not a forecast for a date; climate-conditioned versions not mature.": "Probabilitas kerugian, bukan prakiraan untuk suatu tanggal; versi berbasis kondisi iklim belum matang.",
"Validation is thin and public evidence shows wide disagreement. In a Chile case three vendor models gave 250-year loss estimates differing by up to 60%. For US flood, Verisk, Moody's RMS and KatRisk were within 4% of historical NFIP losses while Karen Clark was about 13 times lower and First Street about twice as high. No tropical Asia validation found.": "Validasi masih terbatas dan bukti publik menunjukkan perbedaan yang lebar. Pada kasus Chili, tiga model vendor memberi estimasi kerugian 250 tahunan yang berbeda hingga 60%. Untuk banjir AS, Verisk, Moody's RMS, dan KatRisk berada dalam 4% dari kerugian NFIP historis, sedangkan Karen Clark sekitar 13 kali lebih rendah dan First Street sekitar dua kali lebih tinggi. Validasi untuk Asia tropis tidak ditemukan.",
"Average annual loss": "Kerugian tahunan rata-rata",
"Loss for a given return period (for example 1-in-250 years)": "Kerugian untuk periode ulang tertentu (misalnya 1 dalam 250 tahun)",
"Event loss estimate": "Estimasi kerugian kejadian",
"Verisk estimated insured industry losses from Hurricane Milton (2024) at US$30 billion to US$50 billion for onshore property.": "Verisk memperkirakan kerugian industri yang diasuransikan akibat Badai Milton (2024) sebesar US$30 miliar hingga US$50 miliar untuk properti di darat.",
"Research example: Eberenz, Luethi and Bresch (2021) calibrated tropical cyclone impact functions in the open-source CLIMADA platform at 10 km worldwide and used the Philippines as an event-level case study; a single function calibrated for the USA biased simulated damages by up to a factor of 36 in the north-west Pacific.": "Contoh riset: Eberenz, Luethi, dan Bresch (2021) mengkalibrasi fungsi dampak siklon tropis pada platform sumber terbuka CLIMADA pada 10 km di seluruh dunia dan menggunakan Filipina sebagai studi kasus tingkat kejadian; satu fungsi yang dikalibrasi untuk AS membiaskan simulasi kerusakan hingga faktor 36 di Pasifik barat laut.",
"Regional/synoptic rain-bearing system forecasts": "Prakiraan sistem pembawa hujan regional/sinoptik",
"Used by regional weather services; the examples here are from Southeast Asia only.": "Digunakan layanan cuaca regional; contoh di sini hanya dari Asia Tenggara.",
"Cold-surge strength (lower-level northerly wind)": "Kekuatan seruakan dingin (angin utara lapisan bawah)",
"Heavy-rain probability over Borneo, Peninsular Malaysia and the South China Sea coast": "Probabilitas hujan lebat di atas Borneo, Semenanjung Malaysia, dan pesisir Laut Cina Selatan",
"Presence and position of a Borneo vortex (low-level circulation)": "Keberadaan dan posisi vorteks Borneo (sirkulasi lapisan bawah)",
"After MetMalaysia forecast a monsoon surge in December 2021 and January 2022, Malaysia's disaster agency NADMA ordered its disaster control centres in Sabah and Sarawak to prepare for floods.": "Setelah MetMalaysia memprakirakan seruakan monsun pada Desember 2021 dan Januari 2022, badan penanggulangan bencana Malaysia NADMA memerintahkan pusat pengendalian bencananya di Sabah dan Sarawak bersiap menghadapi banjir.",
"Subseasonal (S2S) rain and temperature outlooks": "Outlook curah hujan dan suhu submusiman (S2S)",
"Modest skill in the tropics.": "Skill sedang di wilayah tropis.",
"A multimodel week 3-4 system showed moderate rain skill over many tropical land regions including Southeast Asia, with gains over single models over Indonesia. ECMWF reforecasts for East Nusa Tenggara: anomaly correlation peaks at weeks 2-3 in Jan-Feb, week 6 not significant (conference poster, not peer reviewed). Treat rain skill over Indonesia as modest.": "Sistem multimodel minggu ke-3-4 menunjukkan skill hujan sedang di banyak daratan tropis termasuk Asia Tenggara, dengan peningkatan dibanding model tunggal di Indonesia. Reforecast ECMWF untuk Nusa Tenggara Timur: korelasi anomali memuncak pada minggu ke-2-3 pada Januari-Februari, minggu ke-6 tidak signifikan (poster konferensi, belum ditelaah sejawat). Skill hujan di Indonesia sebaiknya dianggap sedang.",
"Weekly rainfall anomaly, tercile probabilities": "Anomali curah hujan mingguan, probabilitas tersil",
"Weekly 2 m temperature anomaly, tercile probabilities": "Anomali suhu 2 m mingguan, probabilitas tersil",
"The US NOAA Climate Prediction Center issues operational week 3-4 temperature and precipitation outlooks, which began as experimental products in 2015.": "US NOAA Climate Prediction Center menerbitkan outlook suhu dan presipitasi minggu ke-3-4 secara operasional, yang dimulai sebagai produk eksperimental pada 2015.",
"Soil moisture and land-surface conditions": "Kelembapan tanah dan kondisi permukaan lahan",
"Monitoring is routine; use as a tropical S2S predictor is still being tested.": "Pemantauan sudah rutin; penggunaannya sebagai prediktor S2S tropis masih diuji.",
"CESM2 subseasonal experiments (US): land initialisation gives 91 ± 3% of root-zone soil moisture forecast skill, mostly from soil moisture memory. Sri Lanka: soil moisture initialisation adds streamflow skill at the monthly timescale, up to 2 months.": "Eksperimen submusiman CESM2 (AS): inisialisasi lahan memberi 91 ± 3% skill prakiraan kelembapan tanah zona akar, terutama dari memori kelembapan tanah. Sri Lanka: inisialisasi kelembapan tanah menambah skill aliran sungai pada skala bulanan, hingga 2 bulan.",
"Root-zone soil moisture": "Kelembapan tanah zona akar",
"Evapotranspiration": "Evapotranspirasi",
"Monthly streamflow": "Aliran sungai bulanan",
"NOAA runs the North American Land Data Assimilation System (NLDAS), whose land surface model soil moisture is among the datasets used to inform the US Drought Monitor.": "NOAA menjalankan North American Land Data Assimilation System (NLDAS), yang kelembapan tanah model permukaan lahannya termasuk dataset untuk menyusun US Drought Monitor.",
"Downscaled seasonal forecasts": "Prakiraan musiman hasil downscaling",
"Dynamical downscaling less common.": "Downscaling dinamis lebih jarang.",
"NMME over Indonesia: good skill in the monsoonal region, modest in the equatorial region, very low in the third; skill drops after about 4 months lead, and the dry season is better than the rainy season. SEAS5 in Java: bias correction improved scores mainly for the first 2 lead months.": "NMME di Indonesia: skill baik di wilayah monsun, sedang di wilayah ekuator, dan sangat rendah di wilayah ketiga; skill turun setelah lead time sekitar 4 bulan, dan musim kemarau lebih baik daripada musim hujan. SEAS5 di Jawa: koreksi bias meningkatkan skor terutama pada 2 bulan lead pertama.",
"Monthly and seasonal rainfall, tercile probabilities": "Curah hujan bulanan dan musiman, probabilitas tersil",
"Seasonal mean temperature anomaly": "Anomali suhu rata-rata musiman",
"Rainy-season rainfall total": "Total curah hujan musim hujan",
"The IGAD Climate Prediction and Applications Centre (ICPAC) offers a seasonal rainfall forecast Maproom where a user selects a grid cell to see downscaled forecast information for that location; the system was launched in 2019 with CCAFS and IRI.": "IGAD Climate Prediction and Applications Centre (ICPAC) menyediakan Maproom prakiraan curah hujan musiman tempat pengguna memilih sel grid untuk melihat informasi prakiraan downscaled bagi lokasi tersebut; sistem ini diluncurkan pada 2019 bersama CCAFS dan IRI.",
"Catastrophe models conditioned on near-term climate": "Model katastrofe yang dikondisikan iklim jangka dekat",
"Few validated examples.": "Sedikit contoh tervalidasi.",
"No independent skill figure. Vendor and industry material only: a climate-conditioned hurricane model raised US average annual loss about 20% versus historical rates (conference abstract); a Reask/LGT backtest of seasonally conditioned event sets over 1985-2024 beat a static benchmark in simulated reinsurance pricing (industry write-up). No tropical Asia example.": "Tidak ada angka skill independen. Hanya materi vendor dan industri: model badai berbasis kondisi iklim menaikkan kerugian tahunan rata-rata AS sekitar 20% dibanding laju historis (abstrak konferensi); backtest Reask/LGT atas event set bersyarat musiman 1985-2024 mengungguli tolok ukur statis dalam simulasi penetapan harga reasuransi (tulisan industri). Tidak ada contoh Asia tropis.",
"Tropical cyclone landfall rate over the next 5 years": "Laju pendaratan siklon tropis dalam 5 tahun ke depan",
"Expected loss conditioned on warm sea-surface temperature": "Kerugian yang diharapkan bersyarat suhu permukaan laut hangat",
"Hazard event frequency for risk pricing": "Frekuensi kejadian bahaya untuk penetapan harga risiko",
"Risk Management Solutions (now part of Moody's) has offered a medium-term rate since 2006, a rolling 5-year hurricane frequency forecast from 13 statistical models that use sea-surface temperature and other inputs.": "Risk Management Solutions (kini bagian dari Moody's) menawarkan medium-term rate sejak 2006, prakiraan frekuensi badai bergulir 5 tahun dari 13 model statistik yang menggunakan suhu permukaan laut dan masukan lain.",
"Marine heatwave and ocean-state forecasts": "Prakiraan gelombang panas laut dan kondisi laut",
"Few centres; not routine for Indonesia.": "Sedikit pusat; belum rutin untuk Indonesia.",
"Six seasonal systems, 1991-2020: significant skill everywhere out to about 2 months; at 3-6 months in large areas; at 10.5 months only in parts of the eastern tropical Pacific, Indian Ocean and Indo-Pacific. Skill is highest in the tropics and poor in the Southern Ocean and western boundary currents.": "Enam sistem musiman, 1991-2020: skill signifikan di mana-mana hingga sekitar 2 bulan; pada 3-6 bulan di wilayah luas; pada 10,5 bulan hanya di sebagian Pasifik tropis timur, Samudra Hindia, dan Indo-Pasifik. Skill tertinggi di wilayah tropis dan buruk di Samudra Selatan dan arus batas barat.",
"Sea-surface and subsurface temperature anomaly": "Anomali suhu permukaan dan bawah permukaan laut",
"Marine heatwave occurrence and category": "Kejadian dan kategori gelombang panas laut",
"Probability of exceeding the 90th-percentile temperature": "Probabilitas melampaui suhu persentil ke-90",
"Australia's Bureau of Meteorology and CSIRO run operational marine heatwave category and probability forecasts from the ACCESS-S2 seasonal model, updated three times weekly.": "Bureau of Meteorology dan CSIRO Australia menjalankan prakiraan kategori dan probabilitas gelombang panas laut operasional dari model musiman ACCESS-S2, diperbarui tiga kali seminggu.",
"Updated baselines, trend-adjusted climatology": "Baseline yang diperbarui, klimatologi terkoreksi tren",
"Simple; rarely used in the tropics.": "Sederhana; jarang digunakan di wilayah tropis.",
"The US Climate Prediction Center says trend can beat ENSO as a seasonal temperature predictor. Scoring week 3-4 forecasts against the fixed 30-year normal can inflate skill; against a sliding 20-year climate, much of the apparent skill is the trend. All US evidence; no tropical or Indonesian test found.": "US Climate Prediction Center menyatakan tren dapat mengalahkan ENSO sebagai prediktor suhu musiman. Menilai prakiraan minggu ke-3-4 terhadap normal 30 tahun yang tetap dapat menggelembungkan skill; terhadap iklim 20 tahun yang bergulir, sebagian besar skill yang tampak ternyata adalah tren. Semua bukti dari AS; uji untuk wilayah tropis atau Indonesia tidak ditemukan.",
"Trend-adjusted expected temperature": "Suhu yang diharapkan terkoreksi tren",
"Updated rainfall normals": "Normal curah hujan yang diperbarui",
"Probability of exceeding the updated normal": "Probabilitas melampaui normal yang diperbarui",
"Research example: ETH Zurich researchers (Kapphan and colleagues, 2012) showed that weather insurance contracts priced on unadjusted historical data can leave insurers with smaller profits or substantial losses when the weather distribution has shifted.": "Contoh riset: peneliti ETH Zurich (Kapphan dan rekan, 2012) menunjukkan bahwa kontrak asuransi cuaca yang dihargai berdasarkan data historis tanpa penyesuaian dapat membuat penanggung memperoleh laba lebih kecil atau rugi besar ketika distribusi cuaca telah bergeser.",
"AI subseasonal (S2S) forecasts": "Prakiraan submusiman (S2S) AI",
"Early trials, limited verification.": "Uji coba awal, verifikasi terbatas.",
"FuXi-S2S beat the ECMWF S2S model for total rain and OLR, was slightly worse for 2 m temperature, and extended skilful MJO prediction from 30 to 36 days (global, scored against ERA5). In the 2025-26 AI Weather Quest, ECMWF IFS was best for temperature at weeks 3-4 and FuXi-S2S had the highest central rain score (preprint). Google's published blog gives no subseasonal evaluation of NeuralGCM; the only use found at this range is the HCWF Initiative's India monsoon-onset forecast with a 30-day lead (see item 16; self-reported). None verified for Indonesia.": "FuXi-S2S mengungguli model S2S ECMWF untuk total hujan dan OLR, sedikit lebih buruk untuk suhu 2 m, dan memperpanjang prediksi MJO yang berskill dari 30 menjadi 36 hari (global, dinilai terhadap ERA5). Pada AI Weather Quest 2025-26, ECMWF IFS terbaik untuk suhu minggu ke-3-4 dan FuXi-S2S memiliki skor pusat hujan tertinggi (preprint). Blog Google yang diterbitkan tidak memuat evaluasi submusiman untuk NeuralGCM; satu-satunya penggunaan pada rentang ini yang ditemukan adalah prakiraan awal monsun India oleh HCWF Initiative dengan lead time 30 hari (lihat item 16; dilaporkan sendiri). Tidak ada yang diverifikasi untuk Indonesia.",
"Weekly rainfall": "Curah hujan mingguan",
"Weekly mean 2 m temperature": "Suhu 2 m rata-rata mingguan",
"MJO index": "Indeks MJO",
"ECMWF developed an AI subseasonal system, AIFS-SUBS, and runs the AI Weather Quest; a preprint reports it matching ECMWF's physics-based system in probabilistic skill for weeks 2-6. This is a trial, not a routine service.": "ECMWF mengembangkan sistem submusiman AI, AIFS-SUBS, dan menjalankan AI Weather Quest; sebuah preprint melaporkan sistem ini menyamai sistem berbasis fisika ECMWF dalam skill probabilistik untuk minggu ke-2-6. Ini uji coba, bukan layanan rutin.",
"Near-term downscaled projections": "Proyeksi downscaled jangka dekat",
"Signal small against variability.": "Sinyal kecil dibanding variabilitas.",
"No skill figure; the evidence is about signal against noise. Downscaled 2026-2035 rainfall for Hawai'i: natural variability will keep masking the forced climate-change signal. For monsoon regions, internal variability dominates uncertainty before about 2050.": "Tidak ada angka skill; buktinya tentang sinyal terhadap derau. Curah hujan downscaled 2026-2035 untuk Hawai'i: variabilitas alami akan terus menutupi sinyal perubahan iklim akibat pemaksaan (forcing). Untuk wilayah monsun, variabilitas internal mendominasi ketidakpastian sebelum sekitar 2050.",
"Temperature change, 5-20 years": "Perubahan suhu, 5-20 tahun",
"Rainfall change, 5-20 years": "Perubahan curah hujan, 5-20 tahun",
"Frequency of hot days": "Frekuensi hari panas",
"Closest example found: the NGFS five-year-horizon short-term scenarios for central banks and supervisors model compound hazards and cross-border supply-chain effects. They are not downscaled.": "Contoh terdekat yang ditemukan: skenario jangka pendek NGFS dengan horizon lima tahun untuk bank sentral dan pengawas memodelkan bahaya majemuk dan dampak rantai pasok lintas batas. Skenario ini tidak di-downscale.",
"Projected climate risk (hazard and exposure)": "Risiko iklim terproyeksi (bahaya dan eksposur)",
"Methods and data not standardised.": "Metode dan data belum terstandar.",
"No skill figure found. Risk combines hazard, exposure and vulnerability, each with its own uncertainty. Commercial climate risk metrics under-represent uncertainty, and one analysis (Aon) says financial decisions based on a single address are almost always misguided. Exposure data is often coarser than hazard grids.": "Angka skill tidak ditemukan. Risiko menggabungkan bahaya, eksposur, dan kerentanan, masing-masing dengan ketidakpastiannya sendiri. Metrik risiko iklim komersial kurang mencerminkan ketidakpastian, dan satu analisis (Aon) menyebut keputusan keuangan yang didasarkan pada satu alamat hampir selalu keliru. Data eksposur sering lebih kasar daripada grid bahaya.",
"Expected annual loss": "Kerugian tahunan yang diharapkan",
"Assets and population exposed to each hazard": "Aset dan penduduk yang terpapar setiap bahaya",
"Combined hazard, exposure and vulnerability risk score": "Skor risiko gabungan bahaya, eksposur, dan kerentanan",
"CLIMADA, the open-source risk platform from ETH Zurich, combines hazard, exposure and vulnerability. Bresch and Aznar-Siguan (2021) describe it, including its cost-benefit method for adaptation measures, and apply it to a tropical cyclone case study in the Caribbean.": "CLIMADA, platform risiko sumber terbuka dari ETH Zurich, menggabungkan bahaya, eksposur, dan kerentanan. Bresch dan Aznar-Siguan (2021) menjelaskannya, termasuk metode biaya-manfaat untuk langkah adaptasi, dan menerapkannya pada studi kasus siklon tropis di Karibia.",
"Vendor document: Jupiter Intelligence describes a major US bank that added physical climate risk data to its enterprise risk models and to TCFD-aligned disclosure. The bank is not named.": "Dokumen vendor: Jupiter Intelligence menjelaskan sebuah bank besar AS yang menambahkan data risiko iklim fisik ke model risiko perusahaannya dan ke pengungkapan selaras TCFD. Nama bank tidak disebutkan.",
"Downscaled projections": "Proyeksi downscaled",
"Methods differ; bias persists.": "Metode berbeda; bias tetap ada.",
"CORDEX-Southeast Asia (21 members): reasonable rain pattern but substantial wet bias; members from the same regional model share bias structure. Sumatra: raw CMIP6 underestimates rain, especially Dec-Feb and Sep-Nov; bias correction is needed.": "CORDEX-Southeast Asia (21 anggota): pola hujan cukup wajar tetapi bias basah yang besar; anggota dari model regional yang sama memiliki struktur bias yang serupa. Sumatra: CMIP6 mentah memperkirakan hujan terlalu rendah, terutama Des-Feb dan Sep-Nov; koreksi bias diperlukan.",
"Change in daily maximum and minimum temperature": "Perubahan suhu maksimum dan minimum harian",
"Change in daily rainfall": "Perubahan curah hujan harian",
"Change in rainfall seasonality": "Perubahan pola musiman curah hujan",
"The City of London Corporation used UK Climate Projections (UKCP18) in its climate risk assessment and built adaptation pathways for six priority risks.": "City of London Corporation menggunakan UK Climate Projections (UKCP18) dalam penilaian risiko iklimnya dan menyusun jalur adaptasi untuk enam risiko prioritas.",
"Projected hazard indices": "Indeks bahaya terproyeksi",
"Urban climate projections (city scale, 100 m)": "Proyeksi iklim perkotaan (skala kota, 100 m)",
"Heat and climate maps for a whole city at 100 m resolution, projected for each decade to 2100 under several scenarios.": "Peta panas dan iklim untuk seluruh kota pada resolusi 100 m, diproyeksikan untuk setiap dekade hingga 2100 dalam beberapa skenario.",
"City-specific services only; 100 m resolution over one metropolitan area.": "Hanya layanan khusus kota; resolusi 100 m untuk satu wilayah metropolitan.",
"No skill figure possible (projections cannot be verified against the future). The method is a physics-based urban boundary-layer model (UrbClim) that downscales large-scale climate information to a city and its surroundings at 100 m. Independent evaluation of these projections was not checked.": "Angka skill tidak mungkin diberikan (proyeksi tidak dapat diverifikasi terhadap masa depan). Metodenya adalah model lapisan batas atmosfer perkotaan berbasis fisika (UrbClim) yang men-downscale informasi iklim skala besar ke satu kota dan sekitarnya pada resolusi 100 m. Evaluasi independen atas proyeksi ini tidak diperiksa.",
"Heat stress indicators (34 in the PROVIDE dataset), including heatwave days and days above 25, 30 and 35 degrees C": "Indikator tekanan panas (34 indikator dalam dataset PROVIDE), termasuk hari gelombang panas dan hari di atas 25, 30, dan 35 derajat C",
"Urban heat island effect, day and night": "Efek pulau panas perkotaan, siang dan malam",
"Effect of five adaptation scenarios (Lisbon and Prague)": "Dampak lima skenario adaptasi (Lisbon dan Praha)",
"The PROVIDE dataset gives 100 m climate and heat stress information for each decade up to 2100 for 142 cities, under three scenarios, with ensemble median and 5th/95th percentile bounds.": "Dataset PROVIDE memberikan informasi iklim dan tekanan panas 100 m untuk setiap dekade hingga 2100 bagi 142 kota, dalam tiga skenario, dengan median ensemble serta batas persentil ke-5 dan ke-95.",
"DestinE Urban Heat produces 100 m maps of the metropolitan areas of Lisbon and Prague for the current climate, future projections and 5 adaptation scenarios. Its users include DG REGIO, the City of Prague and the Lisbon Metropolitan Area.": "DestinE Urban Heat menghasilkan peta 100 m untuk wilayah metropolitan Lisbon dan Praha untuk iklim saat ini, proyeksi masa depan, dan 5 skenario adaptasi. Penggunanya mencakup DG REGIO, Kota Praha dan Wilayah Metropolitan Lisbon.",
"ETCCDI-type indices. Southeast Asia context only.": "Tipe indeks ETCCDI. Hanya konteks Asia Tenggara.",
"No skill figure possible (projections cannot be verified against the future). Ensemble medians characterised historical precipitation extremes in Southeast Asia better than individual models; extremes are projected to increase over Indochina and the Maritime Continent. For compound wind and rain extremes, model uncertainty in rain falls from 73.9% to 42.7% over the century while scenario uncertainty rises from 20.3% to 55.0%.": "Angka skill tidak mungkin diberikan (proyeksi tidak dapat diverifikasi terhadap masa depan). Median ensemble menggambarkan ekstrem presipitasi historis di Asia Tenggara lebih baik daripada model individual; ekstrem diproyeksikan meningkat di Indochina dan Benua Maritim. Untuk ekstrem majemuk angin dan hujan, ketidakpastian model untuk hujan turun dari 73,9% menjadi 42,7% sepanjang abad, sementara ketidakpastian skenario naik dari 20,3% menjadi 55,0%.",
"Number of hot days and heatwave days": "Jumlah hari panas dan hari gelombang panas",
"Maximum 1-day and 5-day rainfall": "Hujan maksimum 1 hari dan 5 hari",
"Consecutive dry days": "Hari kering berturut-turut",
"The World Bank Climate Change Knowledge Portal provides CMIP6-based projections of heat waves, droughts and floods at country and subnational level, and World Bank country climate and development reports map each hazard to indices such as maximum 5-day precipitation.": "World Bank Climate Change Knowledge Portal menyediakan proyeksi berbasis CMIP6 untuk gelombang panas, kekeringan, dan banjir di tingkat negara dan subnasional, dan laporan country climate and development World Bank memetakan setiap bahaya ke indeks seperti presipitasi maksimum 5 hari.",
"Equatorial waves": "Gelombang ekuator",
"Wave-phase diagnostics are monitored; forecast use is still maturing.": "Diagnostik fase gelombang dipantau; penggunaan untuk prakiraan masih berkembang.",
"Skill falls quickly with lead time and differs by wave type. In NOAA's UFS tests Kelvin and mixed Rossby-gravity wave skill drops below 0.5 within about 2 days, while equatorial Rossby wave skill lasts about 4-6 days (presentations, not peer reviewed). A 2025 study over Australia put wind-based predictability at about 11 days for equatorial Rossby waves against 18 days for the MJO (conference abstract). Heavy rain in Southeast Asia is 2-4 times more likely in certain wave phases, as in item 34. No Indonesia-specific verification found.": "Skill turun cepat seiring lead time dan berbeda menurut jenis gelombang. Pada uji UFS NOAA, skill gelombang Kelvin dan Rossby-gravitasi campuran turun di bawah 0,5 dalam sekitar 2 hari, sedangkan skill gelombang Rossby ekuator bertahan sekitar 4-6 hari (presentasi, belum ditelaah sejawat). Studi 2025 di Australia memperkirakan prediktabilitas berbasis angin sekitar 11 hari untuk gelombang Rossby ekuator dibanding 18 hari untuk MJO (abstrak konferensi). Hujan lebat di Asia Tenggara 2-4 kali lebih mungkin pada fase gelombang tertentu, seperti pada item 34. Verifikasi khusus Indonesia tidak ditemukan.",
"Phase and amplitude of Kelvin, equatorial Rossby and mixed Rossby-gravity waves": "Fase dan amplitudo gelombang Kelvin, Rossby ekuator, dan Rossby-gravitasi campuran",
"Rainfall probability conditioned on wave phase": "Probabilitas hujan bersyarat fase gelombang",
"Lower-level wind (850 hPa zonal wind)": "Angin lapisan bawah (angin zonal 850 hPa)",
"BMKG's late August 2024 weekly outlook cited active Kelvin waves and equatorial Rossby waves, together with the MJO, as reasons for higher rainfall potential in Indonesia.": "Outlook mingguan BMKG akhir Agustus 2024 menyebut gelombang Kelvin dan Rossby ekuator yang aktif, bersama MJO, sebagai alasan potensi hujan lebih tinggi di Indonesia.",
"Weather regimes": "Rezim cuaca",
"Standard in Europe; less tested for Indonesian rain.": "Standar di Eropa; kurang diuji untuk hujan Indonesia.",
"Southeast Asia weather patterns (Met Office GloSea5): pattern-conditioned forecasts of high-impact weather gave a small but significant gain over direct forecasts (conference abstract). Heavy rain is 2-4 times more likely in Indonesia, Malaysia, Vietnam and the Philippines when conditioned on equatorial wave phase. The gain is modest.": "Pola cuaca Asia Tenggara (Met Office GloSea5): prakiraan cuaca berdampak tinggi yang dikondisikan pada pola memberi peningkatan kecil tetapi signifikan dibanding prakiraan langsung (abstrak konferensi). Hujan lebat 2-4 kali lebih mungkin di Indonesia, Malaysia, Vietnam, dan Filipina bila dikondisikan pada fase gelombang ekuator. Peningkatannya tidak besar.",
"Probability of each regime (large-scale circulation pattern)": "Probabilitas setiap rezim (pola sirkulasi skala besar)",
"Heavy-rain probability conditioned on regime or wave phase": "Probabilitas hujan lebat bersyarat rezim atau fase gelombang",
"Warm or cold spell likelihood conditioned on regime": "Kemungkinan periode hangat atau dingin bersyarat rezim",
"The UK Met Office assigns ensemble members to 30 weather patterns in its Decider tool. Coastal Decider is used by the Flood Forecasting Centre to support decisions on coastal flood risk.": "Met Office Inggris menetapkan anggota ensemble ke 30 pola cuaca dalam alat Decider-nya. Coastal Decider digunakan Flood Forecasting Centre untuk mendukung keputusan risiko banjir pesisir.",
"Multi-year risk conditioned on ENSO phase": "Risiko multitahun berdasarkan fase ENSO",
"Rain skill weak.": "Skill hujan lemah.",
"Multi-year predictions started from El Niño or La Niña show higher skill for temperature and precipitation than those from neutral years. In idealised experiments over 80% of the area has significant temperature skill for years 2-3 after El Niño against about 50% from neutral years; real hindcasts show the effect to a lesser extent. No fine-scale or Indonesian rain verification found.": "Prediksi multitahun yang dimulai dari El Niño atau La Niña menunjukkan skill suhu dan presipitasi lebih tinggi daripada yang dimulai dari tahun netral. Pada eksperimen yang diidealkan, lebih dari 80% wilayah memiliki skill suhu signifikan untuk tahun ke-2-3 setelah El Niño dibanding sekitar 50% dari tahun netral; hindcast nyata menunjukkan efek yang lebih kecil. Verifikasi hujan skala halus atau untuk Indonesia tidak ditemukan.",
"Multi-year temperature anomaly probability by ENSO phase": "Probabilitas anomali suhu multitahun menurut fase ENSO",
"Multi-year rainfall anomaly probability by ENSO phase": "Probabilitas anomali curah hujan multitahun menurut fase ENSO",
"Skill depends on season and phase. Grouped as one tropical intraseasonal family; equatorial waves are item 33.": "Skill bergantung pada musim dan fase. Dikelompokkan sebagai satu keluarga intramusiman tropis; gelombang ekuator adalah item 33.",
"In S2S models the OLR-based MJO index stays skilful (correlation above 0.6) for about 15-36 days in boreal winter, 5-10 days less in summer. The RMM index gives about 3 weeks (ACC above 0.5) against potential predictability of 6-7 weeks. The Maritime Continent barrier, where the MJO often weakens as it crosses the islands, costs about 10 days. ECMWF reached about 27 days (older study). No skill figure found for BSISO or for moisture-mode forecasts as such. Moisture modes are a way of classifying systems, not a forecast product: in 1984-2016 observations they are associated with about 45-75% of extreme 3-hourly rainfall events at 15-20 degrees N/S, where extreme means above the local 99th percentile and association means within 1,000 km of the system centre (diagnostic study, no forecast skill).": "Pada model S2S, indeks MJO berbasis OLR tetap berskill (korelasi di atas 0,6) selama sekitar 15-36 hari pada musim dingin boreal, 5-10 hari lebih sedikit pada musim panas. Indeks RMM memberi sekitar 3 minggu (ACC di atas 0,5) dibanding prediktabilitas potensial 6-7 minggu. Hambatan Benua Maritim, tempat MJO sering melemah saat melintasi kepulauan, mengurangi sekitar 10 hari. ECMWF mencapai sekitar 27 hari (studi lama). Angka skill untuk BSISO atau untuk prakiraan moisture mode tidak ditemukan. Moisture mode adalah cara mengklasifikasikan sistem, bukan produk prakiraan: pada pengamatan 1984-2016, moisture mode berkaitan dengan sekitar 45-75% kejadian hujan 3 jam ekstrem pada 15-20 derajat LU/LS, dengan ekstrem berarti di atas persentil ke-99 lokal dan keterkaitan berarti dalam 1.000 km dari pusat sistem (studi diagnostik, tanpa skill prakiraan).",
"MJO phase and amplitude (RMM and OLR-based indices)": "Fase dan amplitudo MJO (indeks RMM dan berbasis OLR)",
"BSISO phase and amplitude (boreal summer)": "Fase dan amplitudo BSISO (musim panas boreal)",
"Weekly rainfall anomaly linked to MJO phase": "Anomali curah hujan mingguan terkait fase MJO",
"Indonesia's BMKG tied the rise in rainfall potential in its late August 2024 weekly outlook to the MJO, expected in phase 3 over the Indian Ocean and phase 4 over Indonesia.": "BMKG Indonesia mengaitkan kenaikan potensi hujan dalam outlook mingguan akhir Agustus 2024 dengan MJO, yang diperkirakan berada di fase 3 di Samudra Hindia dan fase 4 di Indonesia.",
"Stratosphere and mid-latitude links": "Stratosfer dan keterkaitan lintang tengah",
"Little skill gain for Indonesia.": "Peningkatan skill kecil untuk Indonesia.",
"Skill for stratospheric events is generally limited to 1-2 weeks; weak and strong polar vortex events add surface skill 3-4 weeks later over the US, Russia and the Middle East but not Europe. For Indonesia the link runs through the QBO-MJO connection: MJO skill is higher in easterly QBO phases (see item 36).": "Skill untuk kejadian stratosfer umumnya terbatas pada 1-2 minggu; kejadian vorteks kutub lemah dan kuat menambah skill permukaan 3-4 minggu kemudian di AS, Rusia, dan Timur Tengah tetapi tidak di Eropa. Untuk Indonesia, kaitannya melalui hubungan QBO-MJO: skill MJO lebih tinggi pada fase QBO timuran (lihat item 36).",
"Polar vortex strength and sudden stratospheric warming occurrence": "Kekuatan vorteks kutub dan kejadian pemanasan stratosfer mendadak",
"Cold-spell likelihood in mid-latitudes": "Kemungkinan periode dingin di lintang tengah",
"QBO phase": "Fase QBO",
"The weather consultancy MetDesk gave Argus Media a 75% probability of a sudden stratospheric warming in a winter outlook, which it linked to temperatures 1-2 degrees C below normal in north-west Europe for energy markets.": "Konsultan cuaca MetDesk memberi Argus Media probabilitas 75% pemanasan stratosfer mendadak dalam outlook musim dingin, yang dikaitkannya dengan suhu 1-2 derajat C di bawah normal di Eropa barat laut untuk pasar energi.",
"Global climate models (CMIP)": "Model iklim global (CMIP)",
"Standard reference.": "Acuan standar.",
"27 CMIP6 models over Southeast Asia: most overestimate rain in Thailand, Cambodia and the maritime countries and underestimate it in Indonesia and Laos; the ensemble mean has limited skill. A benchmark found wet biases over Maritime Continent terrain; 19 of 32 models passed minimum rainfall criteria.": "27 model CMIP6 di Asia Tenggara: sebagian besar memperkirakan hujan terlalu tinggi di Thailand, Kamboja, dan negara maritim serta terlalu rendah di Indonesia dan Laos; rata-rata ensemble memiliki skill terbatas. Sebuah benchmark menemukan bias basah di atas medan Benua Maritim; 19 dari 32 model lolos kriteria hujan minimum.",
"Change in mean temperature": "Perubahan suhu rata-rata",
"Change in mean rainfall": "Perubahan curah hujan rata-rata",
"Change in sea-surface temperature": "Perubahan suhu permukaan laut",
"The Network for Greening the Financial System (NGFS) moved its Climate Impact Explorer, which covers 43 physical-risk indicators for central banks and supervisors, to ISIMIP3 and CMIP6 data.": "Network for Greening the Financial System (NGFS) memindahkan Climate Impact Explorer-nya, yang mencakup 43 indikator risiko fisik untuk bank sentral dan pengawas, ke data ISIMIP3 dan CMIP6.",
"ENSO and IOD outlooks": "Outlook ENSO dan IOD",
"Long-running operational outlooks.": "Outlook operasional yang sudah lama berjalan.",
"ENSO: skill of 12-17 months in recent studies (one coupled model had ACC above 0.7 at 12 months, older study). IOD: skill historically about one season; in four seasonal systems ACC of 0.6 or more held to 3-4 months, and the hit rate for events fell below 50% after about 2 months.": "ENSO: skill 12-17 bulan pada studi terbaru (satu model terkopel memiliki ACC di atas 0,7 pada 12 bulan, studi lama). IOD: skill secara historis sekitar satu musim; pada empat sistem musiman, ACC 0,6 atau lebih bertahan hingga 3-4 bulan, dan hit rate untuk kejadian turun di bawah 50% setelah sekitar 2 bulan.",
"Nino 3.4 sea-surface temperature anomaly (ENSO)": "Anomali suhu permukaan laut Nino 3.4 (ENSO)",
"Dipole Mode Index (IOD)": "Dipole Mode Index (IOD)",
"Seasonal rainfall tendency linked to ENSO and IOD": "Kecenderungan curah hujan musiman terkait ENSO dan IOD",
"BMKG's ten-day (dasarian) climate analysis reports ENSO and IOD indices next to its rainfall outlook; the early September 2026 issue gave an IOD index of +0.394 and a strongly positive ENSO trend.": "Analisis iklim dasarian BMKG melaporkan indeks ENSO dan IOD di samping outlook curah hujannya; edisi awal September 2026 mencantumkan indeks IOD +0,394 dan tren ENSO positif kuat.",
"Decadal predictions": "Prediksi dekadal",
"Skill limited to large regions.": "Skill terbatas pada wilayah luas.",
"High skill for surface temperature; with a larger ensemble, also significant skill for land rain and circulation (forecast years 2-9, mostly large scale). Regional rain skill at fine scale is not shown.": "Skill tinggi untuk suhu permukaan; dengan ensemble lebih besar, juga skill signifikan untuk hujan daratan dan sirkulasi (tahun prakiraan 2-9, sebagian besar skala besar). Skill hujan regional skala halus tidak ditunjukkan.",
"Annual mean temperature": "Suhu rata-rata tahunan",
"Multi-year rainfall anomaly (large regions)": "Anomali curah hujan multitahun (wilayah luas)",
"Probability that a year exceeds the previous record": "Probabilitas suatu tahun melampaui rekor sebelumnya",
"The WMO Global Annual to Decadal Climate Update, led by the UK Met Office as WMO Lead Centre, reported in its 2026-2035 edition an 86% chance that one year in 2026-2030 will exceed 2024 as the warmest on record.": "WMO Global Annual to Decadal Climate Update, dipimpin Met Office Inggris sebagai WMO Lead Centre, melaporkan dalam edisi 2026-2035 peluang 86% bahwa satu tahun pada 2026-2030 akan melampaui 2024 sebagai tahun terhangat yang tercatat.",
"Regional NWP (limited-area models)": "NWP regional (model area terbatas)",
"Routine; depends on domain and boundary data.": "Rutin; bergantung pada domain dan data batas.",
"Indonesia (BMKG, 34 stations, 24-hour rain, 2017-2020): WRF was the best reference model in 21% of monthly comparisons, behind IFS (37%) and GFS (22%), and the paper reports the best standard-deviation value for WRF. The figure counts how often a model ranked best, not an error value. WRF takes global model data as boundary conditions, so it inherits their errors; no verification of the gain from regional over global models for Indonesia was found in the sources seen.": "Indonesia (BMKG, 34 stasiun, hujan 24 jam, 2017-2020): WRF menjadi model referensi terbaik pada 21% perbandingan bulanan, di belakang IFS (37%) dan GFS (22%), dan makalah tersebut melaporkan nilai simpangan baku terbaik untuk WRF. Angka itu menghitung seberapa sering model berada di peringkat terbaik, bukan nilai galat. WRF memakai data model global sebagai kondisi batas sehingga mewarisi galatnya; verifikasi keuntungan model regional dibanding global untuk Indonesia tidak ditemukan pada sumber yang dilihat.",
"2 m temperature and humidity": "Suhu dan kelembapan 2 m",
"Indonesia's BMKG runs limited-area WRF models on global NWP data: WRF-DY (without assimilation), INANWP (with assimilation of its surface, upper-air and remote-sensing observations) and INACAWO (atmosphere-ocean coupled); its WRF 0.3 SEA forecast runs to +120 h at 3-hour resolution.": "BMKG Indonesia menjalankan model WRF area terbatas di atas data NWP global: WRF-DY (tanpa asimilasi), INANWP (dengan asimilasi pengamatan permukaan, udara atas, dan penginderaan jauh miliknya), dan INACAWO (terkopel atmosfer-laut); prakiraan WRF 0.3 SEA-nya berjalan hingga +120 jam dengan resolusi 3 jam.",
"Global NWP (medium-range, ensemble)": "NWP global (jangka menengah, ensemble)",
"Routine; weakest for tropical rain.": "Rutin; paling lemah untuk hujan tropis.",
"ECMWF's 2024 evaluation: for upper-air variables ECMWF has a clear lead among global centres; for surface variables some centres have overtaken it at shorter ranges. In the tropics ECMWF has the smallest wind error when verified against observations, but not always against each centre's own analysis. Indonesia (BMKG, 34 stations, 24-hour rain, 2017-2020): IFS was the best reference model most often (37% of monthly comparisons), ahead of GFS (22%), WRF (21%) and ARPEGE (20%); the figure counts how often a model ranked best, not an error value. Global models are known to miss Maritime Continent rainfall (convection-permitting ensembles do better there, see item 4).": "Evaluasi ECMWF 2024: untuk variabel lapisan atas, ECMWF unggul jelas di antara pusat global; untuk variabel permukaan, beberapa pusat telah melampauinya pada rentang lebih pendek. Di wilayah tropis, ECMWF memiliki galat angin terkecil bila diverifikasi terhadap pengamatan, tetapi tidak selalu terhadap analisis masing-masing pusat. Indonesia (BMKG, 34 stasiun, hujan 24 jam, 2017-2020): IFS paling sering menjadi model referensi terbaik (37% perbandingan bulanan), di depan GFS (22%), WRF (21%), dan ARPEGE (20%); angka itu menghitung seberapa sering model berada di peringkat terbaik, bukan nilai galat. Model global dikenal sering meleset dalam menangkap hujan Benua Maritim (ensemble convection-permitting lebih baik di sana, lihat item 4).",
"2 m temperature and 10 m wind speed and direction": "Suhu 2 m serta kecepatan dan arah angin 10 m",
"Ensemble probabilities of extremes": "Probabilitas ekstrem dari ensemble",
"Indonesia's BMKG uses global NWP from ECMWF (IFS HRES to +240 h, ENS to +360 h), NOAA/NCEP (GFS and GEFS to +384 h) and other centres, issued every 12 hours, to initialise and analyse its National Digital Forecast, and runs WRF limited-area models on top of them.": "BMKG Indonesia menggunakan NWP global dari ECMWF (IFS HRES hingga +240 jam, ENS hingga +360 jam), NOAA/NCEP (GFS dan GEFS hingga +384 jam), dan pusat lain, diterbitkan setiap 12 jam, untuk inisialisasi dan analisis National Digital Forecast-nya, serta menjalankan model area terbatas WRF di atasnya.",
"Established": "Mapan",
"Experimental": "Eksperimental",
"Evidence from Indonesia or Southeast Asia": "Bukti dari Indonesia atau Asia Tenggara",
"Evidence from other tropical regions": "Bukti dari wilayah tropis lain",
"Evidence from mid-latitude regions": "Bukti dari wilayah lintang tengah",
"Evidence from global studies": "Bukti dari studi global",
"No skill figure found": "Angka skill tidak ditemukan",
"Not verifiable: projection or loss model": "Tidak dapat diverifikasi: proyeksi atau model kerugian",
"Indonesia or Southeast Asia": "Indonesia atau Asia Tenggara",
"Other tropics (no Indonesian evidence)": "Tropis lain (tanpa bukti Indonesia)",
"Mid-latitude regions only": "Hanya wilayah lintang tengah",
"Global studies only": "Hanya studi global",
"Not verifiable (projection or loss model)": "Tidak dapat diverifikasi (proyeksi atau model kerugian)",
"Rainfall": "Curah hujan",
"Temperature and heat": "Suhu dan panas",
"Wind and storms": "Angin dan badai",
"Water and land": "Air dan lahan",
"Ocean": "Laut",
"Fire": "Kebakaran",
"Modes and indices": "Moda dan indeks",
"Losses and exposure": "Kerugian dan eksposur",
"Driver or method": "Pendorong atau metode",
"Product": "Produk",
"Planning horizon": "Horizon perencanaan",
"Spatial extent": "Cakupan spasial",
"Impact proximity": "Kedekatan dampak",
"Note": "Catatan",
"What it forecasts": "Yang diprakirakan",
"Reported skill and evidence": "Skill dan bukti yang dilaporkan",
"Who uses it": "Siapa yang memakainya",
"Existing products": "Produk yang tersedia",
"Sources": "Sumber",
"We found no use of this approach by another organisation.": "Kami tidak menemukan penggunaan pendekatan ini oleh organisasi lain.",
"Each figure is quoted for the metric, region and period its source used, so figures cannot be compared across approaches and say nothing about maturity. Posters, preprints and vendor material are marked as such.": "Setiap angka dikutip untuk metrik, wilayah, dan periode yang dipakai sumbernya, sehingga tidak dapat dibandingkan antar pendekatan dan tidak menyatakan kematangan. Poster, preprint, dan materi vendor diberi tanda.",
"No approaches match these filters. Try widening one of them.": "Tidak ada pendekatan yang sesuai dengan filter ini. Coba longgarkan salah satunya.",
"Select a sphere on the chart or an approach in the list to see what it forecasts and the evidence behind it. A ? marks a gap where no forecast product exists; select it to see why.": "Pilih sebuah bola pada bagan atau pendekatan pada daftar untuk melihat apa yang diprakirakannya dan bukti di baliknya. Tanda ? menandai celah tanpa produk prakiraan; pilih untuk melihat alasannya.",
"Sphere colour": "Warna bola",
"Shape": "Bentuk",
"Sphere colour: maturity": "Warna bola: kematangan",
"Sphere colour: skill evidence": "Warna bola: bukti skill",
"More keys": "Keterangan lain",
"● forecast product": "● produk prakiraan",
"◆ driver or method": "◆ pendorong atau metode",
"? gap with no product": "? celah tanpa produk",
"Symbol colour: main variable forecast": "Warna simbol: variabel utama yang diprakirakan",
"Legend ▾": "Legenda ▾",
"Legend ▸": "Legenda ▸",
"Planning horizon (log)": "Horizon perencanaan (log)",
"Spatial extent (log)": "Cakupan spasial (log)",
"1 h": "1 jam",
"1 d": "1 hari",
"1 wk": "1 mgg",
"1 mo": "1 bln",
"1 yr": "1 thn",
"10 yr": "10 thn",
"100 yr": "100 thn",
"1,000": "1.000",
"10,000 km": "10.000 km",
"Weather and hazards": "Cuaca dan bahaya",
"Socioeconomic": "Sosioekonomi",
"Impact": "Dampak",
"Switch on 3D for impact proximity · ": "Nyalakan 3D untuk kedekatan dampak · ",
"Drag to rotate · ": "Seret untuk memutar · ",
"Decision area": "Area keputusan",
"All": "Semua",
"Typical decisions": "Keputusan yang biasa diambil",
"Approaches to consider, shortest horizon first": "Pendekatan yang perlu dipertimbangkan, dari horizon terpendek",
"Back to decision area": "Kembali ke area keputusan",
"Klimatikal chose these approaches from the evidence in this finder. Match the planning horizon of your decision first, then check where the cited skill was measured. This is not a recommendation for a specific decision.": "Klimatikal memilih pendekatan ini dari bukti dalam pencari ini. Cocokkan dahulu horizon perencanaan keputusan Anda, lalu periksa di mana skill yang dikutip diukur. Ini bukan rekomendasi untuk keputusan tertentu.",
"Agriculture and food security": "Pertanian dan ketahanan pangan",
"Planting dates, buying inputs, irrigation and food-security planning.": "Waktu tanam, pembelian input, irigasi, dan perencanaan ketahanan pangan.",
"Disaster risk reduction and emergency response": "Pengurangan risiko bencana dan tanggap darurat",
"Preparedness, anticipatory action and pre-positioning of resources before an event, alongside official warnings.": "Kesiapsiagaan, tindakan antisipatif, dan penempatan sumber daya sebelum kejadian, mendampingi peringatan resmi.",
"Water resources and flood management": "Sumber daya air dan pengelolaan banjir",
"Reservoir and drainage operations, flood preparedness and water-supply planning.": "Operasi waduk dan drainase, kesiapsiagaan banjir, dan perencanaan pasokan air.",
"Energy and infrastructure operations": "Energi dan operasi infrastruktur",
"Operating schedules, demand and supply forecasting and maintenance planning.": "Jadwal operasi, prakiraan permintaan dan pasokan, dan perencanaan pemeliharaan.",
"Insurance, reinsurance and finance": "Asuransi, reasuransi, dan keuangan",
"Risk pricing, exposure accumulation and climate risk disclosure.": "Penetapan harga risiko, akumulasi eksposur, dan pengungkapan risiko iklim.",
"Long-term planning and adaptation": "Perencanaan jangka panjang dan adaptasi",
"Infrastructure investment, urban planning and adaptation strategy.": "Investasi infrastruktur, perencanaan kota, dan strategi adaptasi.",
"Health and outdoor work": "Kesehatan dan kerja luar ruang",
"Outdoor work scheduling, health-service readiness and heat-health planning.": "Penjadwalan kerja luar ruang, kesiapan layanan kesehatan, dan perencanaan menghadapi panas.",
"Marine and coastal operations": "Operasi laut dan pesisir",
"Shipping, fisheries and marine ecosystem management.": "Pelayaran, perikanan, dan pengelolaan ekosistem laut.",
"Glossary": "Daftar istilah",
"Anomaly correlation (ACC)": "Korelasi anomali (ACC)",
"Climatology": "Klimatologi",
"Reanalysis": "Reanalisis",
"Very short-range forecasts, up to a few hours ahead, that project the latest radar and satellite observations forward to show where rain is moving.": "Prakiraan jangka sangat pendek, hingga beberapa jam ke depan, yang memproyeksikan pengamatan radar dan satelit terbaru ke depan untuk menunjukkan ke mana hujan bergerak.",
"Weather models run at kilometre-scale grid spacing so that thunderstorms and heavy rain are simulated directly rather than approximated.": "Model cuaca dengan jarak grid skala kilometer sehingga badai petir dan hujan lebat disimulasikan secara langsung, bukan hanya diperkirakan secara kasar.",
"Statistical correction of a set of model runs so that forecasts at a station give reliable probabilities.": "Koreksi statistik atas sekumpulan hasil model agar prakiraan di suatu stasiun memberikan probabilitas yang andal.",
"Hydrological models that turn forecast rainfall into expected river flow and flood probability.": "Model hidrologi yang mengubah prakiraan hujan menjadi perkiraan aliran sungai dan probabilitas banjir.",
"Forecasts of the heat load on people, combining temperature, humidity, wind and sunshine.": "Prakiraan beban panas pada manusia, yang menggabungkan suhu, kelembapan, angin, dan sinar matahari.",
"Forecasts that describe what the weather may do, such as damage or disruption, rather than only what the weather will be.": "Prakiraan yang menjelaskan apa yang mungkin ditimbulkan cuaca, seperti kerusakan atau gangguan, bukan hanya bagaimana cuacanya.",
"Indices of how dry conditions are expected to get, and outlooks of what that means for crops and pasture.": "Indeks yang menunjukkan seberapa kering kondisi ke depan, dan prospek dampaknya bagi tanaman dan padang rumput.",
"Weather models that learn from past weather data with machine learning instead of solving the physical equations.": "Model cuaca yang belajar dari data cuaca masa lalu dengan pembelajaran mesin, bukan menyelesaikan persamaan fisika.",
"A rating of how easily vegetation will ignite and spread fire, calculated from weather and fuel moisture.": "Peringkat seberapa mudah vegetasi terbakar dan menyebarkan api, dihitung dari cuaca dan kelembapan bahan bakar.",
"Weather models that cover a limited region in finer detail than global models, using global model output at their edges.": "Model cuaca yang mencakup wilayah terbatas dengan detail lebih halus daripada model global, memakai keluaran model global di tepinya.",
"Track, intensity and size forecasts for tropical cyclones from physics-based weather models.": "Prakiraan lintasan, intensitas, dan ukuran siklon tropis dari model cuaca berbasis fisika.",
"Machine-learning models that forecast tropical cyclone track and intensity, run alongside physics-based forecasts.": "Model pembelajaran mesin yang memprakirakan lintasan dan intensitas siklon tropis, dijalankan berdampingan dengan prakiraan berbasis fisika.",
"Forecasts of when the rainy season starts and ends, and how long dry periods within it last.": "Prakiraan kapan musim hujan dimulai dan berakhir, serta berapa lama periode kering di dalamnya berlangsung.",
"Probabilities of hazards such as heatwaves or heavy rain, weeks ahead.": "Probabilitas bahaya seperti gelombang panas atau hujan lebat, beberapa minggu ke depan.",
"Physics-based weather models that cover the whole globe and provide the base forecasts for up to about two weeks ahead.": "Model cuaca berbasis fisika yang mencakup seluruh dunia dan menjadi prakiraan dasar hingga sekitar dua minggu ke depan.",
"Simulations of many possible disasters used to estimate how often losses of a given size occur, not to forecast a specific date.": "Simulasi banyak kemungkinan bencana untuk memperkirakan seberapa sering kerugian dengan besaran tertentu terjadi, bukan untuk memprakirakan tanggal tertentu.",
"Forecasts of regional and synoptic-scale weather systems that bring spells of heavy rain. The examples covered are from Southeast Asia: a low-level circulation near Borneo and surges of northerly wind across the South China Sea.": "Prakiraan sistem cuaca skala regional dan sinoptik yang membawa periode hujan lebat. Contoh yang dicakup berasal dari Asia Tenggara: sirkulasi lapisan bawah di sekitar Borneo dan seruakan angin utara melintasi Laut Cina Selatan.",
"Outlooks, weeks ahead, of whether rain or temperature is likely to be below, near or above normal.": "Outlook beberapa minggu ke depan tentang apakah hujan atau suhu cenderung di bawah, mendekati, atau di atas normal.",
"Estimates and forecasts of soil wetness, evaporation and streamflow, which carry the memory of past rain into the coming weeks.": "Estimasi dan prakiraan kebasahan tanah, penguapan, dan aliran sungai, yang membawa memori hujan lampau ke minggu-minggu mendatang.",
"Climate model forecasts for the coming months, refined to local scale, giving the chance of a wetter or drier season than normal.": "Prakiraan model iklim untuk beberapa bulan ke depan, diperhalus ke skala lokal, yang memberi peluang musim lebih basah atau lebih kering dari normal.",
"Catastrophe models adjusted for the current warm state of the oceans, so that expected losses reflect the next few years rather than the long-term average.": "Model katastrofe yang disesuaikan dengan kondisi hangat samudra saat ini, sehingga kerugian yang diharapkan mencerminkan beberapa tahun ke depan, bukan rata-rata jangka panjang.",
"Forecasts of unusually warm sea temperatures and other ocean conditions, weeks to months ahead.": "Prakiraan suhu laut yang luar biasa hangat dan kondisi laut lainnya, beberapa minggu hingga bulan ke depan.",
"Using a recent or trend-adjusted average, rather than an old 30-year average, as the reference for what is normal.": "Memakai rata-rata terbaru atau terkoreksi tren, bukan rata-rata 30 tahun yang lama, sebagai acuan tentang apa yang normal.",
"Machine-learning systems for forecasts weeks ahead, still at the trial stage.": "Sistem pembelajaran mesin untuk prakiraan beberapa minggu ke depan, yang masih pada tahap uji coba.",
"Climate projections for the next 5 to 20 years, refined to local scale.": "Proyeksi iklim untuk 5 hingga 20 tahun ke depan, diperhalus ke skala lokal.",
"Combines projected climate hazards with what is exposed and how vulnerable it is, to estimate future risk or loss.": "Menggabungkan bahaya iklim terproyeksi dengan apa yang terpapar dan seberapa rentan, untuk memperkirakan risiko atau kerugian di masa depan.",
"Long-term climate model projections refined to local scale for planning.": "Proyeksi model iklim jangka panjang yang diperhalus ke skala lokal untuk perencanaan.",
"Long-term projections summarised as practical indices, such as the number of hot days or the heaviest rain in 5 days.": "Proyeksi jangka panjang yang diringkas sebagai indeks praktis, seperti jumlah hari panas atau hujan terlebat dalam 5 hari.",
"Large-scale wave patterns along the equator that make rain more or less likely over days to a few weeks.": "Pola gelombang skala besar di sepanjang ekuator yang membuat hujan lebih atau kurang mungkin terjadi selama beberapa hari hingga beberapa minggu.",
"A small set of recurring large-scale weather patterns, used to group forecasts and judge the likelihood of rain or temperature extremes.": "Sekumpulan kecil pola cuaca skala besar yang berulang, dipakai untuk mengelompokkan prakiraan dan menilai kemungkinan hujan atau suhu ekstrem.",
"Risk estimates for the coming years, given whether the Pacific is in an El Niño or La Niña phase.": "Perkiraan risiko untuk beberapa tahun ke depan, bergantung pada apakah Pasifik berada pada fase El Niño atau La Niña.",
"Tropical rain patterns that evolve over weeks and shift rainfall from one region to another.": "Pola hujan tropis yang berkembang selama beberapa minggu dan menggeser hujan dari satu wilayah ke wilayah lain.",
"Links between the stratosphere and surface weather, mainly useful in mid-latitudes; the connection to Indonesia is indirect.": "Keterkaitan antara stratosfer dan cuaca permukaan, terutama berguna di lintang tengah; hubungannya dengan Indonesia tidak langsung.",
"The global climate models used in the latest assessments of long-term climate change.": "Model iklim global yang dipakai dalam penilaian terbaru tentang perubahan iklim jangka panjang.",
"Outlooks of two ocean-atmosphere patterns, El Niño-Southern Oscillation and the Indian Ocean Dipole, that influence year-to-year rainfall in Indonesia.": "Outlook dua pola laut-atmosfer, El Niño-Southern Oscillation dan Indian Ocean Dipole, yang memengaruhi curah hujan dari tahun ke tahun di Indonesia.",
"Forecasts of average climate for the next several years, started from the present state of the ocean.": "Prakiraan rata-rata iklim untuk beberapa tahun ke depan, dimulai dari kondisi samudra saat ini.",
"How closely forecast departures from normal match observed ones; 1 is perfect.": "Seberapa sesuai penyimpangan prakiraan dari normal dengan penyimpangan yang teramati; 1 berarti sempurna.",
"Boreal summer intraseasonal oscillation: the northern-summer counterpart of the MJO over Asia.": "Boreal summer intraseasonal oscillation: padanan MJO pada musim panas belahan bumi utara di atas Asia.",
"Coupled Model Intercomparison Project, phase 6: the set of global climate models used in the latest assessments.": "Coupled Model Intercomparison Project fase 6: kumpulan model iklim global yang dipakai dalam penilaian terbaru.",
"The long-term average weather for a place and time of year, often used as the reference forecast.": "Rata-rata cuaca jangka panjang untuk suatu tempat dan waktu dalam setahun, sering dipakai sebagai prakiraan acuan.",
"Continuous ranked probability skill score: skill of a probability forecast against a reference; 1 is perfect and 0 is no better than the reference.": "Continuous ranked probability skill score: skill prakiraan probabilistik terhadap suatu acuan; 1 berarti sempurna dan 0 berarti tidak lebih baik dari acuan.",
"Hindcast (reforecast)": "Hindcast (reforecast)",
"Synoptic scale": "Skala sinoptik",
"Weather systems about 1,000 km across that last for days, such as the highs, lows and fronts on a weather map.": "Sistem cuaca selebar sekitar 1.000 km yang bertahan berhari-hari, seperti tekanan tinggi, tekanan rendah, dan front pada peta cuaca.",
"A forecast model re-run over past years, to measure how skilful it would have been and to correct its biases.": "Model prakiraan yang dijalankan ulang untuk tahun-tahun lalu, untuk mengukur seberapa baik kinerjanya seandainya dipakai saat itu dan untuk mengoreksi biasnya.",
"Refining coarse model output to finer local detail.": "Memperhalus keluaran model yang kasar menjadi detail lokal yang lebih halus.",
"A set of forecasts started from slightly different conditions, used to estimate how uncertain the forecast is.": "Sekumpulan prakiraan yang dimulai dari kondisi yang sedikit berbeda, dipakai untuk memperkirakan seberapa pasti prakiraan itu.",
"El Niño-Southern Oscillation: year-to-year warming and cooling of the tropical Pacific that shifts rainfall around the world.": "El Niño-Southern Oscillation: pemanasan dan pendinginan Pasifik tropis dari tahun ke tahun yang menggeser hujan di seluruh dunia.",
"Fire Weather Index: a rating of fire danger from weather and fuel moisture.": "Fire Weather Index: peringkat bahaya kebakaran dari cuaca dan kelembapan bahan bakar.",
"Indian Ocean Dipole: the east-west difference in sea temperature across the Indian Ocean, which affects rainfall around it.": "Indian Ocean Dipole: perbedaan suhu laut timur-barat di Samudra Hindia, yang memengaruhi hujan di sekitarnya.",
"The islands and shallow seas of Indonesia, Malaysia, the Philippines and New Guinea.": "Kepulauan dan laut dangkal di Indonesia, Malaysia, Filipina, dan Pulau Papua (New Guinea).",
"Madden-Julian Oscillation: a tropical rain pattern that moves eastward around the globe over about 30 to 60 days.": "Madden-Julian Oscillation: pola hujan tropis yang bergerak ke timur mengelilingi bumi dalam sekitar 30 hingga 60 hari.",
"Numerical weather prediction: forecasts from physics-based computer models.": "Numerical weather prediction: prakiraan dari model komputer berbasis fisika.",
"Outgoing longwave radiation: heat radiated from the Earth to space; low values in the tropics indicate deep cloud.": "Outgoing longwave radiation: panas yang dipancarkan bumi ke luar angkasa; nilai rendah di wilayah tropis menunjukkan awan tebal yang menjulang tinggi.",
"Statistical correction of raw model output using past forecasts and observations.": "Koreksi statistik atas keluaran model mentah menggunakan prakiraan dan pengamatan masa lalu.",
"Quasi-biennial oscillation: stratospheric winds over the equator that reverse direction about every two years.": "Quasi-biennial oscillation: angin stratosfer di atas ekuator yang berbalik arah sekitar setiap dua tahun.",
"A consistent reconstruction of past weather from observations and a model.": "Rekonstruksi cuaca masa lalu yang konsisten dari pengamatan dan sebuah model.",
"Relative operating characteristic: shows how well a forecast separates events from non-events.": "Relative operating characteristic: menunjukkan seberapa baik prakiraan memisahkan kejadian dari bukan kejadian.",
"Sub-seasonal to seasonal: forecasts from about two weeks to several months ahead.": "Sub-seasonal to seasonal (submusiman hingga musiman): prakiraan dari sekitar dua minggu hingga beberapa bulan ke depan.",
"How much better a forecast is than a simple reference such as climatology or persistence.": "Seberapa jauh lebih baik suatu prakiraan dibanding acuan sederhana seperti klimatologi atau persistensi.",
"One of three equally likely categories: below, near or above normal.": "Salah satu dari tiga kategori yang peluangnya sama besar: di bawah, mendekati, atau di atas normal.",
"Wet bulb globe temperature: a heat-stress measure combining temperature, humidity, wind and sunshine.": "Wet bulb globe temperature: ukuran tekanan panas yang menggabungkan suhu, kelembapan, angin, dan sinar matahari.",
"drag to pan · scroll or pinch to zoom · select a sphere for details": "seret untuk menggeser · gulir atau cubit untuk memperbesar · pilih sebuah bola untuk detailnya",
"scroll or pinch to zoom · shift+drag to pan · select a sphere for details": "gulir atau cubit untuk memperbesar · shift+seret untuk menggeser · pilih sebuah bola untuk detailnya",
"None": "Tidak ada",
"Why is there no forecast for 10 days to 1 month below about 10 km?": "Mengapa tidak ada prakiraan untuk 10 hari hingga 1 bulan di bawah sekitar 10 km?",
"Why is there no forecast product for 10 days to 1 month at scales below about 10 km?": "Mengapa tidak ada produk prakiraan untuk 10 hari hingga 1 bulan pada skala di bawah sekitar 10 km?",
"Small features are the least predictable. In cloud-resolving simulations, small errors roughly double every 4 hours at storm scale, against about 40 hours at synoptic scale [1]. A storm-scale forecast therefore loses its detail within hours to a day or two.": "Fitur kecil adalah yang paling sulit diprediksi. Pada simulasi yang meresolusi awan, galat kecil kira-kira menjadi dua kali lipat setiap 4 jam pada skala badai, dibanding sekitar 40 jam pada skala sinoptik [1]. Karena itu, prakiraan skala badai kehilangan detailnya dalam hitungan jam hingga satu-dua hari.",
"Errors then spread upward to larger scales, which sets an intrinsic limit of about two weeks on forecasting individual weather systems, however fine the model [2].": "Galat kemudian merambat ke skala yang lebih besar, yang menetapkan batas intrinsik sekitar dua minggu untuk memprakirakan sistem cuaca individual, sehalus apa pun modelnya [2].",
"Beyond that, the skill that remains is found mainly in averaged quantities. A 2025 study of ECMWF subseasonal forecasts found that forecasts are often more precise than accurate (they show more detail than they can get right) when the grid is finer than the scales they can predict, and that spatial aggregation raises accuracy and extends predictable lead times [3]. Skill also falls from week 3 to week 4, and rainfall is the hardest variable [4].": "Selebihnya, skill yang tersisa terutama ada pada besaran rata-rata. Studi 2025 tentang prakiraan submusiman ECMWF menemukan bahwa prakiraan sering lebih presisi daripada akurat (menampilkan lebih banyak detail daripada yang dapat dibuat benar) bila grid lebih halus daripada skala yang dapat diprediksinya, dan bahwa agregasi spasial meningkatkan akurasi serta memperpanjang lead time yang dapat diprediksi [3]. Skill juga turun dari minggu ke-3 ke minggu ke-4, dan hujan adalah variabel tersulit [4].",
"Products do exist in this window at coarser scales: S2S hazard outlooks and S2S rain and temperature outlooks are gridded at 25-100 km, but their published skill is mostly for regional or large-area averages. A product for single sites or storms below about 10 km would have more precision than accuracy. Below 1 km, the only products found are two vendor forecasts that stop at 2 to 7 days (items 1 and 2). The marked area continues as an L-shape beyond 1 month, up to 100 years, for areas below about 1 km across. There, the only products found are city-wide maps at 100 m resolution (item 31), which cover areas of tens of kilometres, and none for single sites or neighbourhoods.": "Produk memang ada pada rentang ini pada skala yang lebih kasar: outlook bahaya S2S dan outlook curah hujan dan suhu S2S disajikan pada grid 25-100 km, tetapi skill yang dipublikasikan sebagian besar untuk rata-rata wilayah atau area luas. Produk untuk lokasi tunggal atau badai di bawah sekitar 10 km akan lebih presisi daripada akurat. Di bawah 1 km, satu-satunya produk yang ditemukan adalah dua prakiraan vendor yang berhenti pada 2 hingga 7 hari (item 1 dan 2). Area yang ditandai berlanjut berbentuk L melewati 1 bulan hingga 100 tahun, untuk wilayah dengan lebar di bawah sekitar 1 km. Di sana satu-satunya produk yang ditemukan adalah peta seluruh kota pada resolusi 100 m (item 31), yang mencakup wilayah puluhan kilometer, dan tidak ada untuk lokasi tunggal atau lingkungan permukiman.",
"This is Klimatikal's reading of the cited sources. It is not a proof that no skill exists for any local quantity at these lead times.": "Ini adalah pembacaan Klimatikal atas sumber yang dikutip. Ini bukan bukti bahwa tidak ada skill sama sekali untuk besaran lokal pada lead time ini."
};
function tr(s){return (LANG==='id'&&Object.prototype.hasOwnProperty.call(ID,s))?ID[s]:s;}
// planning horizon, spatial extent and impact proximity labels: units, decimal and thousands separators
function gloss(html){
  var tok=[];
  GLOSS.forEach(function(g){if(!g.t)return;
    html=html.replace(new RegExp('\\b'+g.t+'s?\\b'),function(m){tok.push('<abbr class="gl" title="'+esc(tr(g.d))+'">'+m+'</abbr>');return '\u0001'+(tok.length-1)+'\u0002';});});
  return html.replace(/\u0001(\d+)\u0002/g,function(_,i){return tok[+i];});
}
function renderGlossary(){
  var el=document.getElementById('glossary');
  var rows=GLOSS.map(function(g){return {n:tr(g.n),d:tr(g.d)};}).sort(function(a,b){return a.n.localeCompare(b.n,LANG);});
  el.innerHTML=rows.map(function(r){return '<div class="gt"><dt>'+esc(r.n)+'</dt><dd>'+esc(r.d)+'</dd></div>';}).join('');
}
function tl(s){if(LANG!=='id')return s;return String(s).replace(/(\d)\.(\d)/g,'$1,$2').replace(/(\d),(\d{3})/g,'$1.$2').replace(/\bh\b/g,'jam').replace(/\bd\b/g,'hari').replace(/\bwk\b/g,'mgg').replace(/\bmo\b/g,'bln').replace(/\byr\b/g,'thn').replace(/\bstation\b/g,'stasiun').replace(/\bmathematical\b/g,'matematis').replace(/\bphysical\b/g,'fisik').replace(/\bsocioeconomic\b/g,'sosioekonomi').replace(/ to /g,' hingga ');}


var PLAIN={
"Atmospheric transport and dispersion forecasts": "Forecasts of where smoke, haze, ash or an air mass will travel, calculated by running a particle model on top of weather-model winds.",
"Microscale (terrain-aware) forecasts": "Hyper-local forecasts of temperature, wind and rain type at about 90 m, made by refining a regional model with terrain data, for valleys, ridges, coasts and mountain passes.",
"Urban climate projections (city scale, 100 m)": "Heat and climate maps for a whole city at 100 m resolution, projected for each decade to 2100 under several scenarios.",
"Urban microclimate (street-level) forecasts": "Hyper-local forecasts of temperature, heat comfort, wind and surface flooding at street scale in cities.",
"Nowcasting (radar, satellite)": "Very short-range forecasts, up to a few hours ahead, that project the latest radar and satellite observations forward to show where rain is moving.",
"Convection-permitting models": "Weather models run at kilometre-scale grid spacing so that thunderstorms and heavy rain are simulated directly rather than approximated.",
"Ensemble post-processing": "Statistical correction of a set of model runs so that forecasts at a station give reliable probabilities.",
"Flood forecasting (hydrological)": "Hydrological models that turn forecast rainfall into expected river flow and flood probability.",
"Heat stress forecasts": "Forecasts of the heat load on people, combining temperature, humidity, wind and sunshine.",
"Impact-based forecasting": "Forecasts that describe what the weather may do, such as damage or disruption, rather than only what the weather will be.",
"Drought index and yield outlook": "Indices of how dry conditions are expected to get, and outlooks of what that means for crops and pasture.",
"AI weather models": "Weather models that learn from past weather data with machine learning instead of solving the physical equations.",
"Fire danger rating": "A rating of how easily vegetation will ignite and spread fire, calculated from weather and fuel moisture.",
"Regional NWP (limited-area models)": "Weather models that cover a limited region in finer detail than global models, using global model output at their edges.",
"Tropical cyclone forecasts (physics-based)": "Track, intensity and size forecasts for tropical cyclones from physics-based weather models.",
"Tropical cyclone forecasts (AI)": "Machine-learning models that forecast tropical cyclone track and intensity, run alongside physics-based forecasts.",
"Season onset, cessation and dry-spell forecasts": "Forecasts of when the rainy season starts and ends, and how long dry periods within it last.",
"Subseasonal (S2S) hazard outlooks": "Probabilities of hazards such as heatwaves or heavy rain, weeks ahead.",
"Global NWP (medium-range, ensemble)": "Physics-based weather models that cover the whole globe and provide the base forecasts for up to about two weeks ahead.",
"Catastrophe modelling": "Simulations of many possible disasters used to estimate how often losses of a given size occur, not to forecast a specific date.",
"Regional/synoptic rain-bearing system forecasts": "Forecasts of regional and synoptic-scale weather systems that bring spells of heavy rain. The examples covered are from Southeast Asia: a low-level circulation near Borneo and surges of northerly wind across the South China Sea.",
"Subseasonal (S2S) rain and temperature outlooks": "Outlooks, weeks ahead, of whether rain or temperature is likely to be below, near or above normal.",
"Soil moisture and land-surface conditions": "Estimates and forecasts of soil wetness, evaporation and streamflow, which carry the memory of past rain into the coming weeks.",
"Downscaled seasonal forecasts": "Climate model forecasts for the coming months, refined to local scale, giving the chance of a wetter or drier season than normal.",
"Catastrophe models conditioned on near-term climate": "Catastrophe models adjusted for the current warm state of the oceans, so that expected losses reflect the next few years rather than the long-term average.",
"Marine heatwave and ocean-state forecasts": "Forecasts of unusually warm sea temperatures and other ocean conditions, weeks to months ahead.",
"Updated baselines, trend-adjusted climatology": "Using a recent or trend-adjusted average, rather than an old 30-year average, as the reference for what is normal.",
"AI subseasonal (S2S) forecasts": "Machine-learning systems for forecasts weeks ahead, still at the trial stage.",
"Near-term downscaled projections": "Climate projections for the next 5 to 20 years, refined to local scale.",
"Projected climate risk (hazard and exposure)": "Combines projected climate hazards with what is exposed and how vulnerable it is, to estimate future risk or loss.",
"Downscaled projections": "Long-term climate model projections refined to local scale for planning.",
"Projected hazard indices": "Long-term projections summarised as practical indices, such as the number of hot days or the heaviest rain in 5 days.",
"Equatorial waves": "Large-scale wave patterns along the equator that make rain more or less likely over days to a few weeks.",
"Weather regimes": "A small set of recurring large-scale weather patterns, used to group forecasts and judge the likelihood of rain or temperature extremes.",
"Multi-year risk conditioned on ENSO phase": "Risk estimates for the coming years, given whether the Pacific is in an El Niño or La Niña phase.",
"Intraseasonal variability (MJO, BSISO, moisture mode)": "Tropical rain patterns that evolve over weeks and shift rainfall from one region to another.",
"Stratosphere and mid-latitude links": "Links between the stratosphere and surface weather, mainly useful in mid-latitudes; the connection to Indonesia is indirect.",
"Global climate models (CMIP)": "The global climate models used in the latest assessments of long-term climate change.",
"ENSO and IOD outlooks": "Outlooks of two ocean-atmosphere patterns, El Niño-Southern Oscillation and the Indian Ocean Dipole, that influence year-to-year rainfall in Indonesia.",
"Decadal predictions": "Forecasts of average climate for the next several years, started from the present state of the ocean."
};
var GLOSS=[
{
"n": "Anomaly correlation (ACC)",
"t": "ACC",
"d": "How closely forecast departures from normal match observed ones; 1 is perfect."
},
{
"n": "BSISO",
"t": "BSISO",
"d": "Boreal summer intraseasonal oscillation: the northern-summer counterpart of the MJO over Asia."
},
{
"n": "CMIP6",
"t": "CMIP6",
"d": "Coupled Model Intercomparison Project, phase 6: the set of global climate models used in the latest assessments."
},
{
"n": "Climatology",
"t": "",
"d": "The long-term average weather for a place and time of year, often used as the reference forecast."
},
{
"n": "CRPSS",
"t": "CRPSS",
"d": "Continuous ranked probability skill score: skill of a probability forecast against a reference; 1 is perfect and 0 is no better than the reference."
},
{
"n": "Hindcast (reforecast)",
"t": "(?:[Hh]indcast|[Rr]eforecast)",
"d": "A forecast model re-run over past years, to measure how skilful it would have been and to correct its biases."
},
{
"n": "Downscaling",
"t": "",
"d": "Refining coarse model output to finer local detail."
},
{
"n": "Ensemble",
"t": "",
"d": "A set of forecasts started from slightly different conditions, used to estimate how uncertain the forecast is."
},
{
"n": "ENSO",
"t": "ENSO",
"d": "El Niño-Southern Oscillation: year-to-year warming and cooling of the tropical Pacific that shifts rainfall around the world."
},
{
"n": "FWI",
"t": "FWI",
"d": "Fire Weather Index: a rating of fire danger from weather and fuel moisture."
},
{
"n": "IOD",
"t": "IOD",
"d": "Indian Ocean Dipole: the east-west difference in sea temperature across the Indian Ocean, which affects rainfall around it."
},
{
"n": "Maritime Continent",
"t": "",
"d": "The islands and shallow seas of Indonesia, Malaysia, the Philippines and New Guinea."
},
{
"n": "MJO",
"t": "MJO",
"d": "Madden-Julian Oscillation: a tropical rain pattern that moves eastward around the globe over about 30 to 60 days."
},
{
"n": "NWP",
"t": "NWP",
"d": "Numerical weather prediction: forecasts from physics-based computer models."
},
{
"n": "OLR",
"t": "OLR",
"d": "Outgoing longwave radiation: heat radiated from the Earth to space; low values in the tropics indicate deep cloud."
},
{
"n": "Post-processing",
"t": "",
"d": "Statistical correction of raw model output using past forecasts and observations."
},
{
"n": "QBO",
"t": "QBO",
"d": "Quasi-biennial oscillation: stratospheric winds over the equator that reverse direction about every two years."
},
{
"n": "Reanalysis",
"t": "reanalysis",
"d": "A consistent reconstruction of past weather from observations and a model."
},
{
"n": "ROC",
"t": "ROC",
"d": "Relative operating characteristic: shows how well a forecast separates events from non-events."
},
{
"n": "S2S",
"t": "S2S",
"d": "Sub-seasonal to seasonal: forecasts from about two weeks to several months ahead."
},
{
"n": "Skill",
"t": "",
"d": "How much better a forecast is than a simple reference such as climatology or persistence."
},
{
"n": "Synoptic scale",
"t": "[Ss]ynoptic",
"d": "Weather systems about 1,000 km across that last for days, such as the highs, lows and fronts on a weather map."
},
{
"n": "Catastrophe model",
"t": "",
"d": "A model that simulates many possible hazard events and the damage they cause, to estimate the probability and size of losses. It is not a forecast for a particular date."
},
{
"n": "Convection-permitting model",
"t": "",
"d": "A weather model with grid spacing of a few kilometres, fine enough to simulate thunderstorms directly instead of approximating them."
},
{
"n": "CORDEX",
"t": "CORDEX",
"d": "Coordinated Regional Climate Downscaling Experiment: regional climate model runs for different parts of the world, including Southeast Asia."
},
{
"n": "EMOS",
"t": "EMOS",
"d": "Ensemble model output statistics: a statistical method that turns ensemble output into a calibrated probability forecast using past forecasts and observations."
},
{
"n": "Equatorial waves",
"t": "",
"d": "Large-scale disturbances that travel along the equator (such as Kelvin and Rossby waves) and raise or lower rain chances over a region for days."
},
{
"n": "ERA5",
"t": "ERA5",
"d": "ECMWF's reanalysis of past weather, widely used to train and score forecast models."
},
{
"n": "GloFAS",
"t": "GloFAS",
"d": "Global Flood Awareness System: a global river-flow forecasting system run with ECMWF."
},
{
"n": "HRES / IFS",
"t": "(?:HRES|IFS)",
"d": "ECMWF's Integrated Forecasting System (IFS) and its high-resolution single forecast (HRES). GFS is the US equivalent global model."
},
{
"n": "HRRR",
"t": "HRRR",
"d": "High-Resolution Rapid Refresh: a US forecast model with about 3 km grid spacing, updated hourly."
},
{
"n": "Moisture mode",
"t": "",
"d": "A slowly evolving tropical disturbance driven mainly by changes in atmospheric moisture rather than by waves."
},
{
"n": "NHC",
"t": "NHC",
"d": "US National Hurricane Center."
},
{
"n": "NMME",
"t": "NMME",
"d": "North American Multi-Model Ensemble: seasonal forecast models from US and Canadian centres."
},
{
"n": "Nowcasting",
"t": "",
"d": "Very short-range forecasting, from minutes to a few hours, mostly by projecting radar and satellite observations forward."
},
{
"n": "RMM",
"t": "RMM",
"d": "Real-time Multivariate MJO index, a standard measure of MJO phase and strength."
},
{
"n": "SEAS5",
"t": "SEAS5",
"d": "ECMWF's fifth-generation seasonal forecast system."
},
{
"n": "SPI / SPEI",
"t": "(?:SPI|SPEI)",
"d": "Standardised Precipitation Index / Standardised Precipitation-Evapotranspiration Index: drought measures comparing recent rain (and, for SPEI, evaporation) with normal."
},
{
"n": "Weather regimes",
"t": "",
"d": "Recurring large-scale weather patterns that last from several days to weeks."
},
{
"n": "WRF",
"t": "WRF",
"d": "Weather Research and Forecasting model, a regional model widely used in Indonesia."
},
{
"n": "Tercile",
"t": "tercile",
"d": "One of three equally likely categories: below, near or above normal."
},
{
"n": "Human-centered forecast",
"t": "human-centered (?:weather )?forecast",
"d": "A forecast designed around what a decision-maker needs to know and can act on, rather than around the variables a model produces."
},
{
"n": "WBGT",
"t": "WBGT",
"d": "Wet bulb globe temperature: a heat-stress measure combining temperature, humidity, wind and sunshine."
}
];

/* ---------- decision areas: items are listed by name so they survive renumbering ---------- */
var SECT=[
{k:'agri',n:`Agriculture and food security`,d:`Planting dates, buying inputs, irrigation and food-security planning.`,items:['Season onset, cessation and dry-spell forecasts','Microscale (terrain-aware) forecasts','Downscaled seasonal forecasts','Drought index and yield outlook','Subseasonal (S2S) rain and temperature outlooks','Soil moisture and land-surface conditions','ENSO and IOD outlooks','Ensemble post-processing']},
{k:'drr',n:`Disaster risk reduction and emergency response`,d:`Preparedness, anticipatory action and pre-positioning of resources before an event, alongside official warnings.`,items:['Nowcasting (radar, satellite)','Convection-permitting models','Impact-based forecasting','Microscale (terrain-aware) forecasts','Flood forecasting (hydrological)','Tropical cyclone forecasts (physics-based)','Tropical cyclone forecasts (AI)','Regional/synoptic rain-bearing system forecasts','Fire danger rating','Atmospheric transport and dispersion forecasts','Subseasonal (S2S) hazard outlooks']},
{k:'water',n:`Water resources and flood management`,d:`Reservoir and drainage operations, flood preparedness and water-supply planning.`,items:['Flood forecasting (hydrological)','Convection-permitting models','Ensemble post-processing','Soil moisture and land-surface conditions','Subseasonal (S2S) rain and temperature outlooks','Downscaled seasonal forecasts','Season onset, cessation and dry-spell forecasts']},
{k:'energy',n:`Energy and infrastructure operations`,d:`Operating schedules, demand and supply forecasting and maintenance planning.`,items:['Nowcasting (radar, satellite)','Microscale (terrain-aware) forecasts','Regional NWP (limited-area models)','Global NWP (medium-range, ensemble)','Ensemble post-processing','Heat stress forecasts','Subseasonal (S2S) rain and temperature outlooks','Downscaled seasonal forecasts']},
{k:'finance',n:`Insurance, reinsurance and finance`,d:`Risk pricing, exposure accumulation and climate risk disclosure.`,items:['Catastrophe modelling','Catastrophe models conditioned on near-term climate','Updated baselines, trend-adjusted climatology','Multi-year risk conditioned on ENSO phase','Decadal predictions','Near-term downscaled projections','Projected climate risk (hazard and exposure)']},
{k:'plan',n:`Long-term planning and adaptation`,d:`Infrastructure investment, urban planning and adaptation strategy.`,items:['Urban microclimate (street-level) forecasts','Near-term downscaled projections','Global climate models (CMIP)','Downscaled projections','Urban climate projections (city scale, 100 m)','Projected hazard indices','Projected climate risk (hazard and exposure)','Decadal predictions']},
{k:'health',n:`Health and outdoor work`,d:`Outdoor work scheduling, health-service readiness and heat-health planning.`,items:['Nowcasting (radar, satellite)','Urban microclimate (street-level) forecasts','Heat stress forecasts','Atmospheric transport and dispersion forecasts','Urban climate projections (city scale, 100 m)','Impact-based forecasting','Subseasonal (S2S) hazard outlooks','Updated baselines, trend-adjusted climatology']},
{k:'marine',n:`Marine and coastal operations`,d:`Shipping, fisheries and marine ecosystem management.`,items:['Global NWP (medium-range, ensemble)','Microscale (terrain-aware) forecasts','Tropical cyclone forecasts (physics-based)','Regional/synoptic rain-bearing system forecasts','Marine heatwave and ocean-state forecasts','Downscaled seasonal forecasts','ENSO and IOD outlooks']}
];
SECT.forEach(function(g){g.items.forEach(function(nm){if(!ITEMS.some(function(it){return it.name===nm;}))throw new Error('Unknown item in decision area: '+nm);});});

/* ---------- gaps: zones of the chart with no product, explained on click ---------- */
var GAPS=[{gap:true,id:'g1',h:[240,730],s:[0.01,10],foot:{h:[730,876600],s:[0.01,1]},
 tip:`Why is there no forecast for 10 days to 1 month below about 10 km?`,
 title:`Why is there no forecast product for 10 days to 1 month at scales below about 10 km?`,
 paras:[
  `Small features are the least predictable. In cloud-resolving simulations, small errors roughly double every 4 hours at storm scale, against about 40 hours at synoptic scale [1]. A storm-scale forecast therefore loses its detail within hours to a day or two.`,
  `Errors then spread upward to larger scales, which sets an intrinsic limit of about two weeks on forecasting individual weather systems, however fine the model [2].`,
  `Beyond that, the skill that remains is found mainly in averaged quantities. A 2025 study of ECMWF subseasonal forecasts found that forecasts are often more precise than accurate (they show more detail than they can get right) when the grid is finer than the scales they can predict, and that spatial aggregation raises accuracy and extends predictable lead times [3]. Skill also falls from week 3 to week 4, and rainfall is the hardest variable [4].`,
  `Products do exist in this window at coarser scales: S2S hazard outlooks and S2S rain and temperature outlooks are gridded at 25-100 km, but their published skill is mostly for regional or large-area averages. A product for single sites or storms below about 10 km would have more precision than accuracy. Below 1 km, the only products found are two vendor forecasts that stop at 2 to 7 days (items 1 and 2). The marked area continues as an L-shape beyond 1 month, up to 100 years, for areas below about 1 km across. There, the only products found are city-wide maps at 100 m resolution (item 31), which cover areas of tens of kilometres, and none for single sites or neighbourhoods.`],
 note:`This is Klimatikal's reading of the cited sources. It is not a proof that no skill exists for any local quantity at these lead times.`,
 src:[[`1. Hohenegger and Schaer 2007, BAMS`,`https://doi.org/10.1175/BAMS-88-11-1783`],[`2. Zhang et al. 2019, J. Atmos. Sci.`,`https://doi.org/10.1175/JAS-D-18-0269.1`],[`3. Dunn-Sigouin et al. 2025, Climate Services`,`https://eprints.whiterose.ac.uk/id/eprint/232266/13/1-s2.0-S240588072500055X-main.pdf`],[`4. ECMWF, AI Weather Quest`,`https://www.ecmwf.int/node/29473`]]}];

/* ---------- geometry ---------- */
var AX={h:[-0.3,6],s:[-2,4.3]};
var DIM={x:2.0,y:1.8,z:2.0};
function nh(v){return (Math.log10(Math.max(v,0.5))-AX.h[0])/(AX.h[1]-AX.h[0]);}
function ns(v){return (Math.log10(Math.max(v,0.01))-AX.s[0])/(AX.s[1]-AX.s[0]);}
function widen(a,b,min){ if(b-a<min){var m=(a+b)/2;a=m-min/2;b=m+min/2;} return [a,b]; }
ITEMS.forEach(function(it){
  var x=widen(nh(it.h[0]),nh(it.h[1]),0.03), z=widen(ns(it.s[0]),ns(it.s[1]),0.03), y=widen(it.a[0]/10,it.a[1]/10,0.03);
  it.box={x0:(x[0]-0.5)*DIM.x,x1:(x[1]-0.5)*DIM.x,y0:(y[0]-0.5)*DIM.y,y1:(y[1]-0.5)*DIM.y,z0:-(z[1]-0.5)*DIM.z,z1:-(z[0]-0.5)*DIM.z};
  it.ctr=[(it.box.x0+it.box.x1)/2,(it.box.y0+it.box.y1)/2,(it.box.z0+it.box.z1)/2];
});
var EDGES=[[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]];
function corners(b){var o=[];for(var i=0;i<8;i++){o.push([(i&1)?b.x1:b.x0,(i&2)?b.y1:b.y0,(i&4)?b.z1:b.z0]);}return o;}

/* ---------- state ---------- */
var S={yaw:0,pitch:0,persp:0,zoom:1,px:0,py:0,sel:null,hov:null,color:'mat',fm:'all',fc:'all',iv:'all',view:'2d',sector:'all'};
var cv=document.getElementById('cv'), ctx=cv.getContext('2d'), wrap=document.getElementById('wrap'), tip=document.getElementById('tip');
var dpr=1, W=0, H=0, badges=[], raf=0, tween=null;

function size(){
  dpr=Math.min(window.devicePixelRatio||1,2);
  W=wrap.clientWidth; H=wrap.clientHeight;
  cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr);
  request();
}
function request(){ if(!raf){ raf=requestAnimationFrame(function(){raf=0;draw();}); } }
function pal(){ return {fg:'#e9edf7',mute:'#9fb7c9',grid:'rgba(139,190,178,0.40)',plane:'rgba(139,190,178,0.05)',gridfaint:'rgba(139,190,178,0.14)',hi:'#E6F9AF'}; }

function visible(it){
  if(it.gap) return true;
  if(S.fm!=='all' && it.m!==S.fm) return false;
  if(S.fc!=='all' && it.c.indexOf(S.fc)<0) return false;
  if(S.sector!=='all' && SECT.filter(function(g){return g.k===S.sector;})[0].items.indexOf(it.name)<0) return false;
  if(S.iv!=='all' && !it.vars.some(function(v){return v[0]===S.iv;})) return false;
  return true;
}
function colorOf(it){ return S.color==='mat'?MAT[it.m].c:COV[covOf(it)].c; }


/* ---------- weather symbols ---------- */
var GC={R:'#2B6CB0',T:'#E03131',W:'#0F766E',H:'#4C8C4A',O:'#0891B2',F:'#EA7A0C',C:'#7048E8',I:'#B7791F'};
// symbol and colour group by item name; an item without an entry falls back to its number
var SYM={
'Nowcasting (radar, satellite)':['radar','R'],'Convection-permitting models':['storm','R'],'Ensemble post-processing':['fan','T'],
'Flood forecasting (hydrological)':['flood','H'],'Heat stress forecasts':['thermo','T'],'Impact-based forecasting':['house','I'],
'Drought index and yield outlook':['dry','H'],'AI weather models':['nodes','C'],'Fire danger rating':['flame','F'],
'Tropical cyclone forecasts (physics-based)':['spiral','W'],'Tropical cyclone forecasts (AI)':['spiralnodes','W'],'Season onset, cessation and dry-spell forecasts':['sundrop','R'],
'Subseasonal (S2S) hazard outlooks':['warn','T'],'Catastrophe modelling':['dice','I'],'Regional/synoptic rain-bearing system forecasts':['windlines','W'],
'Subseasonal (S2S) rain and temperature outlooks':['bars3','R'],'Soil moisture and land-surface conditions':['soil','H'],'Downscaled seasonal forecasts':['grid','R'],
'Catastrophe models conditioned on near-term climate':['barsup','I'],'Marine heatwave and ocean-state forecasts':['waveup','O'],
'Updated baselines, trend-adjusted climatology':['baseline','T'],'AI subseasonal (S2S) forecasts':['nodes','R'],'Near-term downscaled projections':['cone','T'],
'Projected climate risk (hazard and exposure)':['skyline','I'],'Atmospheric transport and dispersion forecasts':['cloudarrow','F'],'Microscale (terrain-aware) forecasts':['finegrid','T'],'Urban climate projections (city scale, 100 m)':['thermo','T'],'Downscaled projections':['finegrid','T'],'Projected hazard indices':['gauge','T'],
'Equatorial waves':['wave','C'],'Weather regimes':['isobar','C'],'Multi-year risk conditioned on ENSO phase':['twophase','C'],
'Intraseasonal variability (MJO, BSISO, moisture mode)':['cloudarrow','C'],'Stratosphere and mid-latitude links':['vortex','C'],'Global climate models (CMIP)':['globe','T'],
'ENSO and IOD outlooks':['sunwave','C'],'Decadal predictions':['timeline','T'],'Global NWP (medium-range, ensemble)':['globe','W'],'Urban microclimate (street-level) forecasts':['skyline','T'],'Regional NWP (limited-area models)':['grid','W']
};
function symOf(it){var v=SYM[it.name];return v?{g:v[0],c:GC[v[1]]}:null;}
var GL={
radar:function(c){c.beginPath();c.arc(0,0,.9,0,6.29);c.moveTo(.45,0);c.arc(0,0,.45,0,6.29);c.moveTo(0,0);c.lineTo(.64,-.64);c.stroke();c.beginPath();c.arc(.4,.3,.12,0,6.29);c.fill();},
storm:function(c){cloud(c,-.2);c.beginPath();c.moveTo(.15,.2);c.lineTo(-.2,.65);c.lineTo(.08,.65);c.lineTo(-.15,1);c.stroke();},
fan:function(c){c.beginPath();[-.8,-.4,0,.4,.8].forEach(function(y){c.moveTo(-.9,0);c.lineTo(.9,y);});c.stroke();c.beginPath();c.arc(-.9,0,.12,0,6.29);c.fill();},
flood:function(c){drop(c,0,-.2,.5);wv(c,.45);wv(c,.85);},
thermo:function(c){c.beginPath();c.moveTo(-.22,.25);c.lineTo(-.22,-.7);c.arc(0,-.7,.22,Math.PI,0);c.lineTo(.22,.25);c.stroke();c.beginPath();c.arc(0,.55,.4,0,6.29);c.fill();c.beginPath();c.moveTo(.5,-.6);c.lineTo(.8,-.6);c.moveTo(.5,-.25);c.lineTo(.8,-.25);c.moveTo(.5,.1);c.lineTo(.8,.1);c.stroke();},
house:function(c){c.beginPath();c.moveTo(-.85,.05);c.lineTo(0,-.75);c.lineTo(.85,.05);c.moveTo(-.6,.0);c.lineTo(-.6,.8);c.lineTo(.6,.8);c.lineTo(.6,0);c.moveTo(-.12,.8);c.lineTo(-.12,.3);c.lineTo(.18,.3);c.lineTo(.18,.8);c.stroke();},
dry:function(c){c.beginPath();c.arc(0,-.4,.3,0,6.29);[0,1,2,3,4,5,6,7].forEach(function(i){var a=i*.785;c.moveTo(Math.cos(a)*.45,-.4+Math.sin(a)*.45);c.lineTo(Math.cos(a)*.62,-.4+Math.sin(a)*.62);});c.moveTo(-.9,.4);c.lineTo(-.4,.25);c.lineTo(0,.5);c.lineTo(.4,.2);c.lineTo(.9,.4);c.moveTo(0,.5);c.lineTo(.12,.95);c.moveTo(-.4,.25);c.lineTo(-.55,.7);c.stroke();},
nodes:function(c){var P=[[-.75,0],[.05,-.6],[.05,.6],[.8,0]];c.beginPath();c.moveTo(-.75,0);c.lineTo(.05,-.6);c.lineTo(.8,0);c.lineTo(.05,.6);c.lineTo(-.75,0);c.moveTo(.05,-.6);c.lineTo(.05,.6);c.stroke();P.forEach(function(p){c.beginPath();c.arc(p[0],p[1],.2,0,6.29);c.fill();});},
flame:function(c){c.beginPath();c.moveTo(0,-.95);c.bezierCurveTo(.2,-.5,.85,-.2,.6,.5);c.bezierCurveTo(.45,.95,-.45,.95,-.6,.45);c.bezierCurveTo(-.7,0,-.2,-.2,0,-.95);c.stroke();c.beginPath();c.moveTo(0,.1);c.bezierCurveTo(.25,.35,.3,.6,0,.7);c.bezierCurveTo(-.3,.6,-.25,.35,0,.1);c.stroke();},
spiral:function(c){spir(c,.95);},
spiralnodes:function(c){spir(c,.7);c.beginPath();c.arc(.8,-.8,.14,0,6.29);c.arc(-.8,.8,.14,0,6.29);c.fill();},
sundrop:function(c){c.beginPath();c.arc(-.3,-.3,.32,0,6.29);[0,1,2,3,4,5,6,7].forEach(function(i){var a=i*.785;c.moveTo(-.3+Math.cos(a)*.45,-.3+Math.sin(a)*.45);c.lineTo(-.3+Math.cos(a)*.65,-.3+Math.sin(a)*.65);});c.stroke();drop(c,.45,.35,.4);},
warn:function(c){c.beginPath();c.moveTo(0,-.85);c.lineTo(.9,.75);c.lineTo(-.9,.75);c.closePath();c.moveTo(0,-.15);c.lineTo(0,.3);c.stroke();c.beginPath();c.arc(0,.52,.08,0,6.29);c.fill();},
dice:function(c){rr(c,-.75,-.75,1.5,1.5,.2);c.stroke();[[-.35,-.35],[.35,.35],[0,0],[.35,-.35],[-.35,.35]].forEach(function(p){c.beginPath();c.arc(p[0],p[1],.11,0,6.29);c.fill();});},
windlines:function(c){c.beginPath();c.moveTo(-.9,-.45);c.lineTo(.3,-.45);c.arc(.3,-.7,.25,Math.PI/2,-Math.PI*.9,true);c.moveTo(-.9,0);c.lineTo(.6,0);c.arc(.6,.28,.28,-Math.PI/2,Math.PI*.9);c.moveTo(-.9,.5);c.lineTo(.1,.5);c.stroke();},
bars3:function(c){[[-.8,.7],[-.2,1.5],[.4,1]].forEach(function(b){c.strokeRect(b[0],.8-b[1],.45,b[1]);});},
soil:function(c){c.beginPath();c.moveTo(-.9,0);c.lineTo(.9,0);c.moveTo(-.9,.4);c.setLineDash([.15,.15]);c.lineTo(.9,.4);c.moveTo(-.9,.8);c.lineTo(.9,.8);c.stroke();c.setLineDash([]);drop(c,0,-.5,.4);},
grid:function(c){c.strokeRect(-.8,-.8,1.6,1.6);c.beginPath();c.moveTo(0,-.8);c.lineTo(0,.8);c.moveTo(-.8,0);c.lineTo(.8,0);c.stroke();},
barsup:function(c){[[-.8,.6],[-.2,1.05],[.4,1.5]].forEach(function(b){c.strokeRect(b[0],.8-b[1],.45,b[1]);});},
waveup:function(c){wv(c,.4);wv(c,.8);c.beginPath();c.moveTo(0,0);c.lineTo(0,-.85);c.moveTo(-.3,-.55);c.lineTo(0,-.85);c.lineTo(.3,-.55);c.stroke();},
baseline:function(c){c.beginPath();c.setLineDash([.15,.15]);c.moveTo(-.9,.3);c.lineTo(.9,.3);c.stroke();c.setLineDash([]);c.beginPath();c.moveTo(-.9,.6);c.lineTo(.9,-.6);c.stroke();[[-.9,.6],[-.2,.15],[.45,-.15],[.9,-.6]].forEach(function(p){c.beginPath();c.arc(p[0],p[1],.1,0,6.29);c.fill();});},
cone:function(c){c.beginPath();c.moveTo(-.9,0);c.lineTo(.9,-.8);c.moveTo(-.9,0);c.lineTo(.9,.8);c.stroke();c.beginPath();c.setLineDash([.15,.15]);c.moveTo(-.9,0);c.lineTo(.9,0);c.stroke();c.setLineDash([]);},
skyline:function(c){c.beginPath();c.moveTo(-.9,.8);c.lineTo(-.9,-.1);c.lineTo(-.4,-.1);c.lineTo(-.4,-.7);c.lineTo(.15,-.7);c.lineTo(.15,.1);c.lineTo(.55,.1);c.lineTo(.55,.8);c.closePath();c.stroke();c.beginPath();c.moveTo(-.9,.8);c.lineTo(.9,.8);c.stroke();},
finegrid:function(c){c.strokeRect(-.8,-.8,1.6,1.6);c.beginPath();[-.4,0,.4].forEach(function(v){c.moveTo(v,-.8);c.lineTo(v,.8);c.moveTo(-.8,v);c.lineTo(.8,v);});c.stroke();},
gauge:function(c){c.beginPath();c.arc(0,.5,.9,Math.PI,0);c.moveTo(0,.5);c.lineTo(.5,-.15);c.stroke();c.beginPath();c.arc(0,.5,.12,0,6.29);c.fill();c.beginPath();[.25,.5,.75].forEach(function(t){var a=Math.PI+t*Math.PI;c.moveTo(Math.cos(a)*.7,.5+Math.sin(a)*.7);c.lineTo(Math.cos(a)*.9,.5+Math.sin(a)*.9);});c.stroke();},
wave:function(c){c.beginPath();for(var x=-.9;x<=.7;x+=.05){var y=Math.sin(x*4)*.4;if(x<-.89)c.moveTo(x,y);else c.lineTo(x,y);}c.stroke();c.beginPath();c.moveTo(.45,-.3);c.lineTo(.85,Math.sin(.7*4)*.4+.05);c.lineTo(.5,.4);c.stroke();},
isobar:function(c){c.beginPath();c.ellipse(0,0,.9,.65,-.3,0,6.29);c.moveTo(.6,0);c.ellipse(0,0,.6,.4,-.3,0,6.29);c.moveTo(.3,0);c.ellipse(0,0,.3,.17,-.3,0,6.29);c.stroke();},
twophase:function(c){c.beginPath();c.arc(-.35,0,.55,0,6.29);c.moveTo(.9,0);c.arc(.35,0,.55,0,6.29);c.stroke();},
cloudarrow:function(c){cloud(c,-.3);c.beginPath();c.moveTo(-.8,.75);c.lineTo(.8,.75);c.moveTo(.5,.5);c.lineTo(.8,.75);c.lineTo(.5,1);c.stroke();},
vortex:function(c){c.beginPath();c.arc(0,0,.8,.5,Math.PI*1.85);c.stroke();c.beginPath();c.moveTo(.55,-.45);c.lineTo(.8,-.2);c.lineTo(.95,-.55);c.stroke();c.beginPath();c.arc(0,0,.25,0,6.29);c.stroke();},
globe:function(c){c.beginPath();c.arc(0,0,.9,0,6.29);c.moveTo(0,-.9);c.lineTo(0,.9);c.moveTo(-.9,0);c.lineTo(.9,0);c.stroke();c.beginPath();c.ellipse(0,0,.4,.9,0,0,6.29);c.stroke();},
sunwave:function(c){c.beginPath();c.arc(0,-.35,.35,0,6.29);[0,1,2,3,4,5,6,7].forEach(function(i){var a=i*.785;c.moveTo(Math.cos(a)*.5,-.35+Math.sin(a)*.5);c.lineTo(Math.cos(a)*.72,-.35+Math.sin(a)*.72);});c.stroke();wv(c,.55);wv(c,.9);},
timeline:function(c){c.beginPath();c.moveTo(-.9,.2);c.lineTo(.9,.2);[-.9,-.45,0,.45,.9].forEach(function(x,i){c.moveTo(x,.2);c.lineTo(x,i%2?.0:-.15);});c.moveTo(-.9,-.5);c.lineTo(.2,-.5);c.moveTo(0,-.7);c.lineTo(.2,-.5);c.lineTo(0,-.3);c.stroke();}
};
function cloud(c,dy){c.beginPath();c.moveTo(-.7,.4+dy);c.bezierCurveTo(-1,.4+dy,-1,-.1+dy,-.55,-.1+dy);c.bezierCurveTo(-.5,-.7+dy,.3,-.75+dy,.4,-.2+dy);c.bezierCurveTo(.95,-.25+dy,1,.4+dy,.6,.4+dy);c.closePath();c.stroke();}
function drop(c,x,y,sz){c.beginPath();c.moveTo(x,y-sz);c.bezierCurveTo(x+sz*.9,y-sz*.1,x+sz*.7,y+sz*.7,x,y+sz*.7);c.bezierCurveTo(x-sz*.7,y+sz*.7,x-sz*.9,y-sz*.1,x,y-sz);c.stroke();}
function wv(c,y){c.beginPath();for(var x=-.9;x<=.9;x+=.05){var yy=y+Math.sin(x*5)*.12;if(x<-.89)c.moveTo(x,yy);else c.lineTo(x,yy);}c.stroke();}
function spir(c,R){c.beginPath();for(var a=0;a<=12.5;a+=.1){var r=a/12.5*R,x=Math.cos(a)*r,y=Math.sin(a)*r;if(a===0)c.moveTo(x,y);else c.lineTo(x,y);}c.stroke();}
function rr(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.lineTo(x+w-r,y);c.quadraticCurveTo(x+w,y,x+w,y+r);c.lineTo(x+w,y+h-r);c.quadraticCurveTo(x+w,y+h,x+w-r,y+h);c.lineTo(x+r,y+h);c.quadraticCurveTo(x,y+h,x,y+h-r);c.lineTo(x,y+r);c.quadraticCurveTo(x,y,x+r,y);c.closePath();}
function drawGlyph(name,x,y,size,col,cx){var c=cx||ctx;c.save();c.translate(x,y);c.scale(size,size);c.lineWidth=1.6/size;c.lineCap='round';c.lineJoin='round';c.strokeStyle=col;c.fillStyle=col;GL[name](c);c.restore();}
function backdrop(){ctx.save();var g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'#15284a');g.addColorStop(1,'#0D0630');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);var r=ctx.createRadialGradient(W*0.92,H*0.05,0,W*0.92,H*0.05,Math.max(W,H)*0.75);r.addColorStop(0,'rgba(56,78,119,0.55)');r.addColorStop(1,'rgba(56,78,119,0)');ctx.fillStyle=r;ctx.fillRect(0,0,W,H);var r2=ctx.createRadialGradient(0,H,0,0,H,Math.max(W,H)*0.6);r2.addColorStop(0,'rgba(139,190,178,0.10)');r2.addColorStop(1,'rgba(139,190,178,0)');ctx.fillStyle=r2;ctx.fillRect(0,0,W,H);ctx.restore();}

/* ---------- dynamic axis ticks for the 2D view ---------- */
var HC=[],SC=[];
(function(){
  var mult={h:1,d:24,wk:168,mo:730,yr:8760};
  var spec={h:[[1,0],[2,1],[3,2],[4,2],[6,1],[8,2],[12,1],[18,2]],d:[[1,0],[2,1],[3,2],[4,2],[5,1],[6,2]],wk:[[1,0],[2,1],[3,2]],mo:[[1,0],[2,1],[3,2],[4,2],[6,1],[9,2]],yr:[[1,0],[2,1],[3,2],[5,1],[7,2],[10,0],[15,2],[20,1],[30,2],[50,1],[70,2],[100,0]]};
  Object.keys(spec).forEach(function(u){spec[u].forEach(function(e){HC.push({v:e[0]*mult[u],n:e[0],u:u,pr:e[1]});});});
  [[0.01,0],[0.02,1],[0.03,2],[0.05,1],[0.1,0],[0.2,1],[0.3,2],[0.5,1],[1,0],[2,1],[3,2],[5,1],[10,0],[20,1],[30,2],[50,1],[100,0],[200,1],[300,2],[500,1],[1000,0],[2000,1],[3000,2],[5000,1],[10000,0],[20000,1]].forEach(function(e){SC.push({v:e[0],n:e[0],pr:e[1]});});
})();
function hLab(c){var U=LANG==='id'?{h:'jam',d:'hari',wk:'mgg',mo:'bln',yr:'thn'}:{h:'h',d:'d',wk:'wk',mo:'mo',yr:'yr'};return c.n+' '+U[c.u];}
function sLab(c){if(c.n<1)return Math.round(c.n*1000)+' m';return String(c.n).replace(/\B(?=(\d{3})+(?!\d))/g,LANG==='id'?'.':',')+' km';}
// keep the ticks that fit: most important first, each at least `gap` px from those already kept
function pickTicks(C,pos,ext,gaps){
  var kept=[];
  [0,1,2].forEach(function(level){C.forEach(function(c){
    if(c.pr!==level)return; var p=pos(c.v); if(p<14||p>ext-14)return;
    if(kept.every(function(k){return Math.abs(k.p-p)>=gaps[level];}))kept.push({c:c,p:p});
  });});
  return kept;
}

var BANDS=[{h:[0.5,2],n:`Nowcasting`,s:`Now`,d:`0 to 2 hours ahead: tracking storms and heavy rain already under way.`},
{h:[2,24],n:`Very short-range`,s:`VSR`,d:`About 2 hours to a day ahead: where and when storms and heavy rain will form today.`},
{h:[24,168],n:`Short-range`,s:`SR`,d:`1 to 7 days ahead: the daily and weekly forecasts most operations plan around.`},
{h:[168,360],n:`Medium-range`,s:`MR`,d:`About 8 to 15 days ahead: day-to-day detail fades, and ensembles give the likely range.`},
{h:[360,730],n:`Extended-range`,s:`ER`,d:`About 2 weeks to a month ahead: weekly tendencies given as probabilities, not daily weather.`},
{h:[730,8760],n:`Seasonal and sub-seasonal`,s:`S/S`,d:`About 1 to 12 months, most products 1 to 6: whether the coming season will be warmer, colder, wetter or drier than average, for example during El Niño or La Niña.`},
{h:[8760,87600],n:`Decadal`,s:`Dec`,d:`1 to 10 years: multi-year climate variability, used for infrastructure, energy planning and resource management.`},
{h:[87600,1000000],n:`Long-term projections`,s:`LT`,d:`Beyond about 10 years: climate projections under emission scenarios, typically to 2100. These are projections, not forecasts.`}];
var SBANDS=[{s:[0.01,2],n:`Microscale`,sh:`Micro`,d:`Below about 2 km: turbulence, airflow between buildings, single clouds and small smoke plumes.`},
{s:[2,20],n:`Meso-γ`,sh:`γ`,d:`2 to 20 km: individual thunderstorm cells and local slope and valley winds.`},
{s:[20,200],n:`Meso-β`,sh:`β`,d:`20 to 200 km: squall lines, sea breezes, mountain waves and rain bands.`},
{s:[200,1000],n:`Meso-α`,sh:`α`,d:`200 to 1,000 km: mesoscale convective complexes, tropical cyclones and monsoon vortices.`},
{s:[1000,10000],n:`Synoptic`,sh:`Syn`,d:`1,000 to 10,000 km: the highs, lows and fronts of a weather map, and equatorial waves.`},
{s:[10000,100000],n:`Planetary`,sh:`Pl`,d:`Above about 10,000 km: the global circulation, jet-stream waves, and ENSO and MJO patterns.`}];
var bandBoxes=[];
/* plot margins in the 2D view: the axes sit on the panel border */
function mg(){return W<600?[82,10,10,70]:[100,16,30,76];}
/* ---------- drawing ---------- */
function draw(){
  var P=pal();
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,W,H);
  backdrop();
  bandBoxes=[];
  var nar=W<600, M=mg(), k=Math.min(W/(nar?3.9:3.1),H/(DIM.z+1.4))*S.zoom;
  // fl: 1 in the flat 2D view (plot fills the panel), 0 once rotated into 3D; blended while turning
  var fl=clamp(1-Math.max(Math.abs(S.pitch),Math.abs(S.yaw))/0.5,0,1), flat=Math.max(Math.abs(S.pitch),Math.abs(S.yaw))<0.12;
  var side=Math.min(W-M[0]-M[1],H-M[2]-M[3]), kxF=side/DIM.x*S.zoom, kyF=side/DIM.z*S.zoom;
  var kx=k+(kxF-k)*fl, ky=k+(kyF-k)*fl;
  var cx3=W/2+S.px+(nar?40:0), cy3=H/2+S.py, cxF=M[0]+(W-M[0]-M[1])/2+S.px, cyF=M[2]+(H-M[2]-M[3])/2+S.py;
  var cx=cx3+(cxF-cx3)*fl, cy=cy3+(cyF-cy3)*fl;
  var cyw=Math.cos(S.yaw), syw=Math.sin(S.yaw), cp=Math.cos(S.pitch), sp=Math.sin(S.pitch), DP=7;
  // scene axes: x = planning horizon (right), y = spatial extent (up), z = impact proximity (socioeconomic nearest, modes and indices deepest)
  function pr(p){
    var X=p[0], Y=-p[2], Z=p[1];
    var x1=X*cyw-Z*syw, z1=X*syw+Z*cyw;
    var y2=Y*cp-z1*sp, z2=Y*sp+z1*cp;
    var f=1+(DP/(DP-z2)-1)*S.persp;
    return [cx+x1*f*kx, cy-y2*f*ky, z2];
  }
  var hx=DIM.x/2, hy=DIM.y/2, hz=DIM.z/2;
  function line(a,b,col,w,dash){ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.strokeStyle=col;ctx.lineWidth=w||1;ctx.setLineDash(dash||[]);ctx.stroke();ctx.setLineDash([]);}
  function vtxt(s,x,y,col,sz,bold){ctx.save();ctx.translate(x,y);ctx.rotate(-Math.PI/2);txt(s,0,0,col,'center',sz,bold);ctx.restore();}
  function txt(s,x,y,col,al,sz,bold){ctx.font=(bold?'600 ':'')+(sz||11)+'px system-ui,sans-serif';ctx.fillStyle=col;ctx.textAlign=al||'center';ctx.textBaseline='middle';ctx.fillText(s,x,y);}
  var origin=pr([0,0,0]);

  // abstraction band planes (only meaningful once the impact axis is visible)
  if(!flat)[3,7].forEach(function(a){
    var y=(a/10-0.5)*DIM.y, q=[pr([-hx,y,-hz]),pr([hx,y,-hz]),pr([hx,y,hz]),pr([-hx,y,hz])];
    ctx.beginPath();ctx.moveTo(q[0][0],q[0][1]);for(var i=1;i<4;i++)ctx.lineTo(q[i][0],q[i][1]);ctx.closePath();
    ctx.fillStyle=P.plane;ctx.fill();ctx.strokeStyle=P.gridfaint;ctx.lineWidth=1;ctx.stroke();
  });
  // floor grid
  var hT=[[1,'1 h'],[24,'1 d'],[168,'1 wk'],[730,'1 mo'],[8760,'1 yr'],[87600,'10 yr'],[876000,'100 yr']];
  var sT=[[0.01,'10 m'],[0.1,'100 m'],[1,'1 km'],[10,'10'],[100,'100'],[1000,'1,000'],[10000,'10,000 km']];
  var fy=-hy; // grid wall: the back wall in 3D (modes and indices sit at the back)
  var hs=null,ss=null;
  if(flat){
    hs=pickTicks(HC,function(v){return pr([(nh(v)-0.5)*DIM.x,fy,0])[0];},W,[36,56,68]);
    ss=pickTicks(SC,function(v){return pr([0,fy,-(ns(v)-0.5)*DIM.z])[1];},H,[24,28,34]);
    hs.forEach(function(t){var x=(nh(t.c.v)-0.5)*DIM.x;line(pr([x,fy,-hz]),pr([x,fy,hz]),t.c.pr===0?P.gridfaint:'rgba(139,190,178,0.06)',1);});
    ss.forEach(function(t){var z=-(ns(t.c.v)-0.5)*DIM.z;line(pr([-hx,fy,z]),pr([hx,fy,z]),t.c.pr===0?P.gridfaint:'rgba(139,190,178,0.06)',1);});
  }else{
  hT.forEach(function(t){var x=(nh(t[0])-0.5)*DIM.x;line(pr([x,fy,-hz]),pr([x,fy,hz]),P.gridfaint,1);});
  sT.forEach(function(t){var z=-(ns(t[0])-0.5)*DIM.z;line(pr([-hx,fy,z]),pr([hx,fy,z]),P.gridfaint,1);});
  }
  // cube
  for(var ci=0;ci<EDGES.length;ci++){
    var cc=corners({x0:-hx,x1:hx,y0:-hy,y1:hy,z0:-hz,z1:hz});
    line(pr(cc[EDGES[ci][0]]),pr(cc[EDGES[ci][1]]),P.grid,1);
  }
  // tick labels and axis titles
  function slen(a,b){var A=pr(a),B=pr(b);return Math.hypot(A[0]-B[0],A[1]-B[1]);}
  function away(p,d){var dx=p[0]-origin[0],dy=p[1]-origin[1],l=Math.hypot(dx,dy)||1;return [p[0]+dx/l*d,p[1]+dy/l*d];}
  if(flat){
    // axes stay in view: labels follow the plot edge but stick to the canvas border when it is panned off-screen
    var eb=pr([0,fy,hz])[1], el=pr([-hx,fy,0])[0], et=pr([0,fy,-hz])[1], er=pr([hx,fy,0])[0];
    var yS=Math.max(2,Math.min(eb+3,H-M[3]+3)), ly=Math.max(14,Math.min(H-44,yS+28)), xs=Math.max(2,el-20), lx=Math.max(64,Math.min(W-6,xs-5));
    // named forecast ranges along the horizon axis; the bar follows the hovered or selected item
    var cur=(S.hov!==null&&typeof S.hov==='number')?S.hov:(typeof S.sel==='number'?S.sel:null), ch=cur?ITEMS[cur-1].h:null;
    var bl=Math.max(0,pr([-hx,fy,0])[0]), br=Math.min(W,pr([hx,fy,0])[0]);
    ctx.save();ctx.beginPath();ctx.rect(bl,yS,Math.max(0,br-bl),17);ctx.clip();
    BANDS.forEach(function(b,i){
      var x0=pr([(nh(b.h[0])-0.5)*DIM.x,fy,0])[0], x1=pr([(nh(b.h[1])-0.5)*DIM.x,fy,0])[0];
      var on=ch&&b.h[0]<ch[1]&&b.h[1]>ch[0];
      ctx.fillStyle=on?'rgba(230,249,175,0.20)':(i%2?'rgba(139,190,178,0.06)':'rgba(139,190,178,0.13)');ctx.fillRect(x0,yS,x1-x0,17);
      ctx.strokeStyle='rgba(139,190,178,0.28)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x0,yS);ctx.lineTo(x0,yS+17);ctx.stroke();
      var v0=Math.max(x0,bl), v1=Math.min(x1,br), w=v1-v0; if(w<=0)return;
      ctx.font='10px system-ui,sans-serif';
      var full=tr(b.n), sh=tr(b.s), lab=ctx.measureText(full).width+8<=w?full:(ctx.measureText(sh).width+6<=w?sh:'');
      if(lab)txt(lab,(v0+v1)/2,yS+9,P.mute,'center',10);
      bandBoxes.push({b:b,x0:v0,x1:v1,y0:yS,y1:yS+17});
    });
    if(ch){var a0=pr([(nh(ch[0])-0.5)*DIM.x,fy,0])[0], a1=pr([(nh(ch[1])-0.5)*DIM.x,fy,0])[0];ctx.fillStyle=P.hi;ctx.fillRect(a0,yS+14,Math.max(2,a1-a0),3);}
    ctx.restore();
    // named spatial scales (after Orlanski) along the left edge of the plot
    var sh0=Math.max(0,et), sh1=Math.min(H,eb), sit=cur?ITEMS[cur-1].s:null;
    ctx.save();ctx.beginPath();ctx.rect(xs,sh0,17,Math.max(0,sh1-sh0));ctx.clip();
    SBANDS.forEach(function(b,i){
      var yt=pr([0,fy,-(ns(b.s[1])-0.5)*DIM.z])[1], yb=pr([0,fy,-(ns(b.s[0])-0.5)*DIM.z])[1];
      var on=sit&&b.s[0]<sit[1]&&b.s[1]>sit[0];
      ctx.fillStyle=on?'rgba(230,249,175,0.20)':(i%2?'rgba(139,190,178,0.06)':'rgba(139,190,178,0.13)');ctx.fillRect(xs,yt,17,yb-yt);
      ctx.strokeStyle='rgba(139,190,178,0.28)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(xs,yb);ctx.lineTo(xs+17,yb);ctx.stroke();
      var v0=Math.max(yt,sh0), v1=Math.min(yb,sh1), h=v1-v0; if(h<=0)return;
      ctx.font='10px system-ui,sans-serif';
      var full=tr(b.n), shn=tr(b.sh), lab=ctx.measureText(full).width+8<=h?full:(ctx.measureText(shn).width+6<=h?shn:'');
      if(lab){ctx.save();ctx.translate(xs+9,(v0+v1)/2);ctx.rotate(-Math.PI/2);txt(lab,0,0,P.mute,'center',10);ctx.restore();}
      bandBoxes.push({b:{n:b.n,d:b.d},x0:xs,x1:xs+17,y0:v0,y1:v1});
    });
    if(sit){var b0=pr([0,fy,-(ns(sit[1])-0.5)*DIM.z])[1], b1=pr([0,fy,-(ns(sit[0])-0.5)*DIM.z])[1];ctx.fillStyle=P.hi;ctx.fillRect(xs+14,b0,3,Math.max(2,b1-b0));}
    ctx.restore();
    hs.forEach(function(t){txt(hLab(t.c),t.p,ly,P.mute,'center',10.5);});
    ss.forEach(function(t){txt(sLab(t.c),lx,t.p,P.mute,'right',10.5);});
    var cxm=(Math.max(pr([-hx,fy,0])[0],0)+Math.min(er,W))/2, cym=(Math.max(et,0)+Math.min(eb,H))/2;
    txt(tr('Planning horizon (log)'),Math.max(80,Math.min(W-80,cxm)),Math.min(H-8,ly+20),P.fg,'center',11.5,true);
    vtxt(tr('Spatial extent (log)'),Math.max(12,lx-60),Math.max(70,Math.min(H-70,cym)),P.fg,11.5,true);
  }
  // 3D axes: horizon along the bottom, spatial extent up the left, impact proximity receding along the right
  var yE=(pr([0,-hy,0])[2]>=pr([0,hy,0])[2])?-hy:hy; // nearer wall carries the labels
  if(!flat&&slen([-hx,yE,hz],[hx,yE,hz])>40){
  hT.forEach(function(t){if(t[0]===1)return;var x=(nh(t[0])-0.5)*DIM.x,p=away(pr([x,yE,hz]),12);txt(tr(t[1]),p[0],p[1],P.mute,'center',10.5);});
  var tm=away(pr([0,yE,hz]),36);txt(tr('Planning horizon (log)'),tm[0],tm[1],P.fg,'center',11.5,true);}
  var xE=(pr([hx,yE,0])[0]<=pr([-hx,yE,0])[0])?hx:-hx; // left-most vertical edge on screen
  if(!flat&&slen([xE,yE,-hz],[xE,yE,hz])>40){
  sT.forEach(function(t){var z=-(ns(t[0])-0.5)*DIM.z,p=away(pr([xE,yE,z]),12);txt(tr(t[1]),p[0],p[1],P.mute,'center',10.5);});
  var sm=away(pr([xE,yE,0]),42);vtxt(tr('Spatial extent (log)'),sm[0],sm[1],P.fg,11.5,true);}
  var xR=(pr([hx,0,hz])[0]>=pr([-hx,0,hz])[0])?hx:-hx; // right-most bottom edge, receding
  if(!flat&&slen([xR,-hy,hz],[xR,hy,hz])>40){
  [[1.5,'Modes and indices'],[5,'Weather and hazards'],[8.5,'Socioeconomic']].forEach(function(t){var y=(t[0]/10-0.5)*DIM.y,p=away(pr([xR,y,hz]),14);txt(tr(t[1]),p[0],p[1],P.mute,'left',10.5);});
  var at=away(pr([xR,-hy,hz]),16);txt(tr(nar?'Impact':'Impact proximity'),at[0]+4,at[1]-8,P.fg,'left',11.5,true);}

  // boxes
  var list=ITEMS.filter(visible).map(function(it){var c=pr(it.ctr);return {it:it,c:c};});
  list.sort(function(a,b){return a.c[2]-b.c[2];});
  list.forEach(function(o){
    var it=o.it, col=colorOf(it), isSel=S.sel===it.id, isHov=S.hov===it.id, on=isSel||isHov;
    var dim=(typeof S.sel==='number' && !isSel)?0.5:1, bx=it.box;
    var c0=it.ctr, rx=(bx.x1-bx.x0)/2, ry=(bx.y1-bx.y0)/2, rz=(bx.z1-bx.z0)/2;
    function sp(la,lo){return pr([c0[0]+rx*Math.cos(la)*Math.cos(lo),c0[1]+ry*Math.sin(la),c0[2]+rz*Math.cos(la)*Math.sin(lo)]);}
    // silhouette: convex hull of projected surface samples
    var pts=[],la,lo;
    for(la=-90;la<=90;la+=15){for(lo=0;lo<360;lo+=15){var q=sp(la*Math.PI/180,lo*Math.PI/180);pts.push([q[0],q[1]]);}}
    var hull=convexHull(pts), x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    hull.forEach(function(h){x0=Math.min(x0,h[0]);x1=Math.max(x1,h[0]);y0=Math.min(y0,h[1]);y1=Math.max(y1,h[1]);});
    var mx=(x0+x1)/2,my=(y0+y1)/2,rr=Math.max(x1-x0,y1-y0)/2;
    ctx.beginPath();hull.forEach(function(h,i){if(i)ctx.lineTo(h[0],h[1]);else ctx.moveTo(h[0],h[1]);});ctx.closePath();
    var g=ctx.createRadialGradient(mx-rr*0.35,my-rr*0.4,rr*0.05,mx,my,rr*1.05);
    g.addColorStop(0,hexA(col,on?0.62:0.46));g.addColorStop(1,hexA(col,on?0.20:0.10));
    ctx.globalAlpha=dim;ctx.fillStyle=g;ctx.fill();
    if(on){ctx.globalAlpha=dim*0.75;ctx.strokeStyle=col;ctx.lineWidth=1.3;ctx.stroke();ctx.globalAlpha=dim;}
    // three principal rings give the sphere its volume
    ctx.lineWidth=0.8;ctx.globalAlpha=dim*(on?0.6:0.25);
    [0,1,2].forEach(function(ax){
      ctx.beginPath();
      for(var t=0;t<=48;t++){
        var u=t/48*2*Math.PI,cu=Math.cos(u),su=Math.sin(u);
        var v=ax===0?[rx*cu,0,rz*su]:ax===1?[rx*cu,ry*su,0]:[0,ry*cu,rz*su];
        var q=pr([c0[0]+v[0],c0[1]+v[1],c0[2]+v[2]]);
        if(t)ctx.lineTo(q[0],q[1]);else ctx.moveTo(q[0],q[1]);
      }
      ctx.stroke();
    });
    ctx.setLineDash([]);ctx.globalAlpha=1;
  });
  function hexA(h,a){var n=parseInt(h.slice(1),16);return 'rgba('+(n>>16)+','+((n>>8)&255)+','+(n&255)+','+a+')';}
  function convexHull(P){
    P=P.slice().sort(function(a,b){return a[0]-b[0]||a[1]-b[1];});
    function cr(o,a,b){return (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);}
    var lo=[],up=[],i;
    for(i=0;i<P.length;i++){while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],P[i])<=0)lo.pop();lo.push(P[i]);}
    for(i=P.length-1;i>=0;i--){while(up.length>=2&&cr(up[up.length-2],up[up.length-1],P[i])<=0)up.pop();up.push(P[i]);}
    lo.pop();up.pop();return lo.concat(up);
  }

  // badges
  badges=[];
  list.forEach(function(o){
    var it=o.it, col=colorOf(it), p=o.c, sy=symOf(it), r=sy?12:9, isSel=S.sel===it.id||S.hov===it.id;
    var dim=(typeof S.sel==='number' && S.sel!==it.id)?0.6:1;
    ctx.globalAlpha=dim;
    ctx.beginPath();
    if(it.type==='d'){var q=r+5;ctx.moveTo(p[0],p[1]-q);ctx.lineTo(p[0]+q,p[1]);ctx.lineTo(p[0],p[1]+q);ctx.lineTo(p[0]-q,p[1]);ctx.closePath();}
    else ctx.arc(p[0],p[1],r,0,Math.PI*2);
    ctx.fillStyle=sy?'#f4f7fb':col;ctx.fill();
    ctx.lineWidth=isSel?3.4:2.2;ctx.strokeStyle=sy?col:'#0D0630';ctx.stroke();
    if(isSel){ctx.lineWidth=1.2;ctx.strokeStyle=P.fg;ctx.stroke();}
    if(sy) drawGlyph(sy.g,p[0],p[1]+0.5,r*0.6,sy.c); else txt(String(it.id),p[0],p[1]+0.5,'#0D0630','center',10,true);
    ctx.globalAlpha=1;
    badges.push({id:it.id,x:p[0],y:p[1],r:r+5,z:p[2]});
  });
  // gap markers (2D view only)
  if(flat) GAPS.forEach(function(g){
    var x0=(nh(g.h[0])-0.5)*DIM.x,x1=(nh(g.h[1])-0.5)*DIM.x,z0=-(ns(g.s[1])-0.5)*DIM.z,z1=-(ns(g.s[0])-0.5)*DIM.z;
    var q=[pr([x0,0,z0]),pr([x1,0,z0]),pr([x1,0,z1]),pr([x0,0,z1])], on=S.sel===g.id||S.hov===g.id;
    var cxp=(q[0][0]+q[2][0])/2, cyp=(q[0][1]+q[2][1])/2;
    var poly=q;
    if(g.foot){var f=g.foot,fx1=(nh(f.h[1])-0.5)*DIM.x,fz0=-(ns(f.s[1])-0.5)*DIM.z,fz1=-(ns(f.s[0])-0.5)*DIM.z,fx0=(nh(f.h[0])-0.5)*DIM.x;
      poly=[pr([x0,0,z0]),pr([fx0,0,z0]),pr([fx0,0,fz0]),pr([fx1,0,fz0]),pr([fx1,0,fz1]),pr([x0,0,fz1])];}
    ctx.beginPath();ctx.moveTo(poly[0][0],poly[0][1]);for(var i=1;i<poly.length;i++)ctx.lineTo(poly[i][0],poly[i][1]);ctx.closePath();
    ctx.fillStyle=on?'rgba(139,190,178,0.12)':'rgba(139,190,178,0.05)';ctx.fill();
    ctx.setLineDash([4,4]);ctx.lineWidth=on?1.6:1;ctx.strokeStyle=on?'rgba(230,249,175,0.7)':'rgba(139,190,178,0.45)';ctx.stroke();ctx.setLineDash([]);
    ctx.beginPath();ctx.arc(cxp,cyp,11,0,Math.PI*2);ctx.fillStyle='#0D0630';ctx.fill();
    ctx.setLineDash([3,2]);ctx.lineWidth=on?2.4:1.6;ctx.strokeStyle=P.fg;ctx.stroke();ctx.setLineDash([]);
    txt('?',cxp,cyp+1,P.fg,'center',14,true);
    badges.push({id:g.id,x:cxp,y:cyp,r:15,z:9});
  });
}

/* ---------- interaction ---------- */
function pick(x,y){
  var best=null,bd=1e9;
  badges.forEach(function(b){var d=Math.hypot(b.x-x,b.y-y);if(d<=b.r&&(d<bd||(Math.abs(d-bd)<2&&b.z>(best?best.z:-1e9)))){bd=d;best=b;}});
  return best?best.id:null;
}
var ptrs=new Map(), moved=0, startX=0, startY=0, pinch0=0, zoom0=1;
cv.addEventListener('contextmenu',function(e){e.preventDefault();});
cv.addEventListener('pointerdown',function(e){
  cv.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY,btn:e.button,shift:e.shiftKey});
  moved=0;startX=e.clientX;startY=e.clientY;
  if(ptrs.size===2){var a=Array.from(ptrs.values());pinch0=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);zoom0=S.zoom;}
  cancelTween();
});
cv.addEventListener('pointermove',function(e){
  var rect=cv.getBoundingClientRect(), lx=e.clientX-rect.left, ly=e.clientY-rect.top;
  var p=ptrs.get(e.pointerId);
  if(!p){ // hover
    var bb=bandBoxes.filter(function(q){return lx>=q.x0&&lx<=q.x1&&ly>=q.y0&&ly<=q.y1;})[0];
    if(bb){tip.textContent=tr(bb.b.n)+': '+tr(bb.b.d);tip.style.display='block';tip.style.left=Math.max(4,Math.min(lx+12,W-250))+'px';tip.style.top=Math.max(4,ly-(ly>H-120?70:-14))+'px';if(S.hov!==null){S.hov=null;request();}return;}
    var id=pick(lx,ly);
    if(id!==S.hov){S.hov=id;request();}
    if(id!==null){var it=byId(id);tip.textContent=it.gap?tr(it.tip):it.id+'. '+tr(it.name);tip.style.display='block';tip.style.left=Math.max(4,Math.min(lx+12,W-250))+'px';tip.style.top=(ly+14)+'px';}
    else tip.style.display='none';
    return;
  }
  var dx=e.clientX-p.x, dy=e.clientY-p.y;
  p.x=e.clientX;p.y=e.clientY;
  moved+=Math.abs(dx)+Math.abs(dy);
  if(ptrs.size===2){
    var a=Array.from(ptrs.values()),d=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);
    if(pinch0>0){S.zoom=clamp(zoom0*d/pinch0,0.4,20);}
    S.px+=dx/2;S.py+=dy/2;request();return;
  }
  if(moved<4 && ptrs.size===1 && Math.hypot(e.clientX-startX,e.clientY-startY)<4) return;
  cv.classList.add('drag');
  if(p.btn===2||p.shift||e.shiftKey||S.view==='2d'){S.px+=dx;S.py+=dy;}
  else{
    S.yaw+=dx*0.008; S.pitch=clamp(S.pitch+dy*0.006,-1.5708,1.5708);
    if(S.persp<1){S.persp=1;}
    setViewChip(null);
  }
  request();
});
function endPtr(e){
  var p=ptrs.get(e.pointerId); ptrs.delete(e.pointerId); cv.classList.remove('drag');
  if(p && moved<5 && ptrs.size===0 && e.type==='pointerup'){
    var rect=cv.getBoundingClientRect();
    var id=pick(e.clientX-rect.left,e.clientY-rect.top);
    select(id===S.sel?null:id,false);
  }
  if(ptrs.size<2) pinch0=0;
}
cv.addEventListener('pointerup',endPtr);
cv.addEventListener('pointercancel',endPtr);
cv.addEventListener('pointerleave',function(){tip.style.display='none';if(S.hov!==null){S.hov=null;request();}});
cv.addEventListener('wheel',function(e){
  e.preventDefault();var old=S.zoom;S.zoom=clamp(old*Math.exp(-e.deltaY*0.0015),0.4,20);
  if(S.view==='2d'){ // 2D: keep the point under the cursor fixed
    var rect=cv.getBoundingClientRect(),sx=e.clientX-rect.left,sy=e.clientY-rect.top,M=mg(),cx=M[0]+(W-M[0]-M[1])/2+S.px,cy=M[2]+(H-M[2]-M[3])/2+S.py,q=S.zoom/old;
    S.px+=(sx-cx)*(1-q);S.py+=(sy-cy)*(1-q);
  }
  request();
},{passive:false});
cv.addEventListener('dblclick',resetView);
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function byId(id){return typeof id==='string'?GAPS.filter(function(g){return g.id===id;})[0]:ITEMS[id-1];}

/* view presets with tween */
var PRESETS={'3d':{yaw:0.65,pitch:0.32,persp:1},'2d':{yaw:0,pitch:0,persp:0}};
function cancelTween(){tween=null;}
function goView(name){
  var t=PRESETS[name]; S.view=name; setViewChip(name); updateHint();
  var a={yaw:S.yaw,pitch:S.pitch,persp:S.persp,zoom:S.zoom,px:S.px,py:S.py};
  var dy=t.yaw-a.yaw; dy=Math.atan2(Math.sin(dy),Math.cos(dy));
  var t0=performance.now(), dur=(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)?0:450;
  tween=function(now){
    var u=clamp((now-t0)/dur,0,1), e=u<0.5?2*u*u:1-Math.pow(-2*u+2,2)/2;
    S.yaw=a.yaw+dy*e;S.pitch=a.pitch+(t.pitch-a.pitch)*e;S.persp=a.persp+(t.persp-a.persp)*e;
    S.zoom=a.zoom+(1-a.zoom)*e;S.px=a.px*(1-e);S.py=a.py*(1-e);
    draw();
    return u<1;
  };
  loop();
}
function loop(){
  function step(now){ if(!tween) return; var more=tween(now); if(more) requestAnimationFrame(step); else tween=null; }
  requestAnimationFrame(step);
}
function resetView(){ goView(S.view); updateHint(); }
function updateHint(){ document.getElementById('hint').textContent=S.view==='2d'?tr('Switch on 3D for impact proximity · ')+tr('drag to pan · scroll or pinch to zoom · select a sphere for details'):tr('Drag to rotate · ')+tr('scroll or pinch to zoom · shift+drag to pan · select a sphere for details'); }
function setViewChip(n){var c=document.getElementById('tg3d');if(n==='3d')c.checked=true;else if(n==='2d')c.checked=false;}

/* ---------- UI ---------- */
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function select(id,fromList){
  S.sel=id; request(); renderList(); renderDetail();
  if(id!==null && fromList && window.matchMedia('(max-width:900px)').matches){document.getElementById('detail').scrollIntoView({behavior:'smooth',block:'start'});}
}
function renderDetail(){
  var d=document.getElementById('detail');
  if(S.sel===null&&S.sector!=='all'){
    var g=SECT.filter(function(x){return x.k===S.sector;})[0];
    var ls=ITEMS.filter(visible).sort(function(a,b){return Math.sqrt(a.h[0]*a.h[1])-Math.sqrt(b.h[0]*b.h[1]);});
    var sh='<h2>'+esc(tr(g.n))+'</h2><div class="sec"><h3>'+tr('Typical decisions')+'</h3><div>'+esc(tr(g.d))+'</div></div><div class="sec"><h3>'+tr('Approaches to consider, shortest horizon first')+'</h3><ul class="pick">';
    ls.forEach(function(it){sh+='<li><button type="button" data-pick="'+it.id+'"><b>'+it.id+'.</b> '+esc(tr(it.name))+' <span class="mu">'+esc(tl(it.hl))+' · '+esc(tr(MAT[it.m].n))+'</span></button></li>';});
    if(!ls.length)sh+='<li>'+esc(tr('No approaches match these filters. Try widening one of them.'))+'</li>';
    sh+='</ul></div><div class="warn">'+esc(tr('Klimatikal chose these approaches from the evidence in this finder. Match the planning horizon of your decision first, then check where the cited skill was measured. This is not a recommendation for a specific decision.'))+'</div>';
    d.innerHTML=sh;return;
  }
  if(S.sel===null){d.innerHTML='<p class="empty">'+esc(tr('Select a sphere on the chart or an approach in the list to see what it forecasts and the evidence behind it. A ? marks a gap where no forecast product exists; select it to see why.'))+'</p>';return;}
  var it=byId(S.sel);
  if(it.gap){var gh='<h2>'+esc(tr(it.title))+'</h2>';it.paras.forEach(function(p){gh+='<p>'+esc(tr(p))+'</p>';});gh+='<div class="sec srcs"><h3>'+tr('Sources')+'</h3>'+it.src.map(function(x){return '<a href="'+esc(x[1])+'" target="_blank" rel="noopener">'+esc(x[0])+'</a>';}).join('')+'</div><div class="warn">'+esc(tr(it.note))+'</div>';d.innerHTML=gh;return;}
  var m=MAT[it.m];
  var h=(S.sector!=='all'?'<p class="back"><button type="button" data-back>← '+esc(tr('Back to decision area'))+'</button></p>':'')+'<h2>'+it.id+'. '+esc(tr(it.name))+'</h2>'+(PLAIN[it.name]?'<p class="plain">'+gloss(esc(tr(PLAIN[it.name])))+'</p>':'');
  h+='<div class="tags"><span class="tag" style="background:'+m.c+'">'+tr(m.n)+'</span>'+it.c.split('').map(function(k){return '<span class="tag" style="background:'+COV[k].c+'">'+esc(tr(COV[k].n))+'</span>';}).join('')+'<span class="tag" style="background:#9fb7c9">'+tr(it.type==='d'?'Driver or method':'Product')+'</span></div>';
  h+='<div class="kv"><b>'+tr('Planning horizon')+'</b><span>'+esc(tl(it.hl))+'</span><b>'+tr('Spatial extent')+'</b><span>'+esc(tl(it.sl))+'</span><b>'+tr('Impact proximity')+'</b><span>'+esc(tl(it.al))+'</span></div>';
  h+='<div class="sec"><h3>'+tr('Note')+'</h3><div>'+gloss(esc(tr(it.note)))+'</div></div>';
  h+='<div class="sec"><h3>'+tr('What it forecasts')+'</h3><ul>'+it.vars.map(function(v){return '<li><b>'+esc(tr(IV[v[0]]))+'</b> '+esc(tr(v[1]))+'</li>';}).join('')+'</ul></div>';
  h+='<div class="sec"><h3>'+tr('Reported skill and evidence')+'</h3><div>'+gloss(esc(tr(it.skill)))+'</div></div>';
  h+='<div class="sec uc"><h3>'+tr('Who uses it')+'</h3>'+(it.uc.length?it.uc.map(function(u){return '<div>'+esc(tr(u[0]))+' <a href="'+esc(u[2])+'" target="_blank" rel="noopener">'+esc(u[1])+'</a></div>';}).join(''):'<div>'+esc(tr('We found no use of this approach by another organisation.'))+'</div>')+'</div>';
  if(it.prod.length) h+='<div class="sec"><h3>'+tr('Existing products')+'</h3><ul>'+it.prod.map(function(p){return '<li><a href="'+esc(p[2])+'" target="_blank" rel="noopener">'+esc(p[0])+'</a>, '+esc(p[1])+'</li>';}).join('')+'</ul></div>';
  h+='<div class="sec srcs"><h3>'+tr('Sources')+'</h3>'+it.src.map(function(s){return '<a href="'+esc(s[1])+'" target="_blank" rel="noopener">'+esc(s[0])+'</a>';}).join('')+'</div>';
  h+='<div class="warn">'+esc(tr('Each figure is quoted for the metric, region and period its source used, so figures cannot be compared across approaches and say nothing about maturity. Posters, preprints and vendor material are marked as such.'))+'</div>';
  d.innerHTML=h;
}
function renderList(){
  var l=document.getElementById('list'), h='';
  ITEMS.filter(visible).forEach(function(it){
    h+='<button data-id="'+it.id+'" class="'+(S.sel===it.id?'sel':'')+'"><canvas class="bdg" data-bdg="'+it.id+'" width="32" height="32" aria-hidden="true"></canvas><span class="nm">'+esc(tr(it.name))+'</span></button>';
  });
  if(!h) h='<p class="empty">'+esc(tr('No approaches match these filters. Try widening one of them.'))+'</p>';
  l.innerHTML=h;
  // the same badge as on the chart: weather symbol on a light disc, ringed in the colour key; diamond for drivers and methods
  var dpr=Math.min(window.devicePixelRatio||1,3);
  l.querySelectorAll('canvas[data-bdg]').forEach(function(cv2){
    var it=ITEMS.filter(function(x){return x.id===+cv2.getAttribute('data-bdg');})[0];
    cv2.width=32*dpr; cv2.height=32*dpr;
    var c=cv2.getContext('2d'); c.scale(dpr,dpr);
    var col=colorOf(it), sy=symOf(it), r=sy?11:9, x=16, y=16;
    c.beginPath();
    if(it.type==='d'){var q=r+3.5;c.moveTo(x,y-q);c.lineTo(x+q,y);c.lineTo(x,y+q);c.lineTo(x-q,y);c.closePath();}
    else c.arc(x,y,r,0,Math.PI*2);
    c.fillStyle=sy?'#f4f7fb':col;c.fill();
    c.lineWidth=2.2;c.strokeStyle=sy?col:'#0D0630';c.stroke();
    if(sy) drawGlyph(sy.g,x,y+0.5,r*0.6,sy.c,c);
    else{c.fillStyle='#0D0630';c.font='600 10px system-ui,sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(String(it.id),x,y+0.5);}
  });
}
document.getElementById('detail').addEventListener('click',function(e){
  var p=e.target.closest('[data-pick]'); if(p){select(+p.getAttribute('data-pick'),true);return;}
  if(e.target.closest('[data-back]')) select(null,false);
});
function fillSect(){var g=document.getElementById('selSect'),cur=g.value;while(g.options.length>1)g.remove(1);SECT.forEach(function(x){var o=document.createElement('option');o.value=x.k;o.textContent=tr(x.n);g.appendChild(o);});g.value=cur||'all';}
fillSect();
document.getElementById('selSect').addEventListener('change',function(){S.sector=this.value;if(S.sel!==null&&!visible(byId(S.sel)))S.sel=null;renderList();renderDetail();request();});
document.getElementById('list').addEventListener('click',function(e){
  var b=e.target.closest('button[data-id]'); if(!b) return;
  var id=+b.getAttribute('data-id'); select(id===S.sel?null:id,true);
});
function renderLegend(){
  var g=document.getElementById('lgbody'), h='';
  function colourBlock(mode){
    var s='';
    if(mode==='mat') s+='<span><i style="background:'+MAT.e.c+'"></i>'+tr('Established')+'</span><span><i style="background:'+MAT.x.c+'"></i>'+tr('Experimental')+'</span>';
    else Object.keys(COV).forEach(function(k){s+='<span><i style="background:'+COV[k].c+'"></i>'+esc(tr(COVLEG[k]))+'</span>';});
    return s;
  }
  var other=S.color==='mat'?'cov':'mat';
  h+='<h4>'+tr(S.color==='mat'?'Sphere colour: maturity':'Sphere colour: skill evidence')+'</h4>'+colourBlock(S.color);
  h+='<details><summary>'+tr('More keys')+'</summary>';
  h+='<h4>'+tr(other==='mat'?'Sphere colour: maturity':'Sphere colour: skill evidence')+'</h4>'+colourBlock(other);
  h+='<h4>'+tr('Shape')+'</h4><span>'+tr('● forecast product')+'</span><span>'+tr('◆ driver or method')+'</span><span>'+tr('? gap with no product')+'</span>';
  h+='<h4>'+tr('Symbol colour: main variable forecast')+'</h4>';
  Object.keys(GC).forEach(function(k){h+='<span><i style="background:'+GC[k]+';border-radius:50%"></i>'+esc(tr(IV[k]))+'</span>';});
  h+='</details>';
  g.innerHTML=h;
}
function setLegend(open){var l=document.getElementById('legend'),b=document.getElementById('lgtoggle');l.classList.toggle('closed',!open);b.setAttribute('aria-expanded',open?'true':'false');b.textContent=tr(open?'Legend ▾':'Legend ▸');}
document.getElementById('lgtoggle').addEventListener('click',function(){setLegend(document.getElementById('legend').classList.contains('closed'));});
setLegend(window.innerWidth>=901);
document.getElementById('tg3d').addEventListener('change',function(){goView(this.checked?'3d':'2d');});
document.getElementById('selColor').addEventListener('change',function(){S.color=this.value;renderLegend();renderList();request();});
function filt(id,key){document.getElementById(id).addEventListener('change',function(){S[key]=this.value;if(S.sel!==null&&!visible(byId(S.sel)))S.sel=null;renderList();renderDetail();request();});}
filt('selFm','fm'); filt('selFc','fc');
document.getElementById('zin').addEventListener('click',function(){S.zoom=clamp(S.zoom*1.25,0.4,20);request();});
document.getElementById('zout').addEventListener('click',function(){S.zoom=clamp(S.zoom/1.25,0.4,20);request();});
document.getElementById('reset').addEventListener('click',resetView);
function fillIv(){var g=document.getElementById('selIv'),cur=g.value;while(g.options.length>1)g.remove(1);Object.keys(IV).forEach(function(k){var o=document.createElement('option');o.value=k;o.textContent=tr(IV[k]);g.appendChild(o);});g.value=cur||'all';}
(function(){var g=document.getElementById('selIv');fillIv();
  g.addEventListener('change',function(){var k=this.value;S.iv=k;if(S.sel!==null&&!visible(byId(S.sel)))S.sel=null;renderList();renderDetail();goView(k==='all'?'2d':'3d');});})();
window.addEventListener('resize',size);
if(window.ResizeObserver){new ResizeObserver(size).observe(wrap);}
/* language switch */
function applyStatic(){
  var id=LANG==='id';
  document.querySelectorAll('[data-id]').forEach(function(el){
    if(el._en===undefined) el._en=(el.tagName==='TITLE'||el.tagName==='META')?(el.tagName==='META'?el.getAttribute('content'):el.textContent):el.innerHTML;
    var v=id?el.getAttribute('data-id'):el._en;
    if(el.tagName==='META') el.setAttribute('content',v);
    else if(el.tagName==='TITLE') document.title=v;
    else el.innerHTML=v;
  });
  var c=document.getElementById('cv');if(c._en===undefined)c._en=c.getAttribute('aria-label');
  c.setAttribute('aria-label',id?c.getAttribute('data-idlabel'):c._en);
  document.querySelectorAll('[data-set-lang]').forEach(function(b){b.setAttribute('aria-pressed',b.getAttribute('data-set-lang')===LANG?'true':'false');});
}
function setLang(l){
  LANG=l==='id'?'id':'en';
  var h=document.documentElement;h.setAttribute('data-lang',LANG);h.setAttribute('lang',LANG);
  try{localStorage.setItem('kl-lang',LANG);}catch {}
  applyStatic();fillIv();fillSect();renderGlossary();
  setLegend(!document.getElementById('legend').classList.contains('closed'));
  renderLegend();renderList();renderDetail();updateHint();request();
}
document.querySelectorAll('[data-set-lang]').forEach(function(b){b.addEventListener('click',function(){setLang(b.getAttribute('data-set-lang'));});});
applyStatic();renderGlossary();
renderLegend();renderList();renderDetail();updateHint();size();
window.__map={S:S,select:select,goView:goView,draw:draw,GL:GL,SYM:SYM};
})();
