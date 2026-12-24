# Graphics handoff: what's left to do

Written 24 December 2026 against `main` at `1e43094`. Each work item below is meant to be picked up by a
separate thread. Read "Shared context" first, then your own item. File names are current as of that commit; check
they still hold before relying on them.

## Status

| | Item | Size | State |
|---|---|---|---|
| | Lower chase camera, sky, clouds, sun and moon | | Done (PR 9) |
| | Dust, exhaust, soil, chaff, spray, crops parting | | Done (PR 12) |
| | Detail levels, crop draw distance, smoother motion | | Done (PR 12), awaiting a real laptop test |
| 1 | Performance follow-up | S–M | Waiting on the laptop result |
| 2 | Small fixes | S | Ready |
| 3 | Living soil | M | Ready |
| 4 | Tractor and implement models | M–L | Ready, but settle the art style first |
| 5 | Yard, terrain and trees | M | Ready, but settle the art style first |
| 6 | Weather | L | Do after 1 |
| 7 | Seasons | L | Do after 3 and 6 |
| 8 | Wildlife | M | Ready |
| 9 | The farm as your score | M–L | Best after 5 |
| 10 | Alternative looks and photo mode | S–M each | Ready to prototype |
| 11 | Harvest time-lapse | M | Ready |

**Suggested order:** 2, 1, 3, then a decision on style (10), then 4 and 5, then the rest.

**Decision needed from Hugh:** keep the current natural low-poly look, or go stylised (see item 10)? Items 4 and 5
depend on it. Until it's answered, don't start large model work.

---

## Shared context

**The game:** three.js 0.187, TypeScript, Vite. No image or model files: everything is built in code. It's played in
a browser, including on an **older laptop where it ran slowly**, so frame cost matters for every item.

**Rules of the codebase**
- `src/sim/` is pure game logic, unit tested, and must never import from `src/render/`. The renderer reads the game
  and never changes it.
- The simulation reports to the outside through `game.onEvent` (sounds, bumps) and `game.onWork` (a tile an
  implement just changed). Each holds a **single** listener: `main.ts` owns `onEvent`, `Effects` owns `onWork`.
  Don't overwrite them; fan out if you need another listener.
- Anything that must survive a reload goes through `src/sim/save.ts`: bump `SAVE_VERSION` (currently 6), add a
  migration and test it. Read `.agents/memory/farm-save-safety.md` first: unreadable saves must never be replaced.

**Where things live in `src/render/`**

| File | What it does |
|---|---|
| `scene.ts` | Renderer, sun, fog, ground, `setQuality`, `warmUp` |
| `skyPalette.ts` | All sky, fog, sun, ambient and cloud colours, keyed to sun height |
| `sky.ts` | Sky dome shader, sun, moon, clouds |
| `lighting.ts` | `DayNight` (sun and moon position) and `Lamps` (everything that lights up at night) |
| `cameraRig.ts`, `cameraClearance.ts` | Chase, cab and overhead cameras; avoiding walls, trees and boulders |
| `fieldView.ts` | Soil texture and crops for one field, in 6×6-tile chunks |
| `cropModels.ts` | Crop shapes, simplified versions, and the shader for wind, parting and distance fade |
| `effects.ts`, `particles.ts`, `particleMeshes.ts` | Dust, smoke and debris |
| `quality.ts` | Low / Medium / High settings and the automatic adjustment |
| `bake.ts` | Merges the still parts of a model into one mesh |
| `tractorView.ts`, `machineryView.ts` | Tractor and implements; the shed and parked machines |
| `worldView.ts`, `standView.ts` | Buildings, roads, trees, boulders, lamps; the farm stand |
| `person.ts`, `shiftView.ts` | People; the separate scene for the farm stand game |

**Performance rules learned the hard way**
- Crops were about 75% of the frame cost, unlit lamps about 20%. Measure before and after; the software renderer in a
  cloud session gives useful comparisons, not real frame rates.
- Every light costs time on every lit pixel. Register lamps with `Lamps` so they leave the scene by day, and avoid
  adding new real lights. Glow sprites are far cheaper.
- `warmUp` draws one frame in each light state at load. New materials must exist by then, or the first dusk stutters.
  Changing the **number** of visible lights at any other time rebuilds shaders and causes a pause.
- Use `bake()` on still parts. List anything that moves, hides or changes colour in its `moving` argument, or give it
  its own material. `bake` only merges parts that use the shared `mat()` colours.
