/**
 * PBR materials of the parametric catalogue (M9, ADR 0021). Colours are sRGB hex as a designer
 * would pick them; the glTF writer converts them to linear factors. Metals are kept below full
 * metalness: under the app's soft studio light a fully metallic surface reflects a dark
 * surround and reads as black.
 */

export interface PbrMaterial {
  /** sRGB, #rrggbb. */
  color: string;
  metallic: number;
  roughness: number;
  /** 1 = opaque; below 1 the material is alpha-blended (glass). */
  opacity?: number;
}

export const MATERIALS = {
  lacquerWhite: { color: '#f1f0eb', metallic: 0, roughness: 0.35 },
  oak: { color: '#b8895a', metallic: 0, roughness: 0.62 },
  oakDark: { color: '#6e4b2e', metallic: 0, roughness: 0.6 },
  walnut: { color: '#5b3d29', metallic: 0, roughness: 0.55 },
  anthracite: { color: '#3a3c3f', metallic: 0, roughness: 0.45 },
  cream: { color: '#e6dac1', metallic: 0, roughness: 0.4 },
  stoneLight: { color: '#dcd8d0', metallic: 0, roughness: 0.3 },
  concrete: { color: '#8f8b85', metallic: 0, roughness: 0.75 },
  plinth: { color: '#2b2b2b', metallic: 0, roughness: 0.6 },
  steel: { color: '#c9cbcd', metallic: 0.6, roughness: 0.35 },
  chrome: { color: '#eceef0', metallic: 0.7, roughness: 0.18 },
  blackMetal: { color: '#262626', metallic: 0.8, roughness: 0.4 },
  ceramic: { color: '#f7f7f4', metallic: 0, roughness: 0.12 },
  glass: { color: '#dfeef0', metallic: 0, roughness: 0.05, opacity: 0.28 },
  blackGlass: { color: '#151618', metallic: 0, roughness: 0.08 },
  appliance: { color: '#eceeee', metallic: 0.15, roughness: 0.3 },
  applianceSteel: { color: '#cfd2d4', metallic: 0.5, roughness: 0.4 },
  rubber: { color: '#3a3a3a', metallic: 0, roughness: 0.85 },
  fabricGrey: { color: '#8d8f91', metallic: 0, roughness: 0.95 },
  fabricBeige: { color: '#cbbda6', metallic: 0, roughness: 0.95 },
  fabricBlue: { color: '#4d5f78', metallic: 0, roughness: 0.95 },
  linenWhite: { color: '#eeebe4', metallic: 0, roughness: 0.9 },
  leatherBlack: { color: '#1f1f21', metallic: 0, roughness: 0.55 },
  accentRed: { color: '#b3262d', metallic: 0, roughness: 0.5 },
  screen: { color: '#0c0d0f', metallic: 0, roughness: 0.05 },
  shade: { color: '#efe6d6', metallic: 0, roughness: 0.9 },
  rugWool: { color: '#c9bba3', metallic: 0, roughness: 1 },
  rugDark: { color: '#5d5a55', metallic: 0, roughness: 1 },
  radiatorWhite: { color: '#f4f4f2', metallic: 0.2, roughness: 0.35 },
} as const satisfies Record<string, PbrMaterial>;

export type MaterialName = keyof typeof MATERIALS;

/** Kitchen and wardrobe finishes: fronts, carcass, worktop and handle style. */
export interface Finish {
  front: MaterialName;
  carcass: MaterialName;
  worktop: MaterialName;
  handle: MaterialName;
  /** Framed (classic) door panels instead of flat ones. */
  framed: boolean;
}

export const FINISHES = {
  white: {
    front: 'lacquerWhite',
    carcass: 'lacquerWhite',
    worktop: 'oak',
    handle: 'steel',
    framed: false,
  },
  oak: { front: 'oak', carcass: 'oak', worktop: 'stoneLight', handle: 'blackMetal', framed: false },
  anthracite: {
    front: 'anthracite',
    carcass: 'anthracite',
    worktop: 'concrete',
    handle: 'steel',
    framed: false,
  },
  cream: { front: 'cream', carcass: 'cream', worktop: 'oakDark', handle: 'chrome', framed: true },
} as const satisfies Record<string, Finish>;

export type FinishName = keyof typeof FINISHES;

/** sRGB hex → linear RGB in [0, 1] (glTF baseColorFactor is linear). */
export function srgbToLinear(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`bad colour ${hex}`);
  return [m[1], m[2], m[3]].map((h) => {
    const c = parseInt(h as string, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
}
