// The ingredient library (More → Ingredients): what you use, by category, with
// a default unit for each. Picked from when adding ingredients to a recipe or batch.

import { toleranceOf, usualSugar } from '../lib/fruit.ts';
import { useEffect, useRef, useState } from 'react';
import { ConfirmSheet, Fab, Field, Segmented, Sheet, TopBar, toast } from '../components/ui.tsx';
import { batches, categoriesOf, currencyOf, findUnusedIngredients, ingredients, recipes, removeUnusedIngredients, restoreStarterIngredients, saveSettings, useFeature, useQuery, useSettings } from '../db/store.ts';
import { INGREDIENT_UNITS, NITROGEN_NEEDS, unitLabel, type IngredientCategory, type IngredientCost, type LibraryIngredient, type NitrogenNeed } from '../db/types.ts';
import { categoryIcon, categoryOf, filterIngredients, lineIsIngredient, moveItem, sortCategories } from '../lib/library.ts';
import { CategoryIcon } from '../icons/CategoryIcon.tsx';
import { CATEGORY_ICONS } from '../icons/categoryIcons.ts';
import { fmtMoney, pricePer, unitsCompatible } from '../lib/cost.ts';
import { parseNum } from '../lib/format.ts';
import { Icon } from '../icons/Icon.tsx';
import { newId, plural } from '../lib/format.ts';
import { Link, goBack } from '../lib/router.tsx';
import { useStock } from '../lib/useStock.ts';
import { averageCost, fmtAmount, type Ledger, type StockStatus } from '../lib/stock.ts';
import { YeastStatsLink } from './Statistics.tsx';
import { StockCard } from '../components/StockCard.tsx';

/**
 * "$2.08 / lb" when it has a cost (per its default unit if that converts), otherwise its default unit.
 * A tracked ingredient with a priced purchase shows its average instead: "$3.83 / oz avg".
 */
function priceLabel(item: LibraryIngredient, currency: string | null, ledger?: Ledger): string {
  // Costs switched off: just the unit it's measured in.
  if (currency == null) return item.defaultUnit || 'count';
  if (ledger?.average != null) return `${fmtMoney(ledger.average, currency)} / ${ledger.unit || 'each'} avg`;
  if (!item.cost) return item.defaultUnit || 'count';
  const unit = unitsCompatible(item.defaultUnit, item.cost.unit) ? item.defaultUnit : item.cost.unit;
  const per = pricePer(unit, item.cost);
  return per == null ? item.defaultUnit || 'count' : `${fmtMoney(per, currency)} / ${unit || 'each'}`;
}

export function CategoryChips({
  categories,
  value,
  onChange,
  counts,
}: {
  categories: IngredientCategory[];
  value: string | null;
  onChange: (id: string | null) => void;
  counts?: Map<string, number>;
}) {
  // Only categories that have ingredients get a chip (plus the selected one), so the row stays short.
  const shown = counts ? categories.filter((c) => (counts.get(c.id) ?? 0) > 0 || c.id === value) : categories;
  return (
    <div className="chips chips-scroll" role="group" aria-label="Category">
      <button type="button" className={value == null ? 'chip chip-on' : 'chip'} aria-pressed={value == null} onClick={() => onChange(null)}>
        All
      </button>
      {shown.map((c) => (
        <button key={c.id} type="button" className={value === c.id ? 'chip chip-on' : 'chip'} aria-pressed={value === c.id} onClick={() => onChange(value === c.id ? null : c.id)}>
          {c.label}
          {counts && <span className="chip-count">{counts.get(c.id) ?? 0}</span>}
        </button>
      ))}
    </div>
  );
}

// The list's search, category chip and scroll position, kept while the app is open, so opening an
// ingredient and coming back (or saving it) returns to the same place in the list.
const listState = { search: '', category: null as string | null, stock: null as StockStatus | 'tracked' | null, scrollY: 0 };

/** On hand for a tracked ingredient, marked when low or out; "Not tracked" otherwise. */
function StockAmount({ ledger }: { ledger?: Ledger }) {
  if (!ledger) return <span className="stock-amount stock-untracked">Not tracked</span>;
  return (
    <span className={`stock-amount stock-${ledger.status}`}>
      {fmtAmount(ledger.onHand, ledger.unit)}
      {ledger.status !== 'ok' && <span className={`stock-pill stock-pill-${ledger.status}`}>{ledger.status === 'low' ? 'Low' : 'Out'}</span>}
    </span>
  );
}

