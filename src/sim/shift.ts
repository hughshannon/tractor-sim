import { PRODUCE_IDS, type ProduceId } from './crops';
import { PRICE_LEVELS } from './stand';

/**
 * Manning the farm stand: a bar-tapper style mini-game. Customers walk up one of four counters asking for
 * produce; the farmer runs between the counters and slides crates down to them. Positions along a counter
 * run from 0 (the far end, where customers arrive) to 1 (the farmer's end).
 */

export const LANES = 4;
/** Seconds during which new customers arrive. The shift ends once the last of them has gone. */
export const SHIFT_LENGTH = 75;
export const HEARTS = 3;
export const EASY_HEARTS = 5;
/** Units of each kind of produce in one crate. */
export const CRATE: Record<ProduceId, number> = { potato: 6, tomato: 4, pumpkin: 2, sunflower: 7 };
/** Personal service earns more than leaving the stand to run itself. */
export const SERVICE_BONUS = 1.25;
/** Customers fully served before they get this far along the counter leave a tip. */
export const TIP_BEFORE = 0.6;
export const TIP_RATE = 0.2;
/** Extra share of the takings for finishing a shift without losing a heart. */
export const PERFECT_BONUS = 0.1;

const WALK = 0.045;
const LEAVE = 0.35;
const TOSS = 1.1;
const RETURN = 0.5;
const PUSH_BACK = 0.14;
const GAP = 0.13;
const MAX_PER_LANE = 4;
/** Easy mode never has more customers than this waiting at once. */
const EASY_MAX_WAITING = 4;
const TOSS_COOLDOWN = 0.16;
/** Crates sliding back can be caught until they are this far past the end of the counter. */
const CATCH_LIMIT = 1.05;

export interface ShiftCustomer {
  id: number;
  lane: number;
  pos: number;
  /** Crates still wanted. */
  order: ProduceId[];
  /** What they have paid so far. */
  paid: number;
  mood: 'waiting' | 'happy' | 'leaving';
  /** The last crate they accepted, carried away when they leave. */
  holding: ProduceId | null;
  /** 0..1, used by the renderer for clothing. */
  look: number;
}

export interface ShiftItem {
  id: number;
  lane: number;
  pos: number;
  /** -1 sliding out to the customers, 1 sliding back to the farmer. */
  dir: -1 | 1;
  /** null for a tip. */
  crop: ProduceId | null;
  units: number;
  value: number;
}

export type ShiftEnd = 'done' | 'soldout' | 'hearts' | 'quit';

/** Something for the renderer to pop up over a counter. */
export interface ShiftEffect {
  lane: number;
  pos: number;
  text: string;
  good: boolean;
}

/** What the shift needs from the farm. */
export interface ShiftHost {
  standStock: Record<ProduceId, number>;
  standLevel: number;
  standPriceLevel: number;
  standPrice(crop: ProduceId): number;
  /** Bank some takings. */
  takeMoney(amount: number): void;
  emit(e: 'toss' | 'splat' | 'catch' | 'customer' | 'warn' | 'sell'): void;
  random(): number;
}

export class StandShift {
  elapsed = 0;
  hearts = HEARTS;
  /**
   * For young players: fewer, slower customers who want one thing each. Wrong and wasted crates and tips come
   * back by themselves, so the only way to lose a heart is to keep a customer waiting too long.
   */
  easy = false;
  /** The counter the farmer is standing at. */
  lane = 1;
  selected: ProduceId;
  customers: ShiftCustomer[] = [];
  items: ShiftItem[] = [];
  effects: ShiftEffect[] = [];
  earned = 0;
  tips = 0;
  bonus = 0;
  served = 0;
  over: ShiftEnd | null = null;
  private nextArrival = 0.8;
  private cooldown = 0;
  private ids = 0;

  constructor(private host: ShiftHost) {
    this.selected = PRODUCE_IDS.find((id) => host.standStock[id] > 0) ?? PRODUCE_IDS[0];
  }

  /** Choose the difficulty; call before the shift gets going. */
  setEasy(easy: boolean): void {
    this.easy = easy;
    this.hearts = this.maxHearts;
  }

  get maxHearts(): number {
    return this.easy ? EASY_HEARTS : HEARTS;
  }

  get timeLeft(): number {
    return Math.max(0, SHIFT_LENGTH - this.elapsed);
  }

  /** 0 at the start of the shift, 1 when the last customers arrive. */
  private get rush(): number {
    return Math.min(1, this.elapsed / SHIFT_LENGTH);
  }

  /** Move to the next counter; wraps round from the last to the first. */
  move(by: number): void {
    if (!this.over) this.lane = (this.lane + by + LANES) % LANES;
  }

