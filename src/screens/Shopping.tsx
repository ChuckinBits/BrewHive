// The shopping list: what batches are short of and what's low or out (added by itself, from stock),
// then your own items. Ticking off one it added logs the purchase; yours just tick off. Copy and
// Print take it to the store.

import { useId, useState } from 'react';
import { ConfirmSheet, Field, Segmented, Sheet, TopBar, UnitField, VOLUME_UNITS, toast } from '../components/ui.tsx';
import { StockSheet } from '../components/StockCard.tsx';
import { useIngredientFields } from '../components/StagedIngredients.tsx';
import { currencyOf, equipment, packaging, shopping, useFeature, useQuery, useSettings } from '../db/store.ts';
import { usePackaging } from '../lib/usePackaging.ts';
import { PackEntrySheet } from './Packaging.tsx';
import { VESSEL_TYPES, type Equipment, type ShoppingItem, type VesselType, type VolumeUnit } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { fmtDate, fmtVolume, nowLocal, parseNum, plural, today, volumeFromInput, volumeToInput } from '../lib/format.ts';
import { fmtMoney } from '../lib/cost.ts';
import { Link, useHere, withFrom } from '../lib/router.tsx';
import { guessGearIcon, suggestVesselName, vesselTypeLabel } from '../lib/equipment.ts';
import { volumeUnitOf } from '../lib/units.ts';
import { itemType, needReason, nextVesselNames, shoppingText, vesselNamesLike, type ShoppingNeed } from '../lib/shopping.ts';
import { fmtAmount } from '../lib/stock.ts';
import { useShopping } from '../lib/useShopping.ts';
import { AmazonDisclosure, AmazonLink, useAmazon } from '../components/AmazonLinks.tsx';

