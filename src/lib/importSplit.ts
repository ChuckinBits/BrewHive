// A batch the other app kept as one, though it was racked into several vessels that went their own ways.
// Finds the split, sorts what was logged after it by the vessel each entry names ("A2 pasteurized"), and
// makes the batches: the one that was split, and a sub-batch for each vessel (see split.ts).

import type { LibraryIngredient } from '../db/types.ts';
import { addQuantities, bottlingsOf, buildImport, stageFor, type ImportBottles, type ImportChoices, type ImportEntry, type ImportLine, type ImportPlan, type ImportRecords } from './importing.ts';
import { parseNum } from './format.ts';
import { childVolume, scaleLine, shares } from './split.ts';

/** A vessel the batch was racked into. */
export interface ImportPart {
  key: string;
  /** What the notes call it, such as "A2", or a letter when they don't. */
  tag: string;
  /** A name taken from its racking's note, or '' to name it after the batch. */
  name: string;
  /** The size as the other app wrote it. */
  size: string;
  volumeL: number;
  /** When it was filled, what was noted then, and the entry that says so. */
  date: string;
  note: string;
  entryKey: string;
}

/** Something logged after the split, and where it goes. */
export interface ImportSorted {
  key: string;
  /** The entry it's from; for a bottling, only with the bottles of these parts. */
  entry: ImportEntry;
  /** The parts it looks to belong to (their keys). */
  to: string[];
  /**
   * Why: it names them, it was logged in the same minute as one that does, each other part has one like it
   * from then, everything else that day that names a part names this one, or nothing says.
   */
  why: 'named' | 'minute' | 'rest' | 'day' | 'unsaid';
}

export interface ImportSplit {
  /** When the first vessel was filled: what came before belongs to them all. */
  at: string;
  parts: ImportPart[];
  /** Whether the notes name every vessel. */
  named: boolean;
  /** What came before, and the bottles that weren't part of the split. */
  before: ImportEntry[];
  after: ImportSorted[];
  /** The racking, as the batch's own entry. */
  racking: ImportEntry;
  /** The bottlings the vessels were logged as. */
  bottleKeys: string[];
}

/** What was chosen about a split. */
export interface SplitPicks {
  on: boolean;
  /** Names typed, by part. */
  names: Map<string, string>;
  /** Entries moved to other parts than suggested, by ImportSorted key. */
  moved: Map<string, string[]>;
}

/** Vessels filled within this long of the first are one split. */
const TOGETHER_MS = 12 * 60 * 60 * 1000;

