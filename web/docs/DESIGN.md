# Payanam design direction: round four, "the road as you'll drive it"

This is the working brief for the round-four redesign. It sits on top of [VISION.md](VISION.md), which
it does not replace: the Pulli language, the type system, the auto rickshaw and the "moves like a
vehicle" motion rules all stay. Where this document and VISION.md disagree, this one is newer.

## 1. The diagnosis

The engine is world class and the presentation is not.
- A plan is a document of seven tabs (Verdict, When, Routes, Road, Story, Season, Milestones) in about
  seven visual styles. Three of them repeat the distance axis and two repeat the time axis.
- The map buries the route under hundreds of fuel and hospital pins. The light basemap's green state
  highways compete with the low-risk green.
- The verdict headline does not follow the departure you select. An unreachable destination (Chennai
  to Colombo, Mumbai to Port Blair) gets a confident verdict.
- On phones the map disappears as soon as you scroll, so scrubbing time recolours a map you can't see.
- The splash blocks every load, including shared links, and sound can start without a choice.
- There is no imagery at all, although Wikimedia has free, attributable photos along most Indian roads.

## 2. The idea

**Two axes, one line.** Time (when you leave) and road (where you are), with the journey drawn as one
line through both. Every screen is one of the two axes, and the map is where they meet.

The first-time feeling we're after: *this app already knows what my drive will feel like, hour by
hour, and it shows me instead of telling me.*

## 3. Information architecture

### Home
- The map is framed on India (not Türkiye to Mongolia). A soft scrim sits behind the hero copy so the
  map labels never run through the headline.
- The composer is in the first viewport on every device. On a 390 x 844 phone, "Find my window" is
  visible without scrolling.
- **Your roads.** Recent trips show as cards that carry each road's kolam (§5.4), drawn from the plan
  you last saw. Example trips sit beside them for first-time visitors.

### Plan: four layers, not seven tabs
1. **Header.** A photo of the destination, when Wikimedia has an honest one, as a banner with its
   credit. Then from and to, and a two-line meta row (mode, km, duration) that never truncates. Then
   the road's kolam (small), Edit, Share and Offline.
2. **Answer.** The verdict for the *selected* departure, in one sentence plus a mono "board line"
   (`LEAVE 06:30 · ARRIVE 10:07 · fog clears by km 40`).
   - Hazards and pass closures are inline condition chips inside the answer, not stacked cards above it.
   - "Since you last looked" is a single line when anything changed (§5.5).
   - One primary action, chosen by the verdict:
     - Go or care: **Navigate** (a menu with Google or Apple Maps).
     - Wait: **Remind me** at the better time.
     - Hold: neither; show the way out (§5.6).
   - "Back to the best departure" is the primary action whenever you're off the best departure.
   - The journey card and calendar are secondary.
   - **The worth-it break** (§5.3) is the alternative, directly under the answer.
3. **When** (phones only; desktop keeps it in the dock):
   - The departure strip, with hour and day labels.
   - Calm runs drawn and labelled as bands ("Best 05:00 to 09:00").
   - A one-line legend.
   - The chart, which is 2D by default.
   - **Which way** appears only when there is more than one route, as composition bars (km by
     condition per route).
4. **The road.** The strip map (§5.1). It replaces Road, Story, Milestones and the separate river
   block. Lens chips sit at its head.
5. **Another month.** Season, collapsed to one line unless it matters. It opens and moves up when the
   whole window is bad or a pass is shut.

Provenance becomes a one-line footnote under the answer. The section nav drops to at most four chips
(Answer, When on phones, Road, Season), sized as 44 px targets.

### The map
Show only stops that decide something:
- the last open fuel or charger before a gap;
- the gap's edges;
- the hospital nearest the worst stretch;
- the break place.

Everything else is a 4 px tick on the route casing, expanding to pins at zoom 11 or closer or on
hover. Other map rules:
- The basemap roads are muted to stone; NH yellow is a thin accent. Risk colours own the map.
- Relief comes from free terrain tiles (Mapterhorn hillshade, AWS fallback).
- Dark mode gets road classes and the same labels as light.
- Remove start and end pills where the basemap already labels the city.
- The playhead auto (§5.2) marks *where you'll be*.
- Wind particles are opt-in. They are off by default, and that also saves 28 Open-Meteo calls per home
  view.

### Phones
A real bottom sheet with three snap points:
- **peek** (about 24%): the answer and leave/arrive;
- **half**: 50%;
- **full**: about 92%.

The handle drags and flings, and the map stays live behind it. A compact time thumb (the departure
strip, one row) is pinned to the bottom edge at every snap point, so scrubbing always recolours a
visible route. Tapping a lens, a strip row or a hazard drops the sheet to half and flies the map.
Settings becomes a phone sheet.

