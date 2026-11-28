# Payanam: product direction

> பயணம் (payanam) is Tamil for *journey*.
> **Maps tell you where. Payanam tells you when, and what the road will be like when you're on it.**

This document is the working strategy for evolving the HaulGuard foundation into Payanam. The round-four design direction (the plan's four layers, the strip map, the kolam, sound as an invitation) is in [DESIGN.md](DESIGN.md) and takes precedence where the two differ. It records
what exists, what we keep, where the product is going, which free data makes it possible, and the
brand and motion system. It is opinionated on purpose; challenge it in review.

---

## 1. Where we start

HaulGuard was a weather-aware truck route checker with a Django backend. Payanam (in `web/`) has
already moved past it:

| Area | State today | Verdict |
| --- | --- | --- |
| **Departure window**: every route scored at every departure hour for 48 h, from one forecast fetch | Built, tested | **Keep. This is the core.** No mainstream map does it. |
| Pure, tested domain layer (`src/domain/`, no React, no fetch) | Built | **Keep.** It is the asset that ports to mobile unchanged. |
| Six lenses: sky, air (Indian AQI), light, heat, land (wet ghats), support gaps | Built | Keep; extend (glare added, see §3). |
| Freight rules and hours-of-service in truck mode | Built, locked by tests | Keep as-is; the original assessment logic is preserved. |
| Time-distance chart (a Marey diagram), 3D risk terrain | Built | Keep; it becomes the brand's signature motif (§6). |
| Live wind particles | Built | Keep. |
| Leaflet + Esri raster tiles | Built | **Redesign.** Licensing risk and a look we can't own (§5). |
| Brand moment, motion system | Ad hoc springs per component | **Replaced this session** with a reveal and shared tokens. |
| Places, stories and "what's out there" | None | **Started this session** ("Along the way"). |

The weakness is not quality, it's breadth: today Payanam answers one question (*when should I leave?*)
very well. The opportunity is to answer every question a traveller has about the *time* dimension of a
journey, and to make the journey itself feel meaningful, not just survivable.

## 2. The landscape, and the gap

What the big platforms optimise, and what they leave out (observations at the time of writing; verify
before quoting externally):

| Platform | Strength | What it doesn't do for a traveller |
| --- | --- | --- |
| Google Maps | Coverage, live traffic, places database, reviews | Weather is a destination glance, not a forecast along the route at your ETA. No "when to leave" across weather, light and air. |
| Apple Maps | Craft, privacy, offline areas, hiking | Same: conditions where you are or where you're going, not where you'll *be*. |
| Waze | Crowd-reported hazards, live re-routing | Strictly now. Nothing about tonight's storm or tomorrow's fog. |
| Yandex Maps | Hour-by-hour traffic forecasts | Traffic only, Russia-centric. Proves people value "what will it be like later". |
| HERE WeGo, Organic Maps | Offline maps | Navigation only; no conditions model. |
| Komoot | Route character: surface, elevation, community highlights | Leisure-focused; weather is a side panel; no departure optimiser. |
| Drive-weather apps | Forecast along a route | Usually paid, US/EU-centric, one departure at a time, weather only. |

**The gap.** Everyone routes in *space*, and treats *time* as "now". Journeys happen across hours: fog
lifts, monsoon cells pass, the sun drops into your windscreen, AQI peaks at dusk, the only fuel stop
for 90 km closes at 10 pm. **Nobody owns the time axis of a journey.** That's Payanam's territory.

**Why India first.** The problems are sharper there: monsoon ghats, winter fog on the Indo-Gangetic
plain, severe AQI, long night drives, two-wheelers as the majority vehicle, sparse support on rural
stretches. A product that's right for NH48 in July is right anywhere.

## 3. The USPs

Ranked by how much they set Payanam apart, crossed with how cheaply we can build them for free.

### Built
1. **When to leave.** The departure window over 48 h, three routes, every hour, read at your ETA.
2. **Sun glare** (new). Low sun dead ahead is a classic cause of sunrise and sunset crashes, and as far
   as we can tell no mainstream navigation app warns about it. Payanam computes the sun's position
   locally (`domain/sun.ts`, no API), compares it with the road's heading at each checkpoint, and
   suppresses it under cloud. It feeds the Light lens and the departure ranking, so "leave 40 minutes
   earlier and the sun is still behind the ghats" can become a recommendation.
3. **Along the way** (new). The trip told as a story: the waterfall, the dam, the hill station, the
   state border, the sunset, the highest point, where the weather turns. Every line is **timed for the
   departure you've selected**, and the clocks roll as you drag the window. It turns a route into a
   journey, and it's built from Wikipedia, OpenStreetMap and local sun maths, so it costs nothing.

4. **Open when you get there** (new). Google shows "open now". Payanam knows *when* you'll reach each
   fuel pump, dhaba, charger and hospital, reads its OSM `opening_hours` on the place's own clock, and
   drops the ones that will be shut from the gap you'll actually drive: "Last open fuel for 348 km".

### Next (highest leverage first)
5. **Season planner.** Past the 16-day forecast horizon, use Open-Meteo's historical and climate APIs:
   "Manali to Leh: best in the second half of June; fog risk on the Delhi leg peaks in early January."
   The departure window, scaled from hours to months.
6. **Journey card.** A shareable poster rendered client-side: the Marey line through the forecast
   field, the story's highlights and the milestones. It's the growth loop, and every share is the brand.
7. **River and flood watch.** Open-Meteo's flood API (GloFAS river discharge) for the rivers a route
   crosses during monsoon.
8. **Forecast-change alerts.** "The severe stretch now arrives 3 h earlier." This is the first feature
   that needs a server (push). See §5 for doing it at zero cost.
9. **Journey memory.** Local-first trip history as personal analytics: kilometres by state, sunrises
   on the road, the ghats you've crossed. Private by default, and it becomes the reason to come back.
10. **Driver view.** A glanceable "next 50 km" for a phone on the dash: next hazard, next open stop,
    the sun.

### Deliberately not doing
- Live traffic and turn-by-turn voice navigation. Hand off to the user's navigation app with a
  deep link; competing with Google on traffic is unwinnable without fleet data.
- Reviews and ratings. That needs a moderation business.
- Scraping IMD, Google or any source without an open licence (§4).

## 4. The free data ecosystem

Status key: **verified** means the terms were checked during this work; **confirm** means it comes
from prior knowledge, so confirm the terms before production.

| Need | Source | Licence and terms | Limits | Used | Production path |
| --- | --- | --- | --- | --- | --- |
| Forecast, air, elevation | Open-Meteo | Data CC BY 4.0. Free API is **non-commercial only** (verified) | <10k calls/day, 5k/h, 600/min (verified) | Yes | Paid plan for commercial use, or self-host (the server is open source) |
| Flood, history, climate | Open-Meteo Flood / Archive / Climate APIs | As above | As above | Next | As above |
| Car routing | OSRM demo (run by FOSSGIS) | Best effort; heavy use forbidden; reselling access forbidden; commercial use needs attribution (verified) | ~1 req/s quoted (confirm) | Yes | Self-host OSRM or Valhalla with an India extract |
| Bike and foot routing | FOSSGIS `routing.openstreetmap.de` | Same policy | Same | Yes | Self-host |
| Search | Photon (komoot) | Fair use (confirm) | Unpublished | Yes | Self-host Photon (OSM data) |
| Reverse geocode (borders) | Photon `/reverse` | Fair use (confirm) | Unpublished | **New** | Self-host, or ship state boundary polygons and test locally (no calls at all) |
| Stops and opening hours | Overpass API (OSM) | ODbL attribution; fair-use guidance (confirm) | ~10k queries/day guidance (confirm) | Yes | Dedicated instance or a pre-extracted corridor index |
| Places along the route | Wikipedia GeoData API | Text CC BY-SA; send a meaningful User-Agent; 3 or fewer concurrent requests; 429 when over (verified, 2026 policy) | Experimental limits | **New** | A caching proxy (§5); Wikidata (CC0) for structured facts |
| Sun, glare, sunrise | Computed locally | n/a | n/a | **New** | n/a |
| Map tiles today | Esri Light/Dark Gray Canvas | **Risk:** Esri's terms generally require an ArcGIS account for basemap use; the service is in mature support (confirm) | n/a | Yes | **Replace** (next row) |
| Vector map tiles | OpenFreeMap | No key, no limits, no registration; provided as-is (verified) | None stated | Next | Or Protomaps PMTiles on static storage (self-hosted, ODbL) |
| 3D terrain | Mapterhorn (open DEMs, PMTiles), AWS Terrain Tiles (open data) | Open data (verified for both) | None stated | Next | Static hosting |
| Fires | NASA FIRMS | Free MAP_KEY required (confirm) | Per-key | Later | |
| Disasters | GDACS | Open feeds (confirm) | | Later | |
| Indian open data | data.gov.in (OGD India licence) | Free API key (confirm) | Per-key | Later | Fuel prices, highway data where published |

**Weather in depth.** Provider-by-provider terms, the multi-provider engine and the path to a self-hosted
forecast server are in [WEATHER.md](WEATHER.md).

**Rules we hold ourselves to.** Keyless and browser-direct where the provider allows it. A meaningful
User-Agent or `Api-User-Agent` once a proxy exists. Attribution visible wherever data appears (the
footer, the story section, the map). No reverse-engineered or scraped proprietary endpoints. IMD has no
open API, so Payanam doesn't use IMD data until one exists.

## 5. Architecture evolution

**Principle: the domain is the product.** `src/domain/` is pure TypeScript with no React and no fetch.
Keep it that way, and it becomes `packages/core` in a monorepo shared by the web app and an Expo app.

1. **Map engine: Leaflet to MapLibre GL JS.** This is the biggest single upgrade for both identity and
   mobile.
   - **Identity.** A Payanam map style (paper-and-ink in light mode, night-road in dark, NH yellow and
     SH green road casings, Tamil and Latin labels) means the map itself is the brand, not someone
     else's basemap.
   - **Motion.** Pitch and bearing camera choreography: fly along the route, tilt into ghats, follow
     the departure scrubber with the camera.
   - **3D.** Terrain from Mapterhorn; the risk landscape can sit *on* the real land.
   - **Mobile.** MapLibre Native through `@maplibre/maplibre-react-native`, with the same style JSON.
   - **Migration.** Put a `MapAdapter` interface behind `RouteMap` (routes, markers, fit, layers). Port
     the wind layer to a MapLibre custom layer. Ship behind a flag.
2. **Zero-cost edge cache when traffic matters.** A Cloudflare Worker (free tier) in front of
   Overpass, Wikipedia and Photon. It caches corridor queries, sends a proper User-Agent, rate-limits
   us before we hurt a community server, and hosts push subscriptions for alerts. It's still no backend
   in the database sense.
3. **Offline.** A PWA service worker caches the plan, the story and the corridor's tiles. On mobile,
   MapLibre offline packs for the corridor.
4. **Self-hosting for scale** (not zero cost, but cheap): OSRM or Valhalla plus Photon on one small VM
   with an India extract.

## 6. Brand

**Name.** Payanam, பயணம். Tamil-rooted, easy to say in any language, and it means the thing.

**Mark.** The Indian highway milestone: a white stone with a yellow NH cap. It's recognised by every
Indian traveller, unique among map brands, and it scales from a 16 px favicon to a billboard. Road
class carries through the system: NH yellow, SH green.

**Signature motif: the line through time.** E.J. Marey's 1880s train timetable plotted distance
against time, and every journey became a diagonal line. Payanam's trip line through the forecast field
is that diagram, and the motif recurs everywhere:
- the splash's route ticking off clock times;
- the loading tracer;
- the time-distance chart;
- the story's rail;
- (next) the journey card.

**Design language: Pulli.** A kolam starts as a grid of dots (*pulli*) with one unbroken line drawn
through them. Payanam reads a road the same way: checkpoints and hours are the dots, the journey is the
line. The lattice is the ground the splash's road is drawn on; checkpoints light as the traveller
passes; the loader draws a line through a row of dots; the departure window is a dot matrix (one
column per hour, filled to its margin); the story's rail and the ticket tear lines are dotted. பயணம்
appears once at scale, outlined, as the hero's signature. The tokens and rules live at the top of
`src/index.css`.

**Type.** Mona Sans (wide, variable width) for display, Geist for the interface, Geist Mono for every
number and time, Noto Sans Tamil for the Tamil name. The width axis is part of the motion vocabulary:
words *arrive* condensed and widen as they land.

**Colour.** Day is a cool sage stone (#e6e8e3) with ink (#101315); night is a blue-black drive
(#0a0c0f). The basemap is tinted into the same land (sage by day, deep neel by night) so the map reads
as Payanam's own. One accent, Neel (indigo), for action and selection: blue is the one hue the risk
scale never uses, so a selection can't be mistaken for a warning. Milestone yellow is for brand moments
only (the mark, daylight, landmarks). A five-step risk scale (green, amber, orange, red, violet)
reserved for conditions, never decoration. Appearance follows the system or is pinned in settings.

**Layout.** The map is the stage on every screen. Before a trip, the question and the composer sit
over the subcontinent; the composer then morphs into the plan's journey header. On desktop, time lives
on the map: a dock under the route holds the departure scrubber (with a play sweep that re-colours the
route hour by hour) and opens into the chart or the 3D landscape. On phones the map is fixed and the
plan is a sheet that scrolls up over it, which is the same shape a React Native bottom sheet takes.
Hovering a story line or a milestone rings its spot on the map.

**Voice.** Verdicts, not dashboards: "Leave 6:30. Leaving now meets fog from the start." Plain words,
specific numbers, no hype, no dashes in UI copy.

## 7. Motion language

Everything moves like a vehicle: it pulls away with weight and settles without overshooting its mark.
The tokens live in `src/lib/motion.ts` and are plain objects, so the same values drive Reanimated
on mobile.

| Token | Use |
| --- | --- |
| `EASE.glide` `[0.32, 0.72, 0, 1]` | The house curve: fast start, long arrival |
| `EASE.route` | Paths drawing and looping |
| `SPRING.snap` | Toggles and pills |
| `SPRING.settle` | Cards and rows rising in |
| `SPRING.travel` | Panels, sheets and the brand hand-off |
| `SPRING.type` | Headlines on the width axis |

**The reveal** (`components/brand/Splash.tsx`): "the road writes the name".
1. Contour lines settle into focus.
2. A route draws in with a traveller at its head, ticking clock times as it goes.
3. It arrives at a milestone that rises from the road.
4. The name lands letter by letter along the width axis.
5. The road continues under it and writes பயணம்.
6. **The hand-off.** The mark and name fly into the planner header (shared layout, no crossfade) while
   an iris opens from the milestone onto the live map, which settles from a slight zoom.

It plays once per session, click or any key skips it, and reduced motion gets the finished lockup.

**Rules.**
- Motion explains: drawing a route shows direction, rolling clocks show re-timing, the iris shows
  you're arriving somewhere.
- Animate transform and opacity. Masks and clip-paths only for one-off brand moments.
- Every animated piece has a reduced-motion path.

## 8. Web today, mobile tomorrow

- **Already mobile-shaped:** the bottom-sheet planner, touch-first controls, `dvh` layouts, and a
  domain with no DOM.
- **Path:** a monorepo with `packages/core` (domain, API clients, motion tokens) shared by `apps/web`
  and `apps/mobile` (Expo, MapLibre React Native, Reanimated, a bottom-sheet sheet).
- **Mobile-only wins:**
  - background forecast-change alerts;
  - a dashboard-mounted driver view;
  - offline corridor packs;
  - sensor-driven glare (the compass heading confirms which way you're facing).

## 9. Roadmap

| Phase | Scope |
| --- | --- |
| **Done** | Static stops index (weekly CI from Geofabrik, tiles served with the site, Overpass only as fallback); seasonal pass closures; plan screens split into a lazy chunk (main bundle 238 to 211 KB gzip); forecast and elevation caching. Open when you get there (opening hours at your ETA, gap and story line); Overpass failover. Brand reveal and hand-off; motion tokens; route-tracing loader; sun-glare hazard; "Along the way" (Wikipedia places, state and country borders by bisection, sunrise and sunset, highest point, weather turns) with map landmarks; copy fixes. |
| **Next (reliability first)** | **Forecast capacity**: today each plan costs ~100-150 metered calls (10 variables, elevation from terrain tiles, a wider grid on long trips). At launch, move to Open-Meteo's paid Standard plan behind a Cloudflare Worker that holds the key and caches by grid point and hour; at scale, self-host Open-Meteo (same API, one setting). A proxy in front of the *free* API would not help: it would funnel every user through one IP's allowance, and the free tier is non-commercial. Then: MapLibre migration with a Payanam style (also removes the Esri licensing risk); journey card. |
| **Then** | Season planner; river and flood watch; multi-stop trips and pace control; PWA offline. |
| **Mobile** | Monorepo split; Expo app with the driver view and alerts. |

## 10. Honest limits

- The free tiers are for building and for non-commercial use. A commercial Payanam needs an Open-Meteo
  plan and self-hosted routing and geocoding. Budget for it before launch.
- Glare uses the road's heading at checkpoint spacing (up to 1 km of road either side). It catches
  long straight sun-facing stretches, not every bend.
- Wikipedia coverage is uneven: rich around heritage corridors, thin on rural roads. The story
  degrades to borders, sun and terrain, which still read well.
- Open-Meteo's free limit is per connection (about 5,000 location-calls an hour). One heavy tester
  exhausted it in an afternoon; Indian mobile carriers share IPs between many users. This is the free
  stack's binding constraint at launch, ahead of routing.
- The pass list is curated, not live: BRO opens and closes roads on its own schedule each year.
- Opening hours are mapped for a minority of Indian stops. Unmapped ones count as "likely open", so
  the feature removes known-shut stops rather than claiming the rest are open.
- Routing doesn't know seasonal closures (Manali to Leh routes in November although the pass is shut).
  OSM `access:conditional` and seasonal tags could fix this later.
- Borders come from reverse geocoding samples refined by bisection, so they land within a few km, not
  at the exact boundary post.

Competitive research, the zero-cost data audit (including the basemap licence risk) and the feature roadmap are in [FEATURES.md](FEATURES.md).
