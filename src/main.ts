import './style.css';
import { SoundEngine } from './audio/sound';
import { Input } from './core/input';
import { CAMERA_MODE_NAMES, CameraRig } from './render/cameraRig';
import { Effects } from './render/effects';
import { FieldView, setCropViewer } from './render/fieldView';
import { DayNight, Lamps } from './render/lighting';
import { createScene, warmUp } from './render/scene';
import { TractorView } from './render/tractorView';
import { MachineryView } from './render/machineryView';
import { StandView } from './render/standView';
import { buildWorld } from './render/worldView';
import { QUALITY, type QualitySettings } from './render/quality';
import { CROP_IDS } from './sim/crops';
import { BUILDINGS } from './sim/farm';
import { lampsOn } from './sim/daylight';
import { followTractor } from './sim/tractor';
import { FarmSaves } from './sim/save';
import { Bank } from './ui/bank';
import { Graphics } from './ui/graphics';
import { Hud } from './ui/hud';
import { Machinery } from './ui/machinery';
import { Shop } from './ui/shop';
import { Silo } from './ui/silo';
import { Stand } from './ui/stand';
import { saveControls } from './ui/saveControls';

const STEP = 1 / 60;

const container = document.getElementById('app')!;
const uiRoot = document.getElementById('ui')!;

const saves = new FarmSaves(() => window.localStorage);
const loaded = saves.load();
const game = loaded.game;
const { renderer, scene, camera, sun, hemi, setQuality } = createScene(container);
const farmLamps = new Lamps();
const { canopies, dirtAreas } = buildWorld(scene, game.fields, farmLamps);
const standView = new StandView(scene, farmLamps);
const machineryView = new MachineryView(scene, farmLamps);
const dayNight = new DayNight(scene, sun, hemi);
let lampLevel = lampsOn(game.time) ? 1 : 0;
const fieldViews = game.fields.map((f) => {
  const v = new FieldView(f);
  scene.add(v.group);
  return v;
});
const effects = new Effects(scene, game, dirtAreas, sun, hemi);
const tractorView = new TractorView();
scene.add(tractorView.root);
const rig = new CameraRig(camera, renderer.domElement);
rig.setCabAnchor(tractorView.eye);
rig.setObstacles(BUILDINGS.map((b) => b.box), [...canopies, ...game.boulders, ...machineryView.cover]);

const input = new Input();
const hud = new Hud(uiRoot, game);
const shop = new Shop(uiRoot, game, () => (input.enabled = true));
const silo = new Silo(uiRoot, game, () => (input.enabled = true));
const bank = new Bank(uiRoot, game, () => (input.enabled = true));
const stand = new Stand(uiRoot, game, () => (input.enabled = true));
const machinery = new Machinery(uiRoot, game, () => (input.enabled = true));
saveControls(uiRoot, saves, loaded);
if (loaded.status === 'loaded') hud.toggleHelp(false);

let quality: QualitySettings = QUALITY.medium;
const graphics = new Graphics(uiRoot, (s, scale) => {
  quality = s;
  effects.density = s.particles;
  setQuality(s, scale);
});

const sound = new SoundEngine();
game.onEvent = (e) => {
  sound.play(e);
  if (e === 'bump') effects.bump();
};

const muteBtn = document.createElement('button');
muteBtn.className = 'mute-btn';
muteBtn.title = 'Mute / unmute (M)';
const syncMute = () => (muteBtn.textContent = sound.muted ? '🔇' : '🔊');
syncMute();
const toggleMute = () => {
  sound.toggleMute();
  syncMute();
};
muteBtn.addEventListener('click', toggleMute);
uiRoot.append(muteBtn);

const panels = { shop, silo, bank, stand, machinery };
const openPanel = () => Object.values(panels).find((p) => p.open);
const paused = () => openPanel() !== undefined || hud.helpVisible;