- Repeated things should be instanced. Give any new cost a value in `quality.ts` so Low can cut it.
- Don't rebuild a whole field when one tile changes; `FieldView` tracks changed tiles and chunks.
- `FieldView.drawn` packs what it compares per tile. If you add per-tile state that affects looks, add it there.

**Drawing and simulation are out of step on purpose.** The simulation runs at a fixed 60 steps a second, and the
tractor and farmer are drawn between steps (`followTractor`). Anything attached to the tractor on screen must use the
drawn position (`t` in the `main.ts` frame loop), not `game.tractor`, or it will jitter.

**Tone mapping:** three were tried and rejected. AgX washed colours out; ACES and Neutral made trees black and dusk
too dark. The game uses none. Don't add one without checking dusk and night.

**Running and checking**
- `npm ci` fails outside Replit until item 2a is fixed. Workaround, in a scratch copy: replace
  `http://package-firewall.replit.internal/npm/` with `https://registry.npmjs.org/` in `package-lock.json`.
- `npm run dev`, `npm test`, `npm run typecheck`, `npm run build`. All 198 tests passed at PR 12.
- `/crops.html` shows every crop at every stage.
- In the dev build, `window.game` lets you jump time, move the tractor or fill fields. Setting `game.time` to
  `((hour - 7.5 + 24) % 24) / 24 * 600` gives that hour.
- Look at the result at morning, noon, about 19:30, about 20:30, 21:20 and midnight; in all three cameras; and on foot.
  In several cases this caught problems the tests missed.

**Avoiding clashes between threads**
- `main` moves quickly. Merge it before opening a pull request and re-check on screen, not just with tests.
- `fieldView.ts`: items 1, 3 and 7. `tractorView.ts`: item 4. `worldView.ts`: items 2, 5, 7 and 9.
  `sky.ts` and `skyPalette.ts`: items 6 and 7. `effects.ts`: items 6 and 8. Run items sharing a file one at a time.

---

## 1. Performance follow-up

**Why:** Hugh reported a low, jerky frame rate on an older laptop. A large fix shipped, but only a software renderer
was available to test it: the starting scene went from 348 ms a frame to 170 (High), 109 (Medium) and 97 (Low).

**First step:** get the result from the laptop. The button beside mute shows, for example, "Auto (Low) · 45 fps". Ask
also when any jerkiness happens: turning, harvesting, dusk, or all the time.

**If it is still slow on Low, try in this order**
1. **Shadows.** Low still draws a 1024 shadow map for everything but crops. Turning shadows off with a soft blob under
   the tractor is likely the biggest remaining saving. With shadows disabled, prevent a shader rebuild mid-game.
2. **Trees.** All 240 are always drawn and cast shadows. Cut shadows by distance.
3. **Draw calls.** About 120–180 a frame. The active tractor, stand and people are the likely remainder.
4. **Crops.** Simplify the nearest tier further, or draw fewer rows on Low.
5. **Frame rate cap.** A steady 30 can feel better than an uneven 40.

**If it is fast but jerky:** profile for spikes first. Suspects are autosave (every 5 seconds, writes the whole farm),
garbage collection from per-frame allocations in `Effects`, and crops switching stage.

**Also consider:** a separate draw distance setting. Today it is tied to the detail level (260 / 130 / 75 m).

**Done when:** the laptop holds a steady rate Hugh is happy with, and the before and after are recorded.

## 2. Small fixes

**a. `npm ci` fails outside Replit.** Five entries in `package-lock.json` point at a Replit-internal server. Point them
at `registry.npmjs.org` without changing versions, and check Replit still deploys. Replit may write them back, so
look for a setting that stops it.

**b. Roads flicker where they overlap.** Every `dirt()` area in `worldView.ts` sits at the same height (0.01). Give each
a tiny offset or a draw order. Item 5 would replace this properly.

**c. Floating signs cover the tractor.** "FUEL", "MACHINERY SHED" and similar signs pass between the low camera and the
tractor as you drive away. Fade a sign as it nears the camera, or while the player stands in its zone. Signs come
from `labelSprite` in `util.ts`, used in `worldView.ts`, `machineryView.ts` and `fieldView.ts`.

**d. Boulder impact burst hasn't been seen.** `Effects.bump()` is unit tested but was never checked on screen.

