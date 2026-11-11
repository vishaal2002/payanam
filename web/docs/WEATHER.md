# Weather: provider independence at zero cost

Investigated 2026-11-11. Status key: **verified** means checked during this work against the provider's
own pages or by calling the service; **reported** means it comes from secondary sources that agree;
**confirm** means sources conflict or I couldn't reach the primary terms, so check before relying on it.

## The short answer

1. **Payanam does not use OpenWeather.** Nothing in this repo calls it, including the original
   HaulGuard backend (verified by search). Every forecast came from Open-Meteo's hosted API.
2. **The real constraint is Open-Meteo's licence, not its quota.** The free API is non-commercial only.
   Its limits (600 calls a minute, 5,000 an hour, 10,000 a day) are counted **per IP address**
   (reported, from Open-Meteo's author and terms). Payanam calls from each person's browser, so each
   person has their own quota; volume is not the problem. Commercial use is.
3. **A free, globally reliable, commercially usable live API with no strings does not exist.** Every
   option trades one of: licence (non-commercial), coverage (one country), completeness (no gusts or
   visibility), quota (small free tiers), or infrastructure (you host it).
4. **Recommended path:** keep the multi-provider engine now built into Payanam, and before any
   commercial launch, **self-host Open-Meteo** synced from open data (ECMWF, NOAA, DWD). That is the
   zero-per-request, licence-clean, provider-independent end state, and Payanam needs no code change to
   use it: point `VITE_FORECAST_BASE_URL` at it. Official warnings (IMD, NWS, MeteoAlarm) layer on top.

## What is built now

`src/weather/` is a provider-neutral engine. The risk model only ever sees normalised `HourConditions`.

| Concern | How it's handled |
| --- | --- |
| Providers | Adapters for Open-Meteo (`providers/openMeteo.ts`, also serves the commercial or a self-hosted Open-Meteo) and MET Norway (`providers/metNorway.ts`). Order from `VITE_WEATHER_PROVIDERS` (default `open-meteo,met-norway`). |
| Fallback | Tried in order. A provider that is resting, over budget or fails is skipped; the next fetches **only the points still missing** (what the first delivered is kept). |
| Normalisation | Every adapter maps to the same metric hourly shape. MET symbols map to WMO codes; 6-hourly steps are spread across hours with instant values interpolated; m/s to km/h. |
| Honest gaps | What a source can't give stays `null` (gusts, visibility) and is listed in `ForecastSource.missing`. Wind rules then use sustained speed; visibility rules don't fire. MET's series **stops** where precipitation stops being forecast, instead of assuming dry. |
| Geographic cache | Route checkpoints are snapped to a forecast grid per mode (`domain/window.ts`), so a cell is fetched once for every route, mode and re-plan that crosses it. Cache key is the cell; reused for 30 minutes. |
| Dedup | A cell already in flight is awaited, never requested twice. |
| Batching | Open-Meteo: up to 80 locations per request, sequential batches. MET: one point per request, 4 at a time. Mumbai to Pune is 14 cells. |
| Rate-limit protection | Per-provider budgets below published limits (Open-Meteo free: 500/min, 4,500/h, 9,000/day; MET: 300/min). A request that would cross a budget goes to the next provider. |
| Breaker | After a 429 the provider rests 15 minutes; after an outage 1 to 3 minutes. |
| Usage monitoring | Requests and failures per provider per day, kept in the browser and shown in Settings, with the free quota where one applies. Live wind and air quality count against Open-Meteo's budget too. |
| Degradation | If no provider can answer, planning fails with every provider's reason. Nothing is fabricated. Air quality and live wind already degrade independently. |
| Attribution and freshness | Each point carries its source, licence line, fetch time and (where the provider says) model update time. The plan shows "Model forecast from X, read at 12:47, model updated 10:49", the 6-hourly cut-over, missing fields, and after 90 minutes flags the read as stale with a Refresh (which bypasses the cache). |
| Data kinds | Plans are **model forecasts**. The map's "Wind now" is a **model analysis**, labelled as not station observations. No climate averages are shown yet. |

Tested in `src/weather/weather.test.ts` (parser against MET's real shape, fallback order, partial
fallback, dedup, budgets, honest failure) and in Chrome with Open-Meteo forced to return HTTP 429:
the plan came back from MET Norway with its limits stated.

## Provider by provider

### Open-Meteo (hosted)
| | |
| --- | --- |
| Commercial use | **No** on the free API (verified, terms). Paid API plans exist (Standard 1M calls/month, Professional 5M, Enterprise); prices **confirm** on open-meteo.com/en/pricing. |
| Free quota | 600/min, 5,000/h, 10,000/day **per IP** (reported). A request with more than 10 variables or many days counts as more than one call. |
| Forecast | Up to 16 days, hourly and daily; 15-minute for some regions. Blends national models (ECMWF, GFS, ICON, and regional high-resolution ones). |
| Historical | Yes (Archive API, ERA5 reanalysis back to 1940; Historical Forecast API). Same licence terms. |
| Coverage | Global. |
| Variables | Temperature, apparent temperature, rain/showers/snowfall split, precipitation probability, wind, gusts, humidity, visibility, cloud, weather code. |
| Alerts | None. |
| Browser | Keyless, CORS open (verified). |
| Licence | Data CC BY 4.0. **Server code AGPL-3.0** (verified, LICENSE). |
| Self-host | **Yes.** Docker image; data mirrored on AWS Open Data (bucket `openmeteo`, us-west-2, anonymous access, reported). |

### MET Norway, Locationforecast 2.0
| | |
| --- | --- |
| Commercial use | **Yes**, free, CC BY 4.0 and NLOD with attribution (verified, MET FAQ and terms). No paid tier with higher service. |
| Free quota | No daily cap published; at most 20 requests a second per application. Must respect `Expires` and identify itself (verified). |
| Forecast | ~9.5 days. **Hourly to about +59 h, then 6-hourly** (verified on a live Pune response: 221 hours after expansion). |
| Historical | Not from this API (MET's Frost API is Norwegian observations). |
| Coverage | Global (ECMWF-based outside the Nordics). |
| Variables | Temperature, apparent temperature, wind, humidity, cloud, fog fraction, UV, one precipitation amount and a weather symbol. **No gusts outside the Nordic area, no visibility, no rain/snow split** (verified). |
| Alerts | MetAlerts, Norway only. |
| Browser | CORS open (`access-control-allow-origin: *`, verified). Browsers can't set a User-Agent, so they're identified by `Origin`; only plain GETs are allowed. MET says a proxy that adds a User-Agent is the only fully supported setup, its CORS conditions are "under review", and browser calls put the user's IP in MET's logs. **Fine as a fallback; put a proxy in front before relying on it at scale.** |
| Self-host | No (the upstream is ECMWF open data, see below). |

### NOAA / National Weather Service
| | |
| --- | --- |
| Commercial use | Yes. NWS describes its API as open data, free for any purpose (reported). US federal data is public domain in the US; **confirm** NOAA's data policy for GFS redistribution. |
| Quota | Not published; generous; requires a descriptive User-Agent (reported). |
| Forecast | api.weather.gov: 7-day point forecasts, US only. **GFS model: global, 0.25°, 16 days, 4 runs a day**, GRIB2 on NOMADS and AWS Open Data. |
| Alerts | **Yes, excellent** (CAP alerts, US). CORS open (verified on `/alerts/active`). |
| Self-host | GFS can be ingested directly (byte-range downloads of only the fields needed, using the `.idx` files). |

### India Meteorological Department (IMD)
| | |
| --- | --- |
| Access | Gateway at api.imd.gov.in with **JWT keys after onboarding and profile validation** (reported from IMD's portal). |
| Data | City 7-day forecasts, current weather, **district-wise nowcasts and warnings**, station nowcasts, rainfall, AWS/ARG station data. |
| Commercial use, quotas, licence | **Not public in what I could reach. Confirm** with IMD before any use. |
| Why it matters | It's the only source of **official Indian warnings** (heavy rain, cyclone, heat wave, fog, district by district). No global model replaces that. Pursue onboarding. |

### DWD and Bright Sky
| | |
| --- | --- |
| DWD open data | ICON global and regional models, MOSMIX station forecasts, warnings, observations. DWD states its open data may be reused under **CC BY 4.0** with credit (reported; **confirm** on DWD's copyright page). |
| Bright Sky | MIT-licensed open-source JSON API over DWD observations and MOSMIX, with a free public instance (reported). **Germany-focused**; useful as a pattern, not for India. |

### Pirate Weather
| | |
| --- | --- |
| Hosted | **10,000 calls a month** free with an API key (verified, official homepage; a $2/month donation raises it to 25,000). Commercial terms of the hosted API: **confirm**. |
| Code | **AGPL-3.0** (verified). Dark Sky-compatible API built on GFS, HRRR, NBM, ECMWF. |
| Fit | Small free tier and a key (which a browser-only app would expose). Self-hosting runs its own ingest pipeline: heavier than self-hosting Open-Meteo for the same result. |

### Visual Crossing
| | |
| --- | --- |
| Free | **1,000 records a day**, then metered (verified, pricing page). Commercial use permitted with attribution on non-enterprise plans (reported, Visual Crossing's own blog). **Confirm** the terms page. |
| Data | 15-day forecast, decades of history, global. API key required. |
| Fit | A route of 50 points times many hours burns records fast; key needs a proxy. |

### WeatherAPI.com
Free plan figures **conflict** across sources (1M, 100K or 5K calls a month); free forecasts are 3
days. API key required. **Confirm** directly. Not recommended: 3 days doesn't cover a 48-hour
departure window plus the trip.

### OpenWeather
One Call 3.0: 1,000 calls a day free, then per call, card required (reported; newer prepaid pricing
also exists). Key required. Not used by Payanam.

### ECMWF open data (the foundation under most of the above)
**IFS and AIFS at 0.25°, CC BY 4.0, commercial use allowed with attribution** (verified, ECMWF). Since
October 2025 the whole real-time catalogue is open; very high-volume delivery may carry distribution
charges. ECMWF also lists a 0.1° IFS open stream from October 2026 (**confirm** it is live). This is
the best open global model, and the reason a self-hosted stack can be licence-clean.

### Others worth knowing
- **Copernicus ERA5** reanalysis (CC BY 4.0): the right source for seasonal and historical patterns.
- **CAMS** (Copernicus): air quality forecasts; Open-Meteo's air-quality API serves it today.
- **MeteoAlarm**: official warnings across Europe, from national services.
- **Tomorrow.io, AccuWeather, Meteomatics**: commercial APIs with small or trial free tiers; same
  dependency problem we're trying to avoid.

## Could we build our own weather engine?

**Yes, and the practical way is not to write one.** Open-Meteo's server is exactly that engine: it
downloads GRIB from national services, converts to a compact time-series format, and serves a JSON API.
Running it ourselves gets provider independence without months of meteorological plumbing.

### Option A (recommended): self-host Open-Meteo
- **Data in:** either sync the already-processed files from Open-Meteo's open-data bucket (no GRIB
  processing at all), or run its downloaders against ECMWF, NOAA and DWD directly (fully independent).
- **Models for India first:** ECMWF IFS 0.25 (or 0.1 when live), GFS, ICON global, plus CAMS for air.
  Add ERA5 for the season planner.
- **Storage:** Open-Meteo's own guide asks for at least 150 GB of fast NVMe for broad coverage, or a
  few tens of GB for a limited variable set; one public deployment runs ~50 GB of data on a 150 GB VPS
  (reported). ECMWF IFS 0.25 with 90 days of history is about 17 GB in their notes. Pressure levels,
  ensembles and long archives multiply this.
- **Compute:** one modest VM serves it; ingest runs on a schedule (hourly sync), not per user.
- **Cost:** a single VPS plus bandwidth. No per-request fees. Exact cost depends on host; budget it
  as one mid-size VM.
- **Obligations:** AGPL-3.0 for the server (publish changes if you modify it and serve it); CC BY 4.0
  credit to ECMWF, NOAA, DWD and Open-Meteo in the app.
- **Ops honesty:** someone owns uptime, disk, and sync failures. When a sync fails, forecasts age;
  Payanam's freshness line already shows the read time, and the model update time should be exposed
  from the server's metadata so stale runs are visible.
- **Payanam change:** set `VITE_FORECAST_BASE_URL` to the server. The adapter labels it
  "Open-Meteo (self-hosted)" and drops the free-tier budget automatically.

### Option B: our own GRIB/NetCDF pipeline
Download only the fields needed (byte ranges via `.idx`), decode with ecCodes or cfgrib, regrid,
store as chunked time series (Zarr or similar), serve by grid cell. This is what Option A already is.
Worth it only for things Open-Meteo doesn't do: custom blending tuned to Indian roads, ML
downscaling of ghats, or nowcasting from radar. Months of work and a permanent ops burden.

### Option C: a thin edge proxy (complements A, doesn't replace it)
A small worker in front of providers that adds MET's User-Agent, hides any API keys, caches by grid
cell across all users, and enforces budgets centrally. Two cautions:
- Forwarding the **free** Open-Meteo API through a proxy for a commercial product is still a breach of
  its terms.
- A proxy makes every user one IP. Open-Meteo's per-IP limits then apply to the **whole user base**,
  not each person. Browser-direct is better for the free API; a proxy is right for MET and keyed APIs.

## Recommended architecture

```
Browser (Payanam)
  └─ weather engine: cache by grid cell · dedup · budgets · breaker · provenance
       ├─ 1. Open-Meteo-compatible endpoint
       │      today: api.open-meteo.com (free, non-commercial, per-user IP quota)
       │      commercial: self-hosted Open-Meteo (ECMWF + GFS + ICON + CAMS, hourly sync)
       ├─ 2. MET Norway (commercial-safe fallback; via a small proxy at scale)
       └─ official warnings (separate layer, never generated by us)
              IMD (India, after onboarding) · NWS (US) · MeteoAlarm (Europe)
```

**Phases**
1. **Now (done):** multi-provider engine; Open-Meteo first, MET Norway fallback; provenance and
   freshness in the UI.
2. **Before charging anyone:** stand up self-hosted Open-Meteo; remove the hosted free API from the
   production chain (or buy Open-Meteo's commercial plan as a bridge). Add a proxy for MET.
3. **Warnings:** onboard with IMD for district warnings and nowcasts; add NWS and MeteoAlarm adapters
   behind the same provenance rules. Show them as official warnings, distinct from model risk.
4. **Seasons:** ERA5 on the self-hosted server for "best time of year" planning, clearly labelled as
   climate averages, not forecasts.

## Weather features this unlocks (and what each needs)

| Feature | Status | Source and cost |
| --- | --- | --- |
| Weather along the whole route at your ETA | Built | Route forecast (above). |
| Hourly progression across departures | Built | Same data: departure matrix, chart, play sweep. |
| Wind and visibility by segment | Built | Open-Meteo has both; MET has neither gusts nor visibility (stated in the UI). |
| Sunrise, sunset, glare | Built | Computed locally, no API. |
| Changes between departure and arrival | Built | The story's weather turns, timed to your departure. |
| Rain probability by segment | Next | Open-Meteo `precipitation_probability`. It's an 11th variable, which doubles the per-location cost on the free API: trade it for another variable, or add it once self-hosted. |
| Official extreme-weather warnings | Next | IMD (onboarding), NWS, MeteoAlarm. Never inferred from model output. |
| Seasonal patterns | Next | ERA5 via self-hosted Open-Meteo; labelled as climate averages. |
| Live observations | Later | IMD AWS stations or METAR at airports; labelled as observations with their time. |

## Sources

- Open-Meteo: [terms](https://open-meteo.com/en/terms), [pricing](https://open-meteo.com/en/pricing), [code (AGPL-3.0)](https://github.com/open-meteo/open-meteo), [self-hosting guide](https://github.com/open-meteo/open-meteo/blob/main/docs/getting-started.md), [AWS Open Data](https://registry.opendata.aws/open-meteo/), [data-size notes](https://github.com/patrick-zippenfenig/environmental-data-management-notes), [a self-hosting write-up](https://dev.to/simplemeteo/why-we-self-hosted-open-meteo-ai-crawlers-rate-limits-and-100-ms-we-didnt-expect-to-win-cp8)
- MET Norway: [FAQ](https://docs.api.met.no/doc/FAQ), [terms](https://docs.api.met.no/doc/TermsOfService), [web clients](https://docs.api.met.no/doc/WebClients.html), [Locationforecast](https://api.met.no/weatherapi/locationforecast/2.0)
- NOAA/NWS: [API documentation](https://www.weather.gov/documentation/services-web-api)
- IMD: [API gateway](https://api.imd.gov.in/), [API document](https://mausam.imd.gov.in/Forecast/marquee_data/API_doc.pdf)
- ECMWF: [open data](https://www.ecmwf.int/en/forecasts/datasets/open-data), [AIFS data](https://www.ecmwf.int/en/forecasts/datasets/aifs-machine-learning-data)
- DWD and Bright Sky: [DWD reuse terms](https://www.naturgefahrenportal.de/en/copyright), [Bright Sky](https://github.com/jdemaeyer/brightsky)
- Pirate Weather: [homepage](https://pirateweather.net/), [code](https://github.com/Pirate-Weather/pirateweather)
- Visual Crossing: [pricing](https://www.visualcrossing.com/weather-data-pricing/), [free plan](https://www.visualcrossing.com/resources/documentation/visual-crossing-weather-free-plan-free-weather-data-for-analysts-and-api-developers/)
- WeatherAPI.com: [listing](https://apis.io/plans/weatherapi/weatherapi-plans-pricing/) (figures conflict; confirm at weatherapi.com)
- OpenWeather: [One Call 3.0](https://old.openweathermap.org/api/one-call-3), [pricing](https://old.openweathermap.org/price)
