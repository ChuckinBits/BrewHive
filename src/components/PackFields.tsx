import type { ReactNode } from 'react';
// Picking the bottles, closure and extras (such as capsules) one bottle size takes, for Bottle this
// batch and Plan bottling. Each warns when there aren't enough, counting what earlier sizes take too.

import { Field } from './ui.tsx';
import { Icon } from '../icons/Icon.tsx';
import type { PackagingView } from '../lib/usePackaging.ts';

/** What one size takes: a bottle, a closure and any extras, or none ('') of each. */
export interface PackPick {
  bottleId: string;
  closureId: string;
  extraIds: string[];
}
export const NO_PICK: PackPick = { bottleId: '', closureId: '', extraIds: [] };

/** Everything a pick takes, bottle first. */
export const pickIds = (pick: PackPick): string[] => [pick.bottleId, pick.closureId, ...pick.extraIds].filter((id) => id !== '');

/**
 * To start: the bottles of this size (within 5 mL), and for those needing one, the closure used most
 * recently, or else the first cork. Extras start at none.
 */
export function defaultPick(packs: PackagingView | undefined, ml: number | null): PackPick {
  if (!packs) return NO_PICK;
  const bottle = ml == null ? undefined : packs.items.find((i) => i.packaging === 'bottle' && i.bottleSizeMl != null && Math.abs(i.bottleSizeMl - ml) <= 5);
  if (!bottle || bottle.needsClosure === false) return { ...NO_PICK, bottleId: bottle?.id ?? '' };
  return { bottleId: bottle.id, closureId: defaultClosure(packs), extraIds: [] };
}

/** The closure to start with: the one used most recently for bottling, or else the first cork. */
export function defaultClosure(packs: PackagingView): string {
  const closures = packs.items.filter((i) => i.packaging === 'closure' && i.closureKind !== 'capsule');
  const lastUsed = [...packs.entries].filter((e) => e.kind === 'bottled' && closures.some((c) => c.id === e.equipmentId)).sort((a, b) => b.date.localeCompare(a.date))[0];
  return (closures.find((c) => c.id === lastUsed?.equipmentId) ?? closures.find((c) => c.closureKind === 'cork') ?? closures[0])?.id ?? '';
}

/** Bottles marked No closure needed (swing tops): they're never closed with anything, though extras still go on. */
export const closesItself = (packs: PackagingView | undefined, bottleId: string) => !!bottleId && packs?.items.find((i) => i.id === bottleId)?.needsClosure === false;

/** A pick as it counts: bottles that need no closure take none, whatever was picked before. */
export const withoutClosureIfNone = (packs: PackagingView | undefined, pick: PackPick): PackPick => (closesItself(packs, pick.bottleId) && pick.closureId ? { ...pick, closureId: '' } : pick);

/** How many of each item the picks take, for counting what later sizes have left. */
export function takenBy(picks: { pick: PackPick; count: number }[]): Map<string, number> {
  const taken = new Map<string, number>();
  for (const { pick, count } of picks) for (const id of pickIds(pick)) taken.set(id, (taken.get(id) ?? 0) + count);
  return taken;
}

