// An ingredient's stock, on its page: how much is on hand, its average price, the low-stock level,
// and its history (purchases, counts and the batches that used it). Adding a purchase or a count is
// what starts tracking it.

import { useState, type ReactNode } from 'react';
import { ConfirmSheet, Field, Sheet, toast } from './ui.tsx';
import { currencyOf, shopping, stock, useFeature, useSettings } from '../db/store.ts';
import { INGREDIENT_UNITS, type LibraryIngredient, type StockEntry } from '../db/types.ts';
import { ingredients } from '../db/store.ts';
import { convert, fmtMoney } from '../lib/cost.ts';
import { fmtDateShort, nowLocal, parseNum } from '../lib/format.ts';
import { Link, useHere, withFrom } from '../lib/router.tsx';
import { fmtAmount, type Ledger, type StockRow } from '../lib/stock.ts';
import { useShopping } from '../lib/useShopping.ts';
import { useStock } from '../lib/useStock.ts';
import { AmazonDisclosure, AmazonLink, useAmazon } from './AmazonLinks.tsx';

type Editing = { kind: 'purchase' | 'count'; entry?: StockEntry } | null;

/** `linkBatches` off in a sheet over a form, where opening a batch would leave the form. */
export function StockCard({ item, linkBatches = true }: { item: LibraryIngredient; linkBatches?: boolean }) {
  const settings = useSettings();
  const currency = currencyOf(settings);
  const money = (n: number) => fmtMoney(n, currency);
  const view = useStock();
  const [editing, setEditing] = useState<Editing>(null);
  const [lowOpen, setLowOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const stockOn = useFeature('stock');
  const amazon = useAmazon();
  if (!view || !stockOn) return null;
  const ledger = view.ledgers.get(item.id);

  const buttons = (
    <div className="button-row stock-buttons">
      <button type="button" className="btn btn-primary" onClick={() => setEditing({ kind: 'purchase' })}>
        + Add purchase
      </button>
      <button type="button" className="btn" onClick={() => setEditing({ kind: 'count' })}>
        Count stock
      </button>
    </div>
  );

  const sheets = (
    <>
      {editing && <StockSheet item={item} ledger={ledger} kind={editing.kind} entry={editing.entry} onClose={() => setEditing(null)} />}
      {lowOpen && ledger && <LowStockSheet item={item} ledger={ledger} onClose={() => setLowOpen(false)} />}
    </>
  );

  if (!ledger) {
    return (
      <section className="card stock-card" aria-label="Stock">
        <h2>Stock</h2>
        <p className="muted">Not tracked. Add a purchase, or count what you have, to keep track of how much is on hand. Batches take off what they use as you log it.</p>
        {buttons}
        <OnShoppingList item={item} canLeave={linkBatches} />
        {sheets}
      </section>
    );
  }

  const low = item.lowStock;
  const facts = [
    ledger.average != null ? `${money(ledger.average)}/${ledger.unit || 'each'} average` : null,
    ledger.lastPrice != null && ledger.lastPrice !== ledger.average ? `last bought at ${money(ledger.lastPrice)}/${ledger.unit || 'each'}` : null,
  ].filter(Boolean);
  const rows = showAll ? ledger.rows : ledger.rows.slice(0, 8);

  return (
    <section className="card stock-card" aria-label="Stock">
      <h2>Stock</h2>
      <p className={`stock-big stock-${ledger.status}`}>
        {fmtAmount(ledger.onHand, ledger.unit)} on hand
        {ledger.status !== 'ok' && <span className={`stock-pill stock-pill-${ledger.status}`}>{ledger.status === 'low' ? 'Low' : 'Out'}</span>}
      </p>
      {facts.length > 0 && <p className="muted stock-facts">{facts.join(' · ')}</p>}
      <button type="button" className="link-button" onClick={() => setLowOpen(true)}>
        {low ? `Warn me under ${fmtAmount(low.quantity, low.unit)}` : 'Set a low-stock warning'}
      </button>
      {buttons}
      <OnShoppingList item={item} canLeave={linkBatches} />
      {amazon && ledger.status !== 'ok' && (
        <div className="amazon-row">
          <AmazonLink query={item.name} config={amazon} />
          <AmazonDisclosure />
        </div>
      )}
      <h3 className="stage-divider">History</h3>
      <ol className="stock-history">
        {rows.map((row) => (
          <HistoryRow key={row.kind === 'use' ? row.event.id : row.entry.id} row={row} ledger={ledger} money={money} linkBatches={linkBatches} onEdit={(entry) => setEditing({ kind: entry.kind, entry })} />
        ))}
      </ol>
      {ledger.rows.length > rows.length && (
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setShowAll(true)}>
          Show all {ledger.rows.length}
        </button>
      )}
      {sheets}
    </section>
  );
}

