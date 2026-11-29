// The shopping list: what batches are short of and what's low or out (added by itself, from stock),
// then your own items. Ticking off one it added logs the purchase; yours just tick off. Copy and
// Print take it to the store.

import { useState } from 'react';
import { ConfirmSheet, Field, Sheet, TopBar, toast } from '../components/ui.tsx';
import { StockSheet } from '../components/StockCard.tsx';
import { shopping } from '../db/store.ts';
import { INGREDIENT_UNITS, unitLabel, type ShoppingItem } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { fmtDate, parseNum, plural, today } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { needReason, shoppingText, type ShoppingNeed } from '../lib/shopping.ts';
import { fmtAmount } from '../lib/stock.ts';
import { useShopping } from '../lib/useShopping.ts';

export function ShoppingScreen() {
  const view = useShopping();
  const [buying, setBuying] = useState<ShoppingNeed | null>(null);
  const [editing, setEditing] = useState<ShoppingItem | 'new' | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [clearing, setClearing] = useState(false);
  if (!view) return <TopBar title="Shopping list" back="/more" />;

  const batchNeeds = view.shown.filter((n) => n.section === 'batches');
  const stockNeeds = view.shown.filter((n) => n.section === 'stock');
  const open = view.items.filter((i) => !i.done);
  const ticked = view.items.filter((i) => i.done);
  const empty = view.shown.length === 0 && view.items.length === 0;

  const hide = async (n: ShoppingNeed) => {
    await shopping.save({ kind: 'hidden', name: n.name, ingredientId: n.ingredientId, key: n.key, unit: '', note: '', done: false });
    toast(`${n.name} hidden until it changes`);
  };
  const unhide = async (n: ShoppingNeed) => {
    for (const h of view.hides.filter((r) => r.ingredientId === n.ingredientId)) await shopping.remove(h.id);
  };
  const copy = async () => {
    const text = shoppingText(view.shown, view.items, `Shopping list, ${fmtDate(today())}`);
    try {
      await navigator.clipboard.writeText(text);
      toast('Shopping list copied');
    } catch {
      toast("Couldn't copy here. Try Print instead.");
    }
  };

  const needRow = (n: ShoppingNeed) => (
    <li key={n.ingredientId} className="shop-row">
      <button type="button" className="shop-box" aria-label={`Bought ${n.name}`} onClick={() => setBuying(n)} />
      <Link to={`/ingredients/${n.ingredientId}`} className="shop-text">
        <span className="shop-name">
          {n.name}
          {n.section === 'batches' && <span className="shop-amount"> · {fmtAmount(n.short ?? 0, n.unit)}</span>}
          {n.section === 'stock' && <span className={`stock-pill stock-pill-${n.status}`}>{n.status === 'out' ? 'Out' : 'Low'}</span>}
        </span>
        <span className="muted shop-why">{needReason(n)}</span>
      </Link>
      <button type="button" className="icon-btn no-print" aria-label={`Hide ${n.name}`} onClick={() => void hide(n)}>
        <Icon name="hide" size={20} />
      </button>
    </li>
  );

  return (
    <>
      <TopBar title="Shopping list" back="/more">
        {!empty && (
          <>
            <button type="button" className="icon-btn" aria-label="Copy list" onClick={() => void copy()}>
              <Icon name="copy" />
            </button>
            <button type="button" className="icon-btn" aria-label="Print list" onClick={() => window.print()}>
              <Icon name="print" />
            </button>
          </>
        )}
      </TopBar>
      <p className="print-only print-title">
        <strong>BrewHive shopping list</strong>
        <span>{fmtDate(today())}</span>
      </p>

      {empty ? (
        <div className="empty">
          <Icon name="cart" size={40} />
          <h2>Your shopping list</h2>
          <p>Add what you need to buy. Once you track an ingredient's stock, it shows up here by itself when it runs low or a batch needs more than you have.</p>
        </div>
      ) : (
        <>
          {batchNeeds.length > 0 && (
            <section className="card shop-section" aria-label="Needed for batches">
              <h2>Needed for batches</h2>
              <ul className="shop-list">{batchNeeds.map(needRow)}</ul>
            </section>
          )}
          {stockNeeds.length > 0 && (
            <section className="card shop-section" aria-label="Low or out">
              <h2>Low or out</h2>
              <ul className="shop-list">{stockNeeds.map(needRow)}</ul>
            </section>
          )}
          {view.items.length > 0 && (
            <section className="card shop-section" aria-label="Added by you">
              <h2>Added by you</h2>
              <ul className="shop-list">
                {[...open, ...ticked].map((i) => (
                  <li key={i.id} className={i.done ? 'shop-row shop-done' : 'shop-row'}>
                    <input
                      type="checkbox"
                      className="shop-box"
                      checked={i.done}
                      aria-label={i.done ? `Untick ${i.name}` : `Tick off ${i.name}`}
                      onChange={(e) => void shopping.save({ ...i, done: e.target.checked })}
                    />
                    <button type="button" className="shop-text" onClick={() => setEditing(i)}>
                      <span className="shop-name">
                        {i.name}
                        {i.quantity ? <span className="shop-amount"> · {fmtAmount(i.quantity, i.unit)}</span> : null}
                      </span>
                      {i.note && <span className="muted shop-why">{i.note}</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {ticked.length > 0 && (
                <button type="button" className="btn btn-quiet btn-small no-print" onClick={() => setClearing(true)}>
                  Clear {plural(ticked.length, 'ticked item')}
                </button>
              )}
            </section>
          )}
        </>
      )}

      <ul className="shop-list print-only print-blanks" aria-hidden="true">
        {[0, 1, 2, 3].map((n) => (
          <li key={n} className="shop-row">
            <span className="shop-box" />
            <span className="print-line" />
          </li>
        ))}
      </ul>

      <div className="button-row no-print">
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
          <Icon name="plus" size={20} />
          Add item
        </button>
      </div>

      {view.hidden.length > 0 && (
        <section className="shop-hidden no-print">
          <button type="button" className="btn btn-quiet btn-small" aria-expanded={showHidden} onClick={() => setShowHidden(!showHidden)}>
            {plural(view.hidden.length, 'hidden item')} · {showHidden ? 'Hide them' : 'Show'}
          </button>
          {showHidden && (
            <ul className="shop-list">
              {view.hidden.map((n) => (
                <li key={n.ingredientId} className="shop-row">
                  <span className="shop-text">
                    <span className="shop-name">{n.name}</span>
                    <span className="muted shop-why">{needReason(n)}</span>
                  </span>
                  <button type="button" className="btn btn-quiet btn-small" onClick={() => void unhide(n)}>
                    Unhide
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {buying && (() => {
        const item = view.library.find((i) => i.id === buying.ingredientId);
        if (!item) return null;
        const start = buying.section === 'batches' ? { quantity: buying.short ?? 0, unit: buying.unit } : buying.lastBuy ? { quantity: buying.lastBuy.quantity, unit: buying.lastBuy.unit } : undefined;
        return (
          <StockSheet
            item={item}
            ledger={view.ledgers.get(item.id)}
            kind="purchase"
            start={start}
            title={`Bought ${item.name}?`}
            onClose={() => setBuying(null)}
            extra={
              <button
                type="button"
                className="btn btn-quiet btn-block"
                onClick={() => {
                  void hide(buying);
                  setBuying(null);
                }}
              >
                Tick off without adding
              </button>
            }
          />
        );
      })()}
      {editing && <ItemSheet item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {clearing && (
        <ConfirmSheet
          title={`Clear ${plural(ticked.length, 'ticked item')}?`}
          message="They come off the list for good."
          confirmLabel="Clear"
          onClose={() => setClearing(false)}
          onConfirm={async () => {
            for (const i of ticked) await shopping.remove(i.id);
            setClearing(false);
          }}
        />
      )}
    </>
  );
}

/** Add or change one of your own items: one of your ingredients, or anything else. */
function ItemSheet({ item, onClose }: { item: ShoppingItem | null; onClose: () => void }) {
  const view = useShopping();
  const library = view?.library ?? [];
  const [name, setName] = useState(item?.name ?? '');
  const [quantity, setQuantity] = useState(item?.quantity ? String(item.quantity) : '');
  const [unit, setUnit] = useState(item?.unit ?? '');
  const [note, setNote] = useState(item?.note ?? '');
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const match = library.find((i) => i.name.trim().toLowerCase() === name.trim().toLowerCase());
  const units = INGREDIENT_UNITS.some((u) => u.id === unit) ? INGREDIENT_UNITS : [...INGREDIENT_UNITS, { id: unit, name: unit }];

  const pickName = (value: string) => {
    setError('');
    setName(value);
    const found = library.find((i) => i.name.trim().toLowerCase() === value.trim().toLowerCase());
    if (found && !quantity.trim()) setUnit(found.defaultUnit);
  };
  const save = async () => {
    if (!name.trim()) return setError('Enter what to buy, such as Campden tablets.');
    const amount = quantity.trim() ? parseNum(quantity) : null;
    if (quantity.trim() && (amount == null || amount <= 0)) return setError('Enter an amount, such as 2, or leave it empty.');
    await shopping.save({ ...(item ?? { done: false }), kind: 'item', name: match?.name ?? name.trim(), ingredientId: match?.id ?? null, quantity: amount, unit, note: note.trim() });
    toast(item ? 'Item updated' : `${match?.name ?? name.trim()} added`);
    onClose();
  };

  return (
    <Sheet title={item ? 'Shopping item' : 'Add to shopping list'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Item" hint="One of your ingredients, or anything else, like bottles or sanitizer.">
          <input type="text" value={name} list="shop-names" placeholder="Campden tablets" autoFocus={!item} onChange={(e) => pickName(e.target.value)} />
        </Field>
        <datalist id="shop-names">
          {library.map((i) => (
            <option key={i.id} value={i.name} />
          ))}
        </datalist>
        <div className="form-pair">
          <Field label="Amount (optional)">
            <input type="text" inputMode="decimal" value={quantity} placeholder="2" onChange={(e) => (setError(''), setQuantity(e.target.value))} />
          </Field>
          <Field label="Unit">
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {unitLabel(u)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Note (optional)">
          <input type="text" value={note} placeholder="For the next cider" onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {item ? 'Save' : 'Add'}
        </button>
        {item && (
          <button type="button" className="btn btn-danger-quiet btn-block" onClick={() => setRemoving(true)}>
            Remove from list
          </button>
        )}
      </form>
      {removing && item && (
        <ConfirmSheet
          title={`Remove ${item.name}?`}
          message="It comes off your shopping list."
          confirmLabel="Remove"
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await shopping.remove(item.id);
            toast(`${item.name} removed`);
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}