**e. Messages overlap the HUD** in narrow windows (seen at 800 px wide): the toast runs under the mute button and the
market panel.

**f. Backed against a building,** the camera goes nearly top-down and the zone sign covers part of the tractor. Fixing
(c) may be enough.

## 3. Living soil

**Why:** the ground is now the weakest thing on screen. Soil is 4 texture pixels per 2 m tile with hard edges, so
stubble looks like blocks and plowed land looks flat. The low camera makes it more obvious.

**What to build**
- **Real furrows.** Plowed and seeded soil with ridges that catch low sun. Crop rows sit at `ROW_Z` offsets (+0.75 and
  −0.25 m), and furrows must line up with them.
- **Fresh soil that dries.** Dark and damp just after plowing, paling over a minute or two.
- **Tyre tracks** behind the tractor on soil, stubble and grass, fading with time.
- **Stubble with short cut stalks** instead of tan squares.
- **Blended edges** where soil meets grass and where one state meets another.

**Suggested approach:** keep one small data texture per field (one pixel per tile: state, crop stage, fertilized, time
since worked) and move the detail into a shader on the field plane: furrow shading, noise and edge blending. That
replaces the per-pixel painting in `paintTile`. A bump effect in the shader is cheaper than real geometry; try it first
and judge at 19:30, when the sun is low. For tracks, draw into a per-field texture, or use a ring buffer of flat
quads.

**Watch out for**
- An earlier trial with plain smoothing removed the blocks but looked blurry. Real detail is needed, not just filtering.
- The soil colour under distant crops matters: beyond the draw distance it is all you see of the crop (`GROUND_TINT`).
- Boulder tiles, fertilized tiles and the six field sizes all need to keep working.
- Drying can be visual only. Don't put it in saves unless there's a gameplay reason.
- Low should fall back to something cheap.

**Done when:** plowed, seeded, stubble and grass are distinct and unblocky from all cameras, tracks show where you have
driven, and the frame cost on Low is no worse than now.

## 4. Tractor and implement models

**Why:** the crops are more detailed than the machine you look at all game, and buying a new tractor only changes its
colour.

**What to build**
- A distinct shape for each: **Scout 50** (small, open, quick), **Farmhand 80** (the current one, refined),
  **Workhorse 200** (bigger cab and hood), **Titan 400** (articulated or tracked, dual wheels).
- Implements that fold when raised or parked. The parked sprayer already narrows; animate it.
- A **grain tank that visibly fills** in the crop's colour (`game.grain`), and a stream of grain when unloading.
- **Dirt and rust** that build as condition falls (`tractorCondition`, `implementCondition`), cleared by a repair.
- Mirrors, number plate, working indicators, wipers for item 6.

**Watch out for:** collisions use a fixed radius and drive physics use one wheelbase, so size changes must look right
without touching handling, or be handled deliberately with tests. `Effects` assumes positions for the exhaust
(0.45, 1.75) and rear wheels (±1, −0.8), `CameraRig` uses the cab eye point, and parked bays are 5 m wide. Make these
part of a per-tractor description rather than constants. The driver must stay separate from the merged body so it can be
hidden on foot and in the cab view.

**Done when:** each tractor is recognisable in silhouette from the chase camera and nothing breaks in the cab view, the
shed, the implement yard or at night.

## 5. Yard, terrain and trees

**Why:** the land is flat, roads are plain rectangles, buildings are boxes, and every tree is one shape.

**What to build**
- Roads with soft, irregular edges, wheel ruts and a grass centre strip, as one piece (fixes 2b).
- Three or four tree shapes, hedgerows, and grass tufts and wildflowers near the camera.
- Fences and gates around fields, and a pond or stream outside the playable area.
- Building detail: windows, gutters, a weathervane, clutter in the yard.
- Storage that shows: bins appearing at the silo as storage is upgraded (`storageLevel`).

**Watch out for:** the simulation is flat, so keep playable ground level or purely visual. `groundDust` uses the
rectangles returned by `buildWorld` to decide where dust rises, so keep them matching the roads. Trees are passed to the
camera so it can rise over them. Trees and small plants need instancing and a cutoff on Low. Tree shadow sides are
rather dark at midday; lifting them is a cheap win.

## 6. Weather

