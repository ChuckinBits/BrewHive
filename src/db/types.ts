// The BrewHive data model. Everything is stored on the device in IndexedDB.
//
// Conventions:
// - Every record has a UUID, createdAt, updatedAt and a deletedAt soft-delete
//   flag, so a future sync server can merge changes between devices.
// - Units are stored in metric (liters, milliliters, °C) and specific gravity.
//   The screens convert to the units chosen in Settings.

export type BeverageType = 'mead' | 'cider' | 'wine' | 'beer' | 'kombucha' | 'other';

export const BEVERAGE_TYPES: { id: BeverageType; label: string }[] = [
  { id: 'mead', label: 'Mead' },
  { id: 'cider', label: 'Cider' },
  { id: 'wine', label: 'Wine' },
  { id: 'beer', label: 'Beer' },
  { id: 'kombucha', label: 'Kombucha' },
  { id: 'other', label: 'Freestyle' },
];

export const typeLabel = (type: BeverageType): string => BEVERAGE_TYPES.find((t) => t.id === type)?.label ?? 'Freestyle';

const NOT_OFFERED: BeverageType[] = ['beer', 'kombucha'];
/**
 * The kinds to choose from. Beer and kombucha aren't offered for now, but everything that's already one
 * keeps working. To offer them again, take them out of NOT_OFFERED.
 */
export const OFFERED_TYPES = BEVERAGE_TYPES.filter((t) => !NOT_OFFERED.includes(t.id));

/** Common mead styles, each with a one-line explanation shown in the style picker. */
export const MEAD_STYLES: { name: string; about: string }[] = [
  { name: 'Traditional', about: 'Just honey, water and yeast. The honey itself is the star.' },
  { name: 'Melomel', about: 'Mead made with fruit, such as berries, cherries or peaches.' },
  { name: 'Cyser', about: 'Mead made with apples or apple juice. Part mead, part cider.' },
  { name: 'Pyment', about: 'Mead made with grapes or grape juice. Part mead, part wine.' },
  { name: 'Metheglin', about: 'Mead made with spices or herbs, such as cinnamon, vanilla or ginger.' },
  { name: 'Bochet', about: 'Mead made from honey that is caramelized first, for toffee and toasted flavors.' },
  { name: 'Braggot', about: 'Mead made with malted grain. Part mead, part beer, often with hops.' },
  { name: 'Acerglyn', about: 'Mead made with maple syrup.' },
  { name: 'Capsicumel', about: 'Mead made with chili peppers, from mild warmth to real heat.' },
  { name: 'Rhodomel', about: 'Mead made with roses or rose petals.' },
  { name: 'Hydromel', about: 'A light, lower-alcohol mead, often called a session mead.' },
  { name: 'Sack mead', about: 'A strong, rich mead made with extra honey. Usually sweet.' },
];

/** Common cider styles. Ice and fire cider keep the word: "Ice" alone says little. */
export const CIDER_STYLES: { name: string; about: string }[] = [
  { name: 'Modern', about: 'Made from eating apples or store-bought juice. Clean, crisp and fruity.' },
  { name: 'Heirloom', about: 'Made with cider or heirloom apples, for more tannin and depth.' },
  { name: 'English', about: 'Dry and full-bodied, from bittersweet apples with plenty of tannin.' },
  { name: 'French', about: 'Rich and on the sweet side, with sweetness to balance the tannin.' },
  { name: 'Spanish', about: 'Dry, tart and rustic, fermented with wild yeast. Also called sidra.' },
  { name: 'New England', about: 'Strong and full-bodied, with brown sugar, molasses or raisins added.' },
  { name: 'Applewine', about: 'Raised to wine strength with plain sugar. Usually dry and light in body.' },
  { name: 'Ice cider', about: 'A sweet dessert cider, from juice concentrated by freezing.' },
  { name: 'Fire cider', about: 'A sweet, dark cider, from juice boiled down until it caramelizes.' },
  { name: 'Fruit', about: 'Cider with other fruit added, such as berries or cherries.' },
  { name: 'Spiced', about: 'Cider with spices or herbs, such as cinnamon or ginger.' },
  { name: 'Hopped', about: 'Cider with hops added for aroma, usually dry-hopped.' },
  { name: 'Perry', about: 'Made like cider, but from pears.' },
];

export const BEER_STYLES: { name: string; about: string }[] = [
  { name: 'Ale', about: 'Top-fermented at warmer temperatures, often fruity and full.' },
  { name: 'Lager', about: 'Fermented cool and conditioned cold, for a clean, crisp beer.' },
  { name: 'IPA', about: 'A strong, heavily hopped pale ale, bitter and aromatic.' },
  { name: 'Pale ale', about: 'A balanced, hop-forward ale made with pale malt.' },
  { name: 'Stout', about: 'A dark, roasty ale, with notes of coffee and chocolate.' },
  { name: 'Porter', about: 'A dark ale, a little lighter and less roasty than a stout.' },
  { name: 'Wheat beer', about: 'Brewed with plenty of wheat, usually hazy and light.' },
  { name: 'Sour', about: 'Deliberately tart, soured with bacteria or wild yeast.' },
  { name: 'Saison', about: 'A dry, spicy, highly carbonated farmhouse ale.' },
  { name: 'Amber/Red ale', about: 'A malty ale with caramel flavors and a reddish color.' },
  { name: 'Brown ale', about: 'A malty, nutty ale, mild on the hops.' },
  { name: 'Pilsner', about: 'A pale, crisp lager with a firm hop bite.' },
];

export const WINE_STYLES: { name: string; about: string }[] = [
  { name: 'Red', about: 'Fermented with the grape skins for color and tannin.' },
  { name: 'White', about: 'Made from pressed juice without the skins.' },
  { name: 'Rosé', about: 'Only brief contact with red grape skins, for a pink wine.' },
  { name: 'Sparkling', about: 'Carbonated, usually by a second fermentation in the bottle.' },
  { name: 'Dessert', about: 'A sweet wine, often strong, served with or as dessert.' },
  { name: 'Fruit wine', about: 'Wine made from fruit other than grapes.' },
  { name: 'Country wine', about: 'Wine made from flowers, vegetables, herbs or grains.' },
];

