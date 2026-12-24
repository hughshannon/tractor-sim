import { CROPS, PRODUCE_IDS, type ProduceId } from '../sim/crops';
import type { Game } from '../sim/game';
import { CRATE, EASY_HEARTS, HEARTS, type ShiftEnd } from '../sim/shift';
import { h, money } from './dom';

const ICONS: Record<ProduceId, string> = { potato: '🥔', tomato: '🍅', pumpkin: '🎃', sunflower: '🌻' };
const HEADINGS: Record<ShiftEnd, string> = {
  done: 'Shift over!',
  soldout: 'Sold out!',
  hearts: 'Good try!',
  quit: 'Packed up early',
};

/** Score bar, produce buttons and the start / pause / results cards for a shift at the farm stand. */
export class ShiftHud {
  private el = h('div.shift.hidden');
  private hearts = h('div.shift-hearts');
  private time = h('div.shift-time');
  private takings = h('div.shift-money');
  private buttons = new Map<ProduceId, { el: HTMLButtonElement; stock: HTMLElement }>();
  private card = h('div.shift-card');
  private state: 'intro' | 'playing' | 'paused' | 'results' = 'intro';
  /** Ignore keys for a moment when the results appear, so a last frantic throw doesn't dismiss them. */
  private resultsAt = 0;
  private canReplay = false;

