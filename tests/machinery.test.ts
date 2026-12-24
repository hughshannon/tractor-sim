import { describe, expect, it } from 'vitest';
import { IMPLEMENTS, TRACTORS } from '../src/sim/equipment';
import { BUILDINGS } from '../src/sim/farm';
import { Game } from '../src/sim/game';
import { BAYS, BAY_Z, COURT, IMPLEMENT_SPOTS, SHED, hitchPose } from '../src/sim/machinery';
import { SAVE_VERSION, decodeSave, snapshot } from '../src/sim/save';
import { createTractor } from '../src/sim/tractor';

const drive = (g: Game, throttle: number, frames: number) => {
  for (let i = 0; i < frames; i++) g.update(1 / 60, { throttle, steer: 0, brake: throttle === 0 });
};
const enterBay = (g: Game, bay: number) => { g.tractor = createTractor(BAYS[bay], BAY_Z, Math.PI); };
/** Stand the tractor exactly where it can hitch the implement. */
const lineUp = (g: Game, id: string) => {
  const p = hitchPose(id, g.parkedImplements.get(id)!);
  g.tractor = createTractor(p.x, p.z, p.heading);
};
function rich() {
  const g = new Game();
  g.money = 1e6;
  return g;
}

describe('machinery shed', () => {
  it('delivers a bought tractor to a free bay while you keep driving the old one', () => {
    const g = rich();
    for (const id of ['scout', 'pro', 'titan']) expect(g.buyTractor(id).ok).toBe(true);
    expect(g.tractorId).toBe('basic');
    const bays = [...g.parkedTractors.values()].map((p) => p.bay);
    expect(new Set(bays).size).toBe(3);
  });

  it('drives into a bay, parks, and swaps to another tractor', () => {
    const g = rich();
    g.buyTractor('pro');
    const proBay = g.parkedTractors.get('pro')!.bay;
    expect(g.selectTractor('pro').ok).toBe(false); // not in the shed
    const free = BAYS.findIndex((_, i) => i !== proBay);
    g.tractor = createTractor(BAYS[free], -40, Math.PI);
    drive(g, 1, 240);
    drive(g, 0, 60);
    expect(g.bay).toBe(free);
    expect(g.interact()).toBe('machinery');
    expect(g.selectTractor('pro').ok).toBe(true);
    expect(g.tractorId).toBe('pro');
    expect(g.tractor.x).toBe(BAYS[proBay]);
    expect(g.parkedTractors.get('basic')?.bay).toBe(free);
    expect(g.parkedTractors.has('pro')).toBe(false);
    // Parked nose-out: driving forward leaves the shed.
    drive(g, 1, 180);
    expect(g.tractor.z).toBeGreaterThan(SHED.maxZ);
  });

  it('keeps fuel and tank with each tractor, and sends a hitched implement back to the yard', () => {
    const g = rich();
    g.buyTractor('scout');
    g.fuel = 42;
    g.grain = { crop: 'wheat', amount: 1900 };
    enterBay(g, 3);
    expect(g.selectTractor('scout').ok).toBe(true);
    expect(g.fuel).toBe(TRACTORS.scout.fuelCapacity);
    expect(g.grain).toEqual({ crop: null, amount: 0 });
    expect(g.attached).toBeNull();
    expect(g.parkedImplements.get('harvester_s')).toEqual(IMPLEMENT_SPOTS.harvester_s);
    enterBay(g, 1);
    expect(g.selectTractor('basic').ok).toBe(true);
    expect(g.fuel).toBe(42);
    expect(g.grain).toEqual({ crop: 'wheat', amount: 1900 });
  });

  it('does not let you drive through parked tractors or the walls', () => {
    const g = rich();
    g.buyTractor('pro');
    const x = BAYS[g.parkedTractors.get('pro')!.bay];
    g.tractor = createTractor(x, -42, Math.PI);
    drive(g, 1, 300);
    expect(Math.hypot(g.tractor.x - x, g.tractor.z - BAY_Z)).toBeGreaterThan(2.9);
    g.tractor = createTractor(BAYS[3], -52, Math.PI);
    drive(g, 1, 300);
    expect(g.tractor.z).toBeGreaterThan(SHED.minZ + 1.5);
  });
});

