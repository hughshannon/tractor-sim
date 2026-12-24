# Tractor Farm 🚜

A browser-based, low-poly 3D tractor farming simulator built with Three.js, TypeScript and Vite.

Drive your tractor, harvest, plow, seed and grow crops, sell grain at the silo and expand your farm with
bigger implements, a better tractor and more land.

## Play

```bash
npm install
npm run dev        # http://localhost:5000
```

| Key | Action |
| --- | --- |
| W A S D / Arrows | Drive & steer |
| Shift | Brake |
| Space | Lower / raise implement |
| F | Get out of / into the tractor (on foot: W A S D to walk, Shift to run) |
| X | Hitch / unhitch an implement |
| E | Interact: machinery shed, garage & shop, sell grain at silo, refuel, bank, farm stand |
| 1 – 7 | Choose seed (wheat, corn, canola, potatoes, tomatoes, pumpkins, sunflowers) |
| C | Cycle camera: chase / cab (first-person) / overhead |
| Mouse wheel | Zoom |
| Mouse drag | Look around (cab view) |
| M | Mute / unmute sound |
| G | Graphics detail: auto / low / medium / high |
| H | Help |

**Loop:** harvest ripe crops → sell at the silo → plow stubble → seed → (spray fertilizer) → wait for growth → harvest again.
Buy and repair equipment at the garage. Prices drift over time, so check the market panel before selling.

**Machinery shed & implement yard** (south of the garage): drive into an empty bay of the shed and press E to park and
climb into another tractor. Each tractor keeps its own fuel and tank. Then drive to an implement and press X to hitch it:
a painted outline shows where to stand and which way to face, and turns green when you are lined up. Reverse up to plows,
seeders and sprayers; drive forward up to harvesters. X also unhitches, leaving the implement where it stands. The garage
can bring back anything left out on the farm. New tractors and implements are delivered here.

**Spending money:**
- **Sprayer** (6/12/18 m): fertilize growing crops for $2/tile to get +40% yield.
- **Grain storage** (10k / 25k / 60k L, built from the garage): unload at the silo and sell later, when prices peak.
- **Wear & repairs**: tractors wear with distance driven, implements with time worked. Below 50% condition they
  work slower and burn more fuel; at 0% they stop. Repair at the garage workshop.
- **Equipment tiers**: Scout 50 (fast utility), Workhorse 200, Titan 400; 9 m implements need 180 hp.

**Boulder fields:** two cheap plots south of the yard, **Boulder Meadow** ($9,000) and **Rocky Ridge** ($13,000), are
strewn with giant boulders. The tractor can't drive through them, and the ground under each one can never be farmed. A
lowered implement that hits a boulder stops the tractor dead and takes damage, so steer wide implements around them
or raise them (Space) to get past.

**Vegetables & the farm stand:** potatoes, tomatoes, pumpkins and sunflowers are planted, grown and harvested like
grain, but the silo won't take them. Drive to the **farm stand** by the road (east of the silo) and press E to stock it from
the tank. Between 07:00 and 20:00 customers walk in from the road and buy what's on the counter. More kinds of produce
and lower prices bring more customers; premium prices earn more per sale. Upgrade the roadside cart to a farm stand
($6,000) or farm shop ($18,000) for more space and more customers. A wholesaler buys a tank of produce at half price.

**Man the stand yourself:** stop near the stand, press F to climb out, walk up to it and press E (while it is open and has
stock) for a 75-second serving mini-game. Customers come up four counters with what they want in a speech bubble. W/S
switches counter and 1 – 4 slides potatoes, tomatoes, pumpkins or sunflowers down it (or pick with A/D and slide with
Space). Wrong orders slide back and must be caught. Customers served early slide back a tip. You have three hearts, and
lose one when a customer reaches your end, a returned crate falls, or a crate is sent to nobody. Sales use the stand's real
stock and pay 25% over the stand price, plus 10% for a perfect shift. Premium prices make customers less patient. The farm
clock keeps running, but crates still on the counters go back in stock when you pack up.

**Easy mode** (the default, good from about age six) has fewer, slower customers who each want one thing, shows the number to
press in every bubble, and gives five hearts. Wrong or wasted crates and tips come back by themselves, so hearts are only
lost when somebody waits too long. In either mode you can click a counter and a crate instead of using the keys, and play
again straight away when a shift ends.

**Bank:** short of money? The bank, west of the garage, lends up to $8,000 plus half of what you've paid for land,
buildings and equipment. Interest is 3% per game day. Each morning at 07:30 the bank collects 10% of the balance. If
you can't cover it, a 3% late fee is added instead. Repay early at any time.

## Development

```bash
npm test           # unit tests for the simulation (vitest)
npm run typecheck
npm run build      # static build into dist/
```

**Crop models** are built procedurally in `src/render/cropModels.ts` (one low-poly model per crop per growth stage).
Run `npm run dev` and open `/crops.html` to see every crop at every stage side by side; add `?at=col,row` to zoom
on one plot (e.g. `?at=4,0` for ripe wheat).

```
src/
  sim/      pure game logic: fields, crops, tractor physics, market, economy (unit tested)
  render/   three.js scene, tractor & implement meshes, field textures + instanced crops, camera
  ui/       DOM HUD and garage/shop
  core/     input
```

## Deploying on Replit

The repo includes a `.replit` config. Import the GitHub repo into Replit, press **Run** for the dev server,
and use **Deploy → Static** (build: `npm ci && npm run build`, public dir: `dist`).

## Roadmap

- [x] M1 Driving, camera, world
- [x] M2 Fields + plow
- [x] M3 Seed, grow, harvest
- [x] M4 Economy, HUD, shop
- [x] Synthesised sound (engine, implements, effects, ambience)
- [x] Day/night cycle (10-minute days, floodlit yard, tractor headlights & work lights, field-edge lights)
- [x] Gradient sky with sun, moon and drifting clouds; low chase camera that rises while working
- [ ] M5 Seasons, weather, save/load
- [x] Effects: wheel dust, exhaust, soil, chaff and spray; crops part around the tractor
- [x] Graphics detail levels with automatic adjustment, simplified distant crops and crop draw distance
- [ ] M6 Minimap, touch controls