  cycle(by: number): void {
    const n = PRODUCE_IDS.length;
    this.selected = PRODUCE_IDS[(PRODUCE_IDS.indexOf(this.selected) + by + n) % n];
  }

  /** Slide a crate down the farmer's counter. Returns false if there is none left or it is too soon. */
  serve(crop: ProduceId = this.selected): boolean {
    if (this.over) return false;
    this.selected = crop;
    if (this.cooldown > 0) return false;
    const stock = this.host.standStock;
    if (stock[crop] <= 0) {
      this.host.emit('warn');
      this.effect(this.lane, 1, 'None left!', false);
      return false;
    }
    const units = Math.min(CRATE[crop], stock[crop]);
    stock[crop] -= units;
    this.items.push({ id: ++this.ids, lane: this.lane, pos: 1, dir: -1, crop, units, value: 0 });
    this.cooldown = TOSS_COOLDOWN;
    this.host.emit('toss');
    return true;
  }

  update(dt: number): void {
    if (this.over) return;
    this.elapsed += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.arrivals(dt);
    this.walk(dt);
    this.slide(dt);
    if (this.over) return;
    this.reconcileOrders();
    if (this.customers.length > 0 || this.items.length > 0) return;
    if (PRODUCE_IDS.every((id) => this.host.standStock[id] <= 0)) this.finish('soldout');
    else if (this.timeLeft <= 0) this.finish('done');
  }

  /** Pack up early. */
  quit(): void {
    if (!this.over) this.finish('quit');
  }

  // ---- Customers ------------------------------------------------------------------------

  /** Crates of a crop (on the shelf or sliding along a counter) not already asked for by someone. */
  private spare(crop: ProduceId): number {
    let n = Math.ceil(this.host.standStock[crop] / CRATE[crop]);
    for (const i of this.items) if (i.crop === crop) n++;
    for (const c of this.customers) n -= c.order.filter((o) => o === crop).length;
    return n;
  }

  private pickCrop(): ProduceId | null {
    const options = PRODUCE_IDS.filter((id) => this.spare(id) > 0);
    return options.length ? options[Math.floor(this.host.random() * options.length)] : null;
  }

  private arrivals(dt: number): void {
    if (this.timeLeft <= 0) return;
    this.nextArrival -= dt;
    if (this.nextArrival > 0) return;
    const random = () => this.host.random();
    // Later in the shift, and at a bigger stand, customers come thicker and faster.
    this.nextArrival = (0.8 + random() * 0.4)
      * (this.easy ? 5.5 - this.rush : (3.4 - 1.6 * this.rush) * (1 - 0.12 * this.host.standLevel));
    if (this.easy && this.customers.filter((c) => c.mood === 'waiting').length >= EASY_MAX_WAITING) return;
    const lanes = Array.from({ length: LANES }, (_, i) => i).filter((lane) => {
      const queue = this.customers.filter((c) => c.lane === lane && c.mood === 'waiting');
      return queue.length < MAX_PER_LANE && queue.every((c) => c.pos >= GAP);
    });
    const first = this.pickCrop();
    if (!lanes.length || !first) return;
    const customer: ShiftCustomer = {
      id: ++this.ids, lane: lanes[Math.floor(random() * lanes.length)], pos: 0, order: [first],
      paid: 0, mood: 'waiting', holding: null, look: random(),
    };
    this.customers.push(customer);
    if (!this.easy && random() < 0.1 + 0.35 * this.rush) {
      const second = this.pickCrop();
      if (second) customer.order.push(second);
    }
  }

  private walk(dt: number): void {
    // Premium prices make for impatient customers; bargain hunters don't mind waiting.
    const patience = Math.sqrt(PRICE_LEVELS[this.host.standPriceLevel].demand);
    const speed = this.easy ? WALK * (0.5 + 0.1 * this.rush) : (WALK * (1 + 0.6 * this.rush)) / patience;
    for (let lane = 0; lane < LANES; lane++) {
      let ahead = Infinity;
      for (const c of this.queue(lane)) {
        c.pos = Math.max(0, Math.min(c.pos + speed * dt, ahead - GAP));
        ahead = c.pos;
        if (c.pos >= 1) {
          c.mood = 'leaving';
          c.order = [];
          this.loseHeart(lane, 1, 'Too slow!');
        }
      }
    }
    for (const c of this.customers) if (c.mood !== 'waiting') c.pos -= LEAVE * dt;
    this.customers = this.customers.filter((c) => c.mood === 'waiting' || c.pos > 0);
  }