## 4. Visual identity, refined

- **Keep:** Mona Sans (display, width axis), Geist (UI), Geist Mono (every number and time), Noto Sans
  Tamil (the name), Neel as the one accent, milestone yellow for brand moments only, the five-step
  risk scale for conditions only, sage stone by day and blue-black by night, and the grain.
- **Editorial rhythm.**
  - Section titles stay "Word *italic word*", but get more air: 32 px above each layer, 12 px under its
    title.
  - Body copy is capped at about 62 characters.
  - Use `text-wrap: balance` on headings and `pretty` on paragraphs.
- **Type scale (px).**

  | Role | Size |
  |---|---|
  | Hero | 72 to 88, clamp |
  | Verdict | 40 to 48 |
  | Layer title | 22 |
  | Body | 15 |
  | Meta | 13 |
  | Data minimum | 13 (never 10 to 11 px data text) |
  | Mono figures | Tabular |

- **Contrast.** Light-mode risk colours fail as text. Add `--risk-N-ink` text tokens (4.5:1 or better)
  and use them wherever a risk colour sets text. Darken light `--ink-3` to clear 4.5:1 on `--bg`.
- **Surfaces.** Fewer cards. A layer is a titled run of content on the panel, and only the answer is a
  raised card. No cards in cards. Inner tiles are reserved for data you can touch.
- **Photography.**
  - Real Wikimedia photos only, always with a credit (author, licence, link). No stock, no AI, no
    "photo of somewhere similar".
  - Photos taken near a place (rather than of it) are captioned as such.
  - Style: 12 px radius, a 1 px inner edge, a soft fade-in from a blurred placeholder colour. No duotone
    on the photo itself.
  - The banner fades into the panel at its foot.
- **Icons.** Phosphor, one weight per context (regular in UI, bold at 12 px or under). No emoji in UI.
- **Copy.** Plain words, specific numbers, no exclamation marks, no em or en dashes in visible copy,
  sentence case. Every sentence traces to a number the engine computed.

## 5. Signature features this round

### 5.1 The strip map ("The road *as you'll drive it*")
A vertical diagram of the road, read top (start) to bottom (arrival). It is the merged Road, Story and
Milestones layer. The columns, left to right:
1. **Clock.** The time you reach each row, rolling when the departure changes.
2. **Sky.** A thin vertical band coloured by the sun's altitude at the hour and place you'll be there
   (night, dawn, day, dusk), dimmed by cloud. Rain shows as fine diagonal hatching. The sky is never a
   risk colour.
3. **Profile.** Elevation as a filled silhouette turned sideways, so ghats read as a bulge.
4. **Condition.** The selected lens's level per stretch, on the five-step scale.
5. **Events.** Places (with photo), borders (state names in their own script), rivers (with flow
   status), passes, the summit, sunrise and sunset, weather turns, last open fuel and gaps, the break.

Rules:
- Rows are spaced by distance, with a minimum gap so labels never collide.
- Long empty stretches compress with a visible "··· 64 km ···" break.
- Scrolling the strip reports the km under its reading line. The map's playhead auto moves there and
  the map pans gently if it leaves the view: the story scrolls the map.
- Tapping a row focuses that point on the map.
- The domain builds a pure `StripModel`; the component only lays it out.

### 5.2 The map as time machine
- **Playhead.** The mini auto sits on the route at a km, heading along the road. It is driven by the
  strip's reading line, by hovering the chart, and by the preview.
