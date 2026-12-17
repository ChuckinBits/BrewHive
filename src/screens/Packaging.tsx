// Bottles and closures (corks, caps, capsules): one's page with how many you have, the average price,
// a low warning and its history, and the sheets to add, remove, count, and add or edit one.

import { useState, type ReactNode } from 'react';
import { ConfirmSheet, Field, Segmented, Sheet, TopBar, toast } from '../components/ui.tsx';
import { currencyOf, equipment, packaging, useFeature, useSettings } from '../db/store.ts';
import { CLOSURE_KINDS, type ClosureKind, type Equipment, type PackagingEntry } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { fmtMoney } from '../lib/cost.ts';
import { fmtDateShort, nowLocal, parseNum, plural } from '../lib/format.ts';
import { navigate } from '../lib/router.tsx';
import { COMMON_PACKAGING, fmtBottleSize, type PackLedger, type PackRow } from '../lib/packaging.ts';
import { usePackaging } from '../lib/usePackaging.ts';
import { BOTTLE_UNITS, UNIT_START_SIZE, lineFromCellar, type BottleUnit } from '../lib/bottling.ts';

/** "18 empty" for bottles, "40" for closures. */
export function packCount(item: Equipment, count: number): string {
  return item.packaging === 'bottle' ? `${count} empty` : `${count} on hand`;
}

/** A row's line under the name: the size and closure for bottles, the kind for closures. */
export function packDetail(item: Equipment): string {
  if (item.packaging === 'bottle') return [fmtBottleSize(item.bottleSizeMl), item.needsClosure === false ? 'No closure needed' : null].filter(Boolean).join(' · ');
  return CLOSURE_KINDS.find((k) => k.id === item.closureKind)?.label ?? 'Closure';
}

export function PackStatusPill({ ledger }: { ledger: PackLedger | undefined }) {
  if (!ledger || (ledger.status !== 'low' && ledger.status !== 'out')) return null;
  return <span className={`stock-pill stock-pill-${ledger.status}`}>{ledger.status === 'low' ? 'Low' : 'Out'}</span>;
}

type EntrySheet = { kind: 'add' | 'remove' | 'count'; entry?: PackagingEntry } | null;

