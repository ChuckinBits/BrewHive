// What someone mostly brews: what new batches, recipes and bottles start as. Asked on a first
// visit and set in Settings. Until it's set, it goes by the batches they have.

import { batches, loadSettings, useQuery, useSettings } from '../db/store.ts';
import type { BeverageType } from '../db/types.ts';
import { getFlavor } from '../icons/flavorColors.ts';
import { mostlyBrews } from './mostlyBrews.ts';
import { defaultIcon } from './suggest.ts';

/** What a new batch, recipe or bottle starts as. */
export async function startingType(): Promise<BeverageType> {
  const settings = await loadSettings();
  return settings.brews ?? mostlyBrews(await batches.list(), settings.sample?.ids.batches);
}

/** The same, for Settings and More. Undefined until it's read. */
export function useStartingType(): BeverageType | undefined {
  const { brews } = useSettings();
  const byBatches = useQuery(startingType, [brews]);
  return brews ?? byBatches;
}

/** The icon and color of what someone mostly brews, for the picture on an empty screen. */
export function useStartingArt(): { icon: string; color: string } {
  const icon = defaultIcon(useStartingType() ?? 'mead');
  return { icon, color: getFlavor(icon).color };
}
