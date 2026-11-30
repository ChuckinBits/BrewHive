// Plan bottling, for a batch in aging: how many bottles it fills against your empties and closures,
// with what's short added to the shopping list when you ask. Nothing is taken out until you bottle.

import { useState } from 'react';
import { Field, Sheet, toast } from '../../components/ui.tsx';
import { shopping } from '../../db/store.ts';
import type { Batch, Equipment } from '../../db/types.ts';
import { parseNum, plural } from '../../lib/format.ts';
import { usePackaging } from '../../lib/usePackaging.ts';

export function PlanBottlingSheet({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const packs = usePackaging();
  const bottles = packs?.items.filter((i) => i.packaging === 'bottle') ?? [];
  const closures = packs?.items.filter((i) => i.packaging === 'closure') ?? [];
  // To start: the bottles used most for bottling, or 750 mL ones, or the first; then the cork used
  // most, or the first cork.
  const mostUsed = (list: Equipment[]) => {
    const uses = new Map<string, number>();
    for (const e of packs?.entries ?? []) if (e.kind === 'bottled') uses.set(e.equipmentId, (uses.get(e.equipmentId) ?? 0) + e.quantity);
    return [...list].sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0))[0];
  };
  const startBottle = (packs?.entries.some((e) => e.kind === 'bottled') ? mostUsed(bottles) : undefined) ?? bottles.find((b) => b.bottleSizeMl === 750) ?? bottles[0];
  const [bottleId, setBottleId] = useState<string | null>(null);
  const [closureId, setClosureId] = useState<string | null>(null);
  const [extraId, setExtraId] = useState('');
  const [count, setCount] = useState<string | null>(null);
  if (!packs) return null;

  const bottle = bottles.find((b) => b.id === (bottleId ?? startBottle?.id ?? ''));
  const corks = closures.filter((c) => c.closureKind !== 'capsule');
  const startClosure = bottle?.needsClosure === false ? undefined : (mostUsed(corks) ?? corks[0]);
  const closure = closures.find((c) => c.id === (closureId ?? startClosure?.id ?? ''));
  const extra = closures.find((c) => c.id === extraId);
  const fills = batch.volumeL != null && bottle?.bottleSizeMl ? Math.floor((batch.volumeL * 1000) / bottle.bottleSizeMl) : null;
  const n = parseNum(count ?? (fills != null ? String(fills) : '')) ?? 0;
  const rows = [bottle, closure, extra]
    .filter((i): i is Equipment => !!i)
    .map((item) => {
      const have = packs.ledgers.get(item.id)?.count ?? 0;
      return { item, have, short: Math.max(0, n - have) };
    });
  const short = rows.filter((r) => r.short > 0);

  const addToList = async () => {
    for (const r of short)
      await shopping.save({ kind: 'item', type: 'gear', gearKind: 'gear', name: r.item.name, ingredientId: null, equipmentId: r.item.id, quantity: r.short, unit: '', note: `For bottling ${batch.name}`, done: false });
    toast(`${plural(short.length, 'item')} added to your shopping list`);
    onClose();
  };

  const select = (label: string, value: string, list: Equipment[], onChange: (id: string) => void) => (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">None</option>
        {list.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </select>
    </Field>
  );

  return (
    <Sheet title="Plan bottling" onClose={onClose}>
      <div className="form">
        <p className="muted">What {batch.name} would take, against what you have. Nothing comes out until you bottle it.</p>
        {select('Bottles', bottle?.id ?? '', bottles, setBottleId)}
        <Field label="How many" hint={fills != null ? `About ${fills} from ${batch.name}'s volume.` : undefined}>
          <input type="text" inputMode="numeric" value={count ?? (fills != null ? String(fills) : '')} placeholder="25" onChange={(e) => setCount(e.target.value)} />
        </Field>
        {select('Closed with', closure?.id ?? '', closures, setClosureId)}
        {closures.length > 1 && select('Extras (optional)', extraId, closures, setExtraId)}
        {n > 0 && rows.length > 0 && (
          <ul className="plan-rows">
            {rows.map((r) => (
              <li key={r.item.id} className={r.short > 0 ? 'plan-short' : ''}>
                <strong>{r.item.name}</strong>
                <span>{r.short > 0 ? `You have ${r.have}, ${r.short} short` : `You have ${r.have}, enough`}</span>
              </li>
            ))}
          </ul>
        )}
        {short.length > 0 ? (
          <button type="button" className="btn btn-primary btn-block" onClick={() => void addToList()}>
            Add {short.map((r) => `${r.short} × ${r.item.name}`).join(' and ')} to your shopping list
          </button>
        ) : (
          n > 0 &&
          rows.length > 0 && (
            <button type="button" className="btn btn-block" onClick={onClose}>
              You have enough
            </button>
          )
        )}
      </div>
    </Sheet>
  );
}