/** "A2" or "#B1", and "Jar 2" or "carboy B". Capitals only: "b4 sweetening" means before. */
const TAGS = /(?:^|[^A-Za-z0-9.-])(?:([A-Z]\d{1,2})|((?:[Jj]ar|[Jj]ug|[Cc]arboy|[Dd]emijohn|[Bb]ucket|[Ff]ermenter|[Vv]essel|[Pp]art|[Ss]plit) ?#?(?:[A-Z]|\d{1,2})))(?![A-Za-z0-9]|\.\d|-\w)/g;
const tagsIn = (text: string): string[] => [...new Set([...text.matchAll(TAGS)].map((m) => m[1] ?? m[2].replace(/^([A-Za-z]+?) ?#?([A-Z]|\d{1,2})$/, '$1 $2')))];
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The parts named in a text. */
function partsNamed(text: string, parts: ImportPart[]): string[] {
  const tags = tagsIn(text);
  return parts.filter((p) => tags.some((t) => same(t, p.tag))).map((p) => p.key);
}

/** Words that start a note on what was done, rather than a name. */
const NOT_A_NAME = /^(racked|added|adding|moved|split|sweetened|backsweetened|pasteurized|stabilized|dry|sweet|no|none|not|with|and|plus|on|onto|into|in|for|from|sg|abv|the)\b/i;

/** "A7 Fern Hollow Mead" from the start of its note, or '' if that doesn't read as a name. */
export function partName(note: string, tag: string): string {
  const line = note.split('\n')[0].replace(/^#/, '').trim();
  if (!line.toLowerCase().startsWith(tag.toLowerCase())) return '';
  const rest = line
    .slice(tag.length)
    .replace(/^[\s:,.–-]+/, '')
    .split(/ [-–—] |[,;:(]|\. /)[0]
    .trim();
  return rest.length < 3 || rest.length > 40 || /\d/.test(rest) || NOT_A_NAME.test(rest) ? '' : `${tag} ${rest}`;
}

const textOf = (e: ImportEntry) => [e.note, ...(e.bottles ?? []).map((b) => b.note)].join('\n');

/** The vessels filled together, the first time two or more were; a time their notes name each one is preferred. */
function vesselsFilled(entries: ImportEntry[], racked: Set<string>): { parts: ImportPart[]; bottleKeys: string[]; named: boolean } | null {
  const rackings = bottlingsOf(entries).filter(({ bottles }) => racked.has(bottles.key));
  let first: { parts: ImportPart[]; bottleKeys: string[]; named: boolean } | null = null;
  for (let i = 0; i < rackings.length; ) {
    const from = Date.parse(rackings[i].entry.date);
    const group = rackings.slice(i).filter((r) => Date.parse(r.entry.date) - from <= TOGETHER_MS);
    i += group.length;
    const parts = group.flatMap(({ entry, bottles: b }) => {
      const tags = tagsIn(b.note.split('\n')[0]);
      return Array.from({ length: b.count }, (_, n): ImportPart => ({ key: `${b.key}#${n}`, tag: tags.length >= b.count ? tags[n] : '', name: '', size: b.size, volumeL: b.sizeMl / 1000, date: entry.date, note: b.note, entryKey: entry.key }));
    });
    if (parts.length < 2 || parts.length > 26) continue;
    const named = parts.every((p, n) => p.tag && !parts.some((q, m) => m < n && same(q.tag, p.tag)));
    const found = {
      parts: parts.map((p, n) => (named ? { ...p, name: partName(p.note, p.tag) } : { ...p, tag: String.fromCharCode(65 + n) })).sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true })),
      bottleKeys: group.map((r) => r.bottles.key),
      named,
    };
    if (named) return found;
    first ??= found;
  }
  return first;
}

/** Whether a batch looks to have been split, and how. Null when it wasn't racked into several vessels at once. */
export function findSplit(entries: ImportEntry[], racked: Set<string>): ImportSplit | null {
  const filled = vesselsFilled(entries, racked);
  if (!filled) return null;
  const { parts, bottleKeys, named } = filled;
  const at = parts.map((p) => p.date).sort()[0];
  const vessels = bottlingsOf(entries).filter(({ bottles }) => bottleKeys.includes(bottles.key));

  const before: ImportEntry[] = [];
  const later: { key: string; entry: ImportEntry; to: string[] }[] = [];
  for (const entry of entries) {
    // Bottles go by their own notes: one evening can bottle two of the parts.
    const pieces: { key: string; entry: ImportEntry; to: string[] }[] = [];
    if (entry.bottles) {
      for (const b of entry.bottles.filter((x) => !bottleKeys.includes(x.key))) {
        const to = named ? partsNamed(`${entry.note}\n${b.note}`, parts).slice(0, 1) : [];
        const piece = pieces.find((x) => x.to[0] === to[0]);
        if (piece) piece.entry.bottles!.push(b);
        else pieces.push({ key: `${entry.key}/${b.key}`, entry: { ...entry, bottles: [b] }, to });
      }
    } else pieces.push({ key: entry.key, entry, to: named ? partsNamed(textOf(entry), parts) : [] });
    for (const piece of pieces) {
      if (entry.date < at || (entry.date === at && !piece.to.length)) before.push(piece.entry);
      else later.push(piece);
    }
  }

  const after = later.map((x): ImportSorted => {
    if (x.to.length) return { ...x, why: 'named' };
    const then = later.filter((y) => y.entry.date === x.entry.date && y.to.length);
    const like = then.filter((y) => y.entry.kind === x.entry.kind).flatMap((y) => y.to);
    const rest = parts.filter((p) => !like.includes(p.key));
    if (parts.length > 2 && rest.length === 1) return { ...x, to: [rest[0].key], why: 'rest' };
    // A vessel filled later than the first counts too, such as for a photo of it.
    const beside = new Set([...then.flatMap((y) => y.to), ...(named ? parts.filter((p) => p.date === x.entry.date && p.date > at).map((p) => p.key) : [])]);
    if (beside.size === 1) return { ...x, to: [...beside], why: 'minute' };
    // Not on the day of the split, when they were all being worked on.
    const day = x.entry.date.slice(0, 10);
    const thatDay = new Set(day === at.slice(0, 10) ? [] : later.filter((y) => y.entry.date.slice(0, 10) === day).flatMap((y) => y.to));
    if (thatDay.size === 1) return { ...x, to: [...thatDay], why: 'day' };
    // Bottles came out of one vessel; anything else could be about them all.
    return { ...x, to: x.entry.bottles ? [parts[0].key] : parts.map((p) => p.key), why: 'unsaid' };
  });

  const bare = (b: ImportBottles): ImportBottles => ({ ...b, note: '' });
  return { at, parts, named, before, after, bottleKeys, racking: { ...vessels[0].entry, date: at, note: '', bottles: vessels.map((v) => bare(v.bottles)) } };
}

/** The entries of a batch's timeline, set apart by its split: what came after, the racking into its vessels, and what came before. */
export function timelineOfSplit(entries: ImportEntry[], split: ImportSplit): { after: ImportEntry[]; racked: ImportEntry[]; before: ImportEntry[] } {
  const later = new Set(split.after.map((x) => x.entry.key));
  const isRacking = (e: ImportEntry) => !!e.bottles?.some((b) => split.bottleKeys.includes(b.key));
  const rest = entries.filter((e) => !isRacking(e));
  return { after: rest.filter((e) => later.has(e.key)), racked: entries.filter(isRacking), before: rest.filter((e) => !later.has(e.key)) };
}

/** The parts an entry goes to: as moved, or as suggested. */
export const goesTo = (x: ImportSorted, picks: SplitPicks): string[] => picks.moved.get(x.key) ?? x.to;

/** What a part will be called. */
export const nameOfPart = (part: ImportPart, picks: SplitPicks, batchName: string): string => picks.names.get(part.key) ?? (part.name || `${batchName.trim()} ${part.tag}`);

/** An entry with its amount shared out, for an addition to several parts. */
function shareOfEntry(entry: ImportEntry, share: number): ImportEntry {
  const n = entry.ingredient ? parseNum(entry.ingredient.quantity) : null;
  return n == null || share === 1 ? entry : { ...entry, ingredient: { ...entry.ingredient!, quantity: String(Math.round(n * share * 100) / 100) } };
}

/** The lines kept, with only what these entries put in. */
function linesOf(lines: ImportLine[], entries: ImportEntry[]): ImportLine[] {
  const byKey = new Map(entries.map((e) => [e.key, e]));
  return lines.flatMap((l) => {
    const mine = l.entryKeys.filter((k) => byKey.has(k));
    return mine.length ? [{ ...l, quantity: addQuantities(mine.map((k) => byKey.get(k)!.ingredient?.quantity ?? '')), entryKeys: mine, dates: mine.map((k) => byKey.get(k)!.date) }] : [];
  });
}

/** The split that's switched on, if any. */
export const splitOf = (plan: ImportPlan, choices: Pick<ImportChoices, 'split'>): ImportSplit | null => (plan.split && choices.split?.on ? plan.split : null);

/**
 * The batches a plan becomes: one, or when it's split, the batch as it was up to then followed by each
 * part. The parts share that history and its ingredients (their share), as splitting in the app does.
 */
export function buildImports(plan: ImportPlan, choices: ImportChoices, library: LibraryIngredient[], nowIso: string, newId: () => string): ImportRecords[] {
  const split = splitOf(plan, choices);
  if (!split) return [buildImport(plan, choices, library, nowIso, newId)];
  const picks = choices.split!;
  const racked = new Set([...choices.racked, ...split.bottleKeys]);
  const kept = (entries: ImportEntry[]) => entries.filter((e) => choices.entryKeys.has(e.key));

  const before = kept(split.before);
  const own = [...before, ...kept([split.racking])];
  const wasAt = stageFor(before, racked, plan.done).status;
  // Planned ingredients that were never logged stay with the batch.
  const planned = choices.lines.filter((l) => !l.entryKeys.length);
  const whole = buildImport({ ...plan, entries: own, reminders: [] }, { ...choices, racked, status: 'split', lines: [...linesOf(choices.lines, before), ...planned] }, library, nowIso, newId);
  whole.batch.statusBeforeSplit = wasAt;
  whole.batch.splitAt = split.at;

  const share = shares(split.parts);
  const parts = split.parts.map((part, i) => {
    const mine = split.after.flatMap((x) => {
      const to = goesTo(x, picks);
      if (!to.includes(part.key) || !choices.entryKeys.has(x.entry.key)) return [];
      const all = split.parts.reduce((sum, p, n) => sum + (to.includes(p.key) ? share[n] : 0), 0);
      return [shareOfEntry(x.entry, share[i] / all)];
    });
    const noted: ImportEntry[] = part.note && choices.entryKeys.has(part.entryKey) ? [{ key: part.key, date: part.date, kind: 'note', value: null, note: part.note }] : [];
    const entries = [...noted, ...mine].sort((a, b) => a.date.localeCompare(b.date));
    // A few milliseconds after the batch's own records, so each part's keep their order.
    const now = new Date(Date.parse(nowIso) + (i + 1) * 500).toISOString();
    return buildImport(
      { ...plan, entries, notes: '' },
      {
        ...choices,
        name: nameOfPart(part, picks, choices.name),
        racked,
        status: stageFor([...before, ...mine], racked, plan.done).status,
        volumeL: childVolume({ volumeL: choices.volumeL }, split.parts, share[i], part.volumeL),
        entryKeys: new Set(entries.map((e) => e.key)),
        lines: linesOf(choices.lines, mine),
      },
      library,
      now,
      newId,
      { ...whole, lines: whole.batch.ingredients.map((l) => scaleLine(l, share[i])), at: split.at },
    );
  });
  return [whole, ...parts];
}
