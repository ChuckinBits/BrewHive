// A batch's ingredients, grouped under a divider for each stage they go in.
// Used two ways:
// - In the batch form, each ingredient opens the ingredient sheet to edit it.
// - On the batch page, ingredients for the current stage can be tapped to log
//   them on the timeline; ones already logged show when they went in.

import { useEffect, useId, useState, type ReactNode } from 'react';
import { categoriesOf, currencyOf, ingredients, useFeature, useQuery, useSettings } from '../db/store.ts';
import { costOf, fmtMoney } from '../lib/cost.ts';
import { INGREDIENT_STAGES, INGREDIENT_UNITS, unitLabel, type BatchEvent, type Dose, type IngredientCost, type IngredientLine, type IngredientStage, type LibraryIngredient } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { fmtDateShort, fmtDateTime, newId, parseNum } from '../lib/format.ts';
import { categoryOf, filterIngredients } from '../lib/library.ts';
import { groupRepeats, type LineGroup } from '../lib/groupLines.ts';
import { groupByStage, ingredientStageLabel, joinAmount, splitAmount } from '../lib/stages.ts';
import { CategoryChips, IngredientForm } from '../screens/Ingredients.tsx';
import { averageCost, fmtAmount, needFor, type Ledger } from '../lib/stock.ts';
import { doseWhen, doseWith, type Dose as ScheduledDose } from '../lib/nutrients.ts';
import { doseAmount, doseFromTotal, doseTotal } from '../lib/dose.ts';
import { useStock } from '../lib/useStock.ts';
import { StockCard } from './StockCard.tsx';
import { Field, Sheet } from './ui.tsx';

interface EditableProps {
  lines: IngredientLine[];
  /** Lines shared with the batch this one was split from: shown, not opened. */
  shared?: ReadonlySet<string>;
  onEdit: (line: IngredientLine) => void;
}

/** A batch's nutrient schedule, for the rows of its doses. */
export interface DoseSchedule {
  doses: ScheduledDose[];
  /** Still being given: the doses say when they're due, and their row starts open while any are left. */
  going: boolean;
  /** Under the doses: which schedule it is, and Change or Remove it. */
  foot: ReactNode;
  /** Fermaid O on the TOSNA schedule, which its row says. */
  tosna: boolean;
}

/** A dosed ingredient's additions by dose number, then any that aren't part of the schedule. */
function byDose(lines: IngredientLine[], doseOf: (line: IngredientLine) => ScheduledDose | undefined): { line: IngredientLine; n: number }[] {
  const doses = lines.flatMap((line) => { const d = doseOf(line); return d ? [{ line, n: d.index + 1 }] : []; }).sort((a, b) => a.n - b.n);
  const last = doses.at(-1)?.n ?? 0;
  return [...doses, ...lines.filter((l) => !doseOf(l)).map((line, i) => ({ line, n: last + i + 1 }))];
}

/**
 * A stage's rows. An ingredient added more than once is one row with its total, folded until tapped;
 * open, it lists each addition. `row` draws a line, and `part` says which addition it is in a group.
 */
function StageRows({ lines, added, row, status, note, schedule }: {
  lines: IngredientLine[];
  added?: Map<string, BatchEvent>;
  row: (line: IngredientLine, part?: { n: number; of: number }) => ReactNode;
  /** On the right of a grouped row, such as "1 of 4 added". */
  status?: (group: LineGroup<IngredientLine>) => ReactNode;
  /** Beside its number of additions, such as Short. */
  note?: (group: LineGroup<IngredientLine>) => ReactNode;
  schedule?: DoseSchedule | null;
}) {
  // Rows tapped open or closed; the rest are closed, except nutrient doses still to give.
  const [tapped, setTapped] = useState<ReadonlyMap<string, boolean>>(new Map());
  const doseOf = (line: IngredientLine) => (schedule ? doseWith(schedule.doses, line.id) : undefined);
  // The schedule's own line goes under the row its last dose is in.
  const lastDose = schedule?.doses.at(-1)?.parts.at(-1)?.line.id;
  const id = useId();
  return (
    <ul className="staged-list">
      {groupRepeats(lines, added).map((g, i) => {
        const foot = schedule?.going && g.lines.some((l) => l.id === lastDose) ? schedule.foot : null;
        if (g.lines.length === 1)
          return (
            <li key={g.lines[0].id}>
              {row(g.lines[0])}
              {foot}
            </li>
          );
        const doses = g.lines.flatMap((l) => doseOf(l) ?? []);
        const isOpen = tapped.get(g.key) ?? (!!schedule?.going && doses.some((d) => d.parts.some((p) => !p.logged && g.lines.includes(p.line))));
        const done = added != null && g.lines.every((l) => added.has(l.id));
        return (
          <li key={g.key}>
            <button type="button" className={`staged-row staged-group${done ? ' staged-row-done' : ''}`} aria-expanded={isOpen} aria-controls={isOpen ? `${id}-${i}` : undefined} onClick={() => setTapped(new Map(tapped).set(g.key, !isOpen))}>
              <span className={`fold-chevron${isOpen ? ' open' : ''}`} aria-hidden="true">
                <Icon name="chevron" size={16} />
              </span>
              <span className="staged-group-name">
                <span className="staged-name">{g.name}</span>
                <span className="staged-group-count">
                  {g.lines.length} {doses.length === g.lines.length ? 'doses' : 'additions'}
                  {isOpen && doses.length > 0 && schedule?.going && schedule.tosna && ' · TOSNA'}
                  {note?.(g)}
                </span>
              </span>
              <span className="muted">{g.total}</span>
              {status?.(g)}
            </button>
            {isOpen && (
              <ul className="staged-list staged-parts" id={`${id}-${i}`} aria-label={`${g.name} additions`}>
                {(doses.length ? byDose(g.lines, doseOf) : g.lines.map((line, n) => ({ line, n: n + 1 }))).map(({ line, n }) => (
                  <li key={line.id}>{row(line, { n, of: g.lines.length })}</li>
                ))}
              </ul>
            )}
            {isOpen && foot}
          </li>
        );
      })}
    </ul>
  );
}