/** The styles offered for a type: a list, free text ("free"), or no Style field at all ("none"). */
export function stylesFor(type: BeverageType): { name: string; about: string }[] | 'free' | 'none' {
  switch (type) {
    case 'mead':
      return MEAD_STYLES;
    case 'cider':
      return CIDER_STYLES;
    case 'beer':
      return BEER_STYLES;
    case 'wine':
      return WINE_STYLES;
    case 'other':
      return 'free';
    default:
      return 'none';
  }
}

const ALL_LISTED = [...MEAD_STYLES, ...CIDER_STYLES, ...BEER_STYLES, ...WINE_STYLES];

/** After switching type: the style to keep. Styles from another type's list are cleared; custom ones stay. */
export function styleForType(style: string, type: BeverageType): string {
  const styles = stylesFor(type);
  if (styles === 'none') return '';
  if (styles === 'free') return style;
  const wanted = style.trim().toLowerCase();
  if (styles.some((s) => s.name.toLowerCase() === wanted)) return style;
  return ALL_LISTED.some((s) => s.name.toLowerCase() === wanted) ? '' : style;
}

export function styleAbout(style: string, type: BeverageType = 'mead'): string | undefined {
  const wanted = style.trim().toLowerCase();
  const styles = stylesFor(type);
  return (Array.isArray(styles) ? styles : MEAD_STYLES).find((s) => s.name.toLowerCase() === wanted)?.about;
}

/** What a batch or recipe is, in a word: its style, or its type when it has none. */
export const styleOrType = (of: { style: string; beverageType: BeverageType }): string => of.style.trim() || typeLabel(of.beverageType);

export type BatchStatus = 'planned' | 'primary' | 'secondary' | 'aging' | 'bottled' | 'archived' | 'split';

export const BATCH_STATUSES: { id: BatchStatus; label: string }[] = [
  { id: 'planned', label: 'Planned' },
  { id: 'primary', label: 'Primary' },
  { id: 'secondary', label: 'Secondary' },
  { id: 'aging', label: 'Aging' },
  { id: 'bottled', label: 'Bottled' },
  { id: 'archived', label: 'Archived' },
  // Not a stage: a batch split into sub-batches stops here, and they carry on.
  { id: 'split', label: 'Split' },
];

export type EventType =
  | 'pitch'
  | 'gravity'
  | 'temperature'
  | 'ph'
  | 'malolactic'
  | 'press'
  | 'nutrient'
  | 'feeding'
  | 'rack'
  | 'stabilize'
  | 'backsweeten'
  | 'carbonate'
  | 'fining'
  | 'tasting'
  | 'status'
  | 'moved'
  | 'ingredient'
  | 'review'
  | 'estimate'
  | 'note';

type EntryField = 'sg' | 'sg-after' | 'temp' | 'ph' | 'abv' | 'place' | 'ingredient' | 'method' | 'rating' | 'carb' | 'mlf';

/** Event types the user can add by hand: Gravity reading first, as the most common, then A to Z. */
export const EVENT_TYPES: { id: EventType; label: string; value?: EntryField }[] = [
  { id: 'gravity', label: 'Gravity reading', value: 'sg' },
  ...(
    [
      { id: 'backsweeten', label: 'Backsweetened', value: 'sg-after' },
      { id: 'carbonate', label: 'Carbonated', value: 'carb' },
      { id: 'estimate', label: 'Estimated ABV', value: 'abv' },
      { id: 'fining', label: 'Fining' },
      { id: 'ingredient', label: 'Ingredient', value: 'ingredient' },
      { id: 'moved', label: 'Relocate', value: 'place' },
      { id: 'note', label: 'Note' },
      { id: 'nutrient', label: 'Nutrients' },
      { id: 'ph', label: 'pH and acid', value: 'ph' },
      { id: 'malolactic', label: 'Malolactic', value: 'mlf' },
      { id: 'press', label: 'Pressed' },
      { id: 'rack', label: 'Racked' },
      { id: 'stabilize', label: 'Stabilized', value: 'method' },
      { id: 'feeding', label: 'Step feeding', value: 'sg-after' },
      { id: 'tasting', label: 'Tasting', value: 'rating' },
      { id: 'temperature', label: 'Temperature', value: 'temp' },
      { id: 'pitch', label: 'Yeast pitched' },
    ] as { id: EventType; label: string; value?: EntryField }[]
  ).sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })),
];

/** How a batch was carbonated: priming sugar (in bottles or a keg), or CO2 from a tank. */
export type CarbMethod = 'natural' | 'forced';
export const CARB_METHODS: { id: CarbMethod; label: string }[] = [
  { id: 'natural', label: 'Natural' },
  { id: 'forced', label: 'Forced' },
];

/** How fizzy: petillant is lightly sparkling, sparkling is fully so. */
export type CarbLevel = 'petillant' | 'sparkling';
export const CARB_LEVELS: { id: CarbLevel; label: string }[] = [
  { id: 'petillant', label: 'Petillant' },
  { id: 'sparkling', label: 'Sparkling' },
];

/** What natural carbonation was primed with. */
export const PRIMING_SUGARS = ['Honey', 'Corn sugar', 'Table sugar', 'Other'];

/** How a batch was stabilized, chosen on a "Stabilized" entry. */
export const STABILIZE_METHODS = ['Chemical', 'Pasteurization', 'Filtration', 'Nagardo', 'Other'];

export function eventLabel(type: EventType): string {
  if (type === 'status') return 'Stage change';
  if (type === 'review') return 'Batch rating';
  return EVENT_TYPES.find((t) => t.id === type)?.label ?? 'Note';
}

export function statusLabel(status: BatchStatus): string {
  return BATCH_STATUSES.find((s) => s.id === status)?.label ?? status;
}

/** Ingredient categories whose entries are titled by the category, as the old entry types were: "Fining: Gelatin finings". */
const CATEGORY_TITLES: Record<string, string> = { yeast: 'Yeast pitched', nutrient: 'Nutrients', fining: 'Fining' };

/**
 * The heading a timeline entry shows, such as "Moved to Secondary" or "Relocated to Basement".
 * `category` is an ingredient entry's category, from your ingredients.
 */
