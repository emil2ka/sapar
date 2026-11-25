/**
 * Light and air for a sun altitude. Pure. One table of looks, from deep night to high sun, and a smooth blend
 * between them; every shader of the scene takes its light from here. Colours are linear RGB.
 */
export type Rgb = readonly [number, number, number];

export type Light = {
  /** Direct light, already multiplied by its strength. */
  sun: Rgb;
  /** Light from above and from the ground below, for everything in shade. */
  skyLight: Rgb;
  groundLight: Rgb;
  /** Air near the horizon away from the sun, towards the sun, and overhead. */
  horizon: Rgb;
  horizonSun: Rgb;
  zenith: Rgb;
  /** 0 = day, 1 = full night: headlights, windows, stars. */
  night: number;
  /** Strength of colours on the screen: a low sun and the blue hour are richer than noon. */
  saturation: number;
};

type Look = { altitude: number; sun: string; power: number } & Record<
  "skyLight" | "groundLight" | "horizon" | "horizonSun" | "zenith",
  string
> & { fill: number; night: number; saturation: number };

const LOOKS: readonly Look[] = [
  {
    altitude: -14,
    sun: "#8ea6cf",
    power: 0.55,
    skyLight: "#49548c",
    groundLight: "#1d2230",
    fill: 0.95,
    horizon: "#1c2340",
    horizonSun: "#232a48",
    zenith: "#0b1024",
    night: 1,
    saturation: 1.12,
  },
  {
    altitude: -7,
    sun: "#8fa3c8",
    power: 0.75,
    skyLight: "#5c69a8",
    groundLight: "#2c2f3f",
    fill: 1.15,
    horizon: "#3a4268",
    horizonSun: "#856a78",
    zenith: "#151c3d",
    night: 0.85,
    saturation: 1.2,
  },
  {
    altitude: -2.5,
    sun: "#c98f86",
    power: 1.5,
    skyLight: "#7a83c4",
    groundLight: "#4a4752",
    fill: 1.6,
    horizon: "#676d95",
    horizonSun: "#d4946f",
    zenith: "#2b3560",
    night: 0.45,
    saturation: 1.24,
  },
  {
    altitude: 1.5,
    sun: "#ff9a58",
    power: 3.2,
    skyLight: "#7d88c0",
    groundLight: "#514a44",
    fill: 1.45,
    horizon: "#777f99",
    horizonSun: "#d69c6f",
    zenith: "#37476f",
    night: 0.12,
    saturation: 1.18,
  },
  {
    altitude: 5,
    sun: "#ffb476",
    power: 4.6,
    skyLight: "#8394c6",
    groundLight: "#5a5448",
    fill: 1.45,
    horizon: "#8794a2",
    horizonSun: "#c3a07e",
    zenith: "#42618a",
    night: 0,
    saturation: 1.12,
  },
  {
    altitude: 12,
    sun: "#ffd9ad",
    power: 4.0,
    skyLight: "#88a2c6",
    groundLight: "#625c4e",
    fill: 1.3,
    horizon: "#92a1ae",
    horizonSun: "#b0a898",
    zenith: "#44688f",
    night: 0,
    saturation: 1.08,
  },
  {
    altitude: 24,
    sun: "#fff0da",
    power: 3.2,
    skyLight: "#8ca7c9",
    groundLight: "#676355",
    fill: 1.2,
    horizon: "#98a9b5",
    horizonSun: "#a3adb2",
    zenith: "#436b95",
    night: 0,
    saturation: 1.06,
  },
  {
    altitude: 60,
    sun: "#fff8ec",
    power: 2.8,
    skyLight: "#93afcf",
    groundLight: "#6f6b5c",
    fill: 1.15,
    horizon: "#9db0bc",
    horizonSun: "#a4b2ba",
    zenith: "#406e9b",
    night: 0,
    saturation: 1.04,
  },
];

export function lightAt(altitude: number): Light {
  const last = LOOKS.length - 1;
  let i = 0;
  while (i < last - 1 && altitude > LOOKS[i + 1].altitude) i += 1;
  const a = LOOKS[i];
  const b = LOOKS[i + 1];
  const raw = Math.min(1, Math.max(0, (altitude - a.altitude) / (b.altitude - a.altitude)));
  const t = raw * raw * (3 - 2 * raw);
  const colour = (key: "sun" | "skyLight" | "groundLight" | "horizon" | "horizonSun" | "zenith", scaleA = 1, scaleB = 1): Rgb => {
    const from = linear(a[key]);
    const to = linear(b[key]);
    return [0, 1, 2].map((c) => from[c] * scaleA * (1 - t) + to[c] * scaleB * t) as unknown as Rgb;
  };
  return {
    sun: colour("sun", a.power, b.power),
    skyLight: colour("skyLight", a.fill, b.fill),
    groundLight: colour("groundLight", a.fill, b.fill),
    horizon: colour("horizon"),
    horizonSun: colour("horizonSun"),
    zenith: colour("zenith"),
    night: a.night * (1 - t) + b.night * t,
    saturation: a.saturation * (1 - t) + b.saturation * t,
  };
}

/**
 * Where the light comes from. Below the horizon the ground is lit by the glow of the sky, which still comes
 * from the side of the sun, so the direction never goes under a few degrees.
 */
export function lightDirection(azimuthDeg: number, altitudeDeg: number): { x: number; y: number; z: number } {
  const altitude = (Math.max(1.2, altitudeDeg < 0 ? 1.2 - altitudeDeg * 2.2 : altitudeDeg) * Math.PI) / 180;
  const azimuth = (azimuthDeg * Math.PI) / 180;
  return {
    x: Math.sin(azimuth) * Math.cos(altitude),
    y: Math.sin(altitude),
    z: -Math.cos(azimuth) * Math.cos(altitude),
  };
}

const cache = new Map<string, Rgb>();

export function linear(hex: string): Rgb {
  const known = cache.get(hex);
  if (known) return known;
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => {
    const c = ((value >> shift) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const result: Rgb = [channel(16), channel(8), channel(0)];
  cache.set(hex, result);
  return result;
}
