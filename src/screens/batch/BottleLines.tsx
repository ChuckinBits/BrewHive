// The bottle sizes of a bottling, shared by Bottle this batch and Plan bottling: for each size, the
// bottles it's filled from (yours, or None), how many, and the size; then the total against the batch.
//
// Auto-calculate bottles (on unless editing a bottling, and until unticked): the size just edited
// keeps its count, and the others' counts fill the batch as closely as they can without going over
// (see autoCalc). So adding 2 × 375 mL to a 1 gal batch of 750s takes the 750s from 5 to 4.

import { useState } from 'react';
import { Field } from '../../components/ui.tsx';
import { NO_PICK, PackFields, defaultPick, takenBy, withoutClosureIfNone, type PackPick } from '../../components/PackFields.tsx';
import { Icon } from '../../icons/Icon.tsx';
import { fmtBottle, newId, parseNum } from '../../lib/format.ts';
import { fmtBottleSize } from '../../lib/packaging.ts';
import { BOTTLE_UNITS, UNIT_START_SIZE, autoCalc, betterSize, lineBottleMl, lineFromCellar, newLine, totalMl, type BottleLine, type BottleUnit } from '../../lib/bottling.ts';
import type { PackagingView } from '../../lib/usePackaging.ts';

/** A line set to a bottle's size: mL, or whole fluid ounces for the likes of 12 oz flip-tops. */
function sized(line: BottleLine, ml: number): BottleLine {
  const { size, unit } = lineFromCellar({ id: '', bottleSizeMl: ml, notes: '' }, 0);
  return { ...line, size, unit, container: '' };
}

export interface BottleLinesState {
  /** The lines as shown and saved. */
  lines: BottleLine[];
  /** The size just edited, which auto-calculate keeps as entered. */
  anchor: string | null;
  /** With auto-calculate on: the size whose count alone is more than the batch holds. */
  overId: string | null;
  /** What saving would say about that, or null. */
  autoError: string | null;
  /** Puts in the counts of a tip's better size. */
  useTip: (lines: BottleLine[], ml: number) => void;
  packs: PackagingView | undefined;
  volumeMl: number | null;
  auto: boolean;
  setAuto: (on: boolean) => void;
  pickFor: (line: BottleLine) => PackPick;
  /** A size none of your bottles match, which can be tracked. */
  untracked: (line: BottleLine) => boolean;
  /** Ticked to track (and still untracked). */
  tracked: (line: BottleLine) => boolean;
  setTracked: (line: BottleLine, on: boolean) => void;
  update: (id: string, patch: Partial<BottleLine>) => void;
  pickBottles: (line: BottleLine, next: PackPick) => void;
  addSize: () => void;
  removeSize: (id: string) => void;
  /** Fills it in from a bottling being edited. */
  load: (lines: BottleLine[], picks: Record<string, PackPick>) => void;
  total: number;
  /** Called on any change, such as to clear an error. */
  onChange?: () => void;
}

