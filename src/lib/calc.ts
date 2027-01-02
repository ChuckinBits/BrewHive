// Brewing math. Pure functions with no imports, so they are easy to test.

/** Alcohol by volume from original and current (or final) gravity, the standard homebrew formula. */
export function abv(og: number, fg: number): number {
  return Math.max(0, (og - fg) * 131.25);
}

/**
 * The original gravity to start at for an ABV, if it finishes at this gravity: the ABV formula
 * turned around. Leave the finish out for a dry one (1.000).
 */
export function ogForAbv(abvPercent: number, fg = 1): number {
  return fg + abvPercent / 131.25;
}

/** An OG with the points of sugar fed later added on: 1.052 and 25 points is 1.077. What the finish and ABV are worked out from. */
export function withFed<T extends number | null | undefined>(og: T, points: number | null | undefined): T {
  return (og == null ? og : og + (points ?? 0) / 1000) as T;
}

/** Share of the sugar the yeast has eaten so far, as a percentage. */
export function attenuation(og: number, sg: number): number {
  if (og <= 1) return 0;
  return Math.min(100, Math.max(0, ((og - sg) / (og - 1)) * 100));
}

/** Specific gravity to degrees Brix (ASBC polynomial). */
export function sgToBrix(sg: number): number {
  return 182.4601 * sg ** 3 - 775.6821 * sg ** 2 + 1262.7794 * sg - 669.5622;
}

/** Degrees Brix to specific gravity. */
export function brixToSg(brix: number): number {
  return 1 + brix / (258.6 - (brix / 258.2) * 227.1);
}

/**
 * The gravity a Brix reading comes to. A hydrometer's converts as it is; a refractometer's is corrected
 * for alcohol from the OG, once it reads below it. Without an OG there's nothing to correct it from.
 */
export function gravityFromBrix(brix: number, refractometer: boolean, og: number | null): number {
  const original = og == null ? null : sgToBrix(og);
  return refractometer && original != null && brix < original - 0.05 ? refractometerFG(original, brix) : brixToSg(brix);
}

/** Liters in a US gallon. */
export const L_PER_GAL = 3.785411784;

export function litersToGallons(liters: number): number {
  return liters / L_PER_GAL;
}

export function gallonsToLiters(gallons: number): number {
  return gallons * L_PER_GAL;
}

export function cToF(c: number): number {
  return (c * 9) / 5 + 32;
}

export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}

/** Whole days from one yyyy-mm-dd (or ISO) date to another, never negative. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(from.slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(to.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/**
 * A hydrometer reading taken at another temperature than the hydrometer's calibration, corrected
 * to what it would read at calibration. The usual polynomial for water's density (temperatures in °F).
 */
export function hydrometerCorrection(reading: number, sampleF: number, calibrationF: number): number {
  const density = (t: number) => 1.00130346 - 0.000134722124 * t + 0.00000204052596 * t ** 2 - 0.00000000232820948 * t ** 3;
  return reading * (density(sampleF) / density(calibrationF));
}

/**
 * Gravity from a refractometer reading once fermentation has started, when alcohol throws the Brix
 * off: Sean Terrill's cubic, from the original and current Brix, each divided by the correction
 * factor first. Made for beer; past about 25 °Brix, as in many meads, a hydrometer is surer.
 */
export function refractometerFG(originalBrix: number, currentBrix: number, factor = 1): number {
  const ob = originalBrix / factor;
  const cb = currentBrix / factor;
  return 1 - 0.0044993 * ob + 0.011774 * cb + 0.00027581 * ob ** 2 - 0.0012717 * cb ** 2 - 0.0000072800 * ob ** 3 + 0.000063293 * cb ** 3;
}
