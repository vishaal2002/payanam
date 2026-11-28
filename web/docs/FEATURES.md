# Features: what the big map apps do, what they miss, and what Payanam builds

Written 2026-11-11. Covers the competitive research behind Payanam's feature roadmap, the zero-cost data
sources checked for it, what was built in this round, and what should come next.

## Short answer

The big map apps compete on live traffic, turn-by-turn and coverage. Payanam can't match those with
free data and shouldn't try. The gap they leave is **time**: none of them answers "when should I go,
and if I go now, how do I get through what's coming?" across the whole road and the next two days,
for the vehicle you're actually on. Payanam already reads every stretch at the hour you'll reach it.
This round adds two features built on that:

1. **Wait it out on the way** (built). Leaving at the chosen hour runs into weather that will move on?
   Payanam finds the stop and break length that dodges it, moves the break to a mapped stop that's
   open when you get there, and only offers it when it beats waiting at home.
2. **Remind me** (built). A calendar file for the chosen departure (or the break plan), with an alarm
   three hours before to re-check the forecast and one 30 minutes before to leave. It needs no
   account, server or API.

Both run entirely in the browser on data Payanam already fetches. They add no service, no key and
no quota.

## How the research was done

- Competitors were studied through their publicly documented, observable behaviour: what a user sees
  and can do. Nothing was decompiled, scraped or accessed past a login. Payanam's versions are
  independent implementations on open data.
- The REA reverse-engineering tools weren't needed. The features worth learning from are visible in
  normal use, and taking apart proprietary apps would risk their terms for no gain.
- Competitor feature descriptions below are as publicly documented and widely known. Before using
  any of them in marketing copy, check the current product, because these apps change often.
- Licences and limits for data sources were checked against the sources listed at the end. Where a
  term couldn't be confirmed, the table says so.

## What the leading products do well