export function PackFields({
  count,
  packs,
  pick,
  onPick,
  takenBefore,
  bottleLabel = 'From your bottles',
  afterBottle,
}: {
  /** How many bottles this size fills. */
  count: number;
  packs: PackagingView;
  pick: PackPick;
  onPick: (next: PackPick) => void;
  /** What earlier sizes take of each, so a warning counts them too. */
  takenBefore?: Map<string, number>;
  bottleLabel?: string;
  /** Shown right after the bottles, such as Plan bottling's How many. */
  afterBottle?: ReactNode;
}) {
  const bottles = packs.items.filter((i) => i.packaging === 'bottle');
  const closures = packs.items.filter((i) => i.packaging === 'closure');
  const short = (id: string) => {
    if (!id) return '';
    const have = Math.max(0, (packs.ledgers.get(id)?.count ?? 0) - (takenBefore?.get(id) ?? 0));
    return count > have ? `You have ${have}${takenBefore?.get(id) ? ' after the sizes above' : ''}, ${count - have} short. The rest won't come off what you have.` : '';
  };
  const label = (id: string) => {
    const i = packs.items.find((x) => x.id === id)!;
    return `${i.name} · ${packs.ledgers.get(i.id)?.count ?? 0} ${i.packaging === 'bottle' ? 'empty' : 'on hand'}`;
  };
  const warning = (id: string) =>
    short(id) && (
      <p className="stock-warning" role="status">
        <Icon name="info" size={16} />
        <span>{short(id)}</span>
      </p>
    );
  // Extras can be any closure but the one it's closed with, and each only once.
  const extraChoices = (current: string) => closures.filter((c) => c.id !== pick.closureId && (c.id === current || !pick.extraIds.includes(c.id)));
  const canAddExtra = extraChoices('').length > 0;

  return (
    <div className="bottle-pack">
      {bottles.length > 0 && (
        <>
          <Field label={bottleLabel}>
            <select
              value={pick.bottleId}
              onChange={(e) => {
                const bottleId = e.target.value;
                // Swing tops take no closure; from those to bottles that need one, start at the usual closure.
                const closureId = closesItself(packs, bottleId) ? '' : closesItself(packs, pick.bottleId) && !pick.closureId ? defaultClosure(packs) : pick.closureId;
                onPick({ ...pick, bottleId, closureId, extraIds: pick.extraIds.filter((x) => x !== closureId) });
              }}
            >
              <option value="">None</option>
              {bottles.map((i) => (
                <option key={i.id} value={i.id}>
                  {label(i.id)}
                </option>
              ))}
            </select>
          </Field>
          {afterBottle}
          {warning(pick.bottleId)}
        </>
      )}
      {closures.length > 0 && !closesItself(packs, pick.bottleId) && (
        <>
          <Field label="Closed with">
            <select
              value={pick.closureId}
              // An extra can't also be the closure: picking it as the closure takes it out of the extras.
              onChange={(e) => onPick({ ...pick, closureId: e.target.value, extraIds: pick.extraIds.filter((x) => x !== e.target.value) })}
            >
              <option value="">None</option>
              {closures.map((i) => (
                <option key={i.id} value={i.id}>
                  {label(i.id)}
                </option>
              ))}
            </select>
          </Field>
          {warning(pick.closureId)}
        </>
      )}
      {pick.extraIds.map((extraId, n) => (
        <div key={n} className="pack-extra">
          <div className="pack-extra-row">
            <Field label={pick.extraIds.length > 1 ? `Extra ${n + 1}` : 'Extra'}>
              <select value={extraId} aria-label={pick.extraIds.length > 1 ? `Extra ${n + 1}` : 'Extra'} onChange={(e) => onPick({ ...pick, extraIds: pick.extraIds.map((x, i) => (i === n ? e.target.value : x)) })}>
                {extraChoices(extraId).map((i) => (
                  <option key={i.id} value={i.id}>
                    {label(i.id)}
                  </option>
                ))}
              </select>
            </Field>
            <button type="button" className="icon-btn" aria-label={`Remove extra ${n + 1}`} onClick={() => onPick({ ...pick, extraIds: pick.extraIds.filter((_, i) => i !== n) })}>
              <Icon name="close" size={18} />
            </button>
          </div>
          {warning(extraId)}
        </div>
      ))}
      {canAddExtra && (
        <button type="button" className="btn btn-quiet btn-small pack-add-extra" onClick={() => onPick({ ...pick, extraIds: [...pick.extraIds, (extraChoices('').find((c) => c.closureKind === 'capsule') ?? extraChoices('')[0]).id] })}>
          <Icon name="plus" size={16} />
          {pick.extraIds.length ? 'Add another extra' : 'Add an extra, like a capsule'}
        </button>
      )}
    </div>
  );
}
