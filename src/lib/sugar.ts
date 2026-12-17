// Honey and sugar for a gravity. Sugars are measured in points per pound per gallon (PPG): the
// gravity points one pound adds to one gallon of must, honey's volume included. Pure functions in
// US units (pounds, gallons); screens convert.

import { convert } from './cost.ts';

/** A sugar that ferments: its points per pound per gallon, and the volume a pound adds to a must. */
export interface Fermentable {
  label: string;
  ppg: number;
  /** Gallons a pound adds once dissolved: honey weighs about 12 lb a gallon; dissolved sugar adds a little less. */
  galPerLb: number;
  /** A liquid's weight by volume, so an amount measured in cups or fl oz can be weighed. Granulated sugars have none: a cup's weight depends on how it's packed. */
  lbPerGal?: number;
}

export const HONEY: Fermentable = { label: 'Honey', ppg: 35, galPerLb: 1 / 12, lbPerGal: 12 };
export const SUGARS: Record<string, Fermentable> = {
  honey: HONEY,
  sugar: { label: 'Cane or table sugar', ppg: 46, galPerLb: 0.075 },
  dextrose: { label: 'Corn sugar (dextrose)', ppg: 42, galPerLb: 0.075 },
  maple: { label: 'Maple syrup', ppg: 30, galPerLb: 1 / 11, lbPerGal: 11 },
};

/**
 * Which sugar a library ingredient is, by its category and name: any honey, then cane, table, white
 * or brown sugar, corn sugar or dextrose, and maple syrup. Null for one that doesn't ferment or isn't known.
 */
export function fermentableOf(item: { name: string; category: string }): Fermentable | null {
  const name = item.name.toLowerCase();
  if (item.category === 'honey' || /\bhoney\b/.test(name)) return HONEY;
  if (/dextrose|corn sugar/.test(name)) return SUGARS.dextrose;
  if (/maple syrup/.test(name)) return SUGARS.maple;
  if (/\b(cane|table|white|brown|beet|turbinado|demerara)\s+sugar\b|^sugar$/.test(name)) return SUGARS.sugar;
  return null;
}

/** An amount of a sugar in pounds: by weight, or by volume for a liquid (honey, maple syrup). Null when it can't be weighed. */
export function poundsOf(quantity: number, unit: string, sugar: Fermentable): number | null {
  if (!(quantity > 0)) return null;
  const byWeight = convert(quantity, unit, 'lb');
  if (byWeight != null) return byWeight;
  const gallons = sugar.lbPerGal ? convert(quantity, unit, 'gal') : null;
  return gallons != null ? gallons * sugar.lbPerGal! : null;
}

const points = (sg: number) => (sg - 1) * 1000;

/** Pounds for a must of this volume (honey included) at this gravity, from water. */
export function sugarForGravity(gallons: number, targetSg: number, sugar: Fermentable): number {
  return Math.max(0, (points(targetSg) * gallons) / sugar.ppg);
}

/** The water in that must: its volume less what the honey or sugar takes up. */
export function waterFor(gallons: number, pounds: number, sugar: Fermentable): number {
  return Math.max(0, gallons - pounds * sugar.galPerLb);
}

/** Gravity of a must this size (honey included) with this much honey or sugar. */
export function gravityFromSugar(gallons: number, pounds: number, sugar: Fermentable): number {
  return gallons > 0 ? 1 + (pounds * sugar.ppg) / gallons / 1000 : 1;
}

/**
 * Raising a must from one gravity to a higher one: the pounds to add, and the volume after, as
 * the honey adds to it too. (Points now + points added = target points × the volume after.)
 */
export function sugarToRaise(gallons: number, nowSg: number, targetSg: number, sugar: Fermentable): { pounds: number; gallons: number } {
  const need = points(targetSg) - points(nowSg);
  if (need <= 0) return { pounds: 0, gallons };
  const pounds = (need * gallons) / (sugar.ppg - points(targetSg) * sugar.galPerLb);
  return { pounds: Math.max(0, pounds), gallons: gallons + Math.max(0, pounds) * sugar.galPerLb };
}

/** Lowering a must's gravity with water: the water to add, and the volume after. */
export function waterToLower(gallons: number, nowSg: number, targetSg: number): { water: number; gallons: number } {
  if (targetSg >= nowSg || targetSg <= 1) return { water: 0, gallons };
  const after = (gallons * points(nowSg)) / points(targetSg);
  return { water: after - gallons, gallons: after };
}

/**
 * The gravity after adding this much honey or sugar to a must at a gravity: the points it adds,
 * spread over the volume after (the sugar takes up some of it).
 */
export function gravityAfterAdding(gallons: number, nowSg: number, pounds: number, sugar: Fermentable): number {
  return gravityAfterAddingAll(gallons, nowSg, [{ pounds, sugar }]);
}

/** The gravity after adding several sugars at once: each adds its points and its volume. */
export function gravityAfterAddingAll(gallons: number, nowSg: number, adds: { pounds: number; sugar: Fermentable }[]): number {
  const given = adds.filter((a) => a.pounds > 0);
  if (!(gallons > 0) || given.length === 0) return nowSg;
  const after = gallons + given.reduce((sum, a) => sum + a.pounds * a.sugar.galPerLb, 0);
  return 1 + (points(nowSg) * gallons + given.reduce((sum, a) => sum + a.pounds * a.sugar.ppg, 0)) / after / 1000;
}