/** A row's name and amount. In a group the name is on the row above, so it's the addition's number instead. */
function RowText({ line, part, dose }: { line: IngredientLine; part?: { n: number }; dose?: ScheduledDose }) {
  // A dose still to give says when.
  const when = dose && !dose.logged && <span className={dose.state === 'due' ? 'staged-when staged-when-due' : 'staged-when'}>{doseWhen(dose)}</span>;
  if (!part)
    return (
      <>
        {when ? (
          <span className="staged-group-name">
            <span className="staged-name">{line.name}</span>
            {when}
          </span>
        ) : (
          <span className="staged-name">{line.name}</span>
        )}
        <span className="muted">{line.amount}</span>
      </>
    );
  return (
    <>
      <span className="staged-part">{part.n}</span>
      <span className="staged-part-amount">
        {line.amount}
        {when}
      </span>
    </>
  );
}

/** In the batch form: every ingredient opens for editing. */
export function EditableIngredients({ lines, onEdit, shared }: EditableProps) {
  return (
    <div className="staged-ingredients">
      {groupByStage(lines).map((group) => (
        <section key={group.stage} aria-label={`${ingredientStageLabel(group.stage)} ingredients`}>
          <h3 className="stage-divider">{ingredientStageLabel(group.stage)} ingredients</h3>
          <StageRows
            lines={group.lines}
            row={(line, part) =>
              shared?.has(line.id) ? (
                <div className="staged-row">
                  <RowText line={line} part={part} />
                  <span className="staged-shared">Shared</span>
                </div>
              ) : (
                <button type="button" className="staged-row" onClick={() => onEdit(line)} aria-label={part ? `${line.name}, addition ${part.n} of ${part.of}, ${line.amount}` : undefined}>
                  <RowText line={line} part={part} />
                  <span className="staged-action staged-action-quiet">
                    <Icon name="edit" size={18} />
                  </span>
                </button>
              )
            }
          />
        </section>
      ))}
    </div>
  );
}

interface LoggableProps {
  lines: IngredientLine[];
  /** The stage the batch is at, marked Now: its ingredients, and any earlier stage's, can be logged. Null for a planned batch. */
  current: IngredientStage | null;
  /**
   * The latest stage whose ingredients can be logged, when it isn't `current`: a planned batch logs
   * its Primary ingredients (the must, nutrients, then the yeast) before it moves to Primary.
   */
  logUpTo?: IngredientStage | null;
  /** The timeline entry that logged each ingredient, by line id. */
  added: Map<string, BatchEvent>;
  onLog: (line: IngredientLine) => void;
  /** Moves the batch on to a later stage, from the button on that stage's ingredients. Omitted where it can't move (archived). */
  onMoveTo?: (stage: IngredientStage) => void;
  /** False hides the + Add buttons (the Hide Add setting); the list and its ✓ dates stay. */
  canAdd?: boolean;
  /** Stock against what an unlogged line needs, for tracked ingredients: Have, Short or Out. */
  stockFor?: (line: IngredientLine) => StockNote | null;
  /** Its nutrient schedule, if it has one: the doses among these ingredients. */
  schedule?: DoseSchedule | null;
}

export interface StockNote {
  kind: 'enough' | 'short' | 'out';
  text: string;
}

function StockTag({ note }: { note: StockNote | null | undefined }) {
  if (!note) return null;
  return <span className={`stock-tag stock-tag-${note.kind}`}>{note.text}</span>;
}

/** ✓ and the date it went in. */
function AddedOn({ date }: { date: string }) {
  return (
    <span className="staged-action staged-action-done" aria-label={`Added ${fmtDateShort(date)}`}>
      <Icon name="check" size={16} />
      {fmtDateShort(date)}
    </span>
  );
}

/** Read-only, as on a recipe: grouped by stage, nothing to tap. */
export function IngredientsByStage({ lines }: { lines: IngredientLine[] }) {
  return <LoggableIngredients lines={lines} current={null} added={new Map()} onLog={() => {}} />;
}