  constructor(private root: HTMLElement, private game: Game) {
    const crates = h('div.panel.shift-crates', {}, ...PRODUCE_IDS.map((id, i) => {
      const stock = h('span.dim');
      const el = h('button.shift-crate', { title: `Slide ${CROPS[id].name} (${i + 1})`, tabindex: -1 },
        h('span.key', {}, `${i + 1}`), h('span.icon', {}, ICONS[id]), h('b', {}, CROPS[id].name), stock);
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this.state === 'playing') this.game.shift?.serve(id);
      });
      this.buttons.set(id, { el, stock });
      return el;
    }));
    this.el.append(
      h('div.panel.shift-bar', {}, this.hearts, this.time, this.takings),
      crates,
      this.card,
    );
    root.append(this.el);
  }

  /** True while the shift's clock should stand still. */
  get paused(): boolean {
    return this.state !== 'playing';
  }

  private show(state: ShiftHud['state'], ...content: HTMLElement[]): void {
    this.state = state;
    this.card.classList.toggle('hidden', state === 'playing');
    this.card.replaceChildren(...content);
  }

  private button(label: string, fn: () => void, ghost = false): HTMLElement {
    return h(`button.btn${ghost ? '.ghost' : ''}`, { tabindex: -1, onclick: fn }, label);
  }

  private intro(): void {
    this.show('intro',
      h('h2', {}, '🧺 Man the farm stand'),
      h('p', {}, 'Give each customer what is in their speech bubble before they reach the farmer!'),
      h('table', {}, ...[
        ['↑ ↓ / W S', 'Change counter (or click it)'],
        ['1 2 3 4', 'Slide produce to the customer (or click it)'],
        ['A D / ← →, Space', 'Choose produce, then slide it'],
        ['Esc', 'Pause'],
      ].map(([k, v]) => h('tr', {}, h('td.key', {}, k), h('td', {}, v)))),
      h('p.dim', {}, h('b', {}, 'Easy: '), `slow customers, a number to press in every bubble, and mistakes come back by themselves. ${EASY_HEARTS} hearts.`),
      h('p.dim', {}, h('b', {}, 'Normal: '), `faster, with bigger orders. Catch crates and tips that slide back. You lose a heart if one falls or you serve nobody. ${HEARTS} hearts.`),
      h('div.btns', {},
        this.button('Easy  [Space]', () => this.begin(true)),
        this.button('Normal  [N]', () => this.begin(false), true)),
    );
  }

  private begin(easy: boolean): void {
    this.game.shift?.setEasy(easy);
    this.show('playing');
  }

  private pause(): void {
    this.show('paused',
      h('h2', {}, 'Paused'),
      h('div.btns', {},
        this.button('Keep serving  [Space]', () => this.show('playing')),
        this.button('Pack up', () => this.game.shift?.quit(), true)),
    );
  }

  private results(end: ShiftEnd): void {
    const s = this.game.shift!;
    this.resultsAt = performance.now();
    this.game.shift!.returnCrates();
    const closed = !this.game.standOpen;
    this.canReplay = !closed && this.game.standStocked > 0;
    const row = (k: string, v: string) => h('div.row', {}, h('span', {}, k), h('b', {}, v));
    this.show('results',
      h('h2', {}, HEADINGS[end]),
      row('Customers served', `${s.served}`),
      row('Sales', money(s.earned)),
      row('Tips', money(s.tips)),
      ...(s.bonus > 0 ? [row('Perfect shift bonus', money(s.bonus))] : []),
      h('div.row.total', {}, h('span', {}, 'Total'), h('b', {}, money(s.earned + s.tips + s.bonus))),
      ...(this.canReplay ? [] : [h('p.dim', {}, closed
        ? 'The stand has closed for the night. Come back in the morning to play again.'
        : 'Everything is sold! Stock the stand to play again.')]),
      h('div.btns', {},
        ...(this.canReplay ? [this.button('Play again  [Space]', () => this.replay())] : []),
        this.button('Back to the farm  [Esc]', () => this.close(), this.canReplay)),
    );
  }

  /** Straight into another shift at the same difficulty. */
  private replay(): void {
    const easy = this.game.shift!.easy;
    this.game.endShift();
    if (this.game.startShift().ok) this.begin(easy);
  }

  private close(): void {
    this.game.endShift();
  }

  /** Go to a counter that was clicked or tapped. */
  goTo(lane: number): void {
    const s = this.game.shift;
    if (s && this.state === 'playing') s.move(lane - s.lane);
  }

  /** Handle a key during a shift. */
  key(code: string): void {
    const s = this.game.shift;
    if (!s) return;
    const confirm = code === 'Space' || code === 'Enter' || code === 'KeyE';
    if (this.state === 'intro') {
      if (confirm) this.begin(true);
      else if (code === 'KeyN') this.begin(false);
      else if (code === 'Escape') this.close();
    } else if (this.state === 'paused') {
      if (confirm || code === 'Escape') this.show('playing');
    } else if (this.state === 'results') {
      if (performance.now() - this.resultsAt < 1000) return;
      if (confirm && this.canReplay) this.replay();
      else if (code === 'Escape') this.close();
    } else if (code === 'Escape') this.pause();
    else if (code === 'KeyW' || code === 'ArrowUp') s.move(-1);
    else if (code === 'KeyS' || code === 'ArrowDown') s.move(1);
    else if (code === 'KeyA' || code === 'ArrowLeft') s.cycle(-1);
    else if (code === 'KeyD' || code === 'ArrowRight') s.cycle(1);
    else if (code === 'Space') s.serve();
    else {
      const crop = PRODUCE_IDS[Number(/^(?:Digit|Numpad)([1-4])$/.exec(code)?.[1]) - 1];
      if (crop) s.serve(crop);
    }
  }

  update(): void {
    const s = this.game.shift;
    const showing = !this.el.classList.contains('hidden');
    if (!s) {
      if (showing) {
        this.el.classList.add('hidden');
        this.root.classList.remove('serving');
      }
      return;
    }
    if (!showing) {
      this.el.classList.remove('hidden');
      this.root.classList.add('serving');
      this.intro();
    }
    if (s.over && this.state !== 'results') this.results(s.over);
    this.hearts.textContent = '❤️'.repeat(s.hearts) + '🖤'.repeat(s.maxHearts - s.hearts);
    this.time.textContent = s.timeLeft > 0 ? `${Math.ceil(s.timeLeft)}s` : 'Last orders!';
    this.takings.textContent = money(s.earned + s.tips + s.bonus);
    for (const [id, b] of this.buttons) {
      const crates = Math.ceil(this.game.standStock[id] / CRATE[id]);
      b.stock.textContent = crates > 0 ? `${crates} left` : 'none left';
      b.el.classList.toggle('active', s.selected === id);
      b.el.classList.toggle('empty', crates === 0);
    }
  }
}
