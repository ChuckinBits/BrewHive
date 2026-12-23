// What a shared recipe or batch shows: on the card image and as copied text. Costs are never part
// of it. Notes and the rating are only included when the person turns them on.

import type { AgeFor, Batch, BatchEvent, IngredientLine, Recipe } from '../db/types.ts';
import { abv, withFed } from './calc.ts';
import { fmtDate, fmtPercent, fmtSG } from './format.ts';
import { additionsText, commonNote, groupRepeats, noteOf } from './groupLines.ts';
import { groupByStage, ingredientStageLabel, joinAmount, stageOf } from './stages.ts';

export interface ShareStat {
  label: string;
  value: string;
}

export interface ShareFacts {
  kind: 'recipe' | 'batch';
  /** mead, cider, wine or other, for hashtags. */
  beverage: string;
  style: string;
  name: string;
  /** "Mead · Melomel · 1 gal" */
  subtitle: string;
  /** Shorter lines under it: dates, and the recipe a batch came from. */
  details: string[];
  stats: ShareStat[];
  ingredients: string[];
  /**
   * The ingredients under their stage, such as Primary and Secondary, when any go in after Primary.
   * Empty when they all go in at the start, so there's nothing to split.
   */
  ingredientStages: IngredientSection[];
  steps: string[];
  notes: string;
  rating: number | null;
}

export interface ShareOptions {
  notes: boolean;
  rating: boolean;
  /** Whether the steps are included, on the card and in the text. Included unless turned off. */
  steps?: boolean;
  /**
   * How many steps the card shows. A caption too short for every step can then carry just the ones
   * the picture leaves out.
   */
  stepsShown?: number;
  /** The link that adds the recipe to someone's BrewHive, when it goes along. */
  link?: string;
  /** Whether chats can show a preview of the link: only a public one has something to show. */
  previews?: boolean;
  /** Who's sharing it, when they want to say. */
  by?: string;
}

export interface IngredientSection {
  /** The stage, as in "Primary" or "Secondary". */
  label: string;
  items: string[];
}

export const SITE_LINE = 'Made with BrewHive · brewhive.app';

const LINK_TEXT = 'Add this recipe to BrewHive';
const byLine = (options: ShareOptions) => (options.by ? `Shared by ${options.by}` : '');

const BEVERAGE: Record<string, string> = { mead: 'Mead', cider: 'Cider', wine: 'Wine', other: '' };

/** "6 months", "1 month", "3 weeks", or "6 mo" and "3 wk" when short. */
export function fmtAgeFor(age: AgeFor | null | undefined, short = false): string {
  if (!age || !(age.amount > 0)) return '';
  const n = String(Number(age.amount.toFixed(1)));
  if (short) return `${n} ${age.unit === 'weeks' ? 'wk' : 'mo'}`;
  const one = age.amount === 1;
  return `${n} ${age.unit === 'weeks' ? (one ? 'week' : 'weeks') : one ? 'month' : 'months'}`;
}

/**
 * An ingredient as people write it in a recipe: "3 lb Clover honey", "2 lb Blackberries, frozen".
 * Older lines with only an amount keep it as typed.
 */
export function ingredientText(line: IngredientLine): string {
  const name = line.name.trim();
  const amount = line.amount.trim();
  if (line.quantity != null && line.unit != null) {
    const qty = joinAmount(line.quantity, line.unit).trim();
    return [qty ? `${qty} ${name}` : name, noteOf(line)].filter(Boolean).join(', ');
  }
  return amount ? `${amount} ${name}` : name;
}

/**
 * A stage's ingredients as text. One added more than once is a single line with its total:
 * "3.6 g Fermaid O, in 4 additions of 0.9 g". `added` (batches) puts the logged ones in date order.
 */
export function ingredientTexts(lines: IngredientLine[], added?: Map<string, BatchEvent>): string[] {
  return groupRepeats(lines, added).map((g) =>
    g.lines.length === 1 ? ingredientText(g.lines[0]) : [`${g.total} ${g.name.trim()}`, commonNote(g.lines), additionsText(g.lines)].filter(Boolean).join(', '),
  );
}

function subtitleOf(beverageType: string, style: string, volume: string): string {
  const type = BEVERAGE[beverageType] ?? '';
  return [type, style.trim() && style.trim() !== type ? style.trim() : '', volume].filter(Boolean).join(' · ');
}