input.on('Space', () => !paused() && game.toggleLower());
input.on('KeyX', () => !paused() && game.report(game.toggleHitch()));
input.on('KeyE', () => {
  const open = openPanel();
  if (open) return open.close();
  if (paused()) return;
  const panel = game.interact();
  if (panel) {
    input.enabled = false;
    game.tractor.speed = 0;
    panels[panel].show();
  }
});
input.on('Escape', () => {
  const open = openPanel();
  if (open) open.close();
  else hud.toggleHelp(false);
});
input.on('KeyH', () => !openPanel() && hud.toggleHelp());
input.on('KeyC', () => game.notify(CAMERA_MODE_NAMES[rig.toggle()], 'info', 0));
input.on('KeyM', toggleMute);
input.on('KeyG', () => game.notify(`Graphics: ${graphics.cycle()}`, 'info', 0));
CROP_IDS.forEach((id, i) => input.on([`Digit${i + 1}`, `Numpad${i + 1}`], () => !paused() && game.setSeed(id)));

if (loaded.status === 'loaded') game.notify('Welcome back! Your farm has been restored.', 'good', 0);
else game.notify('Your wheat is ripe! Lower the harvester with Space and drive through the Home Field.', 'info', 0);

// Lamps are left out of the scene by day. Build the shaders for both cases now, not in the middle of dusk.
// Crops, implements and parked machines only exist once their views have updated.
tractorView.setImplement(game.implement);
for (const v of fieldViews) v.update(0);
machineryView.update(game, 0);
standView.update(game, 0);
for (const on of [1, 0]) {
  farmLamps.set(on);
  tractorView.lamps.set(on);
  warmUp(renderer, scene, camera);
}

/** Seconds between HUD refreshes; its text can't usefully change faster. */
const HUD_INTERVAL = 0.1;
let hudTime = HUD_INTERVAL;

let last = performance.now();
let acc = 0;
/** The tractor one simulation step ago, and as drawn: in between the two steps nearest this frame. */
let previous = { ...game.tractor };
const drawnTractor = { ...game.tractor };
function frame(now: number) {
  graphics.frame((now - last) / 1000);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  const drive = input.drive();
  if (!paused()) {
    acc += dt;
    while (acc >= STEP) {
      previous = { ...game.tractor };
      game.update(STEP, drive);
      acc -= STEP;
    }
  }

  const t = followTractor(drawnTractor, previous, game.tractor, paused() ? 1 : acc / STEP);
  tractorView.setColor(game.tractorDef.color);
  tractorView.setImplement(game.implement);
  tractorView.update(t, game.lowerAnim, now / 1000);
  machineryView.update(game, dt);
  standView.update(game, now / 1000);
  rig.update(t, dt, game.lowerAnim);
  const viewer = { x: camera.position.x, y: camera.position.y, z: camera.position.z, quality };
  setCropViewer(viewer);
  for (const v of fieldViews) v.update(dt, viewer);
  // Sky, sun/moon (shadows centred on what the camera sees) and lamps that fade on at dusk.
  dayNight.update(game.time, rig.shadowFocus, camera, now / 1000);
  lampLevel += ((lampsOn(game.time) ? 1 : 0) - lampLevel) * Math.min(1, dt * 1.5);
  farmLamps.set(lampLevel);
  tractorView.lamps.set(lampLevel);
  tractorView.showBeam(rig.mode !== 'cab');
  hudTime += dt;
  if (hudTime >= HUD_INTERVAL) {
    hud.update(hudTime);
    hudTime = 0;
  }

  const speed = Math.abs(t.speed);
  const throttle = paused() ? 0 : Math.abs(drive.throttle);
  effects.update(paused() ? 0 : dt, throttle, lampLevel, t);
  sound.update({
    rpm: (speed / game.tractorDef.maxSpeed) * 0.75 + throttle * 0.25,
    load: game.workingNow ? 1 : game.lowered ? 0.3 : 0,
    working: game.workingNow && !paused() ? game.implement!.kind : null,
    speed,
  });

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (import.meta.env.DEV) Object.assign(window, { game });
if (import.meta.env.DEV) Object.assign(window, { sound });
