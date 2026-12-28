// Simple and Advanced. Simple is a fixed set: batches, recipes, the cellar, photos and reminders.
// Advanced has everything, with each feature that Simple leaves out switched on or off under
// Customize. Turning a feature off only hides it: what was entered stays, and comes back with it.

import type { Settings } from '../db/types.ts';

export type FeatureId = 'costs' | 'versions' | 'stock' | 'shopping' | 'equipment' | 'nutrients' | 'splitting' | 'targets' | 'calculators' | 'suggestReminders';
export type Mode = 'simple' | 'advanced';

export const FEATURES: { id: FeatureId; label: string; hint: string }[] = [
  { id: 'costs', label: 'Costs and prices', hint: 'Prices of ingredients, and what batches and recipes cost.' },
  {
    id: 'versions',
    label: 'Recipe versions',
    hint: 'Save as version, the versions list and comparing. Off: edits save into the current version, and a new one is saved quietly when you start a batch after changing the recipe.',
  },
  { id: 'stock', label: 'Ingredient stock', hint: 'How much you have, Have / Short / Out on batches, and low-stock warnings.' },
  { id: 'shopping', label: 'Shopping list', hint: "What batches are short of and what's running low." },
  { id: 'equipment', label: 'Equipment and supplies', hint: 'Vessels and gear, bottles, corks and caps, and planning bottling.' },
  { id: 'nutrients', label: 'Nutrient schedules', hint: 'Fermaid O (TOSNA) or Fermaid K and DAP, and Nutrients due.' },
  { id: 'splitting', label: 'Splitting batches', hint: 'Racking a batch into several vessels, or splitting it into sub-batches.' },
  { id: 'targets', label: 'Targets', hint: 'Aiming for a final gravity or an ABV.' },
  { id: 'calculators', label: 'More calculators', hint: 'Temperature correction, refractometer, sulfite, acid, priming sugar and fortification.' },
  { id: 'suggestReminders', label: 'Suggested reminders', hint: 'After you log something, a reminder for what usually comes next.' },
];

/** Missing means Advanced: people who used BrewHive before the modes keep everything they had. */
export const modeOf = (settings: Pick<Settings, 'mode'>): Mode => settings.mode ?? 'advanced';

/** Whether a feature shows: never in Simple; in Advanced, unless switched off under Customize. */
export function hasFeature(settings: Pick<Settings, 'mode' | 'features' | 'suggestReminders'>, id: FeatureId): boolean {
  if (modeOf(settings) === 'simple') return false;
  // Suggested reminders had a switch of their own before Customize: it still counts.
  if (id === 'suggestReminders' && settings.suggestReminders === false) return false;
  return settings.features?.[id] !== false;
}

/** Why a split from another app comes in as one batch, and what to do about it. */
export const splitsOffNote = (settings: Pick<Settings, 'mode'>, which: string): string =>
  `${which} as one batch. To bring in the parts as batches of their own, first ${modeOf(settings) === 'simple' ? 'pick Advanced' : 'turn on Splitting batches'} in Settings, under More, then choose the file again.`;

/** The settings that switch a feature on or off under Customize. */
export function switchFeature(settings: Pick<Settings, 'features'>, id: FeatureId, on: boolean): Partial<Settings> {
  const features = { ...(settings.features ?? {}), [id]: on };
  return id === 'suggestReminders' ? { features, suggestReminders: on } : { features };
}
