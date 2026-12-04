/**
 * Names a garment colour by the nearest reference colour as people see it.
 * Distances are measured in OKLab, a space where equal steps look equally
 * different, with hue and saturation counting more than lightness: a dark
 * brown and a navy of the same lightness are different colours, while a light
 * and a darker khaki are both khaki. Some names have several reference points
 * because garments of that colour vary, such as navy wool and navy cotton.
 */

// These are garment colour references, not interface theme colours.
const palette = [
  ['Black', '#1c1c1e'],
  ['Charcoal', '#2f3033'],
  ['Charcoal', '#3a3d42'],
  ['Dark grey', '#4b4b4c'],
  ['Grey', '#808080'],
  ['Grey', '#a3a3a3'],
  ['Light grey', '#c4c4c4'],
  ['White', '#ffffff'],
  ['Off-white', '#e6e1d7'],
  ['Cream', '#f0e4c8'],
  ['Beige', '#d4c4a8'],
  ['Beige', '#d6ccba'],
  ['Stone', '#bdb5a5'],
  ['Khaki', '#958a68'],
  ['Taupe', '#8b7b70'],
  ['Tan', '#b89368'],
  ['Brown', '#70452a'],
  ['Dark brown', '#3e2c22'],
  ['Burgundy', '#6d1f33'],
  ['Red', '#c62828'],
  ['Dusty pink', '#b08592'],
  ['Pink', '#efa0b8'],
  ['Pink', '#f2c4c4'],
  ['Orange', '#e07a26'],
  ['Yellow', '#f0d030'],
  ['Dark olive', '#40443a'],
  ['Olive', '#5a5c4a'],
  ['Olive', '#808000'],
  ['Green', '#557a5e'],
  ['Green', '#2e9e44'],
  ['Dark green', '#3d5545'],
  ['Sage', '#95a99c'],
  ['Teal', '#2a7a78'],
  ['Navy', '#1e2840'],
  ['Navy', '#343f5e'],
  ['Dark blue', '#2f4868'],
  ['Slate', '#4b5566'],
  ['Slate', '#3e4554'],
  ['Blue', '#4a7ab0'],
  ['Blue', '#1f4fd0'],
  ['Steel blue', '#6f88a3'],
  ['Light blue', '#aac4de'],
  ['Purple', '#6a4a8a'],
  ['Lavender', '#b8a0d0'],
] as const;

/** How much more a difference in hue and saturation counts than one in lightness. */
const chromaWeight = 4;

type Triple = readonly [number, number, number];

const srgbThreshold = 0.040_45;
const srgbSlope = 12.92;
const srgbOffset = 0.055;
const srgbScale = 1.055;
const srgbGamma = 2.4;
// biome-ignore-start lint/style/noMagicNumbers: the published sRGB-to-OKLab coefficients (Björn Ottosson, 2020) have no shorter meaning.
const lmsFromLinearRgb: readonly [Triple, Triple, Triple] = [
  [0.412_221_470_8, 0.536_332_536_3, 0.051_445_992_9],
  [0.211_903_498_2, 0.680_699_545_1, 0.107_396_956_6],
  [0.088_302_461_9, 0.281_718_837_6, 0.629_978_700_5],
];
const oklabFromLms: readonly [Triple, Triple, Triple] = [
  [0.210_454_255_3, 0.793_617_785, -0.004_072_046_8],
  [1.977_998_495_1, -2.428_592_205, 0.450_593_709_9],
  [0.025_904_037_1, 0.782_771_766_2, -0.808_675_766],
];
// biome-ignore-end lint/style/noMagicNumbers: end of the OKLab coefficients.

const radix = 16;
const channelMax = 255;
const redStart = 1;
const greenStart = 3;
const blueStart = 5;
const channelDigits = 2;

const linearFrom = (channel: number): number => {
  const value = channel / channelMax;
  return value <= srgbThreshold
    ? value / srgbSlope
    : ((value + srgbOffset) / srgbScale) ** srgbGamma;
};

const times = (
  matrix: readonly [Triple, Triple, Triple],
  [x, y, z]: Triple,
): Triple => {
  const row = ([a, b, c]: Triple) => a * x + b * y + c * z;
  return [row(matrix[0]), row(matrix[1]), row(matrix[2])];
};

/** The colour in OKLab as lightness, green–red and blue–yellow; input is a schema-validated #RRGGBB. */
const oklab = (hex: string): Triple => {
  const linear = (start: number) =>
    linearFrom(Number.parseInt(hex.slice(start, start + channelDigits), radix));
  const [l, m, s] = times(lmsFromLinearRgb, [
    linear(redStart),
    linear(greenStart),
    linear(blueStart),
  ]);
  return times(oklabFromLms, [Math.cbrt(l), Math.cbrt(m), Math.cbrt(s)]);
};

const references = palette.map(([name, hex]) => ({ name, lab: oklab(hex) }));

/** Nearest wardrobe reference as people see colour; input is a schema-validated #RRGGBB. */
export const colorName = (hex: string): string => {
  const [lightness, a, b] = oklab(hex);
  let nearest: string = palette[0][0];
  let shortestDistance = Number.POSITIVE_INFINITY;
  for (const reference of references) {
    const [l, refA, refB] = reference.lab;
    const distance =
      (lightness - l) ** 2 + chromaWeight * ((a - refA) ** 2 + (b - refB) ** 2);
    if (distance < shortestDistance) {
      nearest = reference.name;
      shortestDistance = distance;
    }
  }
  return nearest;
};

export type ColorTone = 'dark' | 'mid-tone' | 'light';

/** OKLab lightness below which a colour reads as dark, such as navy, olive or dark brown. */
const darkBelow = 0.5;
/** OKLab lightness from which a colour reads as light, such as off-white, stone or light blue. */
const lightFrom = 0.76;

/** How light a colour looks, for pairing a garment against another; input is a schema-validated #RRGGBB. */
export const colorTone = (hex: string): ColorTone => {
  const [lightness] = oklab(hex);
  if (lightness < darkBelow) {
    return 'dark';
  }
  return lightness < lightFrom ? 'mid-tone' : 'light';
};