export function useBottleLines({
  volumeMl,
  packs,
  noDefaultPick = false,
  startAuto = true,
  first,
  onChange,
}: {
  volumeMl: number | null;
  packs: PackagingView | undefined;
  /** An archived batch: bottles come out of yours only when picked. */
  noDefaultPick?: boolean;
  startAuto?: boolean;
  /** The first size, when not 750 mL: such as Plan bottling's most used bottles. */
  first?: number | null;
  onChange?: () => void;
}): BottleLinesState {
  const [auto, setAutoOn] = useState(startAuto);
  const [anchor, setAnchor] = useState<string | null>(null);
  const calc = (next: BottleLine[], anchorId: string | null, on = auto) => {
    if (!on || volumeMl == null) return next;
    const r = autoCalc(next, volumeMl, anchorId);
    return r.over ? next : r.lines;
  };
  // The first line is made once, filled in to the batch when auto-calculating.
  const [lines, setStored] = useState<BottleLine[]>(() => {
    const start = newLine(volumeMl);
    return calc([first ? sized(start, first) : start], null);
  });
  const [picks, setPicks] = useState<Record<string, PackPick>>({});
  const [track, setTrack] = useState<Record<string, boolean>>({});
  /** Changes the lines, keeping a size's count as entered and working out the rest. */
  const commit = (next: BottleLine[], anchorId: string | null) => {
    onChange?.();
    setAnchor(anchorId);
    setStored(calc(next, anchorId));
  };
  const anchorLine = auto && volumeMl != null ? lines.find((l) => l.id === anchor) : undefined;
  const anchorMl = anchorLine ? lineBottleMl(anchorLine) : null;
  const overId = anchorLine && anchorMl != null && anchorMl * (parseNum(anchorLine.count) ?? 0) > volumeMl! + 0.5 ? anchorLine.id : null;

  const pickFor = (line: BottleLine): PackPick => withoutClosureIfNone(packs, picks[line.id] ?? (noDefaultPick ? NO_PICK : defaultPick(packs, lineBottleMl(line))));
  const untracked = (line: BottleLine) => {
    const ml = lineBottleMl(line);
    return !!packs && !packs.off && ml != null && !pickFor(line).bottleId && !packs.items.some((i) => i.packaging === 'bottle' && i.bottleSizeMl != null && Math.abs(i.bottleSizeMl - ml) <= 5);
  };
  const dropPick = (id: string) => setPicks((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)));

  return {
    lines,
    anchor,
    overId,
    autoError: overId ? `That's more than this batch holds (${fmtBottle(volumeMl!)}). To bottle it anyway, untick Auto-calculate bottles.` : null,
    useTip: (next, ml) => {
      const added = next[next.length - 1];
      commit([...next.slice(0, -1), sized(added, ml)], anchor);
    },
    packs,
    volumeMl,
    auto,
    // Ticked again, it works out the counts around the size last edited; unticked, they stay as they are.
    setAuto: (on) => {
      setAutoOn(on);
      if (on) setStored(calc(lines, anchor, true));
    },
    pickFor,
    untracked,
    tracked: (line) => !!track[line.id] && untracked(line),
    setTracked: (line, on) => setTrack((all) => ({ ...all, [line.id]: on })),
    update: (id, patch) => {
      const sizeChanged = 'size' in patch || 'unit' in patch;
      // A size or unit typed in: the bottles follow it, yours that match, or None.
      if (sizeChanged) dropPick(id);
      // A count entered: that size keeps it, and the others work around it. A new size or unit alone
      // keeps the count only if it was entered; otherwise it's worked out again, as the others are.
      commit(
        lines.map((l) => (l.id === id ? { ...l, ...patch } : l)),
        'count' in patch ? id : anchor,
      );
    },
    pickBottles: (line, next) => {
      onChange?.();
      const was = pickFor(line).bottleId;
      setPicks((all) => ({ ...all, [line.id]: next }));
      // Picking bottles sets the size to theirs.
      const item = next.bottleId && next.bottleId !== was ? packs?.items.find((i) => i.id === next.bottleId) : undefined;
      if (item?.bottleSizeMl) commit(lines.map((l) => (l.id === line.id ? sized(l, item.bottleSizeMl!) : l)), anchor);
    },
    // Another size starts at 0, in bottles of yours not used yet if there are any.
    addSize: () => {
      const sizes = lines.map((l) => lineBottleMl(l));
      const unused = packs?.items.find((i) => i.packaging === 'bottle' && i.bottleSizeMl && !sizes.some((ml) => ml != null && Math.abs(ml - i.bottleSizeMl!) <= 5));
      const line: BottleLine = { ...newLine(null), id: newId(), count: '0' };
      commit([...lines, unused?.bottleSizeMl ? sized(line, unused.bottleSizeMl) : line], line.id);
    },
    removeSize: (id) => commit(lines.filter((l) => l.id !== id), anchor === id ? null : anchor),
    load: (next, nextPicks) => {
      setStored(next);
      setAnchor(null);
      setPicks(nextPicks);
      setAutoOn(false);
    },
    total: totalMl(lines),
    onChange,
  };
}