/** Whether it's on the shopping list (by itself, or added), with a way to add it when it isn't. */
function OnShoppingList({ item, canLeave }: { item: LibraryIngredient; canLeave: boolean }) {
  const view = useShopping();
  const here = useHere();
  const shoppingOn = useFeature('shopping');
  if (!view || !shoppingOn) return null;
  const listed = view.shown.some((n) => n.ingredientId === item.id) || view.items.some((i) => !i.done && i.ingredientId === item.id);
  if (listed)
    return canLeave ? (
      <Link to={withFrom('/shopping', here)} className="link-button stock-on-list">
        On your shopping list
      </Link>
    ) : (
      <p className="muted stock-on-list">On your shopping list</p>
    );
  return (
    <button
      type="button"
      className="link-button stock-on-list"
      onClick={async () => {
        await shopping.save({ kind: 'item', type: 'ingredient', name: item.name, ingredientId: item.id, equipmentId: null, quantity: null, unit: item.defaultUnit, note: '', done: false });
        toast(`${item.name} added to your shopping list`);
      }}
    >
      + Add to shopping list
    </button>
  );
}

function HistoryRow({ row, ledger, money, linkBatches, onEdit }: { row: StockRow; ledger: Ledger; money: (n: number) => string; linkBatches: boolean; onEdit: (entry: StockEntry) => void }) {
  const when = fmtDateShort(row.kind === 'use' ? row.event.date : row.entry.date);
  const now = `now ${fmtAmount(row.after, ledger.unit)}`;
  if (row.kind === 'use') {
    const what = `Used ${fmtAmount(row.quantity, row.unit)}`;
    const meta = row.counted
      ? [when, now, row.cost != null ? `cost ${money(row.cost)}` : null].filter(Boolean).join(' · ')
      : `${when} · not taken off: ${row.unit || 'a count'} doesn't convert to ${ledger.unit || 'a count'}`;
    return (
      <li className="stock-row stock-row-use">
        {row.batch && linkBatches ? (
          <Link to={`/batches/${row.batch.id}`} className="stock-row-main">
            <strong>
              {what} in {row.batch.name}
            </strong>
            <span className="muted">{meta}</span>
          </Link>
        ) : (
          <span className="stock-row-main">
            <strong>
              {what}
              {row.batch ? ` in ${row.batch.name}` : ''}
            </strong>
            <span className="muted">{meta}</span>
          </span>
        )}
      </li>
    );
  }
  const entry = row.entry;
  const title =
    entry.kind === 'purchase'
      ? `Bought ${fmtAmount(entry.quantity, entry.unit)}${entry.price != null ? ` · ${money(entry.price)}` : ''}`
      : `Counted ${fmtAmount(entry.quantity, entry.unit)}`;
  const meta = [when, entry.kind === 'count' ? `was ${fmtAmount(row.before, ledger.unit)}` : now, entry.kind === 'purchase' && row.average != null ? `average ${money(row.average)}/${ledger.unit || 'each'}` : null, entry.note || null]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className="stock-row">
      <button type="button" className="stock-row-main" onClick={() => onEdit(entry)}>
        <strong>{title}</strong>
        <span className="muted">{meta}</span>
      </button>
    </li>
  );
}