**What to build:** clear, cloudy, rain, storm and morning mist, changing gradually, with forecasts in the HUD if it
affects play.
- Rain streaks, splashes, puddles in ruts, darker soil and wet roofs. No dust when wet.
- Low mist at sunrise by bringing the fog nearer. Heavier cloud and dimmer sun through the palette.
- Rain sound in `src/audio/sound.ts`, wipers in the cab view.

**Decide first:** is weather only visual, or does it change growth, spraying or stand customers? Ship the visual version
first unless told otherwise. If it affects play, it belongs in `src/sim/` with tests and a save migration.

**Suggested approach:** a pure function from game time to weather, seeded so it repeats, like `daylight.ts`. Blend its
result over `skyPalette` rather than adding colours elsewhere. Follow the camera with a small volume of rain in one draw
call; the existing puff particles are too expensive for it.

**Watch out for:** rain covers the whole screen, which is the worst case for the older laptop.

## 7. Seasons

**What to build:** spring blossom, summer, autumn leaves and winter snow, through grass, tree, sky and light colours.
Changing sunrise and sunset times is optional and affects play (stand hours, lamps, tests in `daylight.test.ts`).

**Decide first:** season length (a day is 10 minutes) and whether crops are limited by season. Colour-only seasons are
much smaller. The ground, trees and `GROUND_TINT` colours are fixed today; route them through one season palette, the
way `skyPalette.ts` handles the sky. The README roadmap lists seasons and weather under M5.

## 8. Wildlife

**What to build**
- **Gulls** that gather behind the plow and drift off when you stop.
- **Crows** that land on freshly seeded tiles and scatter when you approach.
- **Fireflies** over fields at night, butterflies by day, and a cat or dog in the yard.

**Suggested approach:** drive birds from `game.onWork` (share it with `Effects`; see the rule on listeners). One
instanced mesh for all birds with wing flapping in the shader. Fireflies are glow points, not lights. Keep it visual:
crows shouldn't eat seed unless Hugh asks. Off or reduced on Low.

## 9. The farm as your score

**Idea:** the farm shows how you're doing.
- **Prospering:** fresh paint, flower beds, bunting at the stand, more birds, a better farmhouse.
- **Struggling:** weeds at field edges, peeling paint, a broken fence, a bank notice after missed payments
  (`loanMissed`).

**Suggested approach:** a pure, tested function in `src/sim/` giving a 0–1 prosperity from `assets`, `loan`,
`loanMissed`, `stats.earned` and average condition, eased so it changes over days. The renderer turns props on in
stages. It needs no save data if it is worked out from what is already saved.

**Watch out for:** `bake` merges walls into one mesh, so paint that changes needs its own material.

## 10. Alternative looks and photo mode

Prototype these as a full-screen pass with a switch, take before and after pictures, and let Hugh choose. This also
settles the style decision for items 4 and 5.
- **Toy diorama:** blur the top and bottom of the overhead view, lift the colours and put the farm on a tabletop.
  Cheapest, and suits the current models.
- **Storybook:** ink outlines, watercolour shading and paper grain. The most distinctive, and makes simple shapes look
  deliberate. Outlines need a depth and normal pass, which is costly.
- **Retro postcard or 32-bit:** limited palette, dithering, low resolution. Could even run **faster** than normal, which
  makes it interesting for the laptop.
- **Photo mode:** hide the HUD, pause, free camera, time-of-day slider, filters from above, save a picture.

**Watch out for:** extra passes cost most on weak graphics chips. Edge smoothing is built into the renderer today and is
lost when drawing to a texture unless multisampling is requested. The farm stand game draws a separate scene and needs
handling too.

## 11. Harvest time-lapse

**Idea:** when you finish a field, the camera orbits it while your work replays at high speed.

**Suggested approach:** record tile changes with timestamps from `game.onWork`, plus the tractor's position a few times a
second. Replay into a copy of the field drawn by its own `FieldView`, so the real farm is never touched. Pause the game
while it plays, make it skippable, and offer it as a prompt rather than forcing it. Keep recordings in memory only.

**Watch out for:** define "finished" with care: boulder tiles can't be worked (`Field.workable`), and the player may
leave part of a field.

---

## Starting a thread

Paste this and change the item number:

> Read `docs/graphics-handoff.md` in hughshannon/tractor-sim: all of "Shared context", then item N. Check it against the
> current code, then build it. Merge the latest `main` first, keep Low detail as fast as it is now, and check the
> result on screen at several times of day and in each camera. Show me before and after pictures before opening a pull
> request.