const STAGE_INDEX: Record<IngredientStage, number> = { primary: 0, secondary: 1, aging: 2, bottling: 3 };
/** Whether a stage's ingredients can be logged: the batch's current stage or an earlier one. */
export function stageReached(stage: IngredientStage, current: IngredientStage | null): boolean {
  return current != null && STAGE_INDEX[stage] <= STAGE_INDEX[current];
}

/** Whether any ingredient is left to log: not logged yet, in a stage the batch has reached. */
export function anyToLog(lines: IngredientLine[], current: IngredientStage | null, added: Map<string, BatchEvent>): boolean {
  return lines.some((line) => line.name.trim() !== '' && !added.has(line.id) && stageReached(line.stage ?? 'primary', current));
}

const MOVE_LABEL: Record<IngredientStage, string> = { primary: 'Primary', secondary: 'Secondary', aging: 'Aging', bottling: 'Bottled' };

/**
 * On the batch page: ingredients for the current stage, or any earlier one, can be tapped to log
 * them on the timeline. The next stage that has ingredients offers to move the batch on to it.
 */
export function LoggableIngredients({ lines, current, logUpTo = current, added, onLog, onMoveTo, canAdd = true, stockFor, schedule }: LoggableProps) {
  const doseOf = (line: IngredientLine) => (schedule?.going ? doseWith(schedule.doses, line.id) : undefined);
  const groups = groupByStage(lines);
  const reached = (stage: IngredientStage) => stageReached(stage, current);
  const next = onMoveTo ? groups.find((g) => !reached(g.stage))?.stage : undefined;
  return (
    <div className="staged-ingredients">
      {groups.map((group) => {
        const isCurrent = group.stage === current;
        const canLog = canAdd && stageReached(group.stage, logUpTo);
        return (
          <section key={group.stage} aria-label={`${ingredientStageLabel(group.stage)} ingredients`}>
            <h3 className={isCurrent ? 'stage-divider stage-divider-current' : 'stage-divider'}>
              {ingredientStageLabel(group.stage)} ingredients
              {isCurrent && <span className="stage-now">Now</span>}
              {group.stage === next && onMoveTo && (
                <button type="button" className="btn btn-small stage-move" onClick={() => onMoveTo(group.stage)}>
                  Move to {MOVE_LABEL[group.stage]}
                </button>
              )}
            </h3>
            <StageRows
              lines={group.lines}
              added={added}
              schedule={schedule}
              status={(g) => {
                const dates = g.lines.flatMap((l) => added.get(l.id)?.date ?? []).sort();
                if (dates.length === g.lines.length) return <AddedOn date={dates[dates.length - 1]} />;
                return canLog || dates.length > 0 ? (
                  <span className="staged-group-progress">
                    {dates.length} of {g.lines.length} added
                  </span>
                ) : null;
              }}
              note={(g) => {
                const notes = g.lines.flatMap((l) => (added.has(l.id) ? [] : (stockFor?.(l) ?? [])));
                return <StockTag note={notes.find((n) => n.kind === 'out') ?? notes.find((n) => n.kind === 'short')} />;
              }}
              row={(line, part) => {
                const entry = added.get(line.id);
                if (entry)
                  return (
                    <div className="staged-row staged-row-done">
                      <RowText line={line} part={part} />
                      <AddedOn date={entry.date} />
                    </div>
                  );
                if (canLog)
                  return (
                    <button type="button" className="staged-row staged-row-open" onClick={() => onLog(line)} aria-label={`Log ${line.name} as added${part ? `, addition ${part.n} of ${part.of}` : ''}${doseOf(line) ? `. ${doseWhen(doseOf(line)!)}` : ''}`}>
                      <RowText line={line} part={part} dose={doseOf(line)} />
                      <StockTag note={stockFor?.(line)} />
                      <span className="staged-action staged-action-add">
                        <Icon name="plus" size={16} />
                        Add
                      </span>
                    </button>
                  );
                return (
                  <div className="staged-row">
                    <RowText line={line} part={part} dose={doseOf(line)} />
                    <StockTag note={stockFor?.(line)} />
                  </div>
                );
              }}
            />
          </section>
        );
      })}
    </div>
  );
}

/** What the ingredient fields hold: the same for a batch's ingredient and a timeline entry. */
export interface IngredientValue {
  name: string;
  quantity: string;
  unit: string;
  amount: string;
  ingredientId?: string;
  /** Dosed by concentration: quantity and unit are the total in grams, or empty without a volume. */
  dose?: Dose;
}

/**
 * The ingredient fields: pick from your ingredients (or type a new one, with "Save to my ingredients"),
 * quantity and unit, and the cost hint. Returns the fields, the "Your ingredients" sheet to render
 * outside the form, and `commit`, which saves a new name to the library if asked and gives the value.
 */
