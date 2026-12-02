// Finishing a batch: backsweetening to a sweetness, fortifying with a spirit, and priming sugar for
// bottle carbonation. Pure functions; volumes in liters unless named otherwise, temperatures in °F.

/** How sweet a mead finishes, by its final gravity; each preset aims for the middle of its range. */
export const SWEETNESS: { id: string; label: string; range: string; target: number }[] = [
  { id: 'dry', label: 'Dry', range: '1.006 or below', target: 1.004 },
  { id: 'semi-sweet', label: 'Semi-sweet', range: '1.006 to 1.015', target: 1.01 },
  { id: 'sweet', label: 'Sweet', range: '1.015 to 1.025', target: 1.02 },
  { id: 'dessert', label: 'Dessert', range: '1.025 and up', target: 1.03 },
];

/** The sweetness a gravity is. */
export function sweetnessOf(sg: number): string {
  return sg <= 1.006 ? 'Dry' : sg <= 1.015 ? 'Semi-sweet' : sg <= 1.025 ? 'Sweet' : 'Dessert';
}

/**
 * Fortifying (the Pearson square): how much spirit takes a volume from one ABV to another, and the
 * volume after. Null when the spirit isn't stronger than the target, or the target isn't higher.
 */
export function spiritToAdd(volume: number, abvNow: number, spiritAbv: number, target: number): { spirit: number; volume: number } | null {
  if (!(target > abvNow) || !(spiritAbv > target) || volume <= 0) return null;
  const spirit = (volume * (target - abvNow)) / (spiritAbv - target);
  return { spirit, volume: volume + spirit };
}

/** The ABV after adding some spirit. */
export function abvAfterSpirit(volume: number, abvNow: number, spirit: number, spiritAbv: number): number {
  return volume + spirit > 0 ? (volume * abvNow + spirit * spiritAbv) / (volume + spirit) : abvNow;
}

/** How fizzy, in volumes of CO₂: petillant is lightly sparkling, sparkling like Champagne. */
export const CARB_VOLUMES = { petillant: 1.75, sparkling: 2.75 } as const;

/**
 * CO₂ still in the mead from fermentation, in volumes: it depends on the warmest temperature it
 * reached since, which is why priming asks for one.
 */
export function residualCO2(tempF: number): number {
  return Math.max(0, 3.0378 - 0.050062 * tempF + 0.00026555 * tempF ** 2);
}

/** Grams of each primer for 1 volume of CO₂ in a liter: honey is about 80% sugar, so takes more. */
export const PRIMER_G_PER_L_PER_VOL: Record<string, number> = { 'Table sugar': 4.0, 'Corn sugar': 4.4, Honey: 5.0 };

/** Grams of primer for this many liters at these volumes; null for a primer it doesn't know. */
export function primingGrams(liters: number, volumes: number, tempF: number, primer: string): number | null {
  const per = PRIMER_G_PER_L_PER_VOL[primer];
  if (per == null || liters <= 0) return null;
  return Math.max(0, (volumes - residualCO2(tempF)) * per * liters);
}