/** Add or change a purchase or a count. A purchase can have what was paid; both have a date and a note. */
export function StockSheet({
  item,
  ledger,
  kind,
  entry,
  start,
  title,
  extra,
  onClose,
  onSaved,
}: {
  item: LibraryIngredient;
  ledger?: Ledger;
  kind: 'purchase' | 'count';
  entry?: StockEntry;
  /** A new entry's amount to start at, such as what the shopping list says is short. */
  start?: { quantity: number; unit: string };
  title?: string;
  /** More under the save button, such as the shopping list's "Tick off without adding". */
  extra?: ReactNode;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const settings = useSettings();
  const currency = currencyOf(settings);
  const startUnit = entry?.unit ?? start?.unit ?? ledger?.unit ?? item.cost?.unit ?? item.defaultUnit;
  const [quantity, setQuantity] = useState(entry ? String(entry.quantity) : start ? String(Math.round(start.quantity * 100) / 100) : '');
  const [unit, setUnit] = useState(startUnit);
  const [price, setPrice] = useState(entry?.price != null ? String(entry.price) : '');
  const [date, setDate] = useState(entry?.date ?? nowLocal());
  const [note, setNote] = useState(entry?.note ?? '');
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const units = INGREDIENT_UNITS.some((u) => u.id === unit) ? INGREDIENT_UNITS : [...INGREDIENT_UNITS, { id: unit, name: unit }];
  const amount = parseNum(quantity);
  const paid = price.trim() ? parseNum(price.replace(/[^0-9.,-]/g, '')) : null;
  // The unit everything is kept in, once tracked. Editing the only entry can change it.
  const keptIn = ledger && !(entry && ledger.rows.filter((r) => r.kind !== 'use').length === 1) ? ledger.unit : null;
  const converted = amount != null && keptIn != null ? convert(amount, unit, keptIn) : amount;

  // What it comes to, for a new entry: the amount after, and for a priced purchase the new average.
  let preview = '';
  if (!entry && amount != null && amount > 0 && converted != null) {
    const shownUnit = keptIn ?? unit;
    if (kind === 'count') preview = `You'll have ${fmtAmount(converted, shownUnit)}${ledger ? ` (was ${fmtAmount(ledger.onHand, ledger.unit)})` : ''}.`;
    else {
      const left = ledger?.onHand ?? 0;
      const after = left + converted;
      preview = `You'll have ${fmtAmount(after, shownUnit)}.`;
      if (paid != null && converted > 0) {
        const average = ledger?.average != null && left > 0 ? (left * ledger.average + paid) / after : paid / converted;
        preview += ` Average price ${ledger?.average != null && left > 0 ? `becomes ${fmtMoney(average, currency)}/${shownUnit || 'each'} (was ${fmtMoney(ledger.average, currency)})` : `${fmtMoney(average, currency)}/${shownUnit || 'each'}`}.`;
      }
    }
  }

  const save = async () => {
    if (amount == null || amount < 0 || (kind === 'purchase' && amount === 0)) return setError(kind === 'purchase' ? 'Enter how much you bought, such as 12.' : 'Enter how much you have, such as 3. Enter 0 when you have none.');
    if (keptIn != null && convert(1, unit, keptIn) == null) return setError(`${item.name} is kept in ${keptIn || 'a count'}. Pick a unit that converts to it.`);
    if (price.trim() && (paid == null || paid < 0)) return setError('Enter what you paid, such as 12.99, or leave it empty.');
    if (!date) return setError('Enter the date.');
    await stock.save({ ...(entry ?? {}), ingredientId: item.id, kind, date, quantity: amount, unit, price: kind === 'purchase' ? paid : null, note: note.trim() });
    toast(entry ? 'Stock updated' : kind === 'purchase' ? 'Purchase added' : 'Stock counted');
    onSaved?.();
    onClose();
  };

  return (
    <Sheet title={title ?? (entry ? (kind === 'purchase' ? 'Purchase' : 'Count') : kind === 'purchase' ? `Add ${item.name}` : `Count ${item.name}`)} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="form-pair">
          <Field label={kind === 'purchase' ? 'Amount bought' : 'Amount you have'}>
            <input type="text" inputMode="decimal" value={quantity} placeholder={kind === 'purchase' ? '12' : '3'} autoFocus onChange={(e) => (setError(''), setQuantity(e.target.value))} />
          </Field>
          <Field label="Unit">
            <select value={unit} onChange={(e) => (setError(''), setUnit(e.target.value))}>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id || 'count'}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="form-pair">
          {kind === 'purchase' && (
            <Field label={`Price paid (${currency}, optional)`}>
              <input type="text" inputMode="decimal" value={price} placeholder="12.99" onChange={(e) => (setError(''), setPrice(e.target.value))} />
            </Field>
          )}
          <Field label="When">
            <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Note (optional)">
          <input type="text" value={note} placeholder={kind === 'purchase' ? 'Where from, lot number' : 'Found a jar in the pantry'} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {preview && <p className="stock-preview">{preview}</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {entry ? 'Save' : kind === 'purchase' ? 'Add purchase' : 'Save count'}
        </button>
        {extra}
        {entry && (
          <button type="button" className="btn btn-danger-quiet btn-block" onClick={() => setRemoving(true)}>
            Remove {kind === 'purchase' ? 'purchase' : 'count'}
          </button>
        )}
      </form>
      {removing && entry && (
        <ConfirmSheet
          title={`Remove this ${kind}?`}
          message="The amount on hand and the average price are worked out again without it."
          confirmLabel="Remove"
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await stock.remove(entry.id);
            toast(kind === 'purchase' ? 'Purchase removed' : 'Count removed');
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}

/** The amount at or under which an ingredient shows as Low. */
function LowStockSheet({ item, ledger, onClose }: { item: LibraryIngredient; ledger: Ledger; onClose: () => void }) {
  const [quantity, setQuantity] = useState(item.lowStock ? String(item.lowStock.quantity) : '');
  const [unit, setUnit] = useState(item.lowStock?.unit ?? ledger.unit);
  const [error, setError] = useState('');
  const units = INGREDIENT_UNITS.filter((u) => convert(1, u.id, ledger.unit) != null);
  const save = async (lowStock: LibraryIngredient['lowStock']) => {
    await ingredients.save({ ...item, lowStock });
    toast(lowStock ? `Warns under ${fmtAmount(lowStock.quantity, lowStock.unit)}` : 'Low-stock warning off');
    onClose();
  };
  return (
    <Sheet title="Low-stock warning" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const value = parseNum(quantity);
          if (value == null || value < 0) return setError('Enter an amount, such as 3.');
          void save({ quantity: value, unit });
        }}
      >
        <p className="muted">{item.name} shows as Low when you have this much or less.</p>
        <div className="form-pair">
          <Field label="Warn me under">
            <input type="text" inputMode="decimal" value={quantity} placeholder="3" autoFocus onChange={(e) => (setError(''), setQuantity(e.target.value))} />
          </Field>
          <Field label="Unit">
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id || 'count'}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          Save
        </button>
        {item.lowStock && (
          <button type="button" className="btn btn-quiet btn-block" onClick={() => void save(null)}>
            Turn off the warning
          </button>
        )}
      </form>
    </Sheet>
  );
}
