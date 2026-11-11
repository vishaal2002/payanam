# Payanam (பயணம்)

**Every condition on the road, at the hour you reach it.** India first.

Most weather apps tell you the forecast where you are. Most route planners tell you the fastest way there. Neither
tells you what you'll actually drive, ride or walk into, because the weather moves while you do.

Payanam reads what changes along a road and over time: weather, air quality, daylight, heat, hill roads and the
support along the way. It reads each stretch **at the hour you'll be on it**, for every departure over the next 48
hours, and answers two questions together: *which way* and *when to leave*.

> "Payanam" (பயணம்) is Tamil for *journey*. The name lives in `config.appName`.

## What it does

- **A brand reveal that hands off to the map.** The road draws itself in, ticking clock times, arrives at a
  milestone and writes the name (in Latin, then Tamil). The mark and name then fly into the planner while an iris
  opens onto the live map. Once per session; click or any key skips; reduced motion gets the still lockup.
- **Along the way.** The trip told as a story: waterfalls, dams, temples, hill stations, state borders, sunrise and
  sunset, the highest point and where the weather turns, each **timed for the departure you've picked**. Drag the
  departure and every clock rolls to its new time. Places are diamonds on the map too.
- **Open when you get there.** Fuel, chargers, food and hospitals are checked against their OpenStreetMap
  `opening_hours` at the moment you'll reach them, on the place's own clock, for the departure you've picked. A pump
  that's shut when you pass doesn't count toward the longest gap, and a long gap becomes a line in the story: "Last
  open fuel for 348 km".
- **Snowbound passes.** Route engines don't know that Shinku La, Baralacha La or Zoji La are shut in winter. Payanam
  carries a checked list of seasonal Himalayan passes with their usual months, reads each one at the date you'd reach
  it, marks a shut pass No-go (Severe at the edges of the season) and says why, above the verdict.
- **Sun glare.** Payanam works out where the sun is (locally, no API) and flags stretches where a low sun sits dead
  ahead and the sky is clear. It's part of the Light lens and the departure advice.

- **Live wind on the map.** Particles stream along the current Open-Meteo wind field, coloured calm to gale. It's
  one batched request per settled view, pauses while you pan, and becomes still streamlines under reduced motion.
- **Type.** Mona Sans set wide for display (its width axis animates headlines into place), Geist for interface
  text, Geist Mono for figures.
- **A verdict, not a dashboard.** "Leave 9:00 AM. Leaving now meets severe fog 55 mi in; waiting 2h 6m brings the
  worst down to low." When nothing in the window is safe, it says *Hold off*.
- **Departure window.** One bar per departure hour for the next two days. Colour is the worst condition you'd
  meet; height is your margin. Drag or arrow-key through it.
- **Your trip through the forecast.** A time–distance chart: distance down, clock time across, each cell the
  forecast risk at that place and hour. Your trip is a line through it. Drag the line to change when you leave.
- **Risk landscape (3D).** The same time-distance data as terrain: storms rise as ridges and your trip is a
  tube laid over them. Orbit it, hover for detail, click to set the departure. three.js loads only when opened.
- **Six lenses on one road.** Sky (weather), Air (Indian National AQI, estimated from PM2.5/PM10), Light (driving
  after dark), Heat (feels-like temperature), Land (wet ghat and hill gradients from elevation) and Support (fuel,
  EV charging and hospitals from OpenStreetMap, with the longest gap). Every lens feeds the departure advice; pick one
  and the map recolours to it.
- **Milestones.** Checkpoints styled as Indian highway milestones: road-class cap (yellow NH, green SH) with the
  destination and kilometres left, plus arrival time and the condition there.
- **Five ways to travel**, each with its own routing profile, pace and thresholds: car, truck, motorcycle, bike,
  walk. A crosswind that's nothing in a car is a hazard on a bike, and any snow is High on two wheels.
- **Freight rules built in.** Truck mode carries the original freight rules unchanged (wind/rain/snow bands,
  wind-on-load escalation at 30,000 and 40,000 lb) and FMCSA hours-of-service breaks on the timeline.
- **Links are the plan.** The whole trip lives in the URL, so a shared link reopens the same trip with a fresh
  forecast. Recent trips stay in your browser.

## Architecture

There is no backend. Every service is public, keyless and called directly from the browser (all send
`Access-Control-Allow-Origin: *`):

| Need | Service | Default |
| --- | --- | --- |
| Hourly forecast | Open-Meteo | `api.open-meteo.com/v1` |
| Routes, car | OSRM demo server | `router.project-osrm.org` |
| Routes, bike and foot | FOSSGIS OSRM | `routing.openstreetmap.de/routed-{bike,foot}` |
| Place search | Photon (komoot) | `photon.komoot.io` |
| Air quality | Open-Meteo air quality | `air-quality-api.open-meteo.com/v1` |
| Elevation | AWS Open Data Terrain Tiles (Terrarium PNG, decoded in the browser); Open-Meteo elevation as fallback | `s3.amazonaws.com/elevation-tiles-prod` |
| Stops (fuel, EV, hospitals, food) | Static index built weekly from the Geofabrik India extract (OSM, ODbL) | `/stops/` on this site |
| Stops outside the index | OpenStreetMap via Overpass, with failover | `overpass-api.de`, then `overpass.private.coffee` |
| Places along the route | Wikipedia GeoData API (CC BY-SA) | `en.wikipedia.org/w/api.php` |
| State and country borders | Photon reverse geocoding (OpenStreetMap) | `photon.komoot.io/reverse` |
| Sun position, glare, sunrise and sunset | Computed in the browser | none |
| Map tiles | Esri light and dark gray canvas | `server.arcgisonline.com` |