describe('implement yard', () => {
  it('has a spot on the court for every implement, clear of buildings and each other', () => {
    expect(Object.keys(IMPLEMENT_SPOTS).sort()).toEqual(Object.keys(IMPLEMENTS).sort());
    const boxes = Object.entries(IMPLEMENT_SPOTS).map(([id, p]) => {
      const w = IMPLEMENTS[id].kind === 'sprayer' ? 3.6 : IMPLEMENTS[id].width;
      return { minX: p.x - w / 2, maxX: p.x + w / 2, minZ: p.z - 1, maxZ: p.z + 1 };
    });
    boxes.forEach((a, i) => {
      expect(a.minX).toBeGreaterThanOrEqual(COURT.minX);
      expect(a.maxX).toBeLessThanOrEqual(COURT.maxX);
      for (const b of [...boxes.slice(i + 1), SHED, ...BUILDINGS.map((x) => x.box)]) {
        expect(a.maxX <= b.minX || b.maxX <= a.minX || a.maxZ <= b.minZ || b.maxZ <= a.minZ).toBe(true);
      }
    });
  });

  it('reverses up to a plow and hitches it, but not from the wrong side', () => {
    const g = new Game();
    g.attach(null);
    lineUp(g, 'plow_s');
    g.tractor.z += 8;
    expect(g.hitchTarget).toBeNull();
    expect(g.toggleHitch().ok).toBe(false);
    for (let i = 0; i < 600 && g.hitchTarget === null; i++) drive(g, -1, 1);
    expect(g.toggleHitch().ok).toBe(false); // still rolling
    drive(g, 0, 60);
    expect(g.toggleHitch().ok).toBe(true);
    expect(g.attached).toBe('plow_s');
    expect(g.parkedImplements.has('plow_s')).toBe(false);

    g.attach(null);
    lineUp(g, 'plow_s');
    g.tractor.heading += Math.PI;
    expect(g.hitchTarget).toBeNull();
  });

  it('leaves an unhitched implement where it stands, and can bring it back', () => {
    const g = new Game();
    g.tractor = createTractor(40, 0, 1);
    g.lowered = true;
    const at = g.implementPos();
    expect(g.toggleHitch().ok).toBe(true);
    expect(g.lowered).toBe(false);
    expect(g.parkedImplements.get('harvester_s')).toEqual({ ...at, heading: 1 });
    expect(g.hitchTarget).toBe('harvester_s');
    expect(g.returnImplement('harvester_s').ok).toBe(true);
    expect(g.parkedImplements.get('harvester_s')).toEqual(IMPLEMENT_SPOTS.harvester_s);
    expect(g.returnImplement('harvester_s').ok).toBe(false);
  });

  it('refuses an implement the tractor is too weak for', () => {
    const g = rich();
    g.buyImplement('plow_xl');
    g.attach(null);
    lineUp(g, 'plow_xl');
    expect(g.toggleHitch()).toMatchObject({ ok: false, text: expect.stringMatching(/180 hp/) });
    expect(g.parkedImplements.has('plow_xl')).toBe(true);
  });
});

describe('machinery saves', () => {
  function busy() {
    const g = rich();
    g.buyTractor('pro');
    g.buyImplement('sprayer_l');
    enterBay(g, 2);
    g.grain = { crop: 'corn', amount: 300 };
    g.selectTractor('pro');
    g.parkedImplements.set('plow_s', { x: 30, z: 40, heading: -2 });
    return g;
  }

  it('round trips parked tractors and implements', () => {
    const saved = snapshot(busy());
    expect(snapshot(decodeSave(JSON.stringify(saved)))).toEqual(saved);
  });

  it('upgrades a version 5 save by parking spare equipment', () => {
    const v5: Record<string, unknown> = { ...snapshot(busy()), version: 5 };
    delete v5.parkedTractors;
    delete v5.parkedImplements;
    const g = decodeSave(JSON.stringify(v5));
    expect(g.tractorId).toBe('pro');
    expect(g.parkedTractors.get('basic')).toEqual({ bay: 0, fuel: TRACTORS.basic.fuelCapacity, grain: { crop: null, amount: 0 } });
    expect(g.parkedImplements.get('plow_s')).toEqual(IMPLEMENT_SPOTS.plow_s);
    expect(snapshot(g).version).toBe(SAVE_VERSION);
  });

  it.each<[string, (s: ReturnType<typeof snapshot>) => void]>([
    ['a missing parked tractor', (s) => { delete s.parkedTractors.basic; }],
    ['an unknown bay', (s) => { s.parkedTractors.basic.bay = 4; }],
    ['an overfilled parked tank', (s) => { s.parkedTractors.basic.grain.amount = 1e6; }],
    ['a missing parked implement', (s) => { delete s.parkedImplements.plow_s; }],
    ['an implement out of the world', (s) => { s.parkedImplements.plow_s.x = 999; }],
  ])('rejects %s', (_, mutate) => {
    const s = snapshot(busy());
    mutate(s);
    expect(() => decodeSave(JSON.stringify(s))).toThrow();
  });
});
