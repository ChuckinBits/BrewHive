// What the timeline shows for an entry: its icon, short value and order, shared by the batch page and its sheets.

import { type BatchEvent, type EventType, type LibraryIngredient, type Settings } from '../../db/types.ts';
import { type IconName } from '../../icons/Icon.tsx';
import { fmtPercent, fmtSG, fmtTempBoth } from '../../lib/format.ts';
import { carbonationSummary } from '../../lib/carbonation.ts';

export const EVENT_ICONS: Record<EventType, IconName> = {
  gravity: 'droplet',
  temperature: 'thermometer',
  ph: 'flask',
  malolactic: 'sparkle',
  press: 'gear-strainer',
  nutrient: 'nutrient',
  feeding: 'honey',
  rack: 'rack',
  stabilize: 'check',
  carbonate: 'fizz',
  backsweeten: 'honey',
  fining: 'sparkle',
  tasting: 'glass',
  pitch: 'yeast',
  estimate: 'flask',
  status: 'flag',
  moved: 'pin',
  ingredient: 'plus',
  review: 'star',
  note: 'note',
};

/** The short value shown after an entry's title, such as "1.045", "3.60" or "1 oz". */
export function eventValue(event: BatchEvent, settings: Settings): string {
  if (event.type === 'ingredient') return event.amount ?? '';
  if (event.type === 'carbonate') return carbonationSummary(event);
  if (event.type === 'stabilize') {
    // Pasteurization: "Pasteurization · 160 °F for 15 min".
    const held = [event.value != null ? fmtTempBoth(event.value, event.tempUnit, settings.tempUnit) : '', event.minutes != null ? `${event.minutes} min` : ''].filter(Boolean).join(' for ');
    // Two steps: "Chemical · step 1 of 2".
    const step = event.stabilizeStep ? `step ${event.stabilizeStep} of 2` : '';
    return [event.method ?? '', step, held].filter(Boolean).join(' · ');
  }
  if (event.type === 'ph') {
    // The title already says the first of them (pH, or what else was tested), so only its number.
    const parts = [event.value != null ? event.value.toFixed(2) : '', event.ta != null ? `${event.ta} g/L${event.value != null ? ' acid' : ''}` : '', event.so2 != null ? `${event.so2} ppm${event.value != null || event.ta != null ? ' SO₂' : ''}` : ''];
    return parts.filter(Boolean).join(' · ');
  }
  if (event.value == null) return '';
  if (event.type === 'gravity') return event.brix != null ? `${fmtSG(event.value)} · ${event.brix} °Brix` : fmtSG(event.value);
  if (event.type === 'feeding' || event.type === 'backsweeten') return `→ ${fmtSG(event.value)}`;
  if (event.type === 'temperature') return fmtTempBoth(event.value, event.tempUnit, settings.tempUnit);
  if (event.type === 'estimate') return `≈ ${fmtPercent(event.value)}`;
  return String(event.value);
}

/** Newest first; entries logged at the same minute keep the order they were added in. */
export const newestFirst = (a: BatchEvent, b: BatchEvent) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);

/** An ingredient entry's category, from your ingredients: by its link, or by name. */
export function entryCategory(event: BatchEvent, library: LibraryIngredient[]): string | undefined {
  if (event.type !== 'ingredient') return undefined;
  const name = event.ingredient?.trim().toLowerCase();
  const item = (event.ingredientId && library.find((i) => i.id === event.ingredientId)) || (name ? library.find((i) => i.name.trim().toLowerCase() === name) : undefined);
  return item?.category;
}

/** A Bottled stage entry on the timeline. */
export const isBottledEntry = (e: BatchEvent) => e.type === 'status' && e.toStatus === 'bottled';