const named = (lines: IngredientLine[]) => lines.filter((l) => l.name.trim() !== '');

/** The ingredients by stage, only when some go in after Primary; otherwise none, as one list says it all. */
export function ingredientSections(lines: IngredientLine[], added?: Map<string, BatchEvent>): IngredientSection[] {
  const list = named(lines);
  if (!list.some((l) => stageOf(l) !== 'primary')) return [];
  return groupByStage(list).map((g) => ({ label: ingredientStageLabel(g.stage), items: ingredientTexts(g.lines, added) }));
}

/** The steps to share: none when they're turned off. */
export const stepsOf = (facts: ShareFacts, options: ShareOptions): string[] => (options.steps === false ? [] : facts.steps);

/**
 * The ingredient list for text: one list, or a list per stage under its name. `head` writes a stage's
 * name, `item` one ingredient.
 */
function ingredientList(facts: ShareFacts, item: (t: string) => string, head: (label: string) => string): string[] {
  if (!facts.ingredientStages.length) return facts.ingredients.map(item);
  return facts.ingredientStages.flatMap((s) => [head(s.label), ...s.items.map(item)]);
}

/** A recipe, with what it aims for. `volume` is its batch size as shown, such as "1 gal". */
export function recipeFacts(recipe: Recipe, volume: string): ShareFacts {
  const stats: ShareStat[] = [];
  if (recipe.targetMode === 'abv' && recipe.targetAbv != null) {
    if (recipe.targetOG != null) stats.push({ label: 'OG', value: fmtSG(recipe.targetOG) });
    stats.push({ label: 'ABV', value: fmtPercent(recipe.targetAbv) });
    if (recipe.targetOG != null) stats.push({ label: 'FG', value: `≈ ${fmtSG(withFed(recipe.targetOG, recipe.fedPoints) - recipe.targetAbv / 131.25)}` });
  } else {
    if (recipe.targetOG != null) stats.push({ label: 'OG', value: fmtSG(recipe.targetOG) });
    if (recipe.targetFG != null) stats.push({ label: 'FG', value: fmtSG(recipe.targetFG) });
    if (recipe.targetOG != null && recipe.targetFG != null) stats.push({ label: 'ABV', value: fmtPercent(abv(withFed(recipe.targetOG, recipe.fedPoints), recipe.targetFG)) });
  }
  const age = fmtAgeFor(recipe.ageFor, true);
  if (age) stats.push({ label: 'Age', value: age });
  return {
    kind: 'recipe',
    beverage: recipe.beverageType,
    style: recipe.style.trim(),
    name: recipe.name.trim(),
    subtitle: subtitleOf(recipe.beverageType, recipe.style, volume),
    details: [],
    stats,
    ingredients: ingredientTexts(named(recipe.ingredients)),
    ingredientStages: ingredientSections(recipe.ingredients),
    steps: recipe.steps.map((s) => s.trim()).filter(Boolean),
    notes: recipe.notes.trim(),
    rating: recipe.rating,
  };
}

export interface BatchShareInput {
  batch: Batch;
  volume: string;
  og: number | null;
  /** The gravity now, or the final one. */
  sg: number | null;
  abv: number | null;
  /** Whether sg is the final gravity, so it's shown as FG. */
  final: boolean;
  /** Whether abv is an estimate. */
  estimated: boolean;
  /** When it was first bottled, if it has been. */
  bottled: string | null;
  /** The recipe it was started from, if any. */
  recipeName: string | null;
  /** Steps to include: the recipe's, when it came from one. */
  steps: string[];
  /** The timeline entry that logged each ingredient, by line id, so additions read in the order they went in. */
  added?: Map<string, BatchEvent>;
}

