import './style.css';
import { SoundEngine } from './audio/sound';
import { Input } from './core/input';
import { CAMERA_MODE_NAMES, CameraRig } from './render/cameraRig';
import { FieldView } from './render/fieldView';
import { DayNight, Lamps } from './render/lighting';
import { createScene } from './render/scene';
import { createFarmer } from './render/person';
import { ShiftView } from './render/shiftView';
import { TractorView } from './render/tractorView';
import { MachineryView } from './render/machineryView';
import { StandView } from './render/standView';
import { buildWorld } from './render/worldView';
import { CROP_IDS } from './sim/crops';
import { BUILDINGS } from './sim/farm';
import { lampsOn } from './sim/daylight';
import { FarmSaves } from './sim/save';
import { Bank } from './ui/bank';
import { Hud } from './ui/hud';
import { Machinery } from './ui/machinery';
import { Shop } from './ui/shop';
import { ShiftHud } from './ui/shift';
import { Silo } from './ui/silo';
import { Stand } from './ui/stand';
import { saveControls } from './ui/saveControls';

const STEP = 1 / 60;

const container = document.getElementById('app')!;
const uiRoot = document.getElementById('ui')!;

const saves = new FarmSaves(() => window.localStorage);
const loaded = saves.load();
const game = loaded.game;
const { renderer, scene, camera, sun, hemi } = createScene(container);
const farmLamps = new Lamps();
const canopies = buildWorld(scene, game.fields, farmLamps);
const standView = new StandView(scene, farmLamps);
const machineryView = new MachineryView(scene, farmLamps);
const dayNight = new DayNight(scene, sun, hemi);
let lampLevel = lampsOn(game.time) ? 1 : 0;
const fieldViews = game.fields.map((f) => {
  const v = new FieldView(f);
  scene.add(v.group);
  return v;
});
const tractorView = new TractorView();
scene.add(tractorView.root);
const farmerView = createFarmer();
scene.add(farmerView.root);
const shiftView = new ShiftView();
const rig = new CameraRig(camera, renderer.domElement);
rig.setCabAnchor(tractorView.eye);
rig.setObstacles(BUILDINGS.map((b) => b.box), [...canopies, ...game.boulders, ...machineryView.cover]);

const input = new Input();
const hud = new Hud(uiRoot, game);
const shop = new Shop(uiRoot, game, () => (input.enabled = true));
const silo = new Silo(uiRoot, game, () => (input.enabled = true));
const bank = new Bank(uiRoot, game, () => (input.enabled = true));
const stand = new Stand(uiRoot, game, () => (input.enabled = true));
const shiftHud = new ShiftHud(uiRoot, game);
const machinery = new Machinery(uiRoot, game, () => (input.enabled = true));
saveControls(uiRoot, saves, loaded);
if (loaded.status === 'loaded') hud.toggleHelp(false);

const sound = new SoundEngine();
game.onEvent = (e) => sound.play(e);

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
const paused = () => openPanel() !== undefined || hud.helpVisible || (game.shift !== null && shiftHud.paused);

// During a shift at the stand every key but mute goes to the mini-game.
input.capture = (code) => {
  if (!game.shift || code === 'KeyM') return false;
  shiftHud.key(code);
  return true;
};
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!game.shift) return;
  const lane = shiftView.laneAt((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
  if (lane !== null) shiftHud.goTo(lane);
});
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
input.on('KeyF', () => !paused() && game.toggleOnFoot());
input.on('Escape', () => {
  const open = openPanel();
  if (open) open.close();
  else hud.toggleHelp(false);
});
input.on('KeyH', () => !openPanel() && hud.toggleHelp());
input.on('KeyC', () => game.notify(CAMERA_MODE_NAMES[rig.toggle(game.farmer !== null)], 'info', 0));
input.on('KeyM', toggleMute);
CROP_IDS.forEach((id, i) => input.on([`Digit${i + 1}`, `Numpad${i + 1}`], () => !paused() && game.setSeed(id)));

if (loaded.status === 'loaded') game.notify('Welcome back! Your farm has been restored.', 'good', 0);
else game.notify('Your wheat is ripe! Lower the harvester with Space and drive through the Home Field.', 'info', 0);

let last = performance.now();
let acc = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  const drive = input.drive();
  if (!paused()) {
    acc += dt;
    while (acc >= STEP) {
      game.update(STEP, drive);
      acc -= STEP;
    }
  }

  shiftHud.update();
  if (game.shift) {
    shiftView.update(game.shift, game.standStock, paused() ? 0 : dt, now / 1000);
    shiftView.frame(camera.aspect);
    sound.update({ rpm: 0, load: 0, working: null, speed: 0, engineOn: false });
    renderer.render(shiftView.scene, shiftView.camera);
    requestAnimationFrame(frame);
    return;
  }

  const t = game.tractor;
  const farmer = game.farmer;
  tractorView.setColor(game.tractorDef.color);
  tractorView.setImplement(game.implement);
  tractorView.update(t, game.lowerAnim, now / 1000, !farmer);
  tractorView.showDriver(!farmer && rig.mode !== 'cab');
  farmerView.root.visible = farmer !== null;
  if (farmer) {
    farmerView.root.position.set(farmer.x, 0, farmer.z);
    farmerView.root.rotation.y = farmer.heading;
    farmerView.animate(Math.min(1.5, Math.abs(farmer.speed) / 4), farmer.odometer * 2.6);
  }
  for (const v of fieldViews) v.update(dt);
  machineryView.update(game, dt);
  standView.update(game, now / 1000);
  rig.update(game.player, dt, farmer ? 0 : game.lowerAnim, farmer !== null);
  // Sky, sun/moon (shadows centred on what the camera sees) and lamps that fade on at dusk.
  dayNight.update(game.time, rig.shadowFocus, camera, now / 1000);
  lampLevel += ((lampsOn(game.time) ? 1 : 0) - lampLevel) * Math.min(1, dt * 1.5);
  farmLamps.set(lampLevel);
  tractorView.lamps.set(lampLevel);
  tractorView.showBeam(rig.mode !== 'cab' || farmer !== null);
  hud.update(dt);

  const speed = Math.abs(t.speed);
  const throttle = paused() ? 0 : Math.abs(drive.throttle);
  sound.update({
    rpm: (speed / game.tractorDef.maxSpeed) * 0.75 + throttle * 0.25,
    load: game.workingNow ? 1 : game.lowered ? 0.3 : 0,
    working: game.workingNow && !paused() ? game.implement!.kind : null,
    speed,
    engineOn: !farmer,
  });

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (import.meta.env.DEV) Object.assign(window, { game });
if (import.meta.env.DEV) Object.assign(window, { sound });