export function ShoppingScreen() {
  const view = useShopping();
  const packs = usePackaging();
  // Pages opened from the list come back to it, and from there to wherever the list was opened from.
  const here = useHere();
  const [buying, setBuying] = useState<ShoppingNeed | null>(null);
  // One of your own ingredients or gear, ticked: asks what you bought.
  const [buyingMine, setBuyingMine] = useState<ShoppingItem | null>(null);
  const [editing, setEditing] = useState<ShoppingItem | 'new' | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [clearing, setClearing] = useState(false);
  const amazon = useAmazon();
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
      <Link to={withFrom(n.equipment ? `/equipment/${n.ingredientId}` : `/ingredients/${n.ingredientId}`, here)} className="shop-text">
        <span className="shop-name">
          {n.name}
          {n.section === 'batches' && <span className="shop-amount"> · {fmtAmount(n.short ?? 0, n.unit)}</span>}
          {n.section === 'stock' && <span className={`stock-pill stock-pill-${n.status}`}>{n.status === 'out' ? 'Out' : 'Low'}</span>}
        </span>
        <span className="muted shop-why">{needReason(n)}</span>
      </Link>
      {amazon && <AmazonLink query={n.name} config={amazon} compact />}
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
                    <input name="done"
                      type="checkbox"
                      className="shop-box"
                      checked={i.done}
                      aria-label={i.done ? `Untick ${i.name}` : `Tick off ${i.name}`}
                      onChange={(e) => {
                        // Ticking an ingredient (one of yours) or gear asks what you bought; other just ticks off.
                        const t = itemType(i);
                        const asks = e.target.checked && ((t === 'ingredient' && view.library.some((l) => l.id === i.ingredientId)) || t === 'gear');
                        if (asks) setBuyingMine(i);
                        else void shopping.save({ ...i, done: e.target.checked });
                      }}
                    />
                    <button type="button" className="shop-text" onClick={() => setEditing(i)}>
                      <span className="shop-name">
                        {i.name}
                        {i.quantity ? <span className="shop-amount"> · {fmtAmount(i.quantity, i.unit)}</span> : null}
                      </span>
                      {(i.note || i.gearKind === 'vessel') && (
                        <span className="muted shop-why">
                          {[i.gearKind === 'vessel' ? [vesselTypeLabel(i), i.capacityL ? fmtVolume(i.capacityL, i.capacityUnit ?? 'gal') : null].filter(Boolean).join(', ') : null, i.note || null].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </button>
                    {amazon && !i.done && <AmazonLink query={i.name} config={amazon} compact />}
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

      {amazon && !empty && <AmazonDisclosure />}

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

      {buying?.equipment && packs && (() => {
        const item = packs.items.find((i) => i.id === buying.ingredientId);
        const ledger = packs.ledgers.get(buying.ingredientId);
        if (!item || !ledger) return null;
        return (
          <PackEntrySheet
            item={item}
            ledger={ledger}
            kind="add"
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
      {buying && !buying.equipment && (() => {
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
      {buyingMine && itemType(buyingMine) === 'ingredient' && (() => {
        const item = view.library.find((l) => l.id === buyingMine.ingredientId);
        if (!item) return null;
        const done = () => void shopping.save({ ...buyingMine, done: true });
        return (
          <StockSheet
            item={item}
            ledger={view.ledgers.get(item.id)}
            kind="purchase"
            start={buyingMine.quantity ? { quantity: buyingMine.quantity, unit: buyingMine.unit } : undefined}
            title={`Bought ${item.name}?`}
            onSaved={done}
            onClose={() => setBuyingMine(null)}
            extra={
              <button
                type="button"
                className="btn btn-quiet btn-block"
                onClick={() => {
                  done();
                  setBuyingMine(null);
                }}
              >
                Tick off without adding
              </button>
            }
          />
        );
      })()}
      {buyingMine && itemType(buyingMine) === 'gear' && <GearBoughtSheet item={buyingMine} onClose={() => setBuyingMine(null)} />}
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

/** Add or change one of your own items: an ingredient (picked as in a batch), gear, or anything else. */
function ItemSheet({ item, onClose }: { item: ShoppingItem | null; onClose: () => void }) {
  const [type, setType] = useState<'ingredient' | 'gear' | 'other'>(item ? itemType(item) : 'ingredient');
  const ingredient = useIngredientFields(
    item && itemType(item) === 'ingredient'
      ? { name: item.name, amount: item.quantity ? fmtAmount(item.quantity, item.unit) : '', quantity: item.quantity ? String(item.quantity) : '', unit: item.unit, ingredientId: item.ingredientId ?? undefined }
      : null,
    '',
    false,
    { label: 'Ingredient', placeholder: 'Go-Ferm', anything: true },
  );
  const gear = useEquipment();
  const settings = useSettings();
  const [name, setName] = useState(item && itemType(item) !== 'ingredient' ? item.name : '');
  // Gear: a vessel (type and size; each bought one is its own) or other gear (picked from yours, or new).
  const [gearKind, setGearKind] = useState<'vessel' | 'gear'>(item?.gearKind ?? 'gear');
  const [vesselType, setVesselType] = useState<VesselType>(item?.vesselType ?? 'carboy');
  const [capacityUnit, setCapacityUnit] = useState<VolumeUnit>(item?.capacityUnit ?? volumeUnitOf(settings));
  const [capacity, setCapacity] = useState(volumeToInput(item?.capacityL ?? null, item?.capacityUnit ?? volumeUnitOf(settings)));
  const capacityL = volumeFromInput(capacity, capacityUnit);
  const suggested = suggestVesselName(vesselType, capacityL, capacityUnit);
  const isVessel = type === 'gear' && gearKind === 'vessel';
  const namesLike = vesselNamesLike(gear ?? [], vesselType, capacity.trim() ? capacityL : null);
  const [equipmentId, setEquipmentId] = useState<string | null>(item?.equipmentId ?? null);
  const [count, setCount] = useState(item && itemType(item) !== 'ingredient' && item.quantity ? String(item.quantity) : '');
  const [note, setNote] = useState(item?.note ?? '');
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const linked = gear?.find((g) => g.id === equipmentId && g.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null;

  const save = async () => {
    let value: Pick<ShoppingItem, 'name' | 'ingredientId' | 'equipmentId' | 'quantity' | 'unit'>;
    if (type === 'ingredient') {
      const v = await ingredient.commit();
      if (!v.name) return setError('Pick an ingredient, or type its name.');
      const amount = v.quantity ? parseNum(v.quantity) : null;
      if (v.quantity && (amount == null || amount <= 0)) return setError('Enter an amount, such as 2, or leave it empty.');
      value = { name: v.name, ingredientId: v.ingredientId ?? null, equipmentId: null, quantity: amount, unit: v.unit };
    } else if (isVessel) {
      if (capacity.trim() && !(capacityL != null && capacityL > 0)) return setError('Capacity should be a number, such as 5 or 19.');
      const amount = count.trim() ? parseNum(count) : null;
      if (count.trim() && (amount == null || amount <= 0 || !Number.isInteger(amount))) return setError('Enter how many, such as 2, or leave it empty.');
      const vessel = { gearKind: 'vessel' as const, vesselType, capacityL: capacity.trim() ? capacityL : null, capacityUnit };
      await shopping.save({ ...(item ?? { done: false }), kind: 'item', type, name: name.trim() || suggested, ingredientId: null, equipmentId: null, quantity: amount, unit: '', ...vessel, note: note.trim() });
      toast(item ? 'Item updated' : `${name.trim() || suggested} added`);
      return onClose();
    } else {
      if (!name.trim()) return setError(type === 'gear' ? 'Pick your gear, or type what it is, such as Airlocks.' : 'Enter what to buy, such as Sanitizer.');
      const amount = count.trim() ? parseNum(count) : null;
      if (count.trim() && (amount == null || amount <= 0 || !Number.isInteger(amount))) return setError('Enter how many, such as 2, or leave it empty.');
      value = { name: linked?.name ?? name.trim(), ingredientId: null, equipmentId: type === 'gear' ? (linked?.id ?? null) : null, quantity: amount, unit: '' };
    }
    const { gearKind: _g, vesselType: _t, capacityL: _c, capacityUnit: _u, ...rest } = item ?? ({ done: false } as Partial<ShoppingItem>);
    await shopping.save({ ...rest, done: rest.done ?? false, kind: 'item', type, ...value, ...(type === 'gear' ? { gearKind: 'gear' as const } : {}), note: note.trim() });
    toast(item ? 'Item updated' : `${value.name} added`);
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
        <Segmented
          label="What it is"
          value={type}
          options={[
            { id: 'ingredient', label: 'Ingredient' },
            { id: 'gear', label: 'Gear' },
            { id: 'other', label: 'Other' },
          ]}
          onChange={(t) => (setError(''), setType(t))}
        />
        {type === 'ingredient' && ingredient.fields}
        {type === 'gear' && (
          <Segmented<'vessel' | 'gear'>
            label="Kind of gear"
            value={gearKind}
            options={[
              { id: 'vessel', label: 'Vessel' },
              { id: 'gear', label: 'Other gear' },
            ]}
            onChange={(k) => (setError(''), setGearKind(k), setName(''), setEquipmentId(null))}
          />
        )}
        {isVessel && (
          <>
            <div className="form-pair">
              <Field label="Type">
                <select value={vesselType} onChange={(e) => setVesselType(e.target.value as VesselType)}>
                  {VESSEL_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </Field>
              <UnitField label="Capacity" value={capacity} onChange={setCapacity} unit={capacityUnit} units={VOLUME_UNITS} onUnit={setCapacityUnit} placeholder={capacityUnit === 'gal' ? '5' : '19'} />
            </div>
            <Field label="Name" hint={name.trim() ? 'Each one bought is numbered after this name.' : `Left empty, it's called ${suggested}.`}>
              <input type="text" value={name} placeholder={suggested} onChange={(e) => (setError(''), setName(e.target.value))} />
            </Field>
            {namesLike.length > 0 && (
              <div className="shop-names-like">
                <span className="muted">Add more to:</span>
                <div className="chips" role="group" aria-label="Add more to">
                  {namesLike.map((n) => (
                    <button key={n} type="button" className={n === name.trim() ? 'chip chip-on' : 'chip'} aria-pressed={n === name.trim()} onClick={() => setName(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {type === 'gear' && !isVessel && (
          <GearPicker
            gear={gear ?? []}
            name={name}
            pickedId={linked?.id ?? null}
            onName={(v) => (setError(''), setName(v), setEquipmentId(null))}
            onPick={(g) => (setError(''), setName(g.name), setEquipmentId(g.id))}
          />
        )}
        {type === 'other' && (
          <Field label="Item">
            <input type="text" value={name} placeholder="Sanitizer" autoFocus={!item} onChange={(e) => (setError(''), setName(e.target.value))} />
          </Field>
        )}
        {type !== 'ingredient' && (
          <Field label="How many (optional)">
            <input type="text" inputMode="numeric" value={count} placeholder="1" onChange={(e) => (setError(''), setCount(e.target.value))} />
          </Field>
        )}
        <Field label="Note (optional)">
          <input type="text" value={note} placeholder={isVessel ? 'Glass, with a handle' : type === 'gear' ? 'Three-piece' : 'For the next cider'} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="field-hint">
          {type === 'ingredient'
            ? 'Ticking it off asks what you bought and adds it to your stock.'
            : isVessel
              ? 'Ticking it off asks how many you bought and can add each to your vessels, numbered.'
              : type === 'gear'
                ? 'Ticking it off asks how many you bought and can add them to your equipment.'
                : 'Ticking it off just crosses it out.'}
        </p>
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
      {type === 'ingredient' && ingredient.sheet}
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

const useEquipment = () => useQuery(() => equipment.list());

/** Pick a piece of your equipment (vessels or gear) or type something new: like the ingredient picker. */
function GearPicker({ gear, name, pickedId, onName, onPick }: { gear: Equipment[]; name: string; pickedId: string | null; onName: (v: string) => void; onPick: (g: Equipment) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const packs = usePackaging();
  const typed = name.trim().toLowerCase();
  // Your gear, bottles and closures (vessels are bought by type and size instead).
  const list = gear
    .filter((g) => g.kind !== 'vessel' && (!typed || pickedId || g.name.toLowerCase().includes(typed)))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <Field label="Gear">
        <input
          type="text"
          value={name}
          placeholder="Airlocks"
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => (onName(e.target.value), setOpen(true))}
        />
      </Field>
      {open && (
        <div className="picker">
          <ul className="picker-list" id={`${id}-list`} role="listbox" aria-label="Your gear">
            {list.map((g) => (
              <li key={g.id} role="option" aria-selected={g.id === pickedId}>
                <button
                  type="button"
                  className="picker-row"
                  onClick={() => {
                    onPick(g);
                    setOpen(false);
                  }}
                >
                  <span className="library-name">{g.name}</span>
                  <span className="muted">{g.kind === 'packaging' ? `You have ${packs?.ledgers.get(g.id)?.count ?? 0}${g.packaging === 'bottle' ? ' empty' : ''}` : `You have ${g.quantity ?? 1}`}</span>
                </button>
              </li>
            ))}
            {list.length === 0 && (
              <li className="muted picker-empty">{name.trim() ? `"${name.trim()}" isn't in your gear. It's added as new gear when you buy it.` : 'No gear here yet.'}</li>
            )}
          </ul>
          <div className="picker-foot">
            <span />
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setOpen(false)}>
              Close list
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Bought gear from the list: how many, and adding them to your equipment (ticked to start). More of
 * gear you have adds to its count; vessels are each their own, numbered on; new gear is added as new.
 */
function GearBoughtSheet({ item, onClose }: { item: ShoppingItem; onClose: () => void }) {
  const costsOn = useFeature('costs');
  const gear = useEquipment();
  const packs = usePackaging();
  const currency = currencyOf(useSettings());
  const [count, setCount] = useState(String(item.quantity ?? 1));
  const [price, setPrice] = useState('');
  const [priceFor, setPriceFor] = useState<'each' | 'total'>('each');
  const [add, setAdd] = useState(true);
  const [error, setError] = useState('');
  const n = parseNum(count);
  const several = n != null && n > 1;
  const typed = price.trim() ? parseNum(price.replace(/[^0-9.,-]/g, '')) : null;
  // Several: the price can be each or the total, as on the equipment form.
  const priceHint = several && typed != null ? (priceFor === 'total' ? `${fmtMoney(typed / n, currency)} each.` : `${fmtMoney(typed * n, currency)} in all.`) : undefined;
  const switchPriceFor = (next: 'each' | 'total') => {
    if (next !== priceFor && typed != null && n) setPrice(String(Math.round((next === 'total' ? typed * n : typed / n) * 100) / 100));
    setPriceFor(next);
  };
  if (!gear) return null;
  const like = item.gearKind === 'vessel' ? null : (gear.find((g) => g.id === item.equipmentId && g.kind !== 'vessel') ?? null);
  // Bottles and closures are counted through their history, so buying them adds a purchase there.
  const packCount = like?.kind === 'packaging' ? (packs?.ledgers.get(like.id)?.count ?? 0) : null;
  const vesselNames = gear.filter((g) => g.kind === 'vessel').map((g) => g.name);
  const what = !add
    ? ''
    : item.gearKind === 'vessel'
      ? `Adds ${n && n > 1 ? `${n} vessels` : 'a vessel'}: ${nextVesselNames(item.name, vesselNames, n && n > 0 ? n : 1).join(', ')}.`
      : like
        ? `${like.name}: you'll have ${(packCount ?? like.quantity ?? 1) + (n && n > 0 ? n : 0)}.`
        : `Adds ${item.name} to your equipment.`;

  const save = async () => {
    if (n == null || n <= 0 || !Number.isInteger(n)) return setError('Enter how many you bought, such as 2.');
    if (price.trim() && (typed == null || typed < 0)) return setError('Enter the price, such as 4.99, or leave it empty.');
    const each = typed == null ? null : several && priceFor === 'total' ? Math.round((typed / n) * 100) / 100 : typed;
    if (add) {
      if (item.gearKind === 'vessel') {
        for (const vesselName of nextVesselNames(item.name, vesselNames, n))
          await equipment.save({ name: vesselName, kind: 'vessel', vesselType: item.vesselType ?? 'carboy', capacityL: item.capacityL ?? null, capacityUnit: item.capacityUnit, price: each, notes: '' });
      } else if (like?.kind === 'packaging') {
        await packaging.save({ equipmentId: like.id, kind: 'bought', date: nowLocal(), quantity: n, price: each == null ? null : Math.round(each * n * 100) / 100, note: '', cellarEntryId: null, pourId: null });
      } else if (like) {
        await equipment.save({ ...like, quantity: (like.quantity ?? 1) + n, ...(each != null ? { price: each } : {}) });
      } else {
        await equipment.save({ name: item.name, kind: 'gear', quantity: n, price: each, icon: guessGearIcon(item.name) ?? undefined, notes: item.note });
      }
    }
    await shopping.save({ ...item, done: true });
    toast(add ? (item.gearKind === 'vessel' ? (n > 1 ? `${n} vessels added` : 'Vessel added') : 'Added to your equipment') : `${item.name} ticked off`);
    onClose();
  };

  return (
    <Sheet title={`Bought ${item.name}?`} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="How many">
          <input type="text" inputMode="numeric" value={count} autoFocus onChange={(e) => (setError(''), setCount(e.target.value))} />
        </Field>
        {costsOn && (
          <Field label={`Price (${currency}, optional)`} hint={priceHint}>
            <div className="price-row">
              <input name="price" type="text" inputMode="decimal" aria-label="Price" value={price} placeholder="4.99" onChange={(e) => (setError(''), setPrice(e.target.value))} />
              {several && (
                <Segmented<'each' | 'total'>
                  label="Price for"
                  value={priceFor}
                  options={[
                    { id: 'each', label: 'Each' },
                    { id: 'total', label: 'Total' },
                  ]}
                  onChange={switchPriceFor}
                />
              )}
            </div>
          </Field>
        )}
        <label className="check-field">
          <input name="add-to-list" type="checkbox" checked={add} onChange={(e) => setAdd(e.target.checked)} />
          <span>Add it to your equipment</span>
        </label>
        {what && <p className="stock-preview">{what}</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {add ? 'Add to equipment' : 'Tick off'}
        </button>
      </form>
    </Sheet>
  );
}
