import { beforeEach, describe, expect, it } from 'vitest';
import { PRODUCE_IDS } from '../src/sim/crops';
import { DAY_LENGTH } from '../src/sim/daylight';
import { BUILDINGS } from '../src/sim/farm';
import { Game } from '../src/sim/game';
import { BAYS, BAY_Z, SHED } from '../src/sim/machinery';
import { decodeSave, snapshot } from '../src/sim/save';
import { CRATE, EASY_HEARTS, HEARTS, LANES, SERVICE_BONUS, SHIFT_LENGTH, type ShiftCustomer, type StandShift } from '../src/sim/shift';
import { resolveBox } from '../src/sim/tractor';

const idle = { throttle: 0, steer: 0, brake: false };
const STEP = 1 / 60;

function run(g: Game, seconds: number, input = idle) {
  for (let t = 0; t < seconds; t += STEP) g.update(STEP, input);
}

/** Farmer out of the tractor beside the stand, with some of everything in stock. */
function atStand(stock = 60): Game {
  const g = new Game();
  let s = 1;
  g.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  Object.assign(g.tractor, { x: 29, z: -5, heading: Math.PI / 2 });
  for (const id of PRODUCE_IDS) g.standStock[id] = stock;
  g.toggleOnFoot();
  return g;
}

describe('getting out of the tractor', () => {
  it('steps out beside the tractor, walks, and climbs back in', () => {
    const g = new Game();
    g.toggleOnFoot();
    expect(g.farmer).not.toBeNull();
    expect(g.canBoard).toBe(true);
    const parked = { ...g.tractor }, fuel = g.fuel;
    run(g, 3, { throttle: 1, steer: 0, brake: false });
    expect(g.tractor).toEqual(parked);
    expect(g.fuel).toBe(fuel);
    expect(g.farmer!.z).toBeGreaterThan(parked.z + 5);
    g.toggleOnFoot();
    expect(g.farmer).not.toBeNull(); // too far away
    Object.assign(g.farmer!, { x: parked.x + 2, z: parked.z });
    g.toggleOnFoot();
    expect(g.farmer).toBeNull();
  });

  it('is refused while moving', () => {
    const g = new Game();
    g.tractor.speed = 5;
    g.toggleOnFoot();
    expect(g.farmer).toBeNull();
  });

  it('never leaves the farmer inside a building', () => {
    for (const b of BUILDINGS) {
      for (let a = 0; a < 8; a++) {
        const g = new Game();
        Object.assign(g.tractor, { x: b.box.minX - 1.6, z: (b.box.minZ + b.box.maxZ) / 2, heading: (a * Math.PI) / 4 });
        g.toggleOnFoot();
        for (const o of BUILDINGS) expect(resolveBox({ ...g.farmer! }, 0.39, o.box)).toBe(false);
      }
    }
  });

  it('only opens the yard buildings from the tractor, and loads back into the cab', () => {
    const g = new Game();
    g.toggleOnFoot();
    Object.assign(g.farmer!, { x: -15, z: -2 });
    expect(g.interact()).toBeNull();
    Object.assign(g.farmer!, { x: -30, z: -2 });
    expect(g.interact()).toBe('bank');
    expect(decodeSave(JSON.stringify(snapshot(g))).farmer).toBeNull();
  });
});

describe('on foot at the machinery shed', () => {
  it('leaves the shed and hitching to the tractor, and stays outside the walls', () => {
    const g = new Game();
    Object.assign(g.tractor, { x: BAYS[1], z: BAY_Z, heading: 0 });
    expect(g.interact()).toBe('machinery');
    g.toggleOnFoot();
    expect(g.interact()).toBeNull();
    const attached = g.attached;
    expect(g.toggleHitch().ok).toBe(false);
    expect(g.attached).toBe(attached);
    Object.assign(g.farmer!, { x: BAYS[3], z: BAY_Z, heading: Math.PI });
    run(g, 4, { throttle: 1, steer: 0, brake: false });
    expect(g.farmer!.z).toBeGreaterThan(SHED.minZ);
  });
});