/** A batch, with its real results: what it was measured at, when it was started and bottled. */
export function batchFacts(input: BatchShareInput): ShareFacts {
  const { batch } = input;
  const stats: ShareStat[] = [];
  if (input.og != null) stats.push({ label: 'OG', value: fmtSG(input.og) });
  if (input.sg != null && input.sg !== input.og) stats.push({ label: input.final ? 'FG' : 'Gravity', value: fmtSG(input.sg) });
  if (input.abv != null) stats.push({ label: input.final ? 'ABV' : 'ABV so far', value: `${input.estimated ? '≈ ' : ''}${fmtPercent(input.abv)}` });
  const details: string[] = [];
  const dates = [batch.status === 'planned' ? '' : `Started ${fmtDate(batch.startDate)}`, input.bottled ? `Bottled ${fmtDate(input.bottled)}` : ''].filter(Boolean);
  if (dates.length) details.push(dates.join(' · '));
  if (input.recipeName && input.recipeName.trim() !== batch.name.trim()) details.push(`From the recipe ${input.recipeName.trim()}`);
  return {
    kind: 'batch',
    beverage: batch.beverageType,
    style: batch.style.trim(),
    name: batch.name.trim(),
    subtitle: subtitleOf(batch.beverageType, batch.style, input.volume),
    details,
    stats,
    ingredients: ingredientTexts(named(batch.ingredients), input.added),
    ingredientStages: ingredientSections(batch.ingredients, input.added),
    steps: input.steps.map((s) => s.trim()).filter(Boolean),
    notes: batch.notes.trim(),
    rating: batch.rating,
  };
}

/** The stats on one line, as in "OG 1.115 → FG 1.010 · 13.8% ABV · Age 6 mo". */
export function statsLine(stats: ShareStat[]): string {
  const get = (label: string) => stats.find((s) => s.label === label);
  const parts: string[] = [];
  const og = get('OG');
  const end = get('FG') ?? get('Gravity');
  if (og && end) parts.push(`OG ${og.value} → ${end.label} ${end.value}`);
  else if (og) parts.push(`OG ${og.value}`);
  else if (end) parts.push(`${end.label} ${end.value}`);
  for (const s of stats) {
    if (s.label === 'OG' || s === end) continue;
    if (s.label.startsWith('ABV')) parts.push(`${s.value} ${s.label}`);
    else parts.push(`${s.label} ${s.value}`);
  }
  return parts.join(' · ');
}

export const ratingText = (r: number) => `Rated ${String(Number(r.toFixed(1)))}/10`;

/** The recipe or batch as plain text, for a message, an email or anywhere else. */
export function shareText(facts: ShareFacts, options: ShareOptions): string {
  const out: string[] = [facts.name];
  if (facts.subtitle) out.push(facts.subtitle);
  out.push(...facts.details);
  const stats = statsLine(facts.stats);
  if (stats) out.push(stats);
  if (options.rating && facts.rating != null) out.push(ratingText(facts.rating));
  if (facts.ingredients.length) out.push('', 'Ingredients', ...ingredientList(facts, (i) => `- ${i}`, (l) => `${l}:`));
  const steps = stepsOf(facts, options);
  if (steps.length) out.push('', 'Steps', ...steps.map((s, i) => `${i + 1}. ${s}`));
  if (options.notes && facts.notes) out.push('', 'Notes', facts.notes);
  if (options.link) out.push('', `${LINK_TEXT}: ${options.link}`);
  if (options.by) out.push('', byLine(options));
  out.push(...(options.by ? [] : ['']), SITE_LINE);
  return out.join('\n');
}

/** The name as a file name: "bramble-melomel". */
export function fileSlug(name: string): string {
  return slugOf(name) || 'recipe';
}

/** A file name for the card image: "bramble-melomel-brewhive.png". */
export function cardFileName(name: string): string {
  return `${fileSlug(name)}-brewhive.png`;
}

