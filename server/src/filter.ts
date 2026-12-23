// What a recipe needs to be in Public Recipes. It catches obvious spam, and says what to change so an
// honest mistake is easy to fix. Whatever gets past it is for people to report. A public link works
// without any of this: it's only for the list everyone can look through.

import { abv, withFed } from '../../src/lib/calc.ts';
import { sharedAmount, type SharedRecipe } from '../../src/lib/recipeShare.ts';

/** Where in the recipe it is. The app has words for each. */
export type Place = 'name' | 'style' | 'by' | 'ingredients' | 'steps' | 'notes' | 'based';
export type Refusal = { error: 'contact'; what: 'web' | 'email' | 'phone'; where: Place } | { error: 'word'; where: Place } | { error: 'thin' } | { error: 'abv' };

export const MIN_INGREDIENTS = 2;
/** Yeast gives up long before this. */
const MAX_ABV = 30;

/** The ABV it aims for, or null. */
export const abvOf = (shared: SharedRecipe): number | null =>
  shared.targetAbv ?? (shared.targetOG !== undefined && shared.targetFG !== undefined ? abv(withFed(shared.targetOG, shared.fedPoints), shared.targetFG) : null);

function* textsOf(shared: SharedRecipe): Generator<[Place, string]> {
  yield ['name', shared.name];
  yield ['name', shared.versionName ?? ''];
  yield ['style', shared.style ?? ''];
  yield ['by', shared.by ?? ''];
  for (const line of shared.ingredients) yield ['ingredients', `${line.name} ${sharedAmount(line)}`];
  for (const step of shared.steps) yield ['steps', step];
  yield ['notes', shared.notes ?? ''];
  yield ['based', `${shared.basedOn?.name ?? ''} ${shared.basedOn?.by ?? ''}`];
}

/** Look-alike letters made plain, and the invisible ones taken out. */
const plain = (text: string) => text.normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '');

// Endings that are also words, such as "top", only count with a / after them: people leave out the
// space after a full stop, as in "Rack it.Top up with water".
const ENDINGS = 'com|net|org|io|app|shop|xyz|biz|dev|info|co|ru|cn|uk|de|fr|eu|nl|ca|au|gg|ly|tv|cc|icu';
const WEB = [/https?:/i, /\bwww\s?\.\s?\w/i, new RegExp(`[a-z0-9-]{2,}\\.(?:${ENDINGS})(?![\\w-])`, 'i'), /\b[a-z0-9-]+\.[a-z]{2,}\/\w/i, new RegExp(`\\w\\s*(?:[[(]\\s*(?:dot|\\.)\\s*[\\])]|\\sdot\\s)\\s*(?:${ENDINGS})(?![\\w-])`, 'i')];
const EMAIL = /[\w.+-]+\s?(?:@|[[(]\s*at\s*[\])])\s?[\w-]+(?:\.|\s?[[(]\s*dot\s*[\])]\s?)[a-z]{2,}/i;
// A North American number, or one with a + and its country. Gravities, dates and amounts aren't either.
const PHONE = [/(?<![\d.-])(?:\+?1[\s.-]?)?(?:\([2-9]\d{2}\)\s?|[2-9]\d{2}[\s.-])[2-9]\d{2}[\s.-]\d{4}(?![\d.-])/, /\+\d{1,3}[\s-]?\(?\d{2,4}\)?(?:[\s-]?\d{2,4}){2,4}(?![\d.])/];

function contactIn(text: string): 'web' | 'email' | 'phone' | null {
  const t = plain(text);
  if (EMAIL.test(t)) return 'email';
  if (WEB.some((w) => w.test(t))) return 'web';
  return PHONE.some((p) => p.test(t)) ? 'phone' : null;
}

// Slurs, and what spam sells. Written with each letter moved 13 places, so this file is fit to read.
// Everyday swearing isn't here, and neither are words that brewing uses too: "retard" a fermentation, "negra".
// With * the word can have more after it.
const BLOCKED = 'avttre* avttn* snttbg* snt xvxr puvax tbbx jrgonpx* genaal* phag* shpx* uvgyre* anmv* cbea* bayls* ivnten* pvnyvf pnfvab* rfpbeg* wvunqv*'
  .replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97))
  .split(' ')
  .map((w) => new RegExp(`^${w.endsWith('*') ? w.slice(0, -1) : `${w}s?$`}`));

const DISGUISES: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', $: 's', '@': 'a', '!': 'i' };

function blockedIn(text: string): boolean {
  const words = plain(text)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9$@!]+/);
  return words.some((w) => {
    // Digits are read as the letters they look like, only in a word that has letters. A letter held down
    // could stand for one or two.
    const read = /[a-z]/.test(w) ? w.replace(/[013457$@!]/g, (c) => DISGUISES[c]) : '';
    return BLOCKED.some((b) => b.test(read.replace(/(.)\1{2,}/g, '$1')) || b.test(read.replace(/(.)\1{2,}/g, '$1$1')));
  });
}

/** Why a recipe can't be listed, or null when it can. */
export function refusalOf(shared: SharedRecipe): Refusal | null {
  for (const [where, text] of textsOf(shared)) {
    const what = contactIn(text);
    if (what) return { error: 'contact', what, where };
    if (blockedIn(text)) return { error: 'word', where };
  }
  const measured = new Set(shared.ingredients.filter((l) => l.name.trim() && (l.dose || /\d|\p{L}/u.test(sharedAmount(l)))).map((l) => l.name.trim().toLowerCase()));
  if (measured.size < MIN_INGREDIENTS || !shared.steps.some((s) => /\p{L}{2}/u.test(s))) return { error: 'thin' };
  const strength = abvOf(shared);
  return strength !== null && (strength < 0 || strength > MAX_ABV) ? { error: 'abv' } : null;
}

/** Lower case with no accents, for searching and for telling copies. */
export const searchable = (text: string): string => plain(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** What makes it that recipe: the same for a copy under another link or another person's name. */
export const gist = (shared: SharedRecipe): string => JSON.stringify([searchable(shared.name), shared.ingredients.map((l) => searchable(`${l.name} ${sharedAmount(l)}`)).sort(), shared.steps.map(searchable)]);