describe('manning the stand', () => {
  let g: Game;
  let s: StandShift;
  /** A lone customer at the farmer's counter, with no one else due. */
  function customer(over: Partial<ShiftCustomer> = {}): ShiftCustomer {
    const c: ShiftCustomer = {
      id: 999, lane: s.lane, pos: 0.4, order: ['tomato'], paid: 0, mood: 'waiting', holding: null, look: 0.5, ...over,
    };
    s.elapsed = SHIFT_LENGTH; // no further arrivals
    s.customers = [c];
    return c;
  }

  beforeEach(() => {
    g = atStand();
    expect(g.interact()).toBeNull();
    s = g.shift!;
  });

  it('needs the farmer on foot, stock, and opening hours', () => {
    expect(s).not.toBeNull();
    const driving = atStand();
    driving.farmer = null;
    expect(driving.interact()).toBe('stand');
    expect(driving.startShift().ok).toBe(false);
    expect(atStand(0).startShift().ok).toBe(false);
    const night = atStand();
    night.time = DAY_LENGTH * 0.7;
    expect(night.startShift().ok).toBe(false);
  });

  it('sells the right crate at a premium and tips early service', () => {
    const c = customer();
    const before = g.money;
    expect(s.serve('tomato')).toBe(true);
    expect(g.standStock.tomato).toBe(60 - CRATE.tomato);
    run(g, 1);
    const price = Math.round(CRATE.tomato * g.standPrice('tomato') * SERVICE_BONUS);
    expect(g.money).toBe(before + price);
    expect(c.mood).toBe('happy');
    run(g, 5);
    expect(s.tips).toBeGreaterThan(0);
    expect(s.over).toBe('done');
    expect(s.hearts).toBe(HEARTS);
    expect(g.money).toBe(before + s.earned + s.tips + s.bonus);
    expect(g.standToday).toBe(s.earned + s.tips + s.bonus);
  });

  it('knocks a customer back when part of a longer order arrives', () => {
    const c = customer({ order: ['tomato', 'potato'], pos: 0.5 });
    s.serve('potato');
    run(g, 0.7);
    expect(c.order).toEqual(['tomato']);
    expect(c.mood).toBe('waiting');
    expect(c.pos).toBeLessThan(0.45);
  });

  it('slides wrong orders back: caught crates return to stock, missed ones cost a heart', () => {
    customer();
    s.serve('pumpkin');
    run(g, 2.2);
    expect(g.standStock.pumpkin).toBe(60);
    expect(s.hearts).toBe(HEARTS);

    customer();
    s.serve('pumpkin');
    s.move(1);
    run(g, 2.2);
    expect(g.standStock.pumpkin).toBe(60 - CRATE.pumpkin);
    expect(s.hearts).toBe(HEARTS - 1);
  });

  it('costs a heart to serve nobody or be too slow, and ends at none', () => {
    const c = customer({ lane: (s.lane + 1) % LANES, pos: 0.2 });
    s.serve('tomato');
    run(g, 1.2);
    expect(s.hearts).toBe(HEARTS - 1);
    c.pos = 0.999;
    run(g, 0.2);
    expect(s.hearts).toBe(HEARTS - 2);
    customer({ pos: 0.999 });
    run(g, 0.2);
    expect(s.over).toBe('hearts');
    expect(s.bonus).toBe(0);
  });

  it('is forgiving in easy mode: only waiting too long costs a heart', () => {
    s.setEasy(true);
    customer({ lane: (s.lane + 1) % LANES, pos: 0.2 });
    s.serve('tomato'); // to nobody
    run(g, 0.3);
    s.move(1);
    s.serve('pumpkin'); // wrong
    run(g, 0.3);
    s.move(1); // not there to catch either
    run(g, 4);
    expect(s.hearts).toBe(EASY_HEARTS);
    expect(g.standStock.tomato).toBe(60);
    expect(g.standStock.pumpkin).toBe(60);
    customer({ pos: 0.999 });
    run(g, 0.2);
    expect(s.hearts).toBe(EASY_HEARTS - 1);
  });

  it('can be finished in easy mode by someone who serves once every three seconds', () => {
    s.setEasy(true);
    let waited = 0;
    for (let t = 0; t < 200 && !s.over; t += STEP) {
      if ((waited += STEP) > 3) {
        waited = 0;
        const front = s.customers.filter((c) => c.mood === 'waiting').sort((a, b) => b.pos - a.pos)[0];
        if (front) {
          expect(front.order).toHaveLength(1);
          s.move(front.lane - s.lane);
          s.serve(front.order[0]);
        }
      }
      g.update(STEP, idle);
    }
    expect(s.over).toBe('done');
    expect(s.hearts).toBe(EASY_HEARTS);
    expect(s.served).toBeGreaterThan(8);
  });

  it('can be played again after running out of hearts', () => {
    s.hearts = 1;
    customer({ pos: 0.999 });
    run(g, 0.1);
    expect(s.over).toBe('hearts');
    g.endShift();
    expect(g.startShift().ok).toBe(true);
    expect(g.shift!.hearts).toBe(HEARTS);
    expect(g.shift!.over).toBeNull();
  });

  it('asks for something else, or goes home, when an order can no longer be filled', () => {
    const c = customer({ order: ['tomato'] });
    g.standStock.tomato = 0;
    run(g, 0.05);
    expect(c.order[0]).not.toBe('tomato');
    for (const id of PRODUCE_IDS) g.standStock[id] = 0;
    run(g, 0.05);
    expect(c.mood).toBe('leaving');
    expect(s.hearts).toBe(HEARTS);
    run(g, 3);
    expect(s.over).toBe('soldout');
  });

  it('puts crates in play back in stock when packing up', () => {
    customer({ pos: 0 });
    s.serve('potato');
    run(g, 0.1);
    s.quit();
    g.endShift();
    expect(g.shift).toBeNull();
    expect(g.standStock.potato).toBe(60);
  });

  it.each([12, 60, 400])('can be played perfectly to the end with %i of each in stock', (stock) => {
    g = atStand(stock);
    g.startShift();
    s = g.shift!;
    let waited = 0;
    for (let t = 0; t < 200 && !s.over; t += STEP) {
      // A decent player: one decision every quarter second, catching crates first, then the most urgent customer.
      if ((waited += STEP) > 0.25) {
        waited = 0;
        const pending = s.customers.filter((c) => c.mood === 'waiting'
          && !s.items.some((i) => i.dir < 0 && i.lane === c.lane)).sort((a, b) => b.pos - a.pos);
        const front = pending[0];
        if (front) {
          s.move(front.lane - s.lane);
          s.serve(front.order[0]);
        }
      }
      g.update(STEP, idle);
      for (const id of PRODUCE_IDS) expect(g.standStock[id]).toBeGreaterThanOrEqual(0);
    }
    expect(s.over).toBe(stock === 12 ? 'soldout' : 'done');
    expect(s.hearts).toBe(HEARTS);
    expect(s.served).toBeGreaterThan(stock === 12 ? 5 : 20);
  });
});