export function PackagingScreen({ id }: { id: string }) {
  const view = usePackaging();
  const currency = currencyOf(useSettings());
  const [sheet, setSheet] = useState<EntrySheet>(null);
  const [editing, setEditing] = useState(false);
  const [lowOpen, setLowOpen] = useState(false);
  if (!view) return <TopBar title="" back="/equipment" />;
  const item = view.items.find((i) => i.id === id);
  if (!item) {
    return (
      <>
        <TopBar title="Not found" back="/equipment" />
        <p className="muted page-intro">This was removed.</p>
      </>
    );
  }
  const ledger = view.ledgers.get(item.id)!;
  const unit = item.packaging === 'bottle' ? 'bottle' : 'one';
  const facts = [
    ledger.average != null ? `${fmtMoney(ledger.average, currency)} each average` : null,
    ledger.lastPrice != null && Math.abs(ledger.lastPrice - (ledger.average ?? 0)) > 0.004 ? `last bought at ${fmtMoney(ledger.lastPrice, currency)}` : null,
  ].filter(Boolean);
  const openEntry = (row: PackRow) => {
    const e = row.entry;
    if (e.kind === 'bottled' || e.kind === 'returned') return;
    setSheet({ kind: e.kind === 'removed' ? 'remove' : e.kind === 'counted' ? 'count' : 'add', entry: e });
  };

  return (
    <>
      <TopBar title={item.name} back="/equipment" />
      <section className="card stock-card" aria-label="How many">
        <p className={`stock-big stock-${ledger.status === 'none' ? 'ok' : ledger.status}`}>
          {packCount(item, ledger.count)}
          <PackStatusPill ledger={ledger} />
        </p>
        <p className="muted stock-facts">{[packDetail(item), ...facts].filter(Boolean).join(' · ')}</p>
        <button type="button" className="link-button" onClick={() => setLowOpen(true)}>
          {item.lowAt != null ? `Warn me under ${item.lowAt + 1}` : 'Set a low warning'}
        </button>
        <div className="button-row stock-buttons">
          <button type="button" className="btn btn-primary" onClick={() => setSheet({ kind: 'add' })}>
            + Add
          </button>
          <button type="button" className="btn" onClick={() => setSheet({ kind: 'remove' })}>
            − Remove
          </button>
          <button type="button" className="btn" onClick={() => setSheet({ kind: 'count' })}>
            Count
          </button>
        </div>
        {ledger.rows.length === 0 ? (
          <p className="muted">
            Nothing yet. Add what you have, or Count them, and {item.packaging === 'bottle' ? 'bottling takes them out and the empties you keep come back' : 'bottling takes them out'}.
          </p>
        ) : (
          <>
            <h3 className="stage-divider">History</h3>
            <ol className="stock-history">
              {ledger.rows.map((row) => (
                <li key={row.entry.id} className="stock-row">
                  {row.entry.kind === 'bottled' || row.entry.kind === 'returned' ? (
                    <span className="stock-row-main">
                      <strong>{rowTitle(row, unit, currency)}</strong>
                      <span className="muted">{rowMeta(row, currency)}</span>
                    </span>
                  ) : (
                    <button type="button" className="stock-row-main" onClick={() => openEntry(row)}>
                      <strong>{rowTitle(row, unit, currency)}</strong>
                      <span className="muted">{rowMeta(row, currency)}</span>
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
      <div className="button-row">
        <button type="button" className="btn btn-quiet" onClick={() => setEditing(true)}>
          <Icon name="edit" size={18} />
          Edit details
        </button>
      </div>
      {sheet && <PackEntrySheet item={item} ledger={ledger} kind={sheet.kind} entry={sheet.entry} onClose={() => setSheet(null)} />}
      {editing && <PackagingForm item={item} onClose={() => setEditing(false)} />}
      {lowOpen && <PackLowSheet item={item} onClose={() => setLowOpen(false)} />}
    </>
  );
}

function rowTitle(row: PackRow, unit: string, currency: string): string {
  const e = row.entry;
  const n = plural(e.quantity, unit);
  switch (e.kind) {
    case 'bought':
      return `Bought ${e.quantity}${e.price != null ? ` · ${fmtMoney(e.price, currency)}` : ''}`;
    case 'added':
      return `Added ${e.quantity} free or saved`;
    case 'removed':
      return `${e.reason === 'broken' ? 'Broke' : e.reason === 'gave' ? 'Gave away' : 'Removed'} ${e.quantity}`;
    case 'counted':
      return `Counted ${e.quantity}`;
    case 'bottled':
      return unit === 'bottle' ? `Bottled ${n}${e.note ? ` for ${e.note}` : ''}` : `Used ${e.quantity}${e.note ? ` bottling ${e.note}` : ''}`;
    case 'returned':
      return `Kept ${n} from a pour${e.note ? ` of ${e.note}` : ''}`;
  }
}

function rowMeta(row: PackRow, currency: string): string {
  const e = row.entry;
  return [fmtDateShort(e.date), `now ${row.after}`, e.kind === 'bought' && row.average != null ? `average ${fmtMoney(row.average, currency)}` : null, e.kind !== 'bottled' && e.kind !== 'returned' ? e.note || null : null]
    .filter(Boolean)
    .join(' · ');
}

/** Add (bought, or free or saved), remove (broken, gave away, other) or count, or change one of those. */
export function PackEntrySheet({
  item,
  ledger,
  kind,
  entry,
  start,
  title: titled,
  extra,
  onClose,
}: {
  item: Equipment;
  ledger: PackLedger;
  kind: 'add' | 'remove' | 'count';
  entry?: PackagingEntry;
  /** A new entry's count to start at, such as from the shopping list. */
  start?: number;
  title?: string;
  /** More under the save button, such as the shopping list's "Tick off without adding". */
  extra?: ReactNode;
  onClose: () => void;
}) {
  const costsOn = useFeature('costs');
  const currency = currencyOf(useSettings());
  const [how, setHow] = useState<'bought' | 'added'>(entry?.kind === 'added' ? 'added' : 'bought');
  const [reason, setReason] = useState<'broken' | 'gave' | 'other'>(entry?.reason ?? 'broken');
  const [count, setCount] = useState(entry ? String(entry.quantity) : start ? String(start) : '');
  const [price, setPrice] = useState(entry?.price != null ? String(entry.price) : '');
  // The total by default, as on a receipt.
  const [priceFor, setPriceFor] = useState<'each' | 'total'>('total');
  // Whether the price was typed here, rather than filled in from the entry being changed.
  const [priceTyped, setPriceTyped] = useState(false);
  const [date, setDate] = useState(entry?.date ?? nowLocal());
  const [note, setNote] = useState(entry?.note ?? '');
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const n = parseNum(count);
  const typed = price.trim() ? parseNum(price.replace(/[^0-9.,-]/g, '')) : null;
  const paid = typed == null || n == null ? null : priceFor === 'total' || n <= 1 ? typed : typed * n;

  // What it comes to, for a new entry.
  let preview = '';
  if (!entry && n != null && n >= 0 && Number.isInteger(n)) {
    if (kind === 'count') preview = `You'll have ${n} (was ${ledger.count}).`;
    else if (kind === 'remove' && n > 0) preview = `You'll have ${Math.max(0, ledger.count - n)}.`;
    else if (kind === 'add' && n > 0) {
      preview = `You'll have ${ledger.count + n}.`;
      if (how === 'bought' && paid != null) {
        const was = ledger.average;
        const avg = ((was ?? 0) * (was == null ? 0 : ledger.count) + paid) / ((was == null ? 0 : ledger.count) + n);
        preview += was != null ? ` Average becomes ${fmtMoney(avg, currency)} (was ${fmtMoney(was, currency)}).` : ` ${fmtMoney(avg, currency)} each.`;
      } else if (how === 'added') preview += ledger.average != null ? ` They join at the average, ${fmtMoney(ledger.average, currency)}.` : '';
    }
  }

  const save = async () => {
    if (n == null || !Number.isInteger(n) || n < 0 || (kind !== 'count' && n === 0)) return setError(kind === 'count' ? 'Enter how many you have, such as 18. Enter 0 for none.' : 'Enter how many, such as 12.');
    if (price.trim() && (typed == null || typed < 0)) return setError('Enter the price, such as 12.99, or leave it empty.');
    if (!date) return setError('Enter the date.');
    const entryKind: PackagingEntry['kind'] = kind === 'add' ? how : kind === 'remove' ? 'removed' : 'counted';
    await packaging.save({
      ...(entry ?? {}),
      equipmentId: item.id,
      kind: entryKind,
      date,
      quantity: n,
      ...(entryKind === 'bought' ? { price: paid == null ? null : Math.round(paid * 100) / 100 } : { price: undefined }),
      ...(entryKind === 'removed' ? { reason } : {}),
      note: note.trim(),
      cellarEntryId: null,
      pourId: null,
    });
    toast(entry ? 'Updated' : kind === 'add' ? `${n} added` : kind === 'remove' ? `${n} removed` : 'Counted');
    onClose();
  };

  const title = titled ?? (entry ? 'Change entry' : kind === 'add' ? `Add ${item.name}` : kind === 'remove' ? `Remove ${item.name}` : `Count ${item.name}`);
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {kind === 'add' && (
          <Segmented<'bought' | 'added'>
            label="How you got them"
            value={how}
            options={[
              { id: 'bought', label: 'Bought' },
              { id: 'added', label: 'Free or saved' },
            ]}
            onChange={(v) => (setError(''), setHow(v))}
          />
        )}
        {kind === 'remove' && (
          <Segmented<'broken' | 'gave' | 'other'>
            label="Why"
            value={reason}
            options={[
              { id: 'broken', label: 'Broken' },
              { id: 'gave', label: 'Gave away' },
              { id: 'other', label: 'Other' },
            ]}
            onChange={setReason}
          />
        )}
        <Field label={kind === 'count' ? 'How many you have' : 'How many'}>
          <input type="text" inputMode="numeric" value={count} placeholder="12" autoFocus onChange={(e) => (setError(''), setCount(e.target.value))} />
        </Field>
        {kind === 'add' && how === 'bought' && costsOn && (
            <Field label={`Price (${currency}, optional)`} hint={n != null && n > 1 && typed != null ? (priceFor === 'total' ? `${fmtMoney(typed / n, currency)} each.` : `${fmtMoney(typed * n, currency)} in all.`) : undefined}>
              <div className="price-row">
                <input name="price" type="text" inputMode="decimal" aria-label="Price" value={price} placeholder="12.99" onChange={(e) => (setError(''), setPriceTyped(true), setPrice(e.target.value))} />
                {n != null && n > 1 && (
                  <Segmented<'each' | 'total'>
                    label="Price for"
                    value={priceFor}
                    options={[
                      { id: 'each', label: 'Each' },
                      { id: 'total', label: 'Total' },
                    ]}
                    onChange={(next) => {
                      // A price typed here stays as typed; one filled in is carried across.
                      if (next !== priceFor && typed != null && !priceTyped) setPrice(String(Math.round((next === 'total' ? typed * n : typed / n) * 100) / 100));
                      setPriceFor(next);
                    }}
                  />
                )}
              </div>
            </Field>
        )}
        <Field label="When">
          <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note (optional)">
          <input
            type="text"
            value={note}
            placeholder={kind === 'add' ? (how === 'bought' ? 'Where from' : 'Saved from store-bought wine') : kind === 'remove' ? 'Dropped two while sanitizing' : ''}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        {preview && <p className="stock-preview">{preview}</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {entry ? 'Save' : kind === 'add' ? `Add${n ? ` ${n}` : ''}` : kind === 'remove' ? `Remove${n ? ` ${n}` : ''}` : 'Save count'}
        </button>
        {extra}
        {entry && (
          <button type="button" className="btn btn-danger-quiet btn-block" onClick={() => setRemoving(true)}>
            Remove this entry
          </button>
        )}
      </form>
      {removing && entry && (
        <ConfirmSheet
          title="Remove this entry?"
          message="How many you have and the average price are worked out again without it."
          confirmLabel="Remove"
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await packaging.remove(entry.id);
            toast('Entry removed');
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}

function PackLowSheet({ item, onClose }: { item: Equipment; onClose: () => void }) {
  const [value, setValue] = useState(item.lowAt != null ? String(item.lowAt + 1) : '');
  const [error, setError] = useState('');
  const save = async (lowAt: number | null) => {
    await equipment.save({ ...item, lowAt });
    toast(lowAt == null ? 'Low warning off' : `Warns under ${lowAt + 1}`);
    onClose();
  };
  return (
    <Sheet title="Low warning" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const v = parseNum(value);
          if (v == null || v < 1 || !Number.isInteger(v)) return setError('Enter a number, such as 12.');
          void save(v - 1);
        }}
      >
        <p className="muted">{item.name} shows as Low, and goes on your shopping list, when you have fewer than this.</p>
        <Field label="Warn me under">
          <input type="text" inputMode="numeric" value={value} placeholder="12" autoFocus onChange={(e) => (setError(''), setValue(e.target.value))} />
        </Field>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          Save
        </button>
        {item.lowAt != null && (
          <button type="button" className="btn btn-quiet btn-block" onClick={() => void save(null)}>
            Turn off the warning
          </button>
        )}
      </form>
    </Sheet>
  );
}

/** Add a bottle or closure, or change one: what it is, its size or kind, and how many you have now. */
export function PackagingForm({ item, onClose }: { item: Equipment | null; onClose: () => void }) {
  const [what, setWhat] = useState<'bottle' | 'closure'>(item?.packaging ?? 'bottle');
  // The size in the units bottling offers: ml, or whole fluid ounces for the likes of 12 oz flip-tops.
  const start = item?.bottleSizeMl ? lineFromCellar({ id: '', bottleSizeMl: item.bottleSizeMl, notes: '' }, 0) : null;
  const [size, setSize] = useState(start?.size ?? '750');
  const [sizeUnit, setSizeUnit] = useState<BottleUnit>(start?.unit ?? 'ml');
  const [needsClosure, setNeedsClosure] = useState(item?.needsClosure !== false);
  const [closureKind, setClosureKind] = useState<ClosureKind>(item?.closureKind ?? 'cork');
  const [name, setName] = useState(item?.name ?? '');
  const [have, setHave] = useState('');
  // With how many you have, what they cost: recorded as bought, so costs work. The total by default.
  const costsOn = useFeature('costs');
  const currency = currencyOf(useSettings());
  const [price, setPrice] = useState('');
  const [priceFor, setPriceFor] = useState<'each' | 'total'>('total');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const sizeMl = (() => {
    const v = parseNum(size);
    return v != null && v > 0 ? Math.round(v * (BOTTLE_UNITS.find((u) => u.id === sizeUnit)?.ml ?? 1)) : null;
  })();
  const suggested = what === 'bottle' ? `${fmtBottleSize(sizeMl) || 'Wine'} bottles` : `${CLOSURE_KINDS.find((k) => k.id === closureKind)?.label ?? 'Closure'}s`;

  const save = async () => {
    if (what === 'bottle' && size.trim() && sizeMl == null) return setError('Enter the size, such as 750.');
    const now = have.trim() ? parseNum(have) : null;
    if (have.trim() && (now == null || now < 0 || !Number.isInteger(now))) return setError('Enter how many you have, such as 18, or leave it empty.');
    const typed = price.trim() ? parseNum(price.replace(/[^0-9.,-]/g, '')) : null;
    if (price.trim() && (typed == null || typed < 0)) return setError('Enter the price, such as 12.99, or leave it empty.');
    const paid = typed == null || now == null || now === 0 ? null : priceFor === 'total' || now <= 1 ? typed : typed * now;
    const saved = await equipment.save({
      ...(item ?? {}),
      name: name.trim() || suggested,
      kind: 'packaging',
      packaging: what,
      ...(what === 'bottle' ? { bottleSizeMl: sizeMl, needsClosure, closureKind: undefined } : { closureKind, bottleSizeMl: null, needsClosure: undefined }),
      notes: notes.trim(),
    });
    // With a price, they were bought: the price is what they cost, so costs and the average work.
    // Without one, it's just a count of what's on hand.
    if (now != null && paid != null) await packaging.save({ equipmentId: saved.id, kind: 'bought', date: nowLocal(), quantity: now, price: Math.round(paid * 100) / 100, note: '', cellarEntryId: null, pourId: null });
    else if (now != null) await packaging.save({ equipmentId: saved.id, kind: 'counted', date: nowLocal(), quantity: now, note: '', cellarEntryId: null, pourId: null });
    toast(item ? 'Saved' : `${saved.name} added`);
    onClose();
    if (!item) navigate(`/equipment/${saved.id}`);
  };

  return (
    <Sheet title={item ? `Edit ${item.name}` : 'Add bottles or supplies'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Segmented<'bottle' | 'closure'>
          label="What it is"
          value={what}
          options={[
            { id: 'bottle', label: 'Bottles' },
            { id: 'closure', label: 'Corks, caps and capsules' },
          ]}
          onChange={setWhat}
        />
        {what === 'bottle' ? (
          <>
            <div className="form-pair">
              <Field label="Size">
                <input type="text" inputMode="decimal" value={size} placeholder="750" onChange={(e) => (setError(''), setSize(e.target.value))} />
              </Field>
              <Field label="Unit">
                <select
                  value={sizeUnit}
                  onChange={(e) => {
                    const unit = e.target.value as BottleUnit;
                    setSizeUnit(unit);
                    setSize(UNIT_START_SIZE[unit]);
                  }}
                >
                  {BOTTLE_UNITS.filter((u) => u.id !== 'other').map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <label className="check-field">
              <input name="needs-closure" type="checkbox" checked={needsClosure} onChange={(e) => setNeedsClosure(e.target.checked)} />
              <span>Needs a cork or cap (untick for swing tops)</span>
            </label>
          </>
        ) : (
          <Field label="Kind">
            <select value={closureKind} onChange={(e) => setClosureKind(e.target.value as ClosureKind)}>
              {CLOSURE_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Name" hint={name.trim() ? undefined : `Left empty, it's called ${suggested}.`}>
          <input type="text" value={name} placeholder={suggested} onChange={(e) => setName(e.target.value)} />
        </Field>
        {!item && (
          <Field label="How many you have (optional)">
            <input type="text" inputMode="numeric" value={have} placeholder="0" onChange={(e) => (setError(''), setHave(e.target.value))} />
          </Field>
        )}
        {!item && costsOn && (parseNum(have) ?? 0) > 0 && (
          <Field
            label={`Price (${currency}, optional)`}
            hint={
              (parseNum(have) ?? 0) > 1 && parseNum(price) != null
                ? priceFor === 'total'
                  ? `${fmtMoney(parseNum(price)! / parseNum(have)!, currency)} each. With a price, they're recorded as bought.`
                  : `${fmtMoney(parseNum(price)! * parseNum(have)!, currency)} in all. With a price, they're recorded as bought.`
                : "With a price, they're recorded as bought, so their costs count. Without one, it's just a count."
            }
          >
            <div className="price-row">
              <input name="price" type="text" inputMode="decimal" aria-label="Price" value={price} placeholder="12.99" onChange={(e) => (setError(''), setPrice(e.target.value))} />
              {(parseNum(have) ?? 0) > 1 && (
                <Segmented<'each' | 'total'>
                  label="Price for"
                  value={priceFor}
                  options={[
                    { id: 'each', label: 'Each' },
                    { id: 'total', label: 'Total' },
                  ]}
                  onChange={setPriceFor}
                />
              )}
            </div>
          </Field>
        )}
        <Field label="Notes (optional)">
          <input type="text" value={notes} placeholder={what === 'bottle' ? 'Clear, punted' : 'Size 9, for wine bottles'} onChange={(e) => setNotes(e.target.value)} />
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
          <button type="button" className="btn btn-danger-quiet btn-block" onClick={() => setDeleting(true)}>
            Delete {item.name}
          </button>
        )}
      </form>
      {deleting && item && (
        <ConfirmSheet
          title={`Delete ${item.name}?`}
          message="Its history goes with it. Bottles already in your cellar stay there."
          confirmLabel="Delete"
          tone="danger"
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await equipment.remove(item.id);
            toast(`${item.name} deleted`);
            onClose();
            navigate('/equipment', { replace: true });
          }}
        />
      )}
    </Sheet>
  );
}

/** Adds the common bottles and supplies you don't have yet, at none. Returns how many were added. */
export async function addCommonPackaging(have: Equipment[]): Promise<number> {
  const names = new Set(have.map((h) => h.name.trim().toLowerCase()));
  let added = 0;
  for (const p of COMMON_PACKAGING) {
    if (names.has(p.name.toLowerCase())) continue;
    await equipment.save({ ...p, kind: 'packaging', notes: '' });
    added++;
  }
  return added;
}