  /** Waiting customers at a counter, nearest the farmer first. */
  private queue(lane: number): ShiftCustomer[] {
    return this.customers.filter((c) => c.lane === lane && c.mood === 'waiting').sort((a, b) => b.pos - a.pos);
  }

  /** If lost crates mean an order can no longer be filled, customers ask for something else or go home. */
  private reconcileOrders(): void {
    for (const crop of PRODUCE_IDS) {
      while (this.spare(crop) < 0) {
        const c = this.customers.find((x) => x.order.includes(crop))!;
        const at = c.order.indexOf(crop);
        const other = this.pickCrop();
        if (other) c.order[at] = other;
        else {
          c.order.splice(at, 1);
          if (!c.order.length) c.mood = c.paid > 0 ? 'happy' : 'leaving';
        }
      }
    }
  }

  // ---- Crates and tips --------------------------------------------------------------------

  private slide(dt: number): void {
    const keep: ShiftItem[] = [];
    // Tips are added to this.items while it is being walked, so work on a copy.
    const moving = this.items;
    this.items = [];
    for (const item of moving) if (this.slideItem(item, dt)) keep.push(item);
    this.items.push(...keep);
  }

  /** Returns false once the item is off the counter. */
  private slideItem(item: ShiftItem, dt: number): boolean {
    item.pos += item.dir * (item.dir < 0 ? TOSS : RETURN) * dt;
    if (item.dir > 0) {
      if (item.pos < 1) return true;
      if (this.easy || item.lane === this.lane) {
        this.catch(item);
        return false;
      }
      if (item.pos < CATCH_LIMIT) return true;
      if (item.crop) this.loseHeart(item.lane, 1, 'Dropped!');
      return false;
    }
    const customer = this.queue(item.lane)[0];
    if (customer && item.pos <= customer.pos) {
      const wanted = customer.order.indexOf(item.crop!);
      if (wanted < 0) {
        // Not what they asked for: it comes straight back.
        item.dir = 1;
        item.pos = customer.pos;
        this.effect(item.lane, customer.pos, 'Not that!', false);
        this.host.emit('warn');
        return true;
      }
      this.accept(customer, wanted, item);
      return false;
    }
    if (item.pos > 0) return true;
    if (this.easy) {
      item.dir = 1;
      item.pos = 0;
      this.effect(item.lane, 0, 'Nobody there!', false);
      return true;
    }
    this.loseHeart(item.lane, 0, 'Nobody there!');
    return false;
  }

  private accept(c: ShiftCustomer, wanted: number, item: ShiftItem): void {
    const crop = item.crop!;
    c.order.splice(wanted, 1);
    c.holding = crop;
    const price = Math.max(1, Math.round(item.units * this.host.standPrice(crop) * SERVICE_BONUS));
    c.paid += price;
    this.earned += price;
    this.host.takeMoney(price);
    this.host.emit('customer');
    this.effect(c.lane, c.pos, `+$${price}`, true);
    if (c.order.length) {
      c.pos = Math.max(0, c.pos - PUSH_BACK);
      return;
    }
    c.mood = 'happy';
    this.served++;
    if (c.pos < TIP_BEFORE) {
      const value = Math.max(1, Math.round(c.paid * TIP_RATE));
      this.items.push({ id: ++this.ids, lane: c.lane, pos: c.pos, dir: 1, crop: null, units: 0, value });
    }
  }

  private catch(item: ShiftItem): void {
    if (item.crop) {
      this.host.standStock[item.crop] += item.units;
      this.effect(item.lane, 1, 'Caught!', true);
    } else {
      this.tips += item.value;
      this.host.takeMoney(item.value);
      this.effect(item.lane, 1, `Tip +$${item.value}`, true);
    }
    this.host.emit('catch');
  }

  private loseHeart(lane: number, pos: number, text: string): void {
    if (this.over) return;
    this.hearts--;
    this.effect(lane, pos, text, false);
    this.host.emit('splat');
    if (this.hearts <= 0) this.finish('hearts');
  }

  private effect(lane: number, pos: number, text: string, good: boolean): void {
    this.effects.push({ lane, pos, text, good });
    if (this.effects.length > 20) this.effects.shift();
  }

  private finish(end: ShiftEnd): void {
    this.over = end;
    if (this.hearts === this.maxHearts && this.earned > 0 && end !== 'quit') {
      this.bonus = Math.round(this.earned * PERFECT_BONUS);
      this.host.takeMoney(this.bonus);
    }
    if (end !== 'hearts') this.host.emit('sell');
  }

  /** Put crates still on the counters back on the shelf when the stand is packed up. */
  returnCrates(): void {
    for (const i of this.items) if (i.crop) this.host.standStock[i.crop] += i.units;
    this.items = [];
  }
}