/** One row of a short list: an ingredient from your library, or a usual one by name, not saved yet. */
export interface QuickItem {
  name: string;
  item?: LibraryIngredient;
  /** On the right: how much is on hand, or the batch it was last used in. */
  detail?: string;
  /** Greyed: still pickable, but not what usually goes here. */
  muted?: boolean;
  /** What picking it sets: the usual amount, and the unit (a usual one's unit, when it isn't saved). */
  quantity?: string;
  unit?: string;
  /** For a usual one: the category it's saved under when the entry is logged. */
  category?: string;
}
export interface QuickGroup {
  label?: string;
  items: QuickItem[];
}

export function useIngredientFields(
  /** newCategory: a usual ingredient not in your library yet, saved to it under this category when logged. */
  start: { name: string; amount: string; quantity?: string; unit?: string; ingredientId?: string; newCategory?: string; dose?: Dose } | null,
  defaultUnit: string,
  costHint = true,
  /** The shopping list: "Item" in place of "Ingredient", and a typed name that isn't an ingredient is fine as it is. */
  /** quick: a short list shown first, with "Other ingredient…" for the full picker. */
  // volumeL: the batch's or recipe's volume, to offer a dose in mg/L (null: no volume yet; undefined: not offered).
  options: { label?: string; placeholder?: string; anything?: boolean; quick?: QuickGroup[]; volumeL?: number | null; volumeLabel?: string } = {},
) {
  // Costs switched off: no "About $12" under the amount.
  const costsOn = useFeature('costs');
  costHint = costHint && costsOn;
  const initial = start ? splitAmount({ id: '', name: start.name, amount: start.amount, quantity: start.quantity, unit: start.unit }) : { quantity: '', unit: defaultUnit };
  const [name, setName] = useState(start?.name ?? '');
  const [quantity, setQuantity] = useState(start?.dose ? start.dose.quantity : initial.quantity);
  const [unit, setUnit] = useState<string>(start?.dose ? start.dose.unit : initial.unit);
  // A dose in mg/L: the quantity is the dose, and the total in grams follows the volume, or is typed.
  const dosing = unit === 'mg/L';
  // A saved total is worked out again from the volume; kept only when there's no volume to work from.
  const [totalTyped, setTotalTyped] = useState<string | null>(start?.dose && start.quantity?.trim() && !doseTotal(start.dose.quantity, options.volumeL) ? start.quantity : null);
  const total = dosing ? (totalTyped?.trim() ? totalTyped : doseTotal(quantity, options.volumeL)) : '';
  const changeQuantity = (v: string) => {
    setQuantity(v);
    setTotalTyped(null);
  };
  const changeUnit = (u: string) => {
    setUnit(u);
    setTotalTyped(null);
  };
  const changeTotal = (v: string) => {
    setTotalTyped(v);
    const d = doseFromTotal(v, options.volumeL);
    if (d) setQuantity(d);
  };
  // What it comes to, for stock and costs: the total in grams for a dose.
  const usedQuantity = dosing ? total : quantity;
  const usedUnit = dosing ? 'g' : unit;
  const formId = useId();

  // The ingredient library: pick from it, or save a new name to it.
  const settings = useSettings();
  const categories = categoriesOf(settings);
  const library = useQuery(() => ingredients.list()) ?? [];
  const [linkedId, setLinkedId] = useState(start?.ingredientId);
  const [picking, setPicking] = useState(false);
  const [pickCategory, setPickCategory] = useState<string | null>(null);
  // "Save as new ingredient" opens the full New ingredient form on top, then picks what it saved.
  const [creating, setCreating] = useState(false);
  // "Edit <ingredient>" opens the picked ingredient's page on top: stock, purchases, price, details.
  const [editingItem, setEditingItem] = useState(false);
  const stockView = useStock();
  // The library item this name is: the one picked, or one with exactly this name.
  const match =
    library.find((i) => i.id === linkedId && i.name.trim().toLowerCase() === name.trim().toLowerCase()) ??
    library.find((i) => i.name.trim().toLowerCase() === name.trim().toLowerCase());
  const isNew = name.trim() !== '' && !match;
  // The cost hint's price: the stock average when it has one, otherwise the ingredient's price.
  const hintLedger = match ? stockView?.ledgers.get(match.id) : undefined;
  const stockCostHint = hintLedger ? averageCost(hintLedger) : null;
  const hintCost = stockCostHint ?? match?.cost ?? null;
  // A name already picked from the list shows the whole list again, to switch to another.
  const suggestions = filterIngredients(library, match ? '' : name, pickCategory, categories);
  // The short list, until "Other ingredient…" or typing a name that isn't on it.
  const quick = (options.quick ?? []).filter((g) => g.items.length > 0);
  const [full, setFull] = useState(false);
  const typedName = name.trim().toLowerCase();
  const onQuick = quick.some((g) => g.items.some((q) => q.name.toLowerCase() === typedName));
  const showQuick = quick.length > 0 && !full && (typedName === '' || !!match || onQuick);
  // A usual one picked from the short list that isn't in your library yet: saved to it when logged.
  const [unsaved, setUnsaved] = useState<{ name: string; category: string; unit: string } | null>(
    start?.newCategory && !start.ingredientId ? { name: start.name, category: start.newCategory, unit: initial.unit } : null,
  );
  const pickQuick = (q: QuickItem) => {
    if (q.item) pick(q.item);
    else {
      setName(q.name);
      setLinkedId(undefined);
      if (q.category) setUnsaved({ name: q.name, category: q.category, unit: q.unit ?? unit });
      setPicking(false);
    }
    if (q.unit != null) setUnit(q.unit);
    if (q.quantity != null) setQuantity(q.quantity);
    setTotalTyped(null);
  };

  const pick = (item: LibraryIngredient) => {
    setName(item.name);
    setLinkedId(item.id);
    // Its default unit, unless this already has an amount in another unit.
    if (!quantity.trim() || !start) setUnit(item.defaultUnit);
    setPicking(false);
  };
  // Keep a unit from an older entry selectable even if it is not in the usual list. A dose in mg/L where there's a volume to work from.
  const offered =
    options.volumeL !== undefined ? [INGREDIENT_UNITS[0], ...[...INGREDIENT_UNITS.slice(1), { id: 'mg/L', name: 'mg/L' }].sort((a, b) => a.name.localeCompare(b.name))] : INGREDIENT_UNITS;
  const units = offered.some((u) => u.id === unit) ? offered : [...offered, { id: unit, name: unit }];

  const commit = async (): Promise<IngredientValue> => {
    let ingredientId = match?.id;
    // Saved before your ingredients have loaded here: look the name up now.
    const now = match ? null : (await ingredients.list()).find((i) => (i.id === linkedId || !linkedId) && i.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null;
    if (now) ingredientId = now.id;
    else if (!match && unsaved && unsaved.name.toLowerCase() === name.trim().toLowerCase()) {
      const saved = await ingredients.save({ name: unsaved.name, category: unsaved.category, defaultUnit: unsaved.unit, notes: '' });
      ingredientId = saved.id;
      setLinkedId(saved.id);
      setUnsaved(null);
    }
    const finalName = match ? match.name : (now?.name ?? name.trim());
    if (dosing) {
      const dose: Dose = { quantity: quantity.trim(), unit: 'mg/L' };
      return { name: finalName, quantity: total.trim(), unit: 'g', amount: doseAmount(dose, total), dose, ...(ingredientId ? { ingredientId } : {}) };
    }
    return { name: finalName, quantity: quantity.trim(), unit, amount: joinAmount(quantity, unit), ...(ingredientId ? { ingredientId } : {}) };
  };

  const fields = (
    <>
      <Field label={options.label ?? 'Ingredient'}>
        <input
          type="text"
          value={name}
          placeholder={options.placeholder ?? 'Wildflower honey'}
          autoFocus={!start}
          autoComplete="off"
          role="combobox"
          aria-expanded={picking}
          aria-controls={`${formId}-list`}
          aria-describedby={match?.notes && !picking ? `${formId}-note` : undefined}
          onFocus={() => setPicking(true)}
          onClick={() => setPicking(true)}
          onChange={(e) => {
            setName(e.target.value);
            setPicking(true);
          }}
        />
      </Field>
      {/* The picked ingredient's note: what it is and what it does, right when it's being added. */}
      {match?.notes && !picking && (
        <p className="ingredient-note" id={`${formId}-note`}>
          <Icon name="info" size={16} />
          <span>{match.notes}</span>
        </p>
      )}
      {match && !picking && <PickedActions item={match} ledger={stockView?.ledgers.get(match.id)} onEdit={() => setEditingItem(true)} />}
      {picking && showQuick && (
        <div className="picker">
          <ul className="picker-list" id={`${formId}-list`} role="listbox" aria-label={options.label ?? 'Ingredient'}>
            {quick.map((g, gi) => [
              g.label ? (
                <li key={`g${gi}`} role="presentation" className="picker-group">
                  {g.label}
                </li>
              ) : null,
              ...g.items.map((q) => (
                <li key={`${gi}-${q.item?.id ?? q.name}`} role="option" aria-selected={q.name.toLowerCase() === typedName}>
                  <button type="button" className={q.muted ? 'picker-row picker-row-muted' : 'picker-row'} onClick={() => pickQuick(q)}>
                    <span className="library-name">{q.name}</span>
                    {q.detail && <span className="muted">{q.detail}</span>}
                  </button>
                </li>
              )),
            ])}
          </ul>
          <div className="picker-foot">
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setFull(true)}>
              <Icon name="list" size={18} />
              Other ingredient…
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setPicking(false)}>
              Close list
            </button>
          </div>
        </div>
      )}
      {picking && !showQuick && (
        <div className="picker">
          <CategoryChips categories={categories} value={pickCategory} onChange={setPickCategory} />
          <ul className="picker-list" id={`${formId}-list`} role="listbox" aria-label="Your ingredients">
            {suggestions.map((item) => (
              <li key={item.id} role="option" aria-selected={item.id === match?.id}>
                <button type="button" className="picker-row" onClick={() => pick(item)}>
                  <span className="library-name">{item.name}</span>
                  <span className="muted">{categoryOf(item, categories).label}</span>
                </button>
              </li>
            ))}
            {suggestions.length === 0 && <li className="muted picker-empty">{name.trim() ? (options.anything ? `"${name.trim()}" isn't one of your ingredients. It's added as written.` : `No ingredient called "${name.trim()}" yet.`) : 'No ingredients here yet.'}</li>}
          </ul>
          <div className="picker-foot">
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setCreating(true)}>
              <Icon name="plus" size={18} />
              {isNew ? `Save "${name.trim()}" as a new ingredient` : 'New ingredient'}
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setPicking(false)}>
              Close list
            </button>
          </div>
        </div>
      )}
      <div className="form-pair">
        <Field label={dosing ? 'Dose' : 'Quantity'}>
          <input type="text" inputMode="decimal" value={quantity} placeholder={dosing ? '20' : '3'} onChange={(e) => changeQuantity(e.target.value)} />
        </Field>
        <Field label="Unit">
          <select value={unit} onChange={(e) => changeUnit(e.target.value)}>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {unitLabel(u)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {dosing && (
        <Field
          label="Total (g)"
          hint={
            options.volumeL != null && options.volumeL > 0
              ? `What ${quantity.trim() ? `${quantity.trim()} mg/L` : 'the dose'} comes to in ${options.volumeLabel ?? 'this volume'}. Change either one and the other follows.`
              : "Worked out once there's a volume."
          }
        >
          <input name="dose-total" type="text" inputMode="decimal" value={total} placeholder={options.volumeL ? '0.08' : ''} disabled={!(options.volumeL != null && options.volumeL > 0)} onChange={(e) => changeTotal(e.target.value)} />
        </Field>
      )}
      {costHint && hintCost && usedQuantity.trim() !== '' && (
        <p className="field-hint">
          {costOf(parseNum(usedQuantity) ?? 0, usedUnit, hintCost) != null
            ? `About ${fmtMoney(costOf(parseNum(usedQuantity) ?? 0, usedUnit, hintCost) as number, currencyOf(settings))} at ${stockCostHint ? 'the average price of your stock' : 'your price'} for ${match?.name}.`
            : `Its ${stockCostHint ? 'stock is' : 'cost is'} in ${hintCost.unit || 'a count'}, so this amount isn't priced.`}
        </p>
      )}
    </>
  );
  const sheet = creating ? (
    <Sheet title="New ingredient" onClose={() => setCreating(false)}>
      <IngredientForm
        item={null}
        all={library}
        categories={categories}
        startCategory={pickCategory ?? undefined}
        startName={isNew ? name.trim() : ''}
        startUnit={unit}
        onDone={(saved) => {
          setCreating(false);
          if (saved) pick(saved);
        }}
      />
    </Sheet>
  ) : null;
  // More than is on hand: a warning, not a stop (stock stops at none until a purchase is added).
  const pickedLedger = match ? stockView?.ledgers.get(match.id) : undefined;
  const typed = parseNum(usedQuantity);
  const need = pickedLedger && typed != null && typed > 0 ? needFor(pickedLedger, typed, usedUnit) : null;
  const stockWarning =
    pickedLedger && need && (need.kind === 'short' || need.kind === 'out') ? (
      <p className="stock-warning" role="status">
        <Icon name="info" size={16} />
        <span>
          {need.kind === 'out'
            ? `You have no ${match!.name} on hand.`
            : `You have ${fmtAmount(pickedLedger.onHand, pickedLedger.unit)} on hand, ${fmtAmount(need.short, pickedLedger.unit)} short.`}{' '}
          Stock stops at 0 until you add a purchase.
        </span>
      </p>
    ) : null;
  const editSheet =
    editingItem && match ? (
      <Sheet title={match.name} onClose={() => setEditingItem(false)}>
        <StockCard item={match} linkBatches={false} />
        <IngredientForm
          key={match.id}
          item={match}
          all={library}
          categories={categories}
          onDone={(saved) => {
            setEditingItem(false);
            // Renamed: this line follows it.
            if (saved) {
              setName(saved.name);
              setLinkedId(saved.id);
              // A new default unit, while no amount is typed yet.
              if (saved.defaultUnit !== match.defaultUnit && !quantity.trim()) setUnit(saved.defaultUnit);
            }
          }}
        />
      </Sheet>
    ) : null;
  // quantity and unit: what it comes to (a dose's total in grams); dose: the dose, when dosed.
  return { fields, stockWarning, sheet: sheet ?? editSheet, name, commit, match, quantity: usedQuantity, unit: usedUnit, units, dose: dosing ? ({ quantity: quantity.trim(), unit: 'mg/L' } as Dose) : undefined };
}

