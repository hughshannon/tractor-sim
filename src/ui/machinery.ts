import { amountText } from '../sim/crops';
import { TRACTORS } from '../sim/equipment';
import type { Game } from '../sim/game';
import { h } from './dom';
import { Panel } from './panel';
import { conditionMeter } from './shop';

/** Machinery shed window, opened from an empty bay: park this tractor and drive off in another. */
export class Machinery extends Panel {
  constructor(root: HTMLElement, game: Game, onClose: () => void) {
    super(root, game, onClose, 'Machinery Shed', 'Buy more tractors at the garage. Press E or Esc to close.');
  }

  protected render(): HTMLElement[] {
    const g = this.game;
    const rows = [...g.ownedTractors].map((id) => {
      const d = TRACTORS[id];
      const parked = g.parkedTractors.get(id);
      const { fuel, grain } = parked ?? g;
      const tank = grain.crop ? amountText(grain.crop, grain.amount) : 'empty tank';
      return h(`div.item${parked ? '' : '.active'}`, {},
        h('div', {},
          h('b', {}, d.name), ' ', conditionMeter(g.tractorCondition.get(id) ?? 1),
          h('div.dim', {}, `${parked ? `Bay ${parked.bay + 1} · ` : ''}${d.power} hp · ${Math.round(fuel)} / ${d.fuelCapacity} L fuel · ${tank}`)),
        parked ? h('button.btn', { onclick: () => this.drive(id) }, 'Drive') : h('span.tag', {}, 'Driving'));
    });
    return [h('section', {}, h('h3', {}, 'Your tractors'),
      h('div.dim.note', {}, g.implement
        ? `Your current tractor stays in this bay. The ${g.implement.name} goes back to the implement yard.`
        : 'Your current tractor stays in this bay with its fuel and tank.'),
      ...rows,
      rows.length === 1 ? h('div.item', {}, h('span.dim', {}, 'You only have one tractor. Buy another at the garage and it will be waiting here.')) : null)];
  }

  private drive(id: string): void {
    const r = this.game.selectTractor(id);
    if (!r.ok) return this.act(r);
    this.game.report(r);
    this.close();
  }
}