export function eventTitle(event: BatchEvent, category?: string): string {
  if (event.type === 'status') {
    if (event.toStatus === 'bottled') return 'Bottled';
    if (event.toStatus === 'archived') return 'Archived';
    if (event.fromStatus === 'archived') return `Unarchived, back to ${statusLabel(event.toStatus ?? 'bottled')}`;
    if (event.toStatus) return `Moved to ${statusLabel(event.toStatus)}`;
    // Entries made before stages were stored keep their wording in the note.
    return event.note || 'Stage change';
  }
  if (event.type === 'gravity' && event.og) return 'Original gravity';
  if (event.type === 'moved') return event.place ? `Relocated to ${event.place}` : 'Relocated';
  if (event.type === 'ingredient') {
    const byCategory = category ? CATEGORY_TITLES[category] : undefined;
    if (byCategory) return event.ingredient ? `${byCategory}: ${event.ingredient}` : byCategory;
    return event.ingredient ? `Added ${event.ingredient}` : 'Ingredient';
  }
  if (event.type === 'tasting') return event.taster ? `Tasting by ${event.taster}` : 'Tasting';
  if (event.type === 'review') return 'Batch rating';
  if (event.type === 'malolactic') return `Malolactic ${event.mlf ?? 'started'}`;
  // Any one of them can be all that was tested.
  if (event.type === 'ph' && event.value == null) return event.ta != null ? 'Acid' : 'Free SO₂';
  if (event.type === 'ph') return 'pH';
  if (event.type === 'press') return 'Pressed off the skins';
  return eventLabel(event.type);
}