| Product | Strengths worth learning from | What it leaves out (for Payanam's purpose) |
|---|---|---|
| Google Maps | Depart-at and arrive-by planning on predicted traffic. Immersive View for routes previews weather and traffic along a route, in selected cities. Offline areas, toll prices, EV chargers. | Weather is a preview, not a decision. It doesn't search a two-day window or suggest a break, and the vehicle type doesn't change the risk. |
| Apple Maps | Clean arrival-focused UI. EV routing that plans charging stops. Offline maps. | No reasoning about road weather across the trip. |
| Waze | Crowdsourced hazards. Planned Drives tells you when to leave, based on traffic, and syncs with your calendar. | "When to leave" covers traffic only. Weather, daylight, air and hill roads aren't considered. |
| Yandex Maps | A traffic forecast you can scrub through the day: a time slider on the map. | Traffic only. |
| HERE WeGo, TomTom | Offline maps, toll costs, long-distance EV planning, platform SDKs. | Same: conditions over time aren't the product. |
| Organic Maps, OsmAnd | Fully offline OSM maps. OsmAnd adds elevation profiles, route analysis by surface and slope, and weather layers. | Weather is a layer, not an answer, and there's no departure reasoning. |
| Windy | Detailed weather along a route at a chosen departure time. | Doesn't rank departures, doesn't know your vehicle's limits, and has no stops or opening hours. |
| Mappls (MapmyIndia) | India-specific road safety alerts and toll information. | Road events, not time-resolved weather risk. |

What to take from them:
- **Waze's "when to leave" plus a calendar.** Payanam does this for weather; "Remind me" is that idea.
- **Yandex's time slider.** Payanam's departure strip and play-through sweep already do this.
- **Windy's "weather along the route".** Payanam's base.
- **Offline maps (Organic Maps, OsmAnd).** On the roadmap below, at zero cost.

## What Payanam does that they don't

- **Decision over a two-day window**, not a preview. Every route at every departure hour, with a recommendation.
- **Mode-specific risk.** The same rain is fine in a car and dangerous on a two-wheeler. Truck rules
  are locked by tests.
- **India-first road knowledge:** wet ghats, snowbound passes, monsoon timing.
- **Stops that are open when you reach them**, not just stops that exist.
- **Honest provenance.** It names the forecast source and when it was read, says what that source lacks,
  and never invents a missing value.
- **New: weather-aware breaks.** For example (from a test forecast): "Leave now, take a 1 h 30 m break near km 96 on NH48, arrive 17 hours
  sooner than waiting at home." No product above offers this.

## Built this round

### Wait it out on the way

- **Where the code lives:** the search is in `src/domain/pause.ts` and the card is `src/components/trip/PauseCard.tsx`.
- **How it decides:**
  - For the departure you're viewing, it tries every point where you could pull over with breaks of
    30 minutes to 4 hours. The road after the stop is read at the later hours.
  - It skips the first 20 minutes, because a break that early is really a later departure, and the
    window already covers those.
  - It stops searching once the road before a candidate stop already holds the worst conditions,
    since no later break can fix those.
  - It picks the break that lowers the worst level you'd meet. Ties go to the shorter break, then to
    the later stop, so you stop close to the weather you're waiting out.
  - It moves the break to a mapped stop just before that point, open when you get there and food for
    longer breaks. If a stop needs a longer break to still clear the weather, it uses that. If no
    break length works there, it keeps the unnamed point.
  - It's only offered if it arrives at least 15 minutes sooner than the earliest equally calm later departure.
- **What the card shows:**
  - The trade in words, plus two ribbons on one clock: straight through, and with the break (the gap
    is the break, the colours are what you'd meet).
  - "Show the stop" on the map, and "Add to calendar" with the break in the description.
- **Tests:** `pause.test.ts` covers five cases:
  - a storm that crosses the road and passes;
  - the break moving to an open stop and skipping a shut one;
  - no advice when it's calm;
  - no advice when the weather sits on the road all day;
  - no advice when waiting at home is just as quick.
- **Checked in Chrome:** Mumbai to Pune with a synthetic forecast. The planner stopped at km 96 on
  NH48, just before the storm, for 1 h 30 m.

### Remind me

- **Where the code lives:** `src/lib/calendar.ts` builds an RFC 5545 event, and `CalendarButton` is on
  the verdict card and the break card.
- **What it does:** the event uses UTC times, escapes text, and folds long lines to 75 octets. It has
  two alarms: re-check the forecast (−3 h) and leave (−30 min). The description links back to the plan.
- **Tests:** `calendar.test.ts`.

## Built in round two (2026-11-11)

What to take from each product was decided by what they do in public, then built Payanam's way:

| Learned from | What Payanam built | Where it lives |
|---|---|---|
| Google Maps "Arrive by", Waze Planned Drives | **Arrive by.** Only departures that get there in time count. Among the calmest of those, it picks the latest one that still leaves 15 minutes spare. A strip that fades the hours that get in too late, and a deadline line on the timeline. When the deadline forces worse weather, it says so ("A calmer window opens at 12:00, but it gets in after 11:00"). | `recommend()` in `domain/window.ts`, `deadlineVerdict` in `domain/verdict.ts` |
| Google and Apple "Add stop" | **Stops on the way**, up to three. OSRM routes through them in order (one route, since OSRM only gives alternatives between two points), and they appear on the map and in the header. | `api/routing.ts`, `lib/trip.ts`, `TripForm` |
| Google and Apple EV routing | **Electric range.** Set the range on a full charge, and the trip is planned on chargers alone. The longest gap between chargers (open when you pass) is checked against 80% of the range, and a gap past it turns the story and the ledger red. It doesn't model charge time or connector types: the OSM data doesn't carry them reliably, so it says to check the connector. | `supplyFor()` in `domain/supply.ts` |
| Organic Maps, OsmAnd | **Offline trip.** "Offline" saves the plan and the route's stops in IndexedDB (newest 5). With no signal, the trip opens from the saved copy, clearly labelled with when it was read. A service worker keeps the app and the map tiles you've already viewed (capped at 1,500). There is no bulk tile download, to keep to OpenFreeMap's fair use. | `lib/offline.ts`, `public/sw.js` |
| (Payanam's own) | **Breaks on the map and the timeline.** "Show on the map" recolours the route with the break taken, puts a pause marker with its times on the map, and bends the timeline's line at the stop. | `App.tsx`, `RouteMap`, `JourneyChart` |

Measured, not estimated (Chrome, Delhi to Jaipur by car, 2026-11-11):

- **Requests per plan:** 1 to 2 routing, 3 to 4 Open-Meteo, 1 air quality, about 15 Photon reverse lookups and 14 Wikipedia lookups (for the story), about 35 terrain tiles from AWS Open Data, 1 Overpass (only because the stops index isn't built yet), and 25 to 30 basemap tiles.
- **Open-Meteo's free API** ([terms](https://open-meteo.com/en/terms), [pricing](https://open-meteo.com/en/pricing)) allows 600 calls a minute, 5,000 an hour and 10,000 a day, is for **non-commercial use only**, and can block IP addresses. Every location in a request seems to count as a call, because two plans in quick succession were enough to get a 429. One plan is roughly 200 to 250 calls. Calls are counted per visitor's IP, but Indian mobile networks share IPs between many users (carrier-grade NAT), so a popular launch would hit these limits. Self-hosting Open-Meteo (open source) before a commercial launch stays the plan; MET Norway already takes over when Open-Meteo refuses.
- **Cuts made:**
  - The wind layer samples 40 points instead of 54, and reuses a field it fetched in the last 15 minutes. Before, one plan triggered three wind requests.
  - Region and Wikipedia lookups are cached on the device (a month and a week), so planning the same road again asks neither.
- **Bundle:** the map engine (Leaflet, MapLibre, the style) now loads lazily while the splash plays. The first-paint bundle went from 763 kB to 608 kB (241 to 195 kB gzipped), even with this round's features added. MapLibre is heavy: the map chunk is 339 kB gzipped, more than the 200 kB estimated earlier. The REA web-bundle tool needs a live browser debugging session, so a build-time size report was used instead; it is exact per module.

## Built in round three (2026-11-19)

Smaller pieces first (round 2.5):

- **Journey card:** a shareable image of the plan (leave, arrive, the road's worst moment). `lib/journeyCard.ts`, `components/share/`.
- **Hand-off to Google Maps and Apple Maps** for turn-by-turn, with the same start, end and mode. `lib/navigate.ts`, `NavigateLinks`.
- **Old city names in search:** "Bombay", "Madras" and similar find today's city. `lib/placeNames.ts`.
- **Worth the wait:** `recommend()` no longer suggests a long wait for a small gain. It once proposed waiting 6 hours before a 50 minute drive from Udupi to Mangaluru.

Then the main round:

| Feature | What it does | Data | Where it lives |
|---|---|---|---|
| **Official hazards** | GDACS alerts near the route, above the verdict. For a cyclone, its forecast wind zones are read at the hour you'd reach each part of the road ("inside its 60 km/h wind zone near km 113 around 7:59"). | [GDACS](https://www.gdacs.org/gdacsapi/api): keyless, one event list per half hour, a cyclone's zones only when its centre is near the route. One or two requests a plan. | `api/hazards.ts`, `domain/hazards.ts`, `HazardAlert` |
| **Season planner** | Twelve months of the road from 25-year averages: the best months, the hardest one and why (rain, heat, frost, snow, a pass shut by snow), and how your month compares. | [NASA POWER](https://power.larc.nasa.gov/) monthly climatology (2001 to 2025): keyless, one request per grid cell, cached on the device. Costs nothing from the Open-Meteo quota. | `api/climate.ts`, `domain/season.ts`, `SeasonPlanner` |
| **River watch** | Every mapped river the road crosses, with the time you cross it and its forecast flow against today's. Not a flood warning, and it says so. | Rivers from OpenStreetMap via Overpass (one query along the road). Flow from GloFAS through [Open-Meteo's flood API](https://open-meteo.com/en/docs/flood-api), CC BY 4.0. About 3 Open-Meteo calls per crossing. | `api/rivers.ts`, `domain/rivers.ts`, `RiverWatch` |
| **Installable app** | A web app manifest and icons, so Chrome and Android offer "Install". | None. | `public/manifest.webmanifest`, `public/icons/` |
| **Fewer Open-Meteo calls** | Air quality is asked once per CAMS cell (about 45 km), not once per weather point. The wind layer samples 28 points instead of 40. Forecast cells are kept on the device for half an hour, so planning the same road again spends nothing. | Measured below. | `api/airQuality.ts`, `hooks/useWindLayer.ts`, `weather/engine.ts`, `lib/forecastShelf.ts` |
| **Routes kept on the device** | The same trip planned again within a few hours doesn't ask the public routing server again. | IndexedDB. | `lib/routeCache.ts`, `lib/idb.ts` |
| **Around shut passes** | Routing engines don't know a pass is snowbound. Payanam prefers the routes that cross the fewest shut passes, and asks for the open road beside a shut one where there is one. A pass with no way around stays on the route, marked No-go. | Pass seasons are the usual pattern, not a live BRO notice. | `domain/closure.ts`, `hooks/usePlan.ts` |
| **Offline map along the route** | Saving a trip with "Offline" also fetches the map tiles under its route (zooms 6, 8, 10 and 12, at most 480), so the service worker has them if the signal drops. Plans that aren't saved fetch nothing extra. | OpenFreeMap: one corridor per saved trip, never a region. | `lib/corridor.ts`, `lib/rememberCorridor.ts`, `App.tsx` |

Measured (Chrome, production build, real OSRM routes):

- **Open-Meteo calls per plan:** Delhi to Jaipur went from about 120 to about 70; Mumbai to Bengaluru from about 164 to about 115. The "200 to 250 per plan" figure in round two was an overestimate. Pune to Hyderabad adds 24 calls for its 8 river crossings.
- **Checked on live trips (2026-11-20):** Visakhapatnam to Bhubaneswar showed GDACS cyclone AKVAN-26 crossing the road between km 103 and km 436. Manali to Leh's best months are July and August, and November is marked No-go because Shinku La is shut. Pune to Hyderabad crosses 8 rivers, all steady. Chrome reports no installability errors, and the service worker is active.
- **Overpass is the weak link.** The main public server answered "at capacity" (502) on both days. Rivers back off and retry across servers for up to about 90 seconds, and they load after the plan, so the plan is never held up. On 2026-11-20 the private.coffee mirror answered; on 2026-11-19 it hung.

## Built in round four (2026-11-28)

The round's brief, and why each piece exists, is in [DESIGN.md](DESIGN.md). The engine was already strong, so most of the work was presentation, honesty and feel.

| Feature | What it does | Data | Where it lives |
|---|---|---|---|
| **The answer follows your hour** | The verdict, board line and journey card describe the departure you've selected, not only the recommended one. A hold names its nearest way out. | Derived. | `domain/answer.ts`, `components/plan/Answer.tsx` |
| **Honest edges** | When the road ends far from the place you asked for, Payanam says so ("No road reaches Colombo. The road ends 251 km short, near Rameswaram.") instead of giving a confident verdict. | One Photon reverse lookup, cached 30 days. | `domain/reach.ts`, `components/plan/useReach.ts` |
| **Wait somewhere worth it** | A suggested break moves to a place from the story near the road (a fort, a dam, a waterfall) when it still clears the weather. The break's length still comes from the forecast; places carry "hours not listed". | Wikipedia places already fetched for the story. | `domain/pause.ts`, `components/trip/PauseCard.tsx` |
| **The strip map** | One vertical diagram of the road replaces the Road, Story and Milestones tabs: clock, the sky at the hour you're there, the climb, the selected condition, and every event. Scrolling it moves the auto on the map. | Derived from the plan, story, stops and rivers. | `domain/strip.ts`, `components/plan/RoadStrip.tsx` |
| **Preview the drive** | Plays the trip in about 20 seconds: the auto drives the route, the camera follows, the clock shows real arrival times and each event becomes a caption. With sound on, a procedural road ambience follows the forecast (rain, wind, night). | Derived; Web Audio synthesis, no recordings. | `hooks/usePreview.ts`, `lib/preview.ts`, `components/shell/PreviewHud.tsx`, `sound/ambience.ts` |
| **Each road draws its kolam** | A sikku kolam generated from the road's traits (ghats, rivers, borders, support gaps, night share), with a plain-words legend. It marks the plan, the journey card and "Your roads" on home. | Derived. | `domain/fingerprint.ts`, `lib/kolam.ts`, `components/brand/Kolam.tsx` |
| **The plan remembers** | Reopen a trip and see one line on what changed since you last looked. Nothing is pushed; it's stored on the device. | localStorage. | `domain/since.ts`, `lib/lastSeen.ts`, `lib/recentRoads.ts` |
| **Honest photography** | The destination and story places get Wikimedia photos with the author and licence on every image. A photo taken near a place is captioned as such. | Wikipedia pageimages, Wikidata (P18, P948), Commons imageinfo: about 3 to 4 extra calls a plan, batched, standard thumbnail widths only. | `api/photos.ts`, `components/ui/Photo.tsx`, `public/sw.js` |
| **A calmer map** | Stone roads with a faint national-highway edge, hillshade relief, only the stops that decide something, the same treatment by night, and wind particles off until you ask (which also saves 28 Open-Meteo calls per home view). | [Mapterhorn](https://mapterhorn.com/) terrain tiles (Copernicus GLO-30), AWS Terrain Tiles as fallback. | `map/payanamStyle.ts`, `components/map/*` |
| **Phones and keys** | A snap bottom sheet with a time thumb pinned at every height, so scrubbing always recolours a visible route. Shortcuts: arrows, B, 1 to 3, Space, Esc, ?. | None. | `components/shell/MobileSheet.tsx`, `components/timeline/TimeThumb.tsx`, `hooks/useHotkeys.ts` |
| **Sound as an invitation** | Off by default; only an explicit "on" plays anything. The splash plays once, silently, never on a shared link, with a "Turn the key" chip. iOS gets an ambient audio session so the silent switch is respected. | None. | `sound/engine.ts`, `components/brand/Splash.tsx`, `components/shell/Settings.tsx` |

Checked on 2026-11-28: `tsc -b`, 318 tests and oxlint pass. axe-core reports no violations on home or a loaded plan (desktop and phone, light and dark), down from four serious rules before the round. Verified by screenshot at 1440, 1024, 820, 390 and 360 px in both themes, with no horizontal overflow.

## Zero-cost data: what Payanam relies on today, and the risks

| Service (today) | Terms, as checked | Risk | Zero-cost way out |
|---|---|---|---|
| OpenFreeMap vector basemap (`tiles.openfreemap.org`), drawn by MapLibre | No keys, no stated request limits, OSM data (ODbL) with attribution. Replaced the Esri tiles on 2026-11-11. | Low. Tiles you look at are fetched, plus up to 480 along the route when you save a trip with "Offline" (one corridor, never a region or a bulk download). | Self-host OpenFreeMap or a Protomaps PMTiles extract. Raster tiles still work through `VITE_TILES_LIGHT_URL` / `VITE_TILES_DARK_URL`. |
| OSRM demo router (`router.project-osrm.org`, `routing.openstreetmap.de`) | Best effort, for demos. Heavy use is forbidden, and the current FOSSGIS terms are in German and weren't checked in full. | Medium: can be rate-limited or withdrawn. | Self-host OSRM (BSD) or Valhalla (MIT) with a Geofabrik India extract. Valhalla also supports arrive-by. |
| Photon geocoder (`photon.komoot.io`) | "Be fair". Extensive use is throttled or banned, with no number published. | Medium. | Self-host Photon (Apache 2.0) with an India extract. |
| Overpass (stops fallback, rivers) | Guideline: under 10,000 queries and 1 GB a day per user (divide by 100 for anything regular). | Low for stops (the static index is primary). Medium for rivers: one query per plan, and the main server was at capacity on 2026-11-19 and 2026-11-20. | Build a rivers index from OSM extracts, the same way as the stops index. |
| GDACS (hazards) | Keyless, attribution required, low request rate asked. | Low: one or two requests a plan, shared for half an hour. | None needed. |
| NASA POWER (season) | Keyless, free, open to browsers. | Low: one request per grid cell, cached on the device. | None needed. |
| Open-Meteo / MET Norway (forecasts) | See [WEATHER.md](./WEATHER.md). | See WEATHER.md. | Self-host Open-Meteo. |

## Next, ranked

| # | Feature | Why | Data and cost | Effort |
|---|---|---|---|---|
| 1 | **Basemap independence** (built 2026-11-11) | Removes the one unclear licence. | OpenFreeMap or self-hosted Protomaps: free, OSM attribution. Trade-off: MapLibre GL bundle size. | Medium |
| 2 | **Arrive by** (built 2026-11-11) | "I must be in Pune by 18:00": filter and rank departures against a deadline, and include breaks. The window is already computed. | None (client-side). | Small |
| 3 | **Offline trip** (built 2026-11-11) | Ghats and passes lose signal. Save the plan (it's JSON) and the corridor's map tiles for offline use, as Organic Maps does. | IndexedDB, plus a PMTiles corridor extract. Free. | Medium |
| 4 | **Official hazard overlay** (built 2026-11-19) | Cyclones and floods crossing the route, from an authority rather than a model. | [GDACS API](https://www.gdacs.org/gdacsapi/api): no key, attribution required, low request rate. IMD needs onboarding (see WEATHER.md). | Small to medium |
| 5 | **Breaks on the map and the timeline** (built 2026-11-11) | Show the suggested break as a marker, and let "With the break" drive the map's colouring. | None. | Small |
| 6 | **Waypoints** (built 2026-11-11) | Multi-stop trips (family visits, freight drops). | OSRM supports via points. Free, but self-host for scale. | Medium |
| 7 | **Smoke and fire on the route** | Stubble-burning season haze in north India. | [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/api/map_key): free key, 5,000 transactions per 10 minutes. The key would be exposed in a browser-only app, so it needs a tiny proxy. Not zero-ops. | Medium |
| 8 | **EV charging on the route** (built 2026-11-11) | EV mode. | OSM `charging_station` (already in the stops index as `ev`). [Open Charge Map](https://openchargemap.org/about) needs a key and has mixed per-record licences, so OSM comes first. | Small |

Deliberately not planned:
- **Live traffic:** there's no open, free source.
- **Crowdsourced hazards (Waze-style):** they need a backend, moderation and scale, which isn't zero-cost.
- **Toll and fuel prices:** no verified open source for India was found, and inventing them would break the no-fake-data rule.

## React Native

- `src/domain`, `src/weather` and `src/lib/calendar.ts` are plain TypeScript with no DOM dependencies,
  so they port as they are.
- The sound engine uses the Web Audio API. On React Native, a library that implements the Web Audio
  API should run the same voices. Confirm the library choice when the app starts.
- Calendar export maps to the native calendar APIs.

## Sources

- Esri service description: [World_Light_Gray_Base](https://elevation3d.arcgis.com/arcgis/rest/services/Canvas/World_Light_Gray_Base/MapServer)
- OSRM: [API usage policy](https://github.com/Project-OSRM/osrm-backend/wiki/API%20Usage%20Policy), [routing.openstreetmap.de](https://routing.openstreetmap.de/about.html)
- OpenFreeMap: [openfreemap.org](https://openfreemap.org), [GitHub](https://github.com/hyperknot/openfreemap)
- Photon: [GitHub](https://github.com/komoot/photon), [OSM wiki](https://wiki.openstreetmap.org/wiki/Photon)
- Overpass: [OSM wiki](https://wiki.openstreetmap.org/wiki/Overpass_API)
- Protomaps: [downloads](https://docs.protomaps.com/basemaps/downloads), [open source](https://protomaps.com/blog/open-core-to-open-source/)
- Valhalla: [GitHub](https://github.com/Valhalla/valhalla)
- GDACS: [terms of use](https://gdacs.org/About/termofuse.aspx), [API quickstart](https://data.gdacs.org/Documents/2025/GDACS_API_quickstart_v1.pdf)
- NASA FIRMS: [MAP_KEY](https://firms.modaps.eosdis.nasa.gov/api/map_key), [2025 Q&A](https://appliedsciences.nasa.gov/sites/default/files/2025-05/Part%203%20FIRMS%202025%20Q&A%20Session.docx.pdf)
- Open Charge Map: [about](https://openchargemap.org/about), [terms](https://beta.openchargemap.org/about/terms)