export function IngredientsScreen() {
  const settings = useSettings();
  const categories = categoriesOf(settings);
  const loaded = useQuery(() => ingredients.list());
  const all = loaded ?? [];
  const [search, setSearchState] = useState(listState.search);
  const [category, setCategoryState] = useState<string | null>(
    // A category removed since then falls back to All.
    listState.category && categories.some((c) => c.id === listState.category) ? listState.category : null,
  );
  const [managing, setManaging] = useState(false);
  // Remove unused ingredients: how many, while its confirmation is open.
  const [pruning, setPruning] = useState<number | null>(null);
  const stockView = useStock();
  const ledgers = stockView?.ledgers ?? new Map<string, Ledger>();
  const anyTracked = !!stockView?.anyTracked;
  const costs = useFeature('costs');
  const priceIn = costs ? currencyOf(settings) : null;
  const [stockFilter, setStockFilterState] = useState(listState.stock);
  const setStockFilter = (value: typeof listState.stock) => {
    listState.stock = value;
    setStockFilterState(value);
  };
  const setSearch = (value: string) => {
    listState.search = value;
    setSearchState(value);
  };
  const setCategory = (value: string | null) => {
    listState.category = value;
    setCategoryState(value);
  };

  // Back to where the list was, once it has loaded (after the app's scroll to the top on each page).
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !loaded) return;
    restored.current = true;
    const y = listState.scrollY;
    if (y > 0) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [loaded]);
  useEffect(() => {
    const remember = () => {
      listState.scrollY = window.scrollY;
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, []);

  const counts = new Map<string, number>();
  for (const item of all) counts.set(categoryOf(item, categories).id, (counts.get(categoryOf(item, categories).id) ?? 0) + 1);
  // Stock filter: In stock is tracked and not out; Low and Out by their status.
  const stockMatch = (item: LibraryIngredient) => {
    const ledger = ledgers.get(item.id);
    if (!anyTracked || stockFilter == null) return true;
    if (!ledger) return false;
    return stockFilter === 'tracked' ? ledger.status !== 'out' : ledger.status === stockFilter;
  };
  const stockCounts = { tracked: 0, low: 0, out: 0 };
  for (const ledger of ledgers.values()) {
    if (ledger.status !== 'out') stockCounts.tracked++;
    if (ledger.status === 'low') stockCounts.low++;
    if (ledger.status === 'out') stockCounts.out++;
  }
  const shown = filterIngredients(all, search, category, categories).filter(stockMatch);

  return (
    <>
      <TopBar title="Ingredients" back="/more">
        <button type="button" className="btn btn-small" onClick={() => setManaging(true)}>
          Categories
        </button>
      </TopBar>
      <p className="muted page-intro">The ingredients you use, picked from when you add ingredients to a recipe or batch.</p>
      <input name="search" type="search" className="search" placeholder="Search ingredients" aria-label="Search ingredients" value={search} onChange={(e) => setSearch(e.target.value)} />
      <CategoryChips categories={categories} value={category} onChange={setCategory} counts={counts} />
      {anyTracked && (
        <div className="chips chips-scroll" role="group" aria-label="Stock">
          {(
            [
              [null, 'Any stock', null],
              ['tracked', 'In stock', stockCounts.tracked],
              ['low', 'Low', stockCounts.low],
              ['out', 'Out', stockCounts.out],
            ] as const
          ).map(([value, label, n]) => (
            <button key={label} type="button" className={stockFilter === value ? 'chip chip-on' : 'chip'} aria-pressed={stockFilter === value} onClick={() => setStockFilter(stockFilter === value ? null : value)}>
              {label}
              {n != null && <span className="chip-count">{n}</span>}
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <p className="muted list-empty">{all.length === 0 ? 'No ingredients yet.' : stockFilter ? 'No ingredients with that stock.' : 'No ingredients match.'}</p>
      ) : (
        categories
          .filter((c) => category == null || c.id === category)
          .map((c) => {
            const items = shown.filter((i) => categoryOf(i, categories).id === c.id);
            if (items.length === 0) return null;
            return (
              <section key={c.id} aria-label={c.label}>
                <h3 className="stage-divider category-divider">
                  <CategoryIcon id={categoryIcon(c)} className="category-icon" />
                  {c.label}
                </h3>
                <ul className="library-list">
                  {items.map((item) => (
                    <li key={item.id}>
                      <Link to={`/ingredients/${item.id}`} className="library-row">
                        {anyTracked ? (
                          <>
                            <span className="library-text">
                              <span className="library-name">{item.name}</span>
                              <span className="muted">{priceLabel(item, priceIn, ledgers.get(item.id))}</span>
                            </span>
                            <StockAmount ledger={ledgers.get(item.id)} />
                          </>
                        ) : (
                          <>
                            <span className="library-name">{item.name}</span>
                            <span className="muted">{priceLabel(item, priceIn)}</span>
                          </>
                        )}
                        <Icon name="chevron" size={18} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
      )}

      <div className="button-row button-row-center">
        <button
          type="button"
          className="btn btn-quiet btn-small"
          onClick={async () => {
            const count = await restoreStarterIngredients();
            toast(count === 0 ? 'All starter ingredients are already in your list' : `${plural(count, 'starter ingredient')} restored`);
          }}
        >
          Restore starter ingredients
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-small"
          onClick={async () => {
            const unused = await findUnusedIngredients();
            if (unused.length === 0) toast('No unused ingredients to remove');
            else setPruning(unused.length);
          }}
        >
          Remove unused ingredients
        </button>
      </div>
      {pruning != null && (
        <ConfirmSheet
          title={`Remove ${plural(pruning, 'unused ingredient')}?`}
          message="Removes the starter ingredients you haven't used in a recipe, batch or timeline entry, and haven't given a price, stock, note or other change. Ingredients you added yourself stay. Restore starter ingredients brings them back."
          confirmLabel="Remove"
          onClose={() => setPruning(null)}
          onConfirm={async () => {
            const count = await removeUnusedIngredients();
            setPruning(null);
            toast(`${plural(count, 'ingredient')} removed`);
          }}
        />
      )}

      <Fab to={category ? `/ingredients/new?category=${category}` : '/ingredients/new'} label="Add ingredient" />
      {managing && <CategoriesSheet categories={categories} counts={counts} onClose={() => setManaging(false)} />}
    </>
  );
}

/** Rename, add, remove and reorder categories. Removing one moves its ingredients to Other. */
function CategoriesSheet({ categories, counts, onClose }: { categories: IngredientCategory[]; counts: Map<string, number>; onClose: () => void }) {
  const [list, setList] = useState(categories);
  const [added, setAdded] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  // The category whose icon is being picked.
  const [picking, setPicking] = useState<IngredientCategory | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const sorted = sortCategories(list).every((c, i) => c.id === list[i].id);

  // While dragging, the row goes where the pointer is: after every other row whose middle is above it.
  // Listened for on the window, because moving the row in the page drops the handle's pointer capture.
  useEffect(() => {
    if (!dragging) return;
    let edge = 0;
    let timer = 0;
    // Near the top or bottom of the sheet, keep scrolling so the row can go anywhere in a long list.
    const scroller = listRef.current?.closest('.sheet-body') as HTMLElement | null;
    const autoScroll = () => {
      if (scroller && edge) scroller.scrollTop += edge;
      timer = edge ? window.setTimeout(autoScroll, 16) : 0;
    };
    const move = (e: PointerEvent) => {
      e.preventDefault();
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        edge = e.clientY < box.top + 48 ? -8 : e.clientY > box.bottom - 48 ? 8 : 0;
        if (edge && !timer) autoScroll();
      }
      const rows = Array.from(listRef.current?.children ?? []) as HTMLElement[];
      setList((current) => {
        const from = current.findIndex((c) => c.id === dragging);
        let to = 0;
        rows.forEach((row, i) => {
          if (i === from) return;
          const box = row.getBoundingClientRect();
          if (box.top + box.height / 2 < e.clientY) to++;
        });
        return moveItem(current, from, to);
      });
    };
    const stop = () => setDragging(null);
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [dragging]);

  const save = async () => {
    const cleaned = list.map((c) => ({ ...c, label: c.label.trim() || categories.find((o) => o.id === c.id)?.label || 'Category' }));
    await saveSettings({ ingredientCategories: cleaned });
    // Ingredients in a removed category move to Other.
    const kept = new Set(cleaned.map((c) => c.id));
    for (const item of await ingredients.list()) if (!kept.has(item.category)) await ingredients.save({ ...item, category: 'other' });
    toast('Categories saved');
    onClose();
  };
  return (
    <Sheet title="Categories" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="category-edit-head">
          <span className="field-hint">Drag ≡ to reorder. This order is used for the chips and the list.</span>
          <button type="button" className="btn btn-small" disabled={sorted} onClick={() => setList(sortCategories(list))}>
            Sort A–Z
          </button>
        </div>
        <ul className="category-edit" ref={listRef}>
          {list.map((c, i) => (
            <li key={c.id} className={dragging === c.id ? 'dragging' : undefined}>
              <button
                type="button"
                className="icon-btn drag-handle"
                aria-label={`Reorder ${c.label}. Drag, or use the up and down arrow keys.`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  setDragging(c.id);
                }}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                  if (!step) return;
                  e.preventDefault();
                  setList(moveItem(list, i, i + step));
                  // Keep focus on the handle as the row moves.
                  const target = e.currentTarget;
                  requestAnimationFrame(() => target.focus());
                }}
              >
                <Icon name="grip" size={18} />
              </button>
              <button
                type="button"
                className={categoryIcon(c) ? 'category-icon-btn' : 'category-icon-btn category-icon-none'}
                aria-label={categoryIcon(c) ? `Icon for ${c.label}: ${iconLabel(categoryIcon(c))}. Change it` : `Choose an icon for ${c.label}`}
                onClick={() => setPicking(c)}
              >
                {categoryIcon(c) ? <CategoryIcon id={categoryIcon(c)} size={22} strokeWidth={1.75} /> : <Icon name="plus" size={18} />}
              </button>
              <input name="category-name" type="text" aria-label={`Name of ${c.label}`} value={c.label} onChange={(e) => setList(list.map((x) => (x.id === c.id ? { ...x, label: e.target.value } : x)))} />
              {c.id !== 'other' && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Remove ${c.label}`}
                  title={counts.get(c.id) ? `Its ${plural(counts.get(c.id) ?? 0, 'ingredient')} move to Other` : undefined}
                  onClick={() => setList(list.filter((x) => x.id !== c.id))}
                >
                  <Icon name="trash" size={18} />
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="unit-input">
          <input name="new-category" type="text" aria-label="New category" placeholder="New category" value={added} onChange={(e) => setAdded(e.target.value)} />
          <button
            type="button"
            className="btn btn-small"
            disabled={!added.trim()}
            onClick={() => {
              setList([...list.filter((c) => c.id !== 'other'), { id: newId(), label: added.trim(), icon: '' }, ...list.filter((c) => c.id === 'other')]);
              setAdded('');
            }}
          >
            Add
          </button>
        </div>
        <p className="field-hint">Removing a category moves its ingredients to Other.</p>
        <button type="submit" className="btn btn-primary btn-block">
          Save categories
        </button>
      </form>
      {picking && (
        <IconPickerSheet
          category={picking}
          onPick={(icon) => {
            setList(list.map((x) => (x.id === picking.id ? { ...x, icon } : x)));
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </Sheet>
  );
}

const iconLabel = (id: string | null) => CATEGORY_ICONS.find((i) => i.id === id)?.label ?? '';

/** Picks a category's icon from all of them, or None. */
function IconPickerSheet({ category, onPick, onClose }: { category: IngredientCategory; onPick: (icon: string) => void; onClose: () => void }) {
  const current = categoryIcon(category);
  return (
    <Sheet title={`Icon for ${category.label.trim() || 'this category'}`} onClose={onClose}>
      <div className="icon-pick-grid" role="group" aria-label="Icons">
        <button type="button" className={current ? 'icon-pick' : 'icon-pick icon-pick-on'} aria-pressed={!current} onClick={() => onPick('')}>
          None
        </button>
        {CATEGORY_ICONS.map((icon) => (
          <button
            key={icon.id}
            type="button"
            className={current === icon.id ? 'icon-pick icon-pick-on' : 'icon-pick'}
            aria-pressed={current === icon.id}
            aria-label={icon.label}
            title={icon.label}
            onClick={() => onPick(icon.id)}
          >
            <CategoryIcon id={icon.id} size={24} strokeWidth={1.75} />
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export function IngredientFormScreen({ id, category }: { id?: string; category?: string }) {
  const settings = useSettings();
  const categories = categoriesOf(settings);
  const loaded = useQuery(async () => ({ item: id ? ((await ingredients.get(id)) ?? null) : null, all: await ingredients.list() }), [id]);
  if (!loaded) return <TopBar title="Ingredient" back="/ingredients" />;
  if (id && !loaded.item) {
    return (
      <>
        <TopBar title="Ingredient" back="/ingredients" />
        <p className="notice">This ingredient was deleted.</p>
      </>
    );
  }
  return <IngredientForm key={id ?? 'new'} item={loaded.item} all={loaded.all} categories={categories} startCategory={category} />;
}

interface FormProps {
  item: LibraryIngredient | null;
  all: LibraryIngredient[];
  categories: IngredientCategory[];
  startCategory?: string;
  /** For a new ingredient: the name and default unit to start with. */
  startName?: string;
  startUnit?: string;
  /** In a sheet: called when saved (with the saved ingredient), instead of going back to the Ingredients screen. No Delete there. */
  onDone?: (saved?: LibraryIngredient) => void;
}

export function IngredientForm({ item, all, categories, startCategory, startName, startUnit, onDone }: FormProps) {
  // Saved or deleted on its own page: back to where it was opened from (the list, a batch, the shopping list).
  const done = (saved?: LibraryIngredient) => (onDone ? onDone(saved) : goBack('/ingredients'));
  const [name, setName] = useState(item?.name ?? startName ?? '');
  const [category, setCategory] = useState(item?.category ?? (startCategory && categories.some((c) => c.id === startCategory) ? startCategory : 'other'));
  const [defaultUnit, setDefaultUnit] = useState(item?.defaultUnit ?? startUnit ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  // Yeasts: how much nitrogen it needs, for nutrient schedules.
  const [nitrogenNeed, setNitrogenNeed] = useState<NitrogenNeed>(item?.nitrogenNeed ?? 'medium');
  // Yeasts: where it usually stops. Empty follows what its notes say.
  const [tolerance, setTolerance] = useState(() => String((item && toleranceOf(item)) ?? ''));
  // Fruit and juice: its sugar, in % of its weight or in °Brix. The usual for its name until it's changed.
  const [ownSugar, setOwnSugar] = useState<string | null>(item?.sugar != null ? String(item.sugar) : null);
  const usual = usualSugar(name, category);
  const sugary = category === 'fruit' || category === 'juice';
  const sugarText = ownSugar ?? (usual ? String(usual.sugar) : '');
  // Cost, as bought: price for an amount. Optional.
  const [price, setPrice] = useState(item?.cost ? String(item.cost.price) : '');
  const [costQty, setCostQty] = useState(item?.cost ? String(item.cost.quantity) : '1');
  const [costUnit, setCostUnit] = useState(item?.cost?.unit ?? item?.defaultUnit ?? startUnit ?? '');
  const settings = useSettings();
  const currency = currencyOf(settings);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  // Tracked with a price: that's its price, shown in place of the Cost fields.
  const stockLedger = useStock(true)?.ledgers.get(item?.id ?? '');
  const costs = useFeature('costs');
  const stockPrice = stockLedger ? averageCost(stockLedger) : null;
  const units = INGREDIENT_UNITS.some((u) => u.id === defaultUnit) ? INGREDIENT_UNITS : [...INGREDIENT_UNITS, { id: defaultUnit, name: defaultUnit }];
  const duplicate = all.find((other) => other.id !== item?.id && other.name.trim().toLowerCase() === name.trim().toLowerCase());

  const usedIn = useQuery(async () => {
    if (!item) return { recipes: [], batches: [] };
    return {
      recipes: (await recipes.list()).filter((r) => r.ingredients.some((l) => lineIsIngredient(l, item))),
      batches: (await batches.list()).filter((b) => b.ingredients.some((l) => lineIsIngredient(l, item))),
    };
  }, [item?.id, item?.name]);

  const priceValue = parseNum(price.replace(/[^0-9.,-]/g, ''));
  const qtyValue = parseNum(costQty);
  const cost: IngredientCost | null = priceValue != null && qtyValue != null && qtyValue > 0 ? { price: priceValue, quantity: qtyValue, unit: costUnit } : null;
  // "= $2.08 per lb": per the default unit when it converts, otherwise per the unit it was bought in.
  const perUnit = cost ? (unitsCompatible(defaultUnit, cost.unit) ? defaultUnit : cost.unit) : '';
  const per = cost ? pricePer(perUnit, cost) : null;

  const save = async () => {
    if (!name.trim()) return setError('Enter the ingredient, such as Orange blossom honey.');
    if (duplicate) return setError(`${duplicate.name} is already in your ingredients.`);
    if (price.trim() && !cost) return setError('Enter the price and how much it was for, such as 24.99 for 12 lb.');
    const toleranceTyped = parseNum(tolerance.replace('%', ''));
    if (category === 'yeast' && tolerance.trim() && !(toleranceTyped != null && toleranceTyped > 0 && toleranceTyped <= 25)) return setError('Enter the alcohol tolerance as a percentage up to 25, such as 14.');
    const sugarTyped = parseNum(sugarText.replace('%', ''));
    if (sugary && sugarText.trim() && !(sugarTyped != null && sugarTyped >= 0 && sugarTyped <= 90)) return setError(category === 'fruit' ? 'Enter the sugar as a percentage up to 90, such as 10.' : 'Enter the °Brix, up to 90, such as 11.5.');
    // Only what differs from the usual is kept, so better figures reach the ones you never changed.
    const said = category === 'yeast' ? toleranceOf({ category, notes: notes.trim() }) : null;
    const newTolerance = category === 'yeast' && toleranceTyped != null && toleranceTyped !== said ? toleranceTyped : undefined;
    const newSugar = sugary && sugarTyped != null && sugarTyped !== usual?.sugar ? sugarTyped : undefined;
    // Saving with nothing changed leaves it as it was, so a starter still counts as never edited.
    const same = (a: IngredientCost | null | undefined, b: IngredientCost | null) =>
      (a ?? null) === b || (!!a && !!b && a.price === b.price && a.quantity === b.quantity && a.unit === b.unit);
    if (item && item.name === name.trim() && item.category === category && item.defaultUnit === defaultUnit && item.notes === notes.trim() && same(item.cost, cost) && (category !== 'yeast' || (item.nitrogenNeed ?? 'medium') === nitrogenNeed) && item.tolerance === newTolerance && item.sugar === newSugar) {
      toast('Ingredient saved');
      return done(item);
    }
    const saved = await ingredients.save({ ...(item ?? {}), name: name.trim(), category, defaultUnit, notes: notes.trim(), cost, nitrogenNeed: category === 'yeast' ? nitrogenNeed : undefined, tolerance: newTolerance, sugar: newSugar });
    toast(item ? 'Ingredient saved' : 'Added to your ingredients');
    done(saved);
  };

  return (
    <>
      {!onDone && <TopBar title={item ? item.name : 'New ingredient'} back="/ingredients" />}
      {item?.category === 'yeast' && !onDone && <YeastStatsLink item={item} />}
      {item && !onDone && <StockCard item={item} />}
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name">
          <input type="text" value={name} placeholder="Orange blossom honey" autoFocus={!item} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="form-pair">
          <Field label="Category">
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Default unit" hint="Filled in when you add it.">
            <select value={defaultUnit} onChange={(e) => setDefaultUnit(e.target.value)}>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {unitLabel(u)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {!costs ? null : stockPrice ? (
          // Bought with a price: what it costs comes from its purchases, so there's one price.
          <div className="cost-fields cost-from-stock">
            <span className="field-label">Price</span>
            <p>
              <strong>
                {fmtMoney(stockPrice.price, currency)} / {stockPrice.unit || 'each'}
              </strong>{' '}
              the average of your purchases
            </p>
            <p className="field-hint">Used for batch and recipe costs. It changes with each purchase you add above.</p>
          </div>
        ) : (
          <fieldset className="cost-fields">
            <legend className="field-label">Cost (optional)</legend>
            <div className="cost-row">
              <Field label={`Price (${currency})`}>
                <input type="text" inputMode="decimal" value={price} placeholder="24.99" onChange={(e) => setPrice(e.target.value)} />
              </Field>
              <span className="cost-for">for</span>
              <Field label="Amount">
                <input type="text" inputMode="decimal" value={costQty} placeholder="12" onChange={(e) => setCostQty(e.target.value)} />
              </Field>
              <Field label="Unit">
                <select value={costUnit} onChange={(e) => setCostUnit(e.target.value)}>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.id || 'count'}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="field-hint">
              {per != null ? `= ${fmtMoney(per, currency)} per ${perUnit || 'one'}. Used for batch and recipe costs.` : 'What you paid and how much it was for. Used for batch and recipe costs.'}
            </p>
          </fieldset>
        )}
        {sugary && (
          <Field
            label={category === 'fruit' ? 'Sugar (% of its weight)' : 'Sugar (°Brix)'}
            hint={
              usual
                ? `Used to work out gravity and ABV. ${usual.sugar}${category === 'fruit' ? '%' : ''} is usual for ${name.trim()}; riper fruit has more.`
                : category === 'fruit'
                  ? 'Used to work out gravity and ABV. Fresh fruit is mostly 4 to 15% sugar.'
                  : "Used to work out gravity and ABV. It's often on the label; a concentrate is about 65 to 70."
            }
          >
            <input name="sugar" type="text" inputMode="decimal" placeholder={category === 'fruit' ? '10' : '11.5'} value={sugarText} onChange={(e) => setOwnSugar(e.target.value)} />
          </Field>
        )}
        {category === 'yeast' && (
          <Field label="Alcohol tolerance (% ABV)" hint="Where it usually stops, from the maker's data sheet. Tells you whether a batch should finish dry or sweet.">
            <input name="tolerance" type="text" inputMode="decimal" placeholder="14" value={tolerance} onChange={(e) => setTolerance(e.target.value)} />
          </Field>
        )}
        {category === 'yeast' && (
          <div className="field">
            <span className="field-label">Nitrogen need</span>
            <Segmented label="Nitrogen need" value={nitrogenNeed} onChange={setNitrogenNeed} options={NITROGEN_NEEDS} />
            <span className="field-hint">From the maker's data sheet. Sets how much Fermaid-O a TOSNA nutrient schedule uses; medium if you don't know.</span>
          </div>
        )}
        <Field label="Notes">
          <textarea rows={4} value={notes} placeholder="Where you buy it, how you use it" onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {item ? 'Save ingredient' : onDone ? 'Save new ingredient' : 'Add ingredient'}
        </button>
      </form>

      {item && usedIn && !onDone && (
        <section className="card used-in">
          <h2>Used in</h2>
          {usedIn.recipes.length + usedIn.batches.length === 0 ? (
            <p className="muted">Not in any recipe or batch yet.</p>
          ) : (
            <ul className="library-list">
              {usedIn.recipes.map((r) => (
                <li key={r.id}>
                  <Link to={`/recipes/${r.id}`} className="library-row">
                    <span className="library-name">{r.name}</span>
                    <span className="muted">Recipe</span>
                    <Icon name="chevron" size={18} />
                  </Link>
                </li>
              ))}
              {usedIn.batches.map((b) => (
                <li key={b.id}>
                  <Link to={`/batches/${b.id}`} className="library-row">
                    <span className="library-name">{b.name}</span>
                    <span className="muted">Batch</span>
                    <Icon name="chevron" size={18} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {item && !onDone && (
        <div className="button-row">
          <button type="button" className="btn btn-danger-quiet" onClick={() => setDeleting(true)}>
            <Icon name="trash" size={20} />
            Delete
          </button>
        </div>
      )}
      {deleting && item && (
        <ConfirmSheet
          title="Delete this ingredient?"
          message={`${item.name} is removed from your ingredients. Recipes and batches that use it keep it as it is.`}
          confirmLabel="Delete"
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await ingredients.remove(item.id);
            toast('Ingredient deleted');
            done();
          }}
        />
      )}
    </>
  );
}
