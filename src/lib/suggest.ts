// Suggesting a name and style from the icon a person picks, and the icon a new brew starts with.

import { BEVERAGE_TYPES, MEAD_STYLES, stylesFor, type BeverageType } from '../db/types.ts';
import { DEFAULT_FLAVOR, colorOf, flavorLabel, getFlavor, splitIcon } from '../icons/flavorColors.ts';

/** The icon a new batch, recipe or bottle starts with: honey's drop, an apple, grapes, or a drop of something else. */
export function defaultIcon(type: BeverageType): string {
  switch (type) {
    case 'mead':
      return DEFAULT_FLAVOR;
    case 'cider':
      return 'apple';
    case 'wine':
      return 'grape';
    default:
      return `${DEFAULT_FLAVOR}~splash`;
  }
}

/** An example of a name, shown in an empty Name field. */
export const NAME_EXAMPLES: Record<BeverageType, string> = {
  mead: 'Blackberry Melomel',
  cider: 'Orchard Cider',
  wine: 'Backyard Red',
  beer: 'Porch Pale Ale',
  kombucha: 'Ginger Kombucha',
  other: 'Ginger Beer',
};

/** Icons whose own style label isn't one of the mead styles offered. */
const MEAD_STYLE_OVERRIDES: Record<string, string> = {
  traditional: 'Traditional',
  orange: 'Melomel',
  lemon: 'Melomel',
  pumpkin: 'Metheglin',
};

/** The mead style an icon implies: Maple gives Acerglyn, spices give Metheglin, and Bubbles none. */
export function meadStyleFor(icon: string): string {
  const colorStyle = colorOf(icon)?.style;
  if (colorStyle) return colorStyle;
  const base = splitIcon(icon).flavorId;
  if (MEAD_STYLE_OVERRIDES[base]) return MEAD_STYLE_OVERRIDES[base];
  const { style } = getFlavor(icon);
  if (!style) return '';
  const listed = MEAD_STYLES.find((s) => s.name.toLowerCase() === style.toLowerCase());
  if (listed) return listed.name;
  return /melomel/i.test(style) ? 'Melomel' : 'Traditional';
}

/** Spices, herbs and flowers, and what goes with them. The other icons not named below are fruit. */
const SPICES = new Set(['chili', 'chocolate', 'cinnamon', 'coffee', 'elderflower', 'ginger', 'hibiscus', 'lavender', 'pumpkin', 'rose', 'spice-mix', 'vanilla']);

/** The cider style an icon implies: Pear gives Perry. An apple could be any of several, so it gives none. */
export function ciderStyleFor(icon: string): string {
  const { flavorId } = splitIcon(icon);
  switch (flavorId) {
    case 'traditional':
      return colorOf(icon)?.id === 'bochet' ? 'Fire cider' : '';
    case 'apple':
    case 'maple':
    case 'grain':
    case 'bubbles':
      return '';
    case 'pear':
      return 'Perry';
    case 'hops':
      return 'Hopped';
    case 'snowflake':
      return 'Ice cider';
    case 'sugar':
      return colorOf(icon)?.id === 'brown' ? 'New England' : 'Applewine';
    default:
      return SPICES.has(flavorId) ? 'Spiced' : 'Fruit';
  }
}

/** The wine style an icon implies: grapes go by their color, and other fruit gives Fruit wine. */
export function wineStyleFor(icon: string): string {
  const { flavorId } = splitIcon(icon);
  switch (flavorId) {
    case 'traditional':
    case 'sugar':
      return '';
    case 'grape':
      return { green: 'White', pink: 'Rosé' }[colorOf(icon)?.id ?? ''] ?? 'Red';
    case 'bubbles':
      return 'Sparkling';
    case 'snowflake':
      return 'Dessert';
    case 'grain':
    case 'hops':
    case 'maple':
      return 'Country wine';
    default:
      return SPICES.has(flavorId) ? 'Country wine' : 'Fruit wine';
  }
}

/** The style an icon implies for a type; '' when it implies none. */
function styleFor(icon: string, type: BeverageType): string {
  if (type === 'mead') return meadStyleFor(icon);
  if (type === 'cider') return ciderStyleFor(icon);
  return type === 'wine' ? wineStyleFor(icon) : '';
}

/**
 * The word a suggested name starts with: the flavor ("Apple", even for a red apple), or a better one
 * where that reads oddly ("Rose Petal Wine", as "Rose Wine" looks like a rosé).
 */
function nameWord(icon: string, type: BeverageType): string {
  const { flavorId } = splitIcon(icon);
  if (flavorId === 'traditional') return type === 'mead' ? (colorOf(icon)?.style ?? 'Traditional') : 'House';
  if (flavorId === 'sugar' && colorOf(icon)?.id === 'brown') return 'Brown Sugar';
  if (flavorId === 'bubbles') return 'Sparkling';
  if (flavorId === 'snowflake') return 'Ice';
  if (type === 'cider' && flavorId === 'hops') return 'Hopped';
  if (type === 'cider' && flavorId === 'grain') return 'Malted';
  if (type === 'wine' && flavorId === 'rose') return 'Rose Petal';
  return flavorLabel(icon);
}

/** Styles that are the whole name with the icon that implies them: a pear's Perry, not "Pear Cider". */
const WHOLE_NAMES: Record<string, string> = {
  Braggot: 'Braggot',
  Perry: 'Perry',
  Applewine: 'Applewine',
  'New England': 'New England Cider',
  'Fire cider': 'Fire Cider',
};

/**
 * The name and style to suggest for an icon. A style the person already chose
 * is kept (and used in a mead's name); `style` is null when nothing should be filled in.
 */
export function suggestFromIcon(icon: string, type: BeverageType, chosenStyle: string): { name: string; style: string | null } {
  const word = nameWord(icon, type);
  const chosen = chosenStyle.trim();
  const implied = styleFor(icon, type);
  const style = chosen || implied;
  const whole = style === implied ? WHOLE_NAMES[implied] : undefined;
  if (type === 'mead') {
    const last = style && word.toLowerCase() !== style.toLowerCase() ? style : 'Mead';
    return { name: whole ?? `${word} ${last}`, style: style || null };
  }
  const typeWord = type === 'other' ? 'Brew' : BEVERAGE_TYPES.find((t) => t.id === type)!.label;
  // A wine from grapes goes by its style: "Red Wine", but not "Fruit wine Wine".
  const grapes = type === 'wine' && splitIcon(icon).flavorId === 'grape' && style && !/wine$/i.test(style);
  const styles = stylesFor(type);
  const belongs = Array.isArray(styles) ? styles.some((s) => s.name.toLowerCase() === style.toLowerCase()) : styles === 'free';
  return { name: whole ?? `${grapes ? style : word} ${typeWord}`, style: style && belongs ? style : null };
}