Every base URL is configurable through `VITE_*` variables (see `.env.example`), so you can point at
self-hosted OSRM or a commercial Open-Meteo plan without code changes.

```text
src/
├── config/env.ts        Every external URL, read from env with keyless defaults
├── lib/http.ts          The only network code: timeouts, retry with backoff on 429/5xx, typed ApiError
├── api/                 Typed clients: places, routing, forecast (raw responses never leave this folder)
├── domain/              Pure, tested logic with no React and no fetch
│   ├── modes.ts         Travel modes: routing profile, pace, thresholds
│   ├── risk.ts          Conditions → risk level + dominant factor (+ wind-on-load rules)
│   ├── journey.ts       Route → evenly spaced, timed checkpoints; hours-of-service stops
│   ├── window.ts        Forecast assignment, per-departure evaluation, ranking, recommendation
│   ├── sun.ts           Solar position, glare, sunrise and sunset (no API)
│   ├── story.ts         "Along the way": place picking, borders, the timed story
│   └── verdict.ts       Plain-language verdict
├── lib/motion.ts        Motion tokens: easings, springs, stagger (shared with a future mobile app)
├── hooks/usePlan.ts     Orchestrates a plan with stages and cancellation
└── components/          brand/ (splash), trip/ (form, verdict, routes, story, milestones), timeline/, map/
```

**How one plan works.** Routes come back with per-segment durations. Each route gets up to 48 checkpoints, timed
from those durations (×1.12 and hours-of-service stops for trucks). Checkpoints snap to a forecast grid, so
alternatives share points and a plan stays under 240 forecast locations. One batched Open-Meteo call returns
hourly series covering 48 h of departures plus the trip. Because every checkpoint has hourly data, evaluating
another departure is a lookup, not a request: 49 departures × 3 routes are scored in the browser instantly.

**Ranking** (the original rules, extended over time): fewest no-go km, then severe km, then high km, then
distance-weighted mean risk (within 0.1 is a tie), then trip time. The recommended departure is the **earliest**
hour that reaches the mildest worst-level on offer. Waiting has a cost, so a later hour only wins by making the
trip meaningfully safer, not by shaving an average. The 0–100 *margin* score explains the ranking but never
decides it.

## The stops index

`.github/workflows/stops-index.yml` runs every Monday: it downloads the Geofabrik India extract, keeps fuel, charging,
hospitals, restaurants, fast food and toilets with `osmium`, and runs `scripts/build-stops-index.ts` to write 1-degree
tiles (`public/stops/{core,food}/<lat>_<lng>.json`) plus `index.json`. It commits only when a tile changed. Cars load
the `core` layer; walkers and cyclists also load `food`. Routes outside the index's coverage fall back to Overpass.

To build it yourself (Node 24+, osmium-tool):

```bash
osmium tags-filter india-latest.osm.pbf nwr/amenity=fuel,charging_station,hospital,restaurant,fast_food,toilets -o stops.osm.pbf
osmium export stops.osm.pbf -f geojsonseq -a type,id --geometry-types=point,polygon -o stops.geojsonseq
node scripts/build-stops-index.ts stops.geojsonseq public/stops
```

## Develop

```bash
npm install
npm run dev        # http://localhost:5180
npm test           # domain tests: rule boundaries, load rules, HOS, sampling, departure window
npm run typecheck
npm run lint
npm run build
```

## Deploy

Static site. On Vercel: import the fork, set **Root Directory = `web`**, and Vercel will use `vercel.json`.
No environment variables are required. This deploys as its own Vercel project and domain; it shares nothing with
the original HaulGuard deployment.

## Limits worth knowing

- The OSRM demo, FOSSGIS and Photon servers are free, rate-limited community services. For real traffic,
  self-host OSRM and Photon and set the `VITE_ROUTING_*` / `VITE_PLACES_BASE_URL` variables.
- Open-Meteo's free tier is for non-commercial use (10k calls/day; each location counts).
- The default Esri gray-canvas tiles likely need an ArcGIS account for production use. Swap them through
  `VITE_TILES_*`, or move to MapLibre with OpenFreeMap vector tiles (see docs/VISION.md).
- Open-Meteo meters each location as a call, per connection: about 5,000 an hour. A plan uses at most 240
  (forecast points, 10 variables each; elevation comes from free terrain tiles), the wind layer ~90 per new view.
  Forecasts are cached for 30 minutes, but many users behind one carrier IP (common on Indian mobile networks) will need a caching proxy or a paid
  plan.
- Overpass is only a fallback now (routes outside the stops index), and it's often at capacity.
- Wikipedia asks for 3 or fewer concurrent requests; the story stays within that. Put a caching proxy in front
  before real traffic.
- Forecast-model visibility is noisy, so it can raise road modes to Severe but never to No-go.
- Thresholds for non-truck modes are reasoned defaults, not regulation. Payanam is guidance, not a guarantee.

## Roadmap

The full product direction (competitor gaps, USPs, the free-data ecosystem with licensing notes, brand, motion and
the mobile path) is in [docs/VISION.md](docs/VISION.md). Near-term items:

1. **Forecast-change alerts.** Re-plan a saved trip and show what moved ("the severe stretch now arrives 3 h
   earlier"). Needs push or email delivery, which is the first feature that would need a server.
2. **Multi-stop trips and pace control.** Waypoints; your own cycling or walking speed.
3. **Driver view.** A glanceable "next 50 miles" mode for a phone on the dash.
4. **Printable trip brief** for dispatchers: checkpoints to watch, stops, hold advice.
5. **More hazards.** Air quality, UV and heat index for walking and cycling; road-surface ice from temperature
   history.
