// Plan bottling, for a batch not bottled yet: the bottles, closures and extras it would take, in one
// or more sizes, against what you have, with what's short added to the shopping list when you ask.
// Nothing is taken out until you bottle.

import { useState } from 'react';
import { Field, Sheet, toast } from '../../components/ui.tsx';
import { NO_PICK, PackFields, defaultPick, takenBy, type PackPick } from '../../components/PackFields.tsx';
import { shopping } from '../../db/store.ts';
import type { Batch, Equipment } from '../../db/types.ts';
import { Icon } from '../../icons/Icon.tsx';
import { fmtBottle, newId, parseNum, plural } from '../../lib/format.ts';
import { usePackaging, type PackagingView } from '../../lib/usePackaging.ts';

interface PlanLine {
  id: string;
  pick: PackPick;
  /** Typed, or null to follow the volume left for this size. */
  count: string | null;
}

export function PlanBottlingSheet({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const packs = usePackaging();
  const [lines, setLines] = useState<PlanLine[] | null>(null);
  if (!packs) return null;
  const bottles = packs.items.filter((i) => i.packaging === 'bottle');
  const all = lines ?? [{ id: 'first', pick: startPick(packs, bottles), count: null }];
  const volumeMl = batch.volumeL != null ? batch.volumeL * 1000 : null;

  // Until typed, a size's count is what the volume left after the sizes above fills.
  const counts: number[] = [];
  let left = volumeMl;
  for (const line of all) {
    const size = bottles.find((b) => b.id === line.pick.bottleId)?.bottleSizeMl ?? null;
    const n = line.count != null ? (parseNum(line.count) ?? 0) : left != null && size ? Math.max(0, Math.floor(left / size)) : 0;
    counts.push(n);
    if (left != null && size) left -= n * size;
  }
  // What the sizes hold, in mL.
  const total = all.reduce((sum, line, i) => sum + counts[i] * (bottles.find((b) => b.id === line.pick.bottleId)?.bottleSizeMl ?? 0), 0);
  const update = (id: string, patch: Partial<PlanLine>) => setLines(all.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const addSize = () => {
    const used = new Set(all.map((l) => l.pick.bottleId));
    const next = bottles.find((b) => !used.has(b.id));
    setLines([...all, { id: newId(), pick: next ? defaultPick(packs, next.bottleSizeMl ?? null) : NO_PICK, count: null }]);
  };

  // What it all takes, against what you have.
  const taken = takenBy(all.map((l, i) => ({ pick: l.pick, count: counts[i] })));
  const rows = [...taken]
    .map(([id, need]) => ({ item: packs.items.find((i) => i.id === id), need, have: packs.ledgers.get(id)?.count ?? 0 }))
    .filter((r): r is { item: Equipment; need: number; have: number } => !!r.item && r.need > 0)
    .map((r) => ({ ...r, short: Math.max(0, r.need - r.have) }));
  const short = rows.filter((r) => r.short > 0);

  const addToList = async () => {
    for (const r of short)
      await shopping.save({ kind: 'item', type: 'gear', gearKind: 'gear', name: r.item.name, ingredientId: null, equipmentId: r.item.id, quantity: r.short, unit: '', note: `For bottling ${batch.name}`, done: false });
    toast(`${plural(short.length, 'item')} added to your shopping list`);
    onClose();
  };

  return (
    <Sheet title="Plan bottling" onClose={onClose}>
      <div className="form">
        <p className="muted">What {batch.name} would take, against what you have. Nothing comes out until you bottle it.</p>
        {all.map((line, i) => (
          <fieldset key={line.id} className="bottle-line" aria-label={`Bottle size ${i + 1}`}>
            <PackFields
              count={counts[i]}
              packs={packs}
              pick={line.pick}
              bottleLabel="Bottles"
              onPick={(pick) => {
                // A different bottle size: its usual closure, and the count follows the volume again.
                const sizeChanged = pick.bottleId !== line.pick.bottleId;
                update(line.id, sizeChanged ? { pick: { ...defaultPick(packs, bottles.find((b) => b.id === pick.bottleId)?.bottleSizeMl ?? null), bottleId: pick.bottleId, extraIds: pick.extraIds }, count: line.count } : { pick });
              }}
              takenBefore={takenBy(all.slice(0, i).map((l, n) => ({ pick: l.pick, count: counts[n] })))}
              afterBottle={
                            <Field label="How many" hint={line.count == null && volumeMl != null ? `What ${i === 0 ? `${batch.name}'s volume` : 'the volume left'} fills.` : undefined}>
                              <input type="text" inputMode="numeric" value={line.count ?? String(counts[i])} placeholder="25" onChange={(e) => update(line.id, { count: e.target.value })} />
                            </Field>
              }
            />
            {all.length > 1 && (
              <button type="button" className="btn btn-quiet btn-small bottle-line-remove" onClick={() => setLines(all.filter((l) => l.id !== line.id))}>
                <Icon name="trash" size={16} />
                Remove this size
              </button>
            )}
          </fieldset>
        ))}
        {bottles.length > 1 && (
          <button type="button" className="btn btn-block" onClick={addSize}>
            <Icon name="plus" size={20} />
            Add another size
          </button>
        )}
        {/* The same guide as Bottle this batch: what the sizes hold against the batch's volume. */}
        <p className="bottle-total" aria-live="polite">
          Total: {fmtBottle(total)}
          {volumeMl != null && ` of ${fmtBottle(volumeMl)}`}
          <span className="field-hint">A guide only; some loss when bottling is normal.</span>
        </p>
        {volumeMl != null && total > volumeMl * 1.02 && (
          <p className="warning" role="note">
            That's more than this batch holds ({fmtBottle(volumeMl)}). Check the bottle count, or the batch's volume in Batch Edit.
          </p>
        )}
        {rows.length > 0 && (
          <ul className="plan-rows" aria-label="What it takes">
            {rows.map((r) => (
              <li key={r.item.id} className={r.short > 0 ? 'plan-short' : ''}>
                <strong>
                  {r.need} × {r.item.name}
                </strong>
                <span>{r.short > 0 ? `You have ${r.have}, ${r.short} short` : `You have ${r.have}`}</span>
              </li>
            ))}
          </ul>
        )}
        {short.length > 0 ? (
          <button type="button" className="btn btn-primary btn-block" onClick={() => void addToList()}>
            Add what's short to your shopping list
          </button>
        ) : (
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

/** The first size: the bottles used most for bottling, or 750 mL ones, or the first, with their closure. */
function startPick(packs: PackagingView, bottles: Equipment[]): PackPick {
  const uses = new Map<string, number>();
  for (const e of packs.entries) if (e.kind === 'bottled') uses.set(e.equipmentId, (uses.get(e.equipmentId) ?? 0) + e.quantity);
  const mostUsed = [...bottles].sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0)).find((b) => (uses.get(b.id) ?? 0) > 0);
  const bottle = mostUsed ?? bottles.find((b) => b.bottleSizeMl === 750) ?? bottles[0];
  return bottle ? defaultPick(packs, bottle.bottleSizeMl ?? null) : NO_PICK;
}