- **Crossfade.** Re-colouring on scrub crossfades instead of snapping.
- **Preview the drive.** One button (the dock's play on desktop, the answer card on phones) drives the
  auto along the route at the selected departure:
  - about 16 to 24 s for any trip;
  - the camera follows in 2D;
  - a clock HUD ticks the real arrival times;
  - each strip event becomes a caption chapter, and the strip scrolls in sync.

  Pause, scrub and Escape all work. Reduced motion steps through still chapters instead. With sound
  on, a procedural ambience (§6) follows the forecast at each stretch.

### 5.3 Wait somewhere worth it
When the best plan includes a break, prefer to take it at a place from the story that fits the break
window and is near the road:

> Leave now. Spend 1 h 30 m at Karla Caves (km 58, 1.2 km off the road). The Bhor ghat clears by 15:00.

Rules:
- The break length still comes from the weather search, never from an invented visit time.
- Places have no listed hours, so say so.
- If no place fits, fall back to food or fuel stops, as today.

### 5.4 Each road draws its kolam
A deterministic Pulli kolam generated from the road's own traits:
- the dot grid scales with distance;
- loops are ghats;
- crossings are rivers;
- breaks in the frame are borders;
- the stroke's warmth is the night share;
- open corners are support gaps.

It always comes with a legend in plain words: "285 km · 2 ghats · 610 m climb · 1 river · best Nov to
Feb". It appears in the plan header (small), the journey card (large) and the home's "Your roads"
cards. No trait is invented. A trait that hasn't loaded yet (rivers, season) is simply not drawn
until it arrives, and then it draws itself in.

### 5.5 The plan remembers
Reopen a trip and see one line on what changed since you last looked:

> Since yesterday 21:10: best departure moved 06:30 to 05:30. Ghat rain dropped from high to moderate.

- The snapshot is stored per trip on the device (localStorage).
- Nothing is pushed, so the copy never implies alerts.
- The change line appears only when something material moved: the best departure by an hour or more,
  the worst level, or the verdict tone.

### 5.6 Honest edges
- **Unreachable.** If the road ends far from the place you asked for (more than 25 km, or more than
  10% of the trip), say so plainly and name where the road ends:

  > No road reaches Colombo. The road ends at Dhanushkodi, 54 km short, across the Palk Strait.

  The verdict is suppressed and the plan is labelled as reaching the road's end.
- **Hold with a way out.** A no-go names the blocking stretch and the nearest fix: leave at X, take
  route B, or break at km Y.
- **Missing data looks missing.** Hatched grey, never a safe green bar.

## 6. Motion and sound

Motion keeps VISION.md §7, and adds the following:
- **`MotionConfig reducedMotion="user"`** at the root. Every map flight takes `animate: false` under
  reduced motion. CSS `animation-delay` is zeroed too.
- **Numbers roll.** Leave, arrive and strip clocks roll digit by digit: up when a time gets later,
  down when it gets earlier.
- **The answer re-reads.** When the departure changes, the verdict text crossfades (opacity and 4 px
  y), and it doesn't remount.
- **The plan arrives as a reveal.** The loader is the auto drawing the route, then the kolam filling
  in stage by stage (route, terrain, places).
- **In-view reveals in the plan sheet** are gentle (opacity and 8 px), once per element, and never on
  data that changes with the departure.
- **Never animate** `font-stretch`, blur on glass, or layout properties in loops. Long-running loops
  must stop: the wind pauses when idle or covered, and the 3D view renders on demand.

### Sound: an invitation, not a gate
This reverses the round-two "on by default" choice, as asked in the round-four brief.
- **Off by default.** A three-state preference: unset (silent), on, off. Only an explicit "on" makes
  sound. There is no autostart and no global gesture unlock.
- **The splash is an invitation.** It plays silently and without blocking, on the first visit only,
  and never when a trip link opens the app. A small "Turn the key" chip lets you opt in; the score
  then joins mid-reveal. The wordmark and Settings replay it.
- **Settings.** Sound on or off, a volume control (master default about 0.35), and "Road ambience
  during previews".
- **iOS.** Set `navigator.audioSession.type = 'ambient'` where it exists, so the silent switch is
  respected and your music isn't interrupted.
- **Cues kept:** tap, select, depart, ready (by verdict tone), error, done, and the scrub detent (risk
  as pitch).
- **Ambience (new).** Procedural Web Audio (no recordings, no calls), only during a preview:
  - road hum scaled by speed;
  - rain from the forecast mm/h at each stretch;
  - wind from gusts;
  - night crickets after sunset.

  It's mood, labelled as such, and it fades out when the preview ends.

## 7. Keyboard
| Key | Action |
|---|---|
| ← / → | One hour (Shift: six hours) |
| B | Best departure |
| 1 / 2 / 3 | Pick a route |
| Space | Preview the drive |
| Esc | Stop the preview, or close the sheet |
| ? | Shortcut list |

Shortcuts are ignored while typing in an input. Focus moves to the plan's heading when a plan starts.
The skip link lands on a focusable target. The map's checkpoint paths are not tab stops.

## 8. Quality bar
- Desktop 1440 and 1024, tablet 820 portrait, phones 390 and 360. Light and dark, all verified by
  screenshot.
- 44 px touch targets, a 16 px minimum for inputs (iOS zoom), no horizontal overflow, safe-area insets,
  and a `theme-color` that follows the theme.
- Fonts preloaded. The map chunk starts after first paint. No new runtime dependency without a reason
  written in the PR.
- `tsc -b`, `vitest run` and `oxlint` stay green. Domain additions come with tests. Truck risk bands,
  freight rules and hours of service stay equivalent to the original (tests lock them). Copy may improve,
  with its tests updated in the same change.
- Zero cost:
  - Wikimedia stays within 200 requests per minute, batched, with `Api-User-Agent`.
  - No new Open-Meteo calls (and wind off by default removes 28 per home view).
  - No bulk tile downloads.