function slugOf(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

// --- Where it's going --------------------------------------------------------------------------

export type TextFormat = 'plain' | 'reddit' | 'discord' | 'bbcode' | 'caption' | 'nostr';
export type CardShapeId = 'square' | 'tall' | 'pin' | 'story';

export type DestinationId =
  | 'instagram'
  | 'threads'
  | 'facebook'
  | 'x'
  | 'bluesky'
  | 'mastodon'
  | 'pinterest'
  | 'story'
  | 'reddit'
  | 'discord'
  | 'nostr'
  | 'forum'
  | 'messages'
  | 'whatsapp'
  | 'signal'
  | 'telegram'
  | 'email'
  | 'website'
  | 'custom';

export interface Destination {
  id: DestinationId;
  label: string;
  /** The card's shape, or null for Custom, where it's picked. */
  shape: CardShapeId | null;
  text: TextFormat;
  /** The most characters a post there takes. */
  limit?: number;
  /** Links can't be tapped there, so the recipe link stays out of its text. */
  noLinks?: boolean;
  /** How many characters any link counts as there, however long it is. Missing: as many as it has. */
  linkCounts?: number;
  /**
   * What the main button does. image: shares the picture, with the text copied to paste beside it.
   * text: copies the text, with the picture to save as well. both: shares the picture with the text.
   * html: copies the card as HTML, for a page. email: copies the card itself, to paste into an email.
   */
  send: 'image' | 'text' | 'both' | 'html' | 'email';
  /** One line on what it makes. */
  about: string;
}

export const DESTINATIONS: Destination[] = [
  { id: 'instagram', label: 'Instagram', shape: 'tall', text: 'caption', limit: 2200, noLinks: true, send: 'image', about: 'A tall 4:5 image with the steps, which Instagram shows whole. A caption with hashtags is copied to paste under it.' },
  { id: 'facebook', label: 'Facebook', shape: 'tall', text: 'caption', limit: 5000, send: 'image', about: 'A tall 4:5 image with the steps, and a caption copied to paste with it.' },
  { id: 'reddit', label: 'Reddit', shape: 'square', text: 'reddit', limit: 40000, send: 'text', about: 'Text formatted for a Reddit post. Save the image too, to post it with the text.' },
  { id: 'messages', label: 'Messages', shape: 'square', text: 'plain', send: 'both', about: 'The image and the recipe as text, for a text message.' },
  { id: 'whatsapp', label: 'WhatsApp', shape: 'square', text: 'plain', send: 'both', about: 'The image and the recipe as text.' },
  { id: 'signal', label: 'Signal', shape: 'square', text: 'plain', send: 'both', about: 'The image and the recipe as text.' },
  { id: 'telegram', label: 'Telegram', shape: 'square', text: 'plain', send: 'both', about: 'The image and the recipe as text.' },
  { id: 'discord', label: 'Discord', shape: 'square', text: 'discord', limit: 2000, send: 'both', about: 'The image, and text formatted for Discord.' },
  { id: 'threads', label: 'Threads', shape: 'tall', text: 'caption', limit: 500, noLinks: true, send: 'image', about: 'A tall 4:5 image with the steps, and a short caption copied to paste with it.' },
  { id: 'x', label: 'X', shape: 'square', text: 'caption', limit: 280, linkCounts: 23, send: 'image', about: 'A square image, and a short post copied to paste with it.' },
  { id: 'bluesky', label: 'Bluesky', shape: 'square', text: 'caption', limit: 300, linkCounts: 32, send: 'image', about: 'A square image, and a short post copied to paste with it.' },
  { id: 'mastodon', label: 'Mastodon', shape: 'square', text: 'caption', limit: 500, linkCounts: 23, send: 'image', about: 'A square image, and a post with hashtags copied to paste with it.' },
  { id: 'pinterest', label: 'Pinterest', shape: 'pin', text: 'caption', limit: 500, noLinks: true, send: 'image', about: 'A tall 2:3 pin with the steps, and a description copied to paste with it.' },
  { id: 'story', label: 'Story · TikTok', shape: 'story', text: 'caption', limit: 150, noLinks: true, send: 'image', about: 'Full screen, 9:16, for Instagram and Facebook stories, TikTok, Snapchat and WhatsApp status.' },
  { id: 'nostr', label: 'Nostr', shape: 'square', text: 'nostr', send: 'text', about: 'A note with hashtags to paste into your Nostr app. Save the image too, if your app can attach one.' },
  { id: 'forum', label: 'Forum', shape: 'square', text: 'bbcode', send: 'text', about: 'Text in BBCode, for forums like Homebrew Talk. Save the image too, to attach it.' },
  { id: 'email', label: 'Email', shape: 'square', text: 'plain', send: 'email', about: 'A card to paste into your email. The people you send it to can add the recipe.' },
  { id: 'website', label: 'Website', shape: 'square', text: 'plain', send: 'html', about: 'A card for your blog or site, as HTML. No scripts, and nothing loads from other sites.' },
  { id: 'custom', label: 'Custom', shape: null, text: 'plain', send: 'both', about: 'Pick the shape yourself.' },
];

export function destinationOf(id: string | undefined): Destination {
  return DESTINATIONS.find((d) => d.id === id) ?? DESTINATIONS[0];
}

const TAGS: Record<string, string[]> = {
  mead: ['#mead', '#meadmaking', '#homebrew'],
  cider: ['#cider', '#cidermaking', '#homebrew'],
  wine: ['#wine', '#winemaking', '#homebrew'],
};

/** Hashtags for what it is: "#mead #meadmaking #homebrew #melomel #brewhive". */
export function hashtags(facts: ShareFacts): string[] {
  const tags = [...(TAGS[facts.beverage] ?? ['#homebrew'])];
  const style = facts.style.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (style.length >= 3 && style.length <= 24 && !tags.includes(`#${style}`) && style !== facts.beverage) tags.push(`#${style}`);
  tags.push('#brewhive');
  return tags;
}

/** How long a post is as the place counts it: some count every link the same, however long. */
export function countedLength(text: string, linkCounts?: number): number {
  return linkCounts == null ? text.length : text.replace(/https?:\/\/\S+/g, 'x'.repeat(linkCounts)).length;
}

/**
 * A caption to post with the image: the name, what it is and its numbers, the ingredients and steps
 * when there's room, and hashtags. Kept under `limit` characters by leaving things out, least needed first.
 */
export function captionText(facts: ShareFacts, options: ShareOptions, limit = 2200, linkCounts?: number): string {
  const tags = hashtags(facts);
  const stats = statsLine(facts.stats);
  const steps = stepsOf(facts, options);
  const shown = Math.min(options.stepsShown ?? 0, steps.length);
  const build = (parts: { subtitle: boolean; ingredients: boolean; steps?: 'all' | 'rest'; notes: boolean; rating: boolean; site: boolean; tags: number; link?: boolean }) => {
    const head = [facts.name, parts.subtitle ? facts.subtitle : '', stats, parts.rating && options.rating && facts.rating != null ? ratingText(facts.rating) : ''].filter(Boolean);
    const out = [head.join('\n')];
    if (parts.ingredients && facts.ingredients.length) out.push(['Ingredients:', ...ingredientList(facts, (i) => `• ${i}`, (l) => `${l}:`)].join('\n'));
    if (parts.steps === 'all' && steps.length) out.push(['Steps:', ...steps.map((st, i) => `${i + 1}. ${st}`)].join('\n'));
    if (parts.steps === 'rest') out.push(['More steps:', ...steps.slice(shown).map((st, i) => `${shown + i + 1}. ${st}`)].join('\n'));
    if (parts.notes && options.notes && facts.notes) out.push(facts.notes);
    if (options.link && parts.link !== false) out.push(`${LINK_TEXT}: ${options.link}`);
    if (parts.site) out.push([byLine(options), SITE_LINE].filter(Boolean).join('\n'));
    if (parts.tags) out.push(tags.slice(0, parts.tags).join(' '));
    return out.join('\n\n');
  };
  const tries = [
    { subtitle: true, ingredients: true, steps: 'all' as const, notes: true, rating: true, site: true, tags: tags.length },
    // The steps the picture leaves out, when there's room for those but not all of them.
    ...(shown > 0 && shown < steps.length
      ? [
          { subtitle: true, ingredients: true, steps: 'rest' as const, notes: true, rating: true, site: true, tags: tags.length },
          { subtitle: true, ingredients: false, steps: 'rest' as const, notes: false, rating: true, site: true, tags: tags.length },
          { subtitle: true, ingredients: false, steps: 'rest' as const, notes: false, rating: true, site: true, tags: 2 },
        ]
      : []),
    { subtitle: true, ingredients: true, notes: true, rating: true, site: true, tags: tags.length },
    { subtitle: true, ingredients: false, notes: true, rating: true, site: true, tags: tags.length },
    { subtitle: true, ingredients: false, notes: false, rating: true, site: true, tags: tags.length },
    { subtitle: true, ingredients: false, notes: false, rating: true, site: true, tags: 2 },
    { subtitle: false, ingredients: false, notes: false, rating: true, site: true, tags: 2 },
    { subtitle: false, ingredients: false, notes: false, rating: false, site: false, tags: 1 },
    { subtitle: false, ingredients: false, notes: false, rating: false, site: false, tags: 1, link: false },
  ];
  for (const t of tries) {
    const text = build(t);
    if (countedLength(text, linkCounts) <= limit) return text;
  }
  return build(tries[tries.length - 1]).slice(0, limit);
}

/** For a Reddit post: Reddit joins single line breaks, so lines are kept apart, with bold headings. */
export function redditText(facts: ShareFacts, options: ShareOptions): string {
  const head = [facts.subtitle, ...facts.details].filter(Boolean);
  const out: string[] = [`**${facts.name}**`];
  if (head.length) out.push(head.join('  \n'));
  const stats = statsLine(facts.stats);
  if (stats) out.push(stats);
  if (options.rating && facts.rating != null) out.push(ratingText(facts.rating));
  if (facts.ingredients.length) {
    out.push('**Ingredients**');
    if (facts.ingredientStages.length) for (const s of facts.ingredientStages) out.push(`*${s.label}*`, s.items.map((i) => `- ${i}`).join('\n'));
    else out.push(facts.ingredients.map((i) => `- ${i}`).join('\n'));
  }
  const steps = stepsOf(facts, options);
  if (steps.length) out.push('**Steps**', steps.map((st, i) => `${i + 1}. ${st}`).join('\n'));
  if (options.notes && facts.notes) out.push('**Notes**', facts.notes.split('\n').join('  \n'));
  if (options.link) out.push(`**[${LINK_TEXT}](${options.link})**`);
  if (options.by) out.push(byLine(options));
  out.push('^(Made with [BrewHive](https://brewhive.app))');
  return out.join('\n\n');
}

/** For Discord: bold headings, and the link small at the end. Angle brackets keep Discord from adding a preview, so a public link goes in without. */
export function discordText(facts: ShareFacts, options: ShareOptions): string {
  const out: string[] = [`**${facts.name}**`, ...[facts.subtitle, ...facts.details].filter(Boolean)];
  const stats = statsLine(facts.stats);
  if (stats) out.push(stats);
  if (options.rating && facts.rating != null) out.push(ratingText(facts.rating));
  if (facts.ingredients.length) out.push('', '**Ingredients**', ...ingredientList(facts, (i) => `- ${i}`, (l) => `*${l}*`));
  const steps = stepsOf(facts, options);
  if (steps.length) out.push('', '**Steps**', ...steps.map((st, i) => `${i + 1}. ${st}`));
  if (options.notes && facts.notes) out.push('', '**Notes**', facts.notes);
  if (options.link) out.push('', options.previews ? `${LINK_TEXT}: ${options.link}` : `[${LINK_TEXT}](<${options.link}>)`);
  if (options.by) out.push('', byLine(options));
  out.push('', '-# Made with BrewHive · <https://brewhive.app>');
  return out.join('\n');
}

/** For forums that use BBCode, such as Homebrew Talk. */
export function bbcodeText(facts: ShareFacts, options: ShareOptions): string {
  const out: string[] = [`[b]${facts.name}[/b]`, ...[facts.subtitle, ...facts.details].filter(Boolean)];
  const stats = statsLine(facts.stats);
  if (stats) out.push(stats);
  if (options.rating && facts.rating != null) out.push(ratingText(facts.rating));
  if (facts.ingredients.length) {
    out.push('', '[b]Ingredients[/b]');
    if (facts.ingredientStages.length) for (const s of facts.ingredientStages) out.push(`[i]${s.label}[/i]`, '[list]', ...s.items.map((i) => `[*]${i}`), '[/list]');
    else out.push('[list]', ...facts.ingredients.map((i) => `[*]${i}`), '[/list]');
  }
  const steps = stepsOf(facts, options);
  if (steps.length) out.push('', '[b]Steps[/b]', '[list=1]', ...steps.map((st) => `[*]${st}`), '[/list]');
  if (options.notes && facts.notes) out.push('', '[b]Notes[/b]', facts.notes);
  if (options.link) out.push('', `[url=${options.link}]${LINK_TEXT}[/url]`);
  if (options.by) out.push('', byLine(options));
  out.push('', 'Made with [url=https://brewhive.app]BrewHive[/url]');
  return out.join('\n');
}

/** The text for a destination. */
export function textFor(dest: Destination, facts: ShareFacts, given: ShareOptions): string {
  const options = dest.noLinks ? { ...given, link: undefined } : given;
  switch (dest.text) {
    case 'caption':
      return captionText(facts, options, dest.limit, dest.linkCounts);
    case 'reddit':
      return redditText(facts, options);
    case 'discord': {
      const text = discordText(facts, options);
      return dest.limit && text.length > dest.limit ? discordText({ ...facts, steps: [] }, options) : text;
    }
    case 'bbcode':
      return bbcodeText(facts, options);
    case 'nostr':
      return `${shareText(facts, options)}\n\n${hashtags(facts).join(' ')}`;
    default:
      return shareText(facts, options);
  }
}