/** Under a picked ingredient: how much is on hand, when it's tracked, and a way to its page. */
function PickedActions({ item, ledger, onEdit }: { item: LibraryIngredient; ledger: Ledger | undefined; onEdit: () => void }) {
  return (
    <div className="picked-actions">
      {ledger && (
        <span className={`stock-amount stock-${ledger.status}`}>
          {fmtAmount(ledger.onHand, ledger.unit)} on hand
          {ledger.status !== 'ok' && <span className={`stock-pill stock-pill-${ledger.status}`}>{ledger.status === 'low' ? 'Low' : 'Out'}</span>}
        </span>
      )}
      <button type="button" className="btn btn-quiet btn-small" onClick={onEdit}>
        <Icon name="edit" size={18} />
        Edit {item.name}
      </button>
    </div>
  );
}

/** "Nov 3, 2:15 PM" for one timeline entry, or "the 2 timeline entries". */
export function loggedLabel(logged: BatchEvent[]): string {
  return logged.length === 1 ? `the timeline entry (${fmtDateTime(logged[0].date)})` : `the ${logged.length} timeline entries`;
}

interface SheetProps {
  /** The ingredient being edited, or null to add one. */
  line: IngredientLine | null;
  /** The stage a new ingredient starts in. */
  defaultStage: IngredientStage;
  /** The unit a new ingredient starts with. */
  defaultUnit: string;
  /** Timeline entries that logged this ingredient, offered to update along with it. */
  logged?: BatchEvent[];
  /** Whether those entries were already set to follow (from an earlier edit before saving). */
  syncLogged?: boolean;
  /** Batches: ask what was paid for it, starting from the line's price or your ingredients' price. */
  pricePaid?: boolean;
  /** The batch's or recipe's volume, to offer a dose in mg/L (null: none yet). */
  volumeL?: number | null;
  volumeLabel?: string;
  onSave: (line: IngredientLine, syncLogged: boolean) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}