export interface Base {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

/** The stage of a batch an ingredient goes in. Bottling covers priming sugar and other additions at bottling. */
export type IngredientStage = 'primary' | 'secondary' | 'aging' | 'bottling';

export const INGREDIENT_STAGES: { id: IngredientStage; label: string }[] = [
  { id: 'primary', label: 'Primary' },
  { id: 'secondary', label: 'Secondary' },
  { id: 'aging', label: 'Aging' },
  { id: 'bottling', label: 'Bottling' },
];

/**
 * Units offered for an ingredient amount, A to Z by name, after "no unit".
 * An empty unit means a count, such as "2" cinnamon sticks.
 */
export const INGREDIENT_UNITS: { id: string; name: string }[] = [
  { id: '', name: 'No unit (a count)' },
  ...[
    { id: 'cup', name: 'Cup' },
    { id: 'fl oz', name: 'Fluid ounce' },
    { id: 'gal', name: 'Gallon' },
    { id: 'g', name: 'Gram' },
    { id: 'kg', name: 'Kilogram' },
    { id: 'L', name: 'Liter' },
    { id: 'mL', name: 'Milliliter' },
    { id: 'oz', name: 'Ounce' },
    { id: 'packet', name: 'Packet' },
    { id: 'lb', name: 'Pound' },
    { id: 'tbsp', name: 'Tablespoon' },
    { id: 'tsp', name: 'Teaspoon' },
  ].sort((a, b) => a.name.localeCompare(b.name)),
];

/** How a unit reads in the unit list: "Pound (lb)", or just "Cup" when the short form is the word itself. */
export function unitLabel(unit: { id: string; name: string }): string {
  return unit.id === '' || unit.id.toLowerCase() === unit.name.toLowerCase() ? unit.name : `${unit.name} (${unit.id})`;
}

/**
 * A dose by concentration, such as 20 mg/L of Nagardo. The line's quantity and unit are then the total it
 * comes to for the batch's volume, in grams, or empty until the batch has a volume.
 */
export interface Dose {
  quantity: string;
  unit: 'mg/L';
}

export interface IngredientLine {
  id: string;
  name: string;
  /** The amount as shown, such as "3 lb" or "1 packet". Older lines have only this. */
  amount: string;
  /** The number part of the amount, as typed. */
  quantity?: string;
  /** One of INGREDIENT_UNITS, or a unit from an older free-text amount. */
  unit?: string;
  /** When it goes in. Missing means Primary. Recipes set it too, and batches started from a recipe keep it. */
  stage?: IngredientStage;
  /**
   * The library ingredient this line was picked from, if any. Only a pointer: the line keeps its own
   * name and amount, so renaming or deleting the library item never changes an old batch.
   */
  ingredientId?: string;
  /**
   * Batches only: the library cost when the batch was saved, so a later price change doesn't
   * rewrite an old batch. Recipes always use the current price.
   */
  cost?: IngredientCost;
  /**
   * Batches only: `cost` is what was paid for this batch, typed in on purpose, so it's used even when
   * the ingredient's stock has a price. Otherwise a tracked ingredient is priced from its stock.
   */
  ownPrice?: boolean;
  /**
   * Batches only: bought for this batch, not taken from stock, so logging it doesn't take it off.
   * Only with a price of its own (ownPrice), or for an ingredient whose stock has no price.
   */
  notFromStock?: boolean;
  /** Dosed by concentration: the quantity and unit are what it came to (see Dose). */
  dose?: Dose;
}

/** What an ingredient cost when bought: price for an amount, such as 24.99 for 12 lb. */
export interface IngredientCost {
  price: number;
  quantity: number;
  /** One of INGREDIENT_UNITS. */
  unit: string;
}

// --- Ingredient library (v0.2) ------------------------------------------------

export interface IngredientCategory {
  id: string;
  label: string;
  /** One of CATEGORY_ICONS, '' for no icon. Missing on categories saved before icons: those use their default. */
  icon?: string;
}

/** The categories every library starts with. They can be renamed, and more can be added. */
export const DEFAULT_CATEGORIES: IngredientCategory[] = [
  { id: 'honey', label: 'Honey', icon: 'honey' },
  { id: 'fruit', label: 'Fruit', icon: 'fruit' },
  { id: 'juice', label: 'Juice & concentrate', icon: 'juice' },
  { id: 'sweetener', label: 'Sweeteners', icon: 'sweetener' },
  { id: 'spice', label: 'Spices', icon: 'spice' },
  { id: 'herb', label: 'Herbs & flowers', icon: 'herb' },
  { id: 'yeast', label: 'Yeast', icon: 'yeast' },
  { id: 'nutrient', label: 'Nutrients', icon: 'nutrient' },
  { id: 'additive', label: 'Additives', icon: 'additive' },
  { id: 'fining', label: 'Fining & clarifiers', icon: 'fining' },
  { id: 'oak', label: 'Tannins', icon: 'oak' },
  { id: 'grain', label: 'Grains & malt', icon: 'grain' },
  { id: 'hops', label: 'Hops', icon: 'hops' },
  { id: 'other', label: 'Other', icon: 'jar' },
];

/** An ingredient in the library: what it is, how it's usually measured, and (optionally) what it costs. */
export interface LibraryIngredient extends Base {
  name: string;
  /** An IngredientCategory id. Unknown ids show under Other. */
  category: string;
  /** The unit a new line starts with when this ingredient is picked. One of INGREDIENT_UNITS. */
  defaultUnit: string;
  notes: string;
  /** Optional. Used for batch and recipe totals. */
  cost?: IngredientCost | null;
  /** Warn when the amount on hand drops to this or below. Only for ingredients whose stock is tracked. */
  lowStock?: { quantity: number; unit: string } | null;
  /** Yeasts: how much nitrogen it needs, for nutrient schedules. Missing means medium. */
  nitrogenNeed?: NitrogenNeed;
  /** Yeasts: the alcohol it usually stops at, in % ABV. Missing: what its notes say, if they do. */
  tolerance?: number;
  /** Fruit: its sugar in % of its weight. Juice: its °Brix. Missing: the usual for its name (see fruit.ts). */
  sugar?: number;
}

/** A yeast's nitrogen need, from its maker's data: how much YAN it wants for the sugar it ferments. */
export type NitrogenNeed = 'low' | 'medium' | 'high';
export const NITROGEN_NEEDS: { id: NitrogenNeed; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];

/**
 * A staggered nutrient schedule (TOSNA 3.0): the batch's Fermaid-O in four equal doses, one ingredient
 * line each, at 24, 48 and 72 hours after pitching and at the 1/3 sugar break or day 7, whichever
 * comes first. Logging a dose is logging its line on the timeline. Or Fermaid K and DAP (see `mix`).
 */
export interface NutrientPlan {
  /** When the yeast was pitched, yyyy-mm-ddThh:mm local: the doses count from it. */
  pitchedAt: string;
  /** The OG it was worked out from: the 1/3 sugar break is a third of the way down from it. */
  og: number;
  need: NitrogenNeed;
  /** The four dose lines, in order. */
  lineIds: string[];
  /** The Go-Ferm line, if it's in the schedule: due when the yeast is pitched. */
  goFermLineId?: string | null;
  /** 'kdap': Fermaid K and DAP in two doses, at 24 hours and the 1/3 sugar break. Missing: Fermaid O in four. */
  mix?: 'kdap';
  /** For 'kdap': the DAP lines, one for each of lineIds (the Fermaid K). Empty when no DAP is needed. */
  dapLineIds?: string[];
  /** For 'kdap': the nitrogen (YAN, in ppm) the juice had, as typed. */
  juiceYan?: number | null;
}

/**
 * A change to how much of a library ingredient you have: a purchase (adds, and what was paid) or a
 * count (sets it). What batches use comes from their timeline's Ingredient entries, so the amount on
 * hand is worked out rather than stored. An ingredient's stock is tracked once it has one of these.
 */
/**
 * A shopping list record. An item is one you added (an ingredient or anything else), ticked off
 * with `done`. A hidden record hides an ingredient the list adds by itself (short for a batch, low or
 * out) until its `key` (why it's on the list, and how much) changes.
 */
export interface ShoppingItem extends Base {
  kind: 'item' | 'hidden';
  /** Items: what it is. Buying an ingredient adds it to stock and gear to your equipment; other just ticks off. Missing on older items: ingredient when linked to one, otherwise other. */
  type?: 'ingredient' | 'gear' | 'other';
  name: string;
  ingredientId?: string | null;
  /** Gear: the piece of your equipment it's more of, if picked from there. */
  equipmentId?: string | null;
  /** Gear: a vessel (its type and size, each bought one added as its own) or other gear. */
  gearKind?: 'vessel' | 'gear';
  vesselType?: VesselType;
  capacityL?: number | null;
  capacityUnit?: VolumeUnit;
  quantity?: number | null;
  unit: string;
  note: string;
  done: boolean;
  /** Hidden records: what was hidden, such as "stock:out:0". */
  key?: string;
}

export interface StockEntry extends Base {
  ingredientId: string;
  kind: 'purchase' | 'count';
  /** Local date and time, like an entry's: YYYY-MM-DDTHH:mm. */
  date: string;
  quantity: number;
  /** One of INGREDIENT_UNITS. */
  unit: string;
  /** For a purchase: what was paid for it all. Optional. */
  price?: number | null;
  note: string;
}

export type VolumeUnit = 'gal' | 'L';

// --- Equipment (v0.3)

/** What a vessel is. A batch ferments or ages in one. */
export type VesselType = 'carboy' | 'bucket' | 'jar' | 'keg' | 'barrel' | 'tank' | 'other';

/** Orders for the Equipment screen's vessels: by type, size, name, or with free ones first. */
export type VesselSort = 'type' | 'size' | 'name' | 'free';

export const VESSEL_TYPES: { id: VesselType; label: string }[] = [
  { id: 'carboy', label: 'Carboy' },
  { id: 'bucket', label: 'Bucket' },
  { id: 'jar', label: 'Jar' },
  { id: 'keg', label: 'Keg' },
  { id: 'barrel', label: 'Barrel' },
  { id: 'tank', label: 'Tank' },
  { id: 'other', label: 'Other vessel' },
];

/** The pictures gear can have. Other is the plain flask. */
export type GearIcon =
  | 'hydrometer' | 'refractometer' | 'thermometer' | 'ph' | 'scale' | 'thief' | 'siphon' | 'tubing' | 'airlock' | 'funnel'
  | 'strainer' | 'spoon' | 'kettle' | 'spray' | 'brush' | 'bottle' | 'capper' | 'corker' | 'timer' | 'wrench' | 'other';

export const GEAR_ICONS: { id: GearIcon; label: string }[] = [
  { id: 'hydrometer', label: 'Hydrometer' },
  { id: 'refractometer', label: 'Refractometer' },
  { id: 'thermometer', label: 'Thermometer' },
  { id: 'ph', label: 'pH meter' },
  { id: 'scale', label: 'Scale' },
  { id: 'thief', label: 'Wine thief' },
  { id: 'siphon', label: 'Siphon' },
  { id: 'tubing', label: 'Tubing' },
  { id: 'airlock', label: 'Airlock' },
  { id: 'funnel', label: 'Funnel' },
  { id: 'strainer', label: 'Strainer' },
  { id: 'spoon', label: 'Spoon' },
  { id: 'kettle', label: 'Pot' },
  { id: 'spray', label: 'Sanitizer' },
  { id: 'brush', label: 'Brush' },
  { id: 'bottle', label: 'Bottle' },
  { id: 'capper', label: 'Capper' },
  { id: 'corker', label: 'Corker' },
  { id: 'timer', label: 'Timer' },
  { id: 'wrench', label: 'Tool' },
  { id: 'other', label: 'Other' },
];

/**
 * A piece of equipment. Vessels hold batches and have a capacity; other gear (a hydrometer, a
 * siphon, a pH meter) is a list with notes. Which batch a vessel holds is the batch's vesselId.
 */
export interface Equipment extends Base {
  name: string;
  /** Packaging: bottles and the corks, caps and capsules that close them, counted through their history. */
  kind: 'vessel' | 'gear' | 'packaging';
  /** For vessels. */
  vesselType?: VesselType;
  /** For vessels: how much it holds, in liters. */
  capacityL?: number | null;
  /** The unit the capacity was entered in. Missing means the default from settings. */
  capacityUnit?: VolumeUnit;
  /** What it cost, in the settings' currency (each, for gear with a quantity). Optional. */
  price?: number | null;
  /** For gear: how many of it you have, such as 10 airlocks. Missing means one. */
  quantity?: number;
  /** For gear: the picture beside its name. Missing means the plain one. */
  icon?: GearIcon;
  /** For packaging: a bottle, or a closure (cork, cap, capsule) used when bottling. */
  packaging?: 'bottle' | 'closure';
  /** For bottles: how much one holds, in mL. */
  bottleSizeMl?: number | null;
  /** For bottles: false for swing tops and others that need nothing to close them. Missing means true. */
  needsClosure?: boolean;
  /** For closures. */
  closureKind?: ClosureKind;
  /** For packaging: shows as Low at this many or fewer. */
  lowAt?: number | null;
  notes: string;
}

export type ClosureKind = 'cork' | 'cap' | 'capsule' | 'other';

export const CLOSURE_KINDS: { id: ClosureKind; label: string }[] = [
  { id: 'cork', label: 'Cork' },
  { id: 'cap', label: 'Cap' },
  { id: 'capsule', label: 'Capsule' },
  { id: 'other', label: 'Other' },
];

/**
 * A change to how many bottles or closures you have. Bought adds and updates the average price; added
 * (free or saved) joins at the average; removed, counted, bottled and returned change only the count.
 * Bottled and returned belong to a cellar entry and a pour, and stop counting when those are deleted.
 */
export interface PackagingEntry extends Base {
  equipmentId: string;
  kind: 'bought' | 'added' | 'removed' | 'counted' | 'bottled' | 'returned';
  /** YYYY-MM-DDTHH:mm */
  date: string;
  quantity: number;
  /** Bought: what was paid for all of them. */
  price?: number | null;
  /** Removed: why. */
  reason?: 'broken' | 'gave' | 'other';
  note: string;
  cellarEntryId?: string | null;
  pourId?: string | null;
}
/** What a batch or recipe aims for: a final gravity (the ABV follows), or an ABV (the final gravity follows). */
export type TargetMode = 'fg' | 'abv';
export type TempUnit = 'F' | 'C';

export type AgeUnit = 'weeks' | 'months';

/** An aging time: an amount of weeks or months. */
export interface AgeFor {
  amount: number;
  unit: AgeUnit;
}

export interface Recipe extends Base {
  name: string;
  beverageType: BeverageType;
  style: string;
  batchSizeL: number | null;
  /** The unit the batch size was entered in. Missing means the default from settings. */
  volumeUnit?: VolumeUnit;
  targetOG: number | null;
  /** Points of gravity (thousandths) added after the OG by step feeding: 25 for 1.052 fed to 1.077. Missing or null for none. */
  fedPoints?: number | null;
  targetFG: number | null;
  /** Missing means 'fg', how recipes worked before. */
  targetMode?: TargetMode;
  /** The ABV aimed for, in %, when targetMode is 'abv'. */
  targetAbv?: number | null;
  ingredients: IngredientLine[];
  steps: string[];
  /** Flavor icon id, see src/icons/flavors.ts. */
  icon: string;
  /** Up to two more icons shown behind the main one, in order. */
  extraIcons?: string[];
  /** Liquid color, a hex string. */
  color: string;
  /** 0 to 10, or null when not rated. */
  rating: number | null;
  notes: string;
  /** How long to age it before it's ready, such as 6 months. Missing or null when not said. */
  ageFor?: AgeFor | null;
  /** Reserved for the Nostr community in v0.6. */
  isPublished: boolean;
  /** The batch this recipe was last saved or updated from, if any. */
  updatedFromBatchId?: string | null;
  /** When that was, as an ISO moment. */
  updatedFromAt?: string | null;
  /** The photo on the cover, usually one from a batch made from it. */
  coverPhotoId?: string | null;
  /**
   * Saved versions, oldest first. The recipe's own fields are the working copy: where they differ
   * from the current version's snapshot, those are unsaved changes. Missing on recipes from before
   * versions: they have one version, made from the recipe as it is (see src/lib/versions.ts).
   */
  versions?: RecipeVersion[];
  /** The number of the current version, always the highest. Missing means 1. */
  currentVersion?: number;
  /**
   * A copy made from a version of another recipe ("Make a copy", "Make it mine"): which one, and who
   * shared it, if someone did. recipeId is '' when the original isn't on this device.
   */
  basedOn?: { recipeId: string; name: string; version: number; versionName: string; by?: string } | null;
  /** Given the first time it's shared, and carried by every share of it (see src/lib/recipeShare.ts). */
  shareId?: string;
  /**
   * Added from someone's share: who, if they said, and when, as an ISO moment. It's kept as they wrote
   * it: only the rating, notes and cover photo change here. Missing or null on your own recipes.
   */
  sharedFrom?: { by: string; addedAt: string } | null;
  /** The short links made for it with BrewHive Cloud, newest first. Never copied to another recipe. */
  shortLinks?: ShortLink[];
}

/**
 * A BrewHive Cloud short link, as the device that made it keeps it (and its backups): enough to show it
 * again and to delete it. The server never has the delete code, nor the secret unless the link is public.
 */
export interface ShortLink {
  /** What the link ends with. On a public one that's just where it's kept. */
  secret: string;
  deleteCode: string;
  /** An ISO moment. */
  madeAt: string;
  /** Not encrypted: anyone with the link sees the recipe on a page. */
  public?: true;
  /** The recipe version it has. Missing on a batch's. */
  version?: number;
  /** Which recipe and choices it was made for (contentsOf in lib/shortLink.ts), so Share knows it again. */
  contents: string;
}

/** What a recipe version keeps: the parts that change how it brews. */
export interface RecipeSnapshot {
  batchSizeL: number | null;
  volumeUnit?: VolumeUnit;
  targetOG: number | null;
  fedPoints?: number | null;
  targetFG: number | null;
  targetMode?: TargetMode;
  targetAbv?: number | null;
  ingredients: IngredientLine[];
  steps: string[];
  ageFor?: AgeFor | null;
}

/** One saved version of a recipe. Its number never changes, and is never reused. */
export interface RecipeVersion {
  number: number;
  /** A short label, such as "Sweeter". Blank for none. */
  name: string;
  /** When it was saved, as an ISO moment. */
  savedAt: string;
  snapshot: RecipeSnapshot;
  /** How it came about, when not saved by hand: "Restored from version 2", "Saved when Bramble Melomel #3 started". */
  note?: string;
  /** Shared at least once: it can no longer take changes. */
  shared?: boolean;
}

export interface Batch extends Base {
  name: string;
  /** The short links made for it with BrewHive Cloud, newest first. Never copied to a sub-batch. */
  shortLinks?: ShortLink[];
  /** The photo on its vessel's label, one of its own photos. */
  coverPhotoId?: string | null;
  recipeId: string | null;
  /** The recipe version it was started from. Missing on batches from before versions, or not from a recipe. */
  recipeVersion?: number | null;
  beverageType: BeverageType;
  style: string;
  status: BatchStatus;
  /** yyyy-mm-dd */
  startDate: string;
  volumeL: number | null;
  /** The unit the volume was entered in. Missing means the default from settings. */
  volumeUnit?: VolumeUnit;
  og: number | null;
  /** The gravity fermentation is expected to finish at. Missing means 1.000. */
  targetFG?: number | null;
  /** Missing means 'fg': the target ABV rises with step feeding. 'abv' keeps it fixed and shows the FG it implies. */
  targetMode?: TargetMode;
  /** The ABV aimed for, in %, when targetMode is 'abv'. */
  targetAbv?: number | null;
  /** The stage the batch was in when it was archived, so Unarchive can put it back. */
  statusBeforeArchive?: BatchStatus | null;
  /** "Not now" was chosen when the last bottle was poured; cleared when bottles come back. */
  archivePromptDismissed?: boolean;
  /** The "Target reached" notice was dismissed for this target ABV (%): it shows again if the target changes. */
  targetNoticeDismissed?: number | null;
  ingredients: IngredientLine[];
  icon: string;
  /** Up to two more icons shown behind the main one, in order. */
  extraIcons?: string[];
  color: string;
  rating: number | null;
  notes: string;
  /** The vessels it's in now and how much is in each, if you track vessels. Racking changes them. */
  vessels?: VesselFill[];
  /** Older data (v0.3.0): the one vessel it was in. `vessels` takes over when present. */
  vesselId?: string | null;
  /**
   * Splitting (v0.3): on a batch split into sub-batches, when it was split and the stage it was in.
   * On a sub-batch, the batch it came from and when: its timeline starts with that batch's history
   * up to then. That history, the OG and the start date are changed on that batch, and followed here
   * (see followParent in src/lib/split.ts).
   */
  splitAt?: string | null;
  statusBeforeSplit?: BatchStatus | null;
  parentId?: string | null;
  /** A staggered nutrient schedule made with the Nutrients calculator, if any. */
  nutrientPlan?: NutrientPlan | null;
  /** What was planned before it started: back to Planned puts these back. */
  plannedStart?: { startDate: string; pitchedAt: string | null } | null;
}

/** Part of a batch in a vessel. A null volume means all of it (the batch's volume). */
export interface VesselFill {
  vesselId: string;
  volumeL: number | null;
}

/** A stabilizer planned for a second step: what and how much. */
export interface StabilizerPlan {
  name: string;
  quantity: string;
  unit: string;
  ingredientId?: string;
}

/** What fruit or juice added to a batch under way did to it, worked out when it was logged. */
export interface FruitEffect {
  /** The gravity its sugar adds to the batch, spread over the volume after: 0.0033 is 3.3 points. */
  sugar: number;
  /** How far it thins the batch: the volume before, divided by the volume after. */
  dilution: number;
  /** Whether that sugar ferments. If not, it only sweetens. */
  ferments: boolean;
}

export interface BatchEvent extends Base {
  batchId: string;
  /** For temperature entries: the unit it was entered in. Missing means the default from settings. */
  tempUnit?: TempUnit;
  type: EventType;
  /** Local date-time, yyyy-mm-ddThh:mm */
  date: string;
  /** SG for gravity, °C for temperature, pH for ph, % for an estimated ABV. */
  value: number | null;
  note: string;
  /** For "status" entries: the stage the batch moved to. */
  toStatus?: BatchStatus;
  /** For "status" entries: the stage it was in before. */
  fromStatus?: BatchStatus;
  /**
   * For "status" entries made by tapping a stage button, and "review" entries
   * made by setting the batch rating. Changing it again the same day replaces
   * an automatic entry instead of adding a second one. Editing the entry by
   * hand turns this off, so the entry is kept.
   */
  auto?: boolean;
  /** For pH entries: titratable acidity in g/L (as tartaric), and free SO2 in ppm. Both optional. */
  ta?: number;
  so2?: number;
  /** For "malolactic" entries: whether it started or finished. */
  mlf?: 'started' | 'finished';
  /** For "moved" entries: where the batch went, such as "Basement". */
  place?: string;
  /**
   * For backsweetening: true when the added sugar is expected to ferment, so it
   * raises the potential ABV. Off unless ticked. Step feeding always ferments.
   */
  ferments?: boolean;
  /**
   * For gravity entries: true for the final reading (one per batch). false for a reading that was
   * the final one until a newer final reading or a feeding replaced it: still a measurement, never sugar.
   */
  final?: boolean;
  /**
   * For gravity entries: true for the batch's original gravity. Its value mirrors batch.og (editing one
   * changes the other); its date is when the OG was taken, the start date unless moved.
   */
  og?: boolean;
  /** For "ingredient" entries: what was added, and how much ("3 lb"). */
  ingredient?: string;
  amount?: string;
  /** For "ingredient" entries: the amount's number and unit, as on an ingredient line. Older entries have only `amount`. */
  quantity?: string;
  unit?: string;
  /** For "ingredient" entries: the library ingredient it was picked from, if any. */
  ingredientId?: string;
  /** For "ingredient" entries: the line in the batch's ingredient list this entry ticks off. */
  ingredientLineId?: string;
  /** For "ingredient" entries: dosed by concentration, as on an ingredient line. */
  dose?: Dose;
  /** For "ingredient" entries: fruit or juice added after the start, counted in the ABV. Missing: not counted. */
  fruit?: FruitEffect;
  /** For gravity entries typed in °Brix: what was typed, and whether a refractometer read it. `value` is the gravity it comes to. */
  brix?: number;
  refractometer?: boolean;
  /** For "ingredient" entries: not taken off your stock, such as those of a batch imported from another app. */
  notFromStock?: boolean;
  /** Imported from another app that had a photo here, which wasn't brought over. Shows Add photo until one is added. */
  photoMissing?: boolean;
  /** For Bottled entries: the cellar entries the bottling filled, one per size, to edit it later. */
  cellarEntryIds?: string[];
  /** For "stabilize" entries: how it was stabilized, one of STABILIZE_METHODS. */
  method?: string;
  /**
   * For chemical stabilizing done in two steps (sulfite, then sorbate a day later): 1 for the first,
   * 2 for the second. A first step alone doesn't count as stabilized. Missing: done all at once.
   */
  stabilizeStep?: 1 | 2;
  /** For a first step: what goes in at the second, and how many hours later. */
  later?: StabilizerPlan[];
  laterHours?: number;
  /** For a first step: the reminder set for the second. */
  followUpId?: string;
  /** For a second step: the first step it finishes. */
  firstStepId?: string;
  /**
   * For "ingredient" entries logged with another entry, such as the stabilizers of a Stabilized
   * entry or the honey of a Backsweetened one: that entry's id.
   */
  partOf?: string;
  /** For pasteurization: how long it was held, in minutes. Its temperature is `value` (°C, typed in `tempUnit`). */
  minutes?: number;
  /** For "carbonate" entries: how, and how fizzy. */
  carbMethod?: CarbMethod;
  carbLevel?: CarbLevel;
  /** For natural carbonation: what it was primed with (one of PRIMING_SUGARS) and how much, as typed ("3/4 cup"). Both optional. */
  primer?: string;
  primerAmount?: string;
  /** For forced carbonation: the pressure set, in PSI. Optional. */
  psi?: number;
  /** For "tasting" and "review" entries: a 0 to 10 rating, or null. */
  rating?: number | null;
  /** For "tasting" entries: who tasted it, if not the user. Optional. */
  taster?: string;
  /** For "rack" entries: the vessels it was racked into, and the ones it came out of. Missing when vessels weren't tracked. */
  vessels?: VesselFill[];
  fromVessels?: VesselFill[];
  /** For "rack" entries: the batch's volume before, so removing the entry restores it. */
  fromVolumeL?: number | null;
  /** Older data (v0.3.0): one vessel in and out. `vessels` / `fromVessels` take over when present. */
  vesselId?: string | null;
  fromVesselId?: string | null;
}

export interface CellarEntry extends Base {
  batchId: string | null;
  name: string;
  /** What kind of drink it is, once picked here. Missing: the same as its batch. */
  beverageType?: BeverageType;
  style: string;
  bottleSizeMl: number;
  /** Bottles left. */
  count: number;
  /** yyyy-mm-dd */
  bottledDate: string;
  /** yyyy-mm-dd, or null */
  bestAfter: string | null;
  location: string;
  abv: number | null;
  /** True when the ABV came from an estimate at bottling, not from gravity readings. */
  abvEstimated?: boolean;
  /** How fizzy the bottles are. Missing means still. */
  carbonation?: CarbLevel;
  icon: string;
  /** Up to two more icons shown behind the main one, in order. */
  extraIcons?: string[];
  color: string;
  rating: number | null;
  notes: string;
  /**
   * The bottles and closures these came from, and what they add to a bottle at their average price
   * when bottled (kept, so later purchases don't change it). Missing or null: none tracked.
   */
  packaging?: CellarPackaging | null;
}

export interface CellarPackaging {
  bottleId: string | null;
  closureIds: string[];
  /** Each bottle's packaging, summed; null when none of it had a price. */
  each: number | null;
  /** What each part adds, for the cost breakdown. */
  parts: { name: string; each: number | null }[];
}

/** 'unsaid' is for bottles that were gone before an import, when nobody said where they went. */
/** What kind of drink these bottles are: as picked, or their batch's. Bottles with neither are mead. */
export const entryType = (entry: Pick<CellarEntry, 'beverageType'>, batch: Pick<Batch, 'beverageType'> | null | undefined): BeverageType => entry.beverageType ?? batch?.beverageType ?? 'mead';

export type PourType = 'drank' | 'gifted' | 'competition' | 'unsaid';

/** The ones to pick from. */
export const POUR_TYPES: { id: PourType; label: string }[] = [
  { id: 'drank', label: 'Drank' },
  { id: 'gifted', label: 'Gifted' },
  { id: 'competition', label: 'Competition' },
];

export interface Pour extends Base {
  cellarEntryId: string;
  /** yyyy-mm-dd, or '' when it isn't known: gone before the bottles were imported. */
  date: string;
  count: number;
  type: PourType;
  /** Who a gifted bottle went to. Missing: not said, or not a gift. */
  givenTo?: string;
  /** For a competition: which one, and how it did, in your words. */
  competition?: string;
  result?: string;
  note: string;
  rating: number | null;
}

export type ViewMode = 'list' | 'shelf';

/** US (gallons, pounds, ounces) or metric (liters, kilograms, grams). */
export type UnitSystem = 'us' | 'metric';

export interface Settings {
  id: 'app';
  /** Volume and weight units. Older saves and backups had volumeUnit ('gal' or 'L') instead. */
  units: UnitSystem;
  tempUnit: 'F' | 'C';
  theme: 'system' | 'light' | 'dark';
  /** Remembered List / Shelf choice per screen. */
  views: Record<string, ViewMode>;
  /** Remembered sort choice per screen. */
  sorts: Record<string, string>;
  /** Set once a hosted preview has loaded its sample data. Unused in the real app. */
  demoSeeded?: boolean;
  /** The ingredient categories, in order. Missing means DEFAULT_CATEGORIES. */
  ingredientCategories?: IngredientCategory[];
  /** ISO 4217 code, such as USD. Missing means the locale's currency. */
  currency?: string;
  /** Hides the + Add buttons on batches' ingredients, for people who keep the list but don't log it. */
  hideIngredientAdd?: boolean;
  /** How the Equipment screen orders its vessel lines. */
  vesselSort?: VesselSort;
  /** Off: no reminder suggested after logging. Missing means on. */
  suggestReminders?: boolean;
  /** The quality a new photo starts at. Missing means Standard. */
  photoQuality?: PhotoQuality;
  /** Amazon search links by what's low, out or on the shopping list, where BrewHive offers them. Missing means on. */
  shoppingLinks?: boolean;
  /** Where Share last sent a recipe or batch, such as 'reddit' (see lib/share.ts), to start there next time. */
  shareTo?: string;
  /** The places shared to lately, newest first: they lead the list. */
  shareLately?: string[];
  /** The tab Share was last on. Missing means Link. */
  shareTab?: 'link' | 'post';
  /** The name for "Shared by", and whether shares carry it. Off until turned on. */
  shareName?: string;
  shareBy?: boolean;
  /** BrewHive Cloud Sharing: short links and QR codes in Share, and listing in Public Recipes. Off until turned on. Looking through Public Recipes doesn't need it. */
  cloudSharing?: boolean;
  /** The public recipes liked here: for each, its link and the code the like was sent with (see lib/likes.ts). */
  likes?: Like[];
  /** Simple or Advanced (see lib/features.ts). Missing means Advanced, for people who used BrewHive before. */
  mode?: 'simple' | 'advanced';
  /** Set once the welcome has been seen, so it shows only on a first visit. */
  welcomed?: boolean;
  /** What the person mostly brews: what new batches, recipes and bottles start as. Missing goes by their batches (see lib/brews.ts). */
  brews?: BeverageType;
  /** Lessons: those done, and the one going on and its step. */
  lessons?: { done: string[]; active: { id: string; step: number } | null } | null;
  /** The sample data loaded, by store, so Clear the sample data takes away just that. */
  sample?: { loadedAt: string; ids: Record<string, string[]> } | null;
  /** In Advanced, features switched off under Customize. Missing means on. */
  features?: Partial<Record<'costs' | 'versions' | 'stock' | 'shopping' | 'equipment' | 'nutrients' | 'splitting' | 'targets' | 'calculators' | 'suggestReminders', boolean>>;
}

/** A public recipe's like. Its code is random and only for that recipe, so likes can't be tied to each other. */
export interface Like {
  id: string;
  code: string;
  /** Taken back. The code is kept, so liking it again is the same like. */
  off?: true;
}

/** What a reminder is for. Each but Other matches an entry that ticks it off when it's logged. */
export type ReminderKind = 'reading' | 'rack' | 'stabilize' | 'bottle' | 'taste' | 'other';
export const REMINDER_KINDS: { id: ReminderKind; label: string; title: string }[] = [
  { id: 'reading', label: 'Reading', title: 'Take a reading' },
  { id: 'rack', label: 'Rack', title: 'Rack' },
  { id: 'stabilize', label: 'Stabilize', title: 'Stabilize' },
  { id: 'bottle', label: 'Bottle', title: 'Bottle' },
  { id: 'taste', label: 'Taste', title: 'Taste' },
  { id: 'other', label: 'Other', title: 'Reminder' },
];
export type ReminderRepeat = 'none' | 'daily' | 'weekly' | 'monthly';

/** How big a photo is kept: Standard 1600 px, Sharp 2048 px, Full as taken. */
export type PhotoQuality = 'standard' | 'sharp' | 'full';
export const PHOTO_QUALITIES: { id: PhotoQuality; label: string; longEdge: number | null }[] = [
  { id: 'standard', label: 'Standard', longEdge: 1600 },
  { id: 'sharp', label: 'Sharp', longEdge: 2048 },
  { id: 'full', label: 'Full', longEdge: null },
];

/**
 * A photo: of a batch (and maybe one of its timeline entries), a bottle's label, or a recipe's
 * cover. A batch's gallery is every photo with its batchId. Deleting one lets go of its bytes.
 */
export interface Photo extends Base {
  batchId: string | null;
  /** The timeline entry it was taken for. */
  eventId: string | null;
  /** The cellar bottles whose label it is. */
  cellarId: string | null;
  /** The recipe it was taken for, as its cover (a batch photo used as a cover keeps its batch). */
  recipeId: string | null;
  width: number;
  height: number;
  /** The JPEG's size in bytes: 0 once deleted. The JPEG itself is kept apart, as a PhotoFile. */
  bytes: number;
  quality: PhotoQuality;
  caption: string;
  /** When it was added, local yyyy-mm-ddThh:mm. */
  takenAt: string;
  /** Where it sits in a label or a tile (a recipe's round label, a bottle's label): see PhotoFrame. */
  frame?: PhotoFrame | null;
}

/**
 * A photo's bytes: the JPEG, and a 400 px one for lists and strips (null until made, after a restore
 * say). Kept apart from the Photo, so lists of photos don't read every photo, and as raw data rather
 * than files: Safari can lose a file kept in the database once the app is closed, leaving the record
 * pointing at nothing. Same id as its Photo. Not a synced record of its own: it goes with its Photo.
 */
export interface PhotoFile {
  id: string;
  full: ArrayBuffer;
  thumb: ArrayBuffer | null;
}

/**
 * How a photo fills a shape it doesn't match: the point of the photo (fractions of its width and
 * height) at the middle of the shape, and how far it's zoomed in (1: the photo just covers the shape).
 */
export interface PhotoFrame {
  x: number;
  y: number;
  zoom: number;
}
/** As far as a photo zooms in a label. */
export const MAX_FRAME_ZOOM = 4;

/**
 * Something to do at a time: for a batch, or on its own. It shows in Due when it's due. Done, a
 * one-off is closed (doneAt); a repeating one moves on to its next time.
 */
export interface Reminder extends Base {
  batchId: string | null;
  kind: ReminderKind;
  /** What to do, for Other; for the rest, an optional label in place of the kind's. */
  text: string;
  /** When it's due, yyyy-mm-ddThh:mm local. */
  dueAt: string;
  repeat: ReminderRepeat;
  note: string;
  /** When it was done, or closed with its batch; null while open. */
  doneAt: string | null;
}
