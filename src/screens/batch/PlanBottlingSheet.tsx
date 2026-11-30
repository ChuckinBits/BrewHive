// Plan bottling, for a batch not bottled yet: the bottles, closures and extras it would take, in one
// or more sizes, against what you have, with what's short added to the shopping list when you ask.
// Nothing is taken out until you bottle.

import { Sheet, toast } from '../../components/ui.tsx';
import { takenBy } from '../../components/PackFields.tsx';
import { equipment, shopping } from '../../db/store.ts';
import type { Batch, Equipment } from '../../db/types.ts';
import { parseNum, plural } from '../../lib/format.ts';
import { lineBottleMl, newBottleName } from '../../lib/bottling.ts';
import { usePackaging, type PackagingView } from '../../lib/usePackaging.ts';
import { BottleLinesFields, useBottleLines } from './BottleLines.tsx';

export function PlanBottlingSheet({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const packs = usePackaging();
  return packs ? <Plan batch={batch} packs={packs} onClose={onClose} /> : null;
}

function Plan({ batch, packs, onClose }: { batch: Batch; packs: PackagingView; onClose: () => void }) {
  const volumeMl = batch.volumeL != null ? batch.volumeL * 1000 : null;
  // The same sizes as Bottle this batch, starting at the bottles used most.
  const sizes = useBottleLines({ volumeMl, packs, first: startBottle(packs)?.bottleSizeMl ?? null });
  const { lines, pickFor } = sizes;
  const counts = lines.map((l) => parseNum(l.count) ?? 0);

  // What it all takes, against what you have; sizes ticked to track are new bottles, none on hand.
  const taken = takenBy(lines.map((l, i) => ({ pick: pickFor(l), count: counts[i] })));
  const rows: { key: string; name: string; need: number; have: number; short: number; item: Equipment | null; ml: number | null }[] = [
    ...[...taken]
      .map(([id, need]) => ({ item: packs.items.find((i) => i.id === id), need, have: packs.ledgers.get(id)?.count ?? 0 }))
      .filter((r): r is { item: Equipment; need: number; have: number } => !!r.item && r.need > 0)
      .map((r) => ({ key: r.item.id, name: r.item.name, need: r.need, have: r.have, short: Math.max(0, r.need - r.have), item: r.item, ml: null })),
    ...lines
      .map((l, i) => ({ l, need: counts[i] }))
      .filter(({ l, need }) => sizes.tracked(l) && need > 0)
      .map(({ l, need }) => {
        const ml = Math.round(lineBottleMl(l)!);
        return { key: l.id, name: newBottleName(l, ml), need, have: 0, short: need, item: null, ml };
      }),
  ];
  const short = rows.filter((r) => r.short > 0);

  const addToList = async () => {
    for (const r of short) {
      // A size ticked to track becomes bottles in your supplies, none yet, to buy.
      const item =
        r.item ??
        (await equipment.save({ name: r.name, kind: 'packaging', packaging: 'bottle', bottleSizeMl: r.ml, needsClosure: true, notes: '' } as Equipment));
      await shopping.save({ kind: 'item', type: 'gear', gearKind: 'gear', name: item.name, ingredientId: null, equipmentId: item.id, quantity: r.short, unit: '', note: `For bottling ${batch.name}`, done: false });
    }
    toast(`${plural(short.length, 'item')} added to your shopping list`);
    onClose();
  };

  return (
    <Sheet title="Plan bottling" onClose={onClose}>
      <div className="form">
        <p className="muted">What {batch.name} would take, against what you have. Nothing comes out until you bottle it.</p>
        <BottleLinesFields state={sizes} trackHint="None of yours are this size. Ticked, they're added to your bottles and supplies with what's short." />
        {rows.length > 0 && (
          <ul className="plan-rows" aria-label="What it takes">
            {rows.map((r) => (
              <li key={r.key} className={r.short > 0 ? 'plan-short' : ''}>
                <strong>
                  {r.need} × {r.name}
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

/** The first size: the bottles used most for bottling, or 750 mL ones, or the first. */
function startBottle(packs: PackagingView): Equipment | undefined {
  const bottles = packs.items.filter((i) => i.packaging === 'bottle' && i.bottleSizeMl);
  const uses = new Map<string, number>();
  for (const e of packs.entries) if (e.kind === 'bottled') uses.set(e.equipmentId, (uses.get(e.equipmentId) ?? 0) + e.quantity);
  const mostUsed = [...bottles].sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0)).find((b) => (uses.get(b.id) ?? 0) > 0);
  return mostUsed ?? bottles.find((b) => b.bottleSizeMl === 750) ?? bottles[0];
}
