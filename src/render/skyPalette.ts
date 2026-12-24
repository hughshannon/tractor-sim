import * as THREE from 'three';

/** Everything that colours the scene at one moment of the day. */
export interface SkyPalette {
  /** Sky straight up. */
  zenith: THREE.Color;
  /** Sky at the horizon; also the fog colour, so distant land melts into the sky. */
  horizon: THREE.Color;
  /** Extra horizon colour on the side of the sky where the sun is. */
  glow: THREE.Color;
  sun: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  /** Unlit base colour of the clouds; the sun and ambient light add to it. */
  cloud: THREE.Color;
}

type Key = [
  height: number, zenith: number, horizon: number, glow: number, sun: number, sunIntensity: number,
  hemiSky: number, hemiGround: number, hemiIntensity: number, cloud: number,
];

/** Keyframes by sun height (sine of its elevation), from deep night up to full day. */
const KEYS: Key[] = [
  [-0.30, 0x060b1a, 0x0f1a33, 0x0f1a33, 0xffa060, 0.0, 0x4a5e8a, 0x1a2418, 0.35, 0x090d18],
  [-0.10, 0x141c46, 0x4a3a62, 0xa8485a, 0xff7a40, 0.0, 0x7a78ac, 0x3a3a34, 0.75, 0x241c30],
  [0.00, 0x2f4486, 0xb8746e, 0xff7a3a, 0xff7a3c, 0.0, 0xb09cb8, 0x5c5440, 1.15, 0x6a4048],
  [0.12, 0x3f68b0, 0xe8a47c, 0xffa04a, 0xff9a50, 2.4, 0xc8b8c8, 0x6a6844, 1.3, 0x7c5a54],
  [0.32, 0x4486cc, 0xe6cfae, 0xffd089, 0xffc583, 2.8, 0xd4d8e6, 0x687640, 1.35, 0x74706c],
  [0.60, 0x3f8ad8, 0xb9ddf2, 0xd8ecf4, 0xffefd2, 2.6, 0xdff2ff, 0x5a7a3a, 1.4, 0x6e767e],
  [1.00, 0x3787de, 0xb4dcf4, 0xc4e4f6, 0xfff4e0, 2.5, 0xdff2ff, 0x5a7a3a, 1.4, 0x6e767e],
];

const FRAMES = KEYS.map(([height, zenith, horizon, glow, sun, sunIntensity, hemiSky, hemiGround, hemiIntensity, cloud]) => ({
  height,
  zenith: new THREE.Color(zenith),
  horizon: new THREE.Color(horizon),
  glow: new THREE.Color(glow),
  sun: new THREE.Color(sun),
  sunIntensity,
  hemiSky: new THREE.Color(hemiSky),
  hemiGround: new THREE.Color(hemiGround),
  hemiIntensity,
  cloud: new THREE.Color(cloud),
}));

const COLORS = ['zenith', 'horizon', 'glow', 'sun', 'hemiSky', 'hemiGround', 'cloud'] as const;
const NUMBERS = ['sunIntensity', 'hemiIntensity'] as const;

export function createPalette(): SkyPalette {
  const { height: _, ...first } = FRAMES[0];
  const p: SkyPalette = { ...first };
  for (const k of COLORS) p[k] = p[k].clone();
  return p;
}

/** Fill `out` with the palette for a sun height of -1..1, blending between the nearest keyframes. */
export function skyPalette(sunHeight: number, out: SkyPalette = createPalette()): SkyPalette {
  let i = 0;
  while (i < FRAMES.length - 2 && sunHeight > FRAMES[i + 1].height) i++;
  const a = FRAMES[i], b = FRAMES[i + 1];
  const t = Math.max(0, Math.min(1, (sunHeight - a.height) / (b.height - a.height)));
  for (const k of COLORS) out[k].lerpColors(a[k], b[k], t);
  for (const k of NUMBERS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}
