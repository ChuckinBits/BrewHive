// The units a calculator result can be shown in, so it can be read in whatever you measure with:
// tapping a result moves it to the next. Weights start from grams, volumes from liters.

const G_PER_LB = 453.59237;
const G_PER_OZ = 28.349523125;
const L_PER_GAL = 3.785411784;
const ML_PER_FL_OZ = 29.5735295625;

/** A way to show an amount: its name, and the text for it. */
export interface Measure {
  id: string;
  show: (base: number) => string;
  /** Only for amounts this suits: no one measures 3 lb of honey in tablespoons. */
  fits?: (base: number) => boolean;
}

/** The measures that suit an amount. */
export const measuresFor = (measures: Measure[], base: number) => measures.filter((m) => !m.fits || m.fits(base));

const trim = (n: number, places: number) => String(Number(n.toFixed(places)));

/** Grams per cup of what's measured, by volume: honey is dense, sugars lighter. Rough, as kitchens are. */
export const GRAMS_PER_CUP: Record<string, number> = {
  Honey: 340,
  'Cane or table sugar': 200,
  'Table sugar': 200,
  'Corn sugar (dextrose)': 190,
  'Corn sugar': 190,
  'Maple syrup': 315,
};

const WEIGHT: Record<string, Measure> = {
  lb: { id: 'lb', show: (g) => `${trim(g / G_PER_LB, 2)} lb` },
  lboz: {
    id: 'lboz',
    show: (g) => {
      const lb = Math.floor(g / G_PER_LB + 1e-9);
      const oz = Number(((g - lb * G_PER_LB) / G_PER_OZ).toFixed(1));
      if (oz >= 16) return `${lb + 1} lb`;
      return lb === 0 ? `${oz} oz` : oz === 0 ? `${lb} lb` : `${lb} lb ${oz} oz`;
    },
  },
  oz: { id: 'oz', show: (g) => `${trim(g / G_PER_OZ, 1)} oz` },
  g: { id: 'g', show: (g) => `${g < 10 ? trim(g, 1) : Math.round(g)} g` },
  kg: { id: 'kg', show: (g) => `${trim(g / 1000, 2)} kg` },
};

/** By volume, for honey and sugars: cups for larger amounts, spoons for smaller. */
function byVolume(gramsPerCup: number): Measure[] {
  return [
    { id: 'cup', show: (g) => `${trim(g / gramsPerCup, 2)} cups`, fits: (g) => g >= gramsPerCup / 4 },
    { id: 'tbsp', show: (g) => `${trim(g / (gramsPerCup / 16), 1)} tbsp`, fits: (g) => g < gramsPerCup },
    { id: 'tsp', show: (g) => `${trim(g / (gramsPerCup / 48), 1)} tsp`, fits: (g) => g < gramsPerCup / 4 },
  ];
}

/** Weights, starting with your units: pounds (then pounds and ounces, ounces, grams, kilograms), or kilograms. */
export function weightMeasures(us: boolean, what?: string): Measure[] {
  const cup = what ? GRAMS_PER_CUP[what] : undefined;
  const order = us ? ['lb', 'lboz', 'oz', 'g', 'kg'] : ['kg', 'g', 'lb', 'lboz', 'oz'];
  return [...order.map((id) => WEIGHT[id]), ...(cup ? byVolume(cup).slice(0, 2) : [])];
}

/** Small weights, like priming sugar: grams first, then ounces and spoons. */
export function smallWeightMeasures(what?: string): Measure[] {
  const cup = what ? GRAMS_PER_CUP[what] : undefined;
  const spoons = cup ? byVolume(cup) : [];
  return [WEIGHT.g, WEIGHT.oz, ...spoons.slice(1).reverse(), ...spoons.slice(0, 1)];
}

/** A batch's volume: gallons, quarts and liters, starting with your units. */
export function volumeMeasures(us: boolean): Measure[] {
  const gal: Measure = { id: 'gal', show: (l) => `${trim(l / L_PER_GAL, 2)} gal` };
  const qt: Measure = { id: 'qt', show: (l) => `${trim((l / L_PER_GAL) * 4, 1)} qt` };
  const liters: Measure = { id: 'L', show: (l) => `${trim(l, 2)} L` };
  return us ? [gal, qt, liters] : [liters, gal, qt];
}

/** A smaller volume, like a spirit: fluid ounces, cups and milliliters, starting with your units. */
export function smallVolumeMeasures(us: boolean): Measure[] {
  const floz: Measure = { id: 'floz', show: (l) => `${Math.round((l * 1000) / ML_PER_FL_OZ)} fl oz` };
  const cups: Measure = { id: 'cup', show: (l) => `${trim((l * 1000) / ML_PER_FL_OZ / 8, 2)} cups` };
  const ml: Measure = { id: 'mL', show: (l) => `${Math.round(l * 1000)} mL` };
  const liters: Measure = { id: 'L', show: (l) => `${trim(l, 2)} L` };
  return us ? [floz, cups, ml, liters] : [ml, liters, floz, cups];
}