/** Adds or edits one ingredient: what it is, how much, and which stage it goes in. */
export function IngredientSheet({ line, defaultStage, defaultUnit, logged = [], syncLogged = true, pricePaid = false, volumeL, volumeLabel, onSave, onRemove, onClose }: SheetProps) {
  // A batch's sheet shows the price paid instead of the library price hint.
  const ingredient = useIngredientFields(line, defaultUnit, !pricePaid, { volumeL, volumeLabel });
  const settings = useSettings();
  const currency = currencyOf(settings);
  const costsOn = useFeature('costs');
  const match = ingredient.match;
  // Tracked and bought with a price: the batch is priced from stock unless a price is typed in for it.
  const stockView = useStock();
  const stockLedger = match ? stockView?.ledgers.get(match.id) : undefined;
  const stockPrice = pricePaid && stockLedger ? averageCost(stockLedger) : null;
  const [fromStock, setFromStock] = useState(!line?.ownPrice);
  const usingStock = !!stockPrice && fromStock;
  // Tracked, with its own price (or stock with no price): whether this batch's amount comes out of stock.
  const offerTakeFromStock = pricePaid && !!stockLedger && !usingStock;
  const [takeFromStock, setTakeFromStock] = useState(!line?.notFromStock);

  // Price paid: starts from the price saved with the line, or else your ingredients' price,
  // and follows the picked ingredient until it's typed in.
  // (Your ingredients load a moment later, so a line's own price doesn't wait for them.)
  const startCost = (line?.cost && (!match || line.ingredientId === match.id) && (line.ownPrice || !stockPrice) ? line.cost : null) ?? stockPrice ?? match?.cost ?? null;
  const [price, setPrice] = useState(startCost ? String(startCost.price) : '');
  const [costQty, setCostQty] = useState(startCost ? String(startCost.quantity) : '');
  const [costUnit, setCostUnit] = useState(startCost?.unit ?? ingredient.unit);
  const [priceTouched, setPriceTouched] = useState(false);
  useEffect(() => {
    if (priceTouched) return;
    setPrice(startCost ? String(startCost.price) : '');
    setCostQty(startCost ? String(startCost.quantity) : '');
    setCostUnit(startCost?.unit ?? ingredient.unit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match?.id, match?.cost?.price, match?.cost?.quantity, match?.cost?.unit, stockPrice?.price, stockPrice?.unit]);
  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setPriceTouched(true);
    setter(v);
  };
  const priceValue = parseNum(price.replace(/[^0-9.,/ -]/g, ''));
  // An empty amount means "for this much": the quantity above.
  const qtyValue = costQty.trim() === '' ? parseNum(ingredient.quantity) : parseNum(costQty);
  const paidCost: IngredientCost | null = priceValue != null && priceValue >= 0 && qtyValue != null && qtyValue > 0 ? { price: priceValue, quantity: qtyValue, unit: costTypedUnit() } : null;
  function costTypedUnit() {
    return costQty.trim() === '' ? ingredient.unit : costUnit;
  }
  const sameCost = (a: IngredientCost | null | undefined, b: IngredientCost | null) => (a ?? null) === b || (!!a && !!b && a.price === b.price && a.quantity === b.quantity && a.unit === b.unit);
  // "Also update the price in your ingredients": off by default, on when it has no price yet.
  const offerUpdate = pricePaid && !stockPrice && !!match && !!paidCost && !sameCost(match.cost, paidCost);
  const [updateLibrary, setUpdateLibrary] = useState<boolean | null>(null);
  const updating = offerUpdate && (updateLibrary ?? !match?.cost);
  const lineQty = parseNum(ingredient.quantity);
  const lineCost = paidCost && lineQty != null ? costOf(lineQty, ingredient.unit, paidCost) : null;
  const stockLineCost = stockPrice && lineQty != null ? costOf(lineQty, ingredient.unit, stockPrice) : null;
  const [stage, setStage] = useState<IngredientStage>(line?.stage ?? (line ? 'primary' : defaultStage));
  const [sync, setSync] = useState(syncLogged);
  const [error, setError] = useState('');

  const save = async () => {
    if (!ingredient.name.trim()) return setError('Enter the ingredient, such as Wildflower honey.');
    if (pricePaid && !usingStock && price.trim() && !paidCost) return setError('Enter the price and how much it was for, such as 24.99 for 12 lb.');
    if (stockPrice && !fromStock && !paidCost) return setError('Enter what you paid for this batch, or use the price from your stock.');
    const value = await ingredient.commit();
    // Batches save the price paid. Recipes keep a line's price unless it's now another ingredient.
    // Priced from stock: no price of its own (the batch saves the usual fallback). Typed in: kept, and marked as this batch's own.
    const cost = usingStock ? undefined : pricePaid ? (paidCost ?? undefined) : line?.cost && line.ingredientId === value.ingredientId ? line.cost : undefined;
    const ownPrice = !!stockPrice && !fromStock;
    const notFromStock = offerTakeFromStock && !takeFromStock;
    if (updating && match && paidCost) await ingredients.save({ ...match, cost: paidCost });
    onSave({ id: line?.id ?? newId(), ...value, stage, ...(cost ? { cost } : {}), ...(ownPrice ? { ownPrice } : {}), ...(notFromStock ? { notFromStock } : {}) }, logged.length > 0 && sync);
    onClose();
  };

  return (
    <Sheet title={line ? 'Edit ingredient' : 'Add ingredient'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {ingredient.fields}
        {!(offerTakeFromStock && !takeFromStock) && ingredient.stockWarning}
        <Field label="Stage" hint="What stage this ingredient goes in.">
          <select value={stage} onChange={(e) => setStage(e.target.value as IngredientStage)}>
            {INGREDIENT_STAGES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        {costsOn && stockPrice && (
          <label className="check-field">
            <input name="from-stock" type="checkbox" checked={fromStock} onChange={(e) => setFromStock(e.target.checked)} />
            <span>
              Use the price from your stock ({fmtMoney(stockPrice.price, currency)} / {stockPrice.unit || 'each'}
              {stockLineCost != null ? ` = ${fmtMoney(stockLineCost, currency)} in this batch` : ''})
            </span>
          </label>
        )}
        {costsOn && pricePaid && !usingStock && (
          <fieldset className="cost-fields">
            <legend className="field-label">{stockPrice ? 'Price paid for this batch' : 'Price paid (optional)'}</legend>
            <div className="cost-row">
              <Field label={`Price (${currency})`}>
                <input type="text" inputMode="decimal" value={price} placeholder="24.99" onChange={(e) => touch(setPrice)(e.target.value)} />
              </Field>
              <span className="cost-for">for</span>
              <Field label="Amount">
                <input type="text" inputMode="decimal" value={costQty} placeholder={ingredient.quantity.trim() || '12'} onChange={(e) => touch(setCostQty)(e.target.value)} />
              </Field>
              <Field label="Unit">
                <select value={costQty.trim() === '' ? ingredient.unit : costUnit} onChange={(e) => touch(setCostUnit)(e.target.value)}>
                  {ingredient.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.id || 'count'}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="field-hint">
              {lineCost != null
                ? `= ${fmtMoney(lineCost, currency)} in this batch.`
                : paidCost
                  ? `Its price is in ${paidCost.unit || 'a count'}, so this amount isn't priced.`
                  : 'What you paid and how much it was for.'}
            </p>
            {offerUpdate && (
              <label className="check-field">
                <input name="update-price" type="checkbox" checked={updating} onChange={(e) => setUpdateLibrary(e.target.checked)} />
                Also update the price in your ingredients
              </label>
            )}
          </fieldset>
        )}
        {offerTakeFromStock && (
          <label className="check-field">
            <input name="take-from-stock" type="checkbox" checked={takeFromStock} onChange={(e) => setTakeFromStock(e.target.checked)} />
            <span>
              Take it out of your stock ({fmtAmount(stockLedger.onHand, stockLedger.unit)} on hand). Untick if you bought it just for this batch.
            </span>
          </label>
        )}
        {logged.length > 0 && (
          <label className="check-field">
            <input name="update-logged" type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />
            Also update {loggedLabel(logged)}
          </label>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {line ? 'Save ingredient' : 'Add ingredient'}
        </button>
        {line && (
          <button
            type="button"
            className="btn btn-danger-quiet btn-block"
            onClick={() => {
              onRemove(line.id);
              onClose();
            }}
          >
            <Icon name="trash" size={20} />
            Remove ingredient
          </button>
        )}
      </form>
      {ingredient.sheet}
    </Sheet>
  );
}