/** The sizes, Add another size, Auto-fill and the total against the batch's volume. */
export function BottleLinesFields({ state, trackHint }: { state: BottleLinesState; trackHint: string }) {
  const { lines, packs, volumeMl, auto, pickFor, update, total } = state;
  // A size not used yet that leaves clearly less behind: yours first, then the usual ones.
  const yours = (packs?.items ?? []).filter((i) => i.packaging === 'bottle' && i.bottleSizeMl).map((i) => i.bottleSizeMl!);
  const tip = auto && volumeMl != null && !state.overId ? betterSize(lines, volumeMl, state.anchor, yours) : null;
  return (
    <>
      {lines.map((line, i) => {
        const count = (
          <>
            <div className="bottle-line-fields">
              <Field label="Bottles filled">
                <input type="text" inputMode="numeric" value={line.count} aria-invalid={state.overId === line.id || undefined} onChange={(e) => update(line.id, { count: e.target.value })} />
              </Field>
              <Field label={line.unit === 'other' ? 'Size (mL)' : 'Size'}>
                <input type="text" inputMode="decimal" value={line.size} onChange={(e) => update(line.id, { size: e.target.value })} />
              </Field>
              <Field label="Unit">
                <select
                  value={line.unit}
                  onChange={(e) => {
                    const unit = e.target.value as BottleUnit;
                    // "Other" is measured in mL, so carry the current size over.
                    const ml = lineBottleMl(line);
                    update(line.id, { unit, size: unit === 'other' ? (ml ? String(Math.round(ml)) : '') : UNIT_START_SIZE[unit] });
                  }}
                >
                  {BOTTLE_UNITS.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {state.overId === line.id && (
              <p className="field-error" role="alert">
                {state.autoError}
              </p>
            )}
          </>
        );
        return (
          <fieldset key={line.id} className="bottle-line" aria-label={`Bottle size ${i + 1}`}>
            {packs && packs.items.length > 0 ? (
              <PackFields
                count={parseNum(line.count) ?? 0}
                packs={packs}
                pick={pickFor(line)}
                onPick={(next) => state.pickBottles(line, next)}
                takenBefore={takenBy(lines.slice(0, i).map((l) => ({ pick: pickFor(l), count: parseNum(l.count) ?? 0 })))}
                afterBottle={count}
              />
            ) : (
              count
            )}
            {state.untracked(line) && (
              <label className="check-field">
                <input name="tracked" type="checkbox" checked={state.tracked(line)} onChange={(e) => state.setTracked(line, e.target.checked)} />
                <span>
                  Track these bottles in your bottles and supplies
                  <span className="field-hint"> {trackHint}</span>
                </span>
              </label>
            )}
            {line.unit === 'other' && (
              <Field label="Container">
                <input type="text" value={line.container} placeholder="Growler" onChange={(e) => update(line.id, { container: e.target.value })} />
              </Field>
            )}
            {lines.length > 1 && (
              <button type="button" className="btn btn-quiet btn-small bottle-line-remove" onClick={() => state.removeSize(line.id)}>
                <Icon name="trash" size={16} />
                Remove this size
              </button>
            )}
          </fieldset>
        );
      })}
      <button type="button" className="btn btn-block" onClick={state.addSize}>
        <Icon name="plus" size={20} />
        Add another size
      </button>
      {volumeMl != null && (
        <label className="check-field">
          <input name="auto" type="checkbox" checked={auto} onChange={(e) => state.setAuto(e.target.checked)} />
          <span>
            Auto-calculate bottles
            <span className="field-hint"> The count you enter stays, and the others fill the batch without going over. Untick to set every count yourself.</span>
          </span>
        </label>
      )}
      {tip && (
        <div className="bottle-tip" role="note">
          <p>
            <strong>Tip:</strong> {fmtBottleSize(tip.ml)} bottles get closer to the batch:{' '}
            {tip.lines
              .filter((l) => (parseNum(l.count) ?? 0) > 0)
              .map((l, n, all) => `${l.count} × ${fmtBottleSize(Math.round(lineBottleMl(l)!))}${n < all.length - 1 ? ', ' : ''}`)
              .join('')}{' '}
            leaves {tip.leftover} mL, instead of {tip.was} mL.
          </p>
          <button type="button" className="btn btn-small" onClick={() => state.useTip(tip.lines, tip.ml)}>
            Use {fmtBottleSize(tip.ml)} bottles
          </button>
        </div>
      )}
      <p className="bottle-total" aria-live="polite">
        Total: {fmtBottle(total)}
        {volumeMl != null && ` of ${fmtBottle(volumeMl)}`}
        <span className="field-hint">A guide only; some loss when bottling is normal.</span>
      </p>
      {/* More than the batch holds (a little over is rounding): worth a second look, but not blocked. */}
      {volumeMl != null && total > volumeMl * 1.02 && (
        <p className="warning" role="note">
          That's more than this batch holds ({fmtBottle(volumeMl)}). Check the bottle count, or the batch's volume in Batch Edit.
        </p>
      )}
    </>
  );
}
