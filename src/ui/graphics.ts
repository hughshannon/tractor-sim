import { AutoQuality, QUALITY, QUALITY_MODES, START_STEP, type QualityLevel, type QualityMode, type QualitySettings } from '../render/quality';
import { h } from './dom';

const KEY = 'tractor-farm-graphics';
const NAMES: Record<QualityMode, string> = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High' };

/** The graphics button: picks the detail level by hand or automatically, and shows the frame rate. */
export class Graphics {
  private mode: QualityMode = 'auto';
  private auto: AutoQuality;
  private button = h('button.gfx-btn', { title: 'Graphics detail (G)', onclick: () => this.cycle() });
  private time = 0;
  private frames = 0;
  private fps = 0;

  constructor(root: HTMLElement, private apply: (s: QualitySettings, scale: number) => void) {
    let step = START_STEP;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      if (QUALITY_MODES.includes(saved.mode)) this.mode = saved.mode;
      if (Number.isFinite(saved.step)) step = saved.step;
    } catch { /* no storage or a damaged entry: use the defaults */ }
    this.auto = new AutoQuality(step);
    root.append(this.button);
    this.refresh();
  }

  /** Switch to the next mode. Returns its name. */
  cycle(): string {
    this.mode = QUALITY_MODES[(QUALITY_MODES.indexOf(this.mode) + 1) % QUALITY_MODES.length];
    // The button would otherwise keep focus and swallow the Space key.
    this.button.blur();
    this.refresh();
    return NAMES[this.mode];
  }

  /** Call every frame with the real time since the last one, in seconds. */
  frame(seconds: number): void {
    if (this.mode === 'auto' && this.auto.frame(seconds)) this.refresh();
    this.time += seconds;
    this.frames++;
    if (this.time >= 1) {
      this.fps = Math.round(this.frames / this.time);
      this.time = this.frames = 0;
      this.label();
    }
  }

  private refresh(): void {
    const { level, scale } = this.mode === 'auto' ? this.auto.current : { level: this.mode as QualityLevel, scale: 1 };
    const s = QUALITY[level];
    document.body.classList.toggle('no-blur', !s.hudBlur);
    this.apply(s, scale);
    this.label();
    try {
      localStorage.setItem(KEY, JSON.stringify({ mode: this.mode, step: this.auto.step }));
    } catch { /* the choice just won't be remembered */ }
  }

  private label(): void {
    const name = this.mode === 'auto' ? `Auto (${NAMES[this.auto.current.level]})` : NAMES[this.mode];
    this.button.textContent = `⚙ ${name}${this.fps ? ` · ${this.fps} fps` : ''}`;
  }
}
