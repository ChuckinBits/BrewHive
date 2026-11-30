// The bottle sizes of a bottling, shared by Bottle this batch and Plan bottling: for each size, the
// bottles it's filled from (yours, or None), how many, and the size; then the total against the batch.
//
// Auto-fill (on unless editing a bottling): the first size's count is what the batch's volume holds
// after the other sizes, so adding 2 × 375 mL to a 1 gal batch of 750s takes the 750s from 5 to 4.
// Typing the first size's count turns it off; then every count stays as typed.

import { useState } from 'react';
import { Field } from '../../components/ui.tsx';
import { NO_PICK, PackFields, defaultPick, takenBy, type PackPick } from '../../components/PackFields.tsx';
import { Icon } from '../../icons/Icon.tsx';
import { fmtBottle, newId, parseNum } from '../../lib/format.ts';
import { BOTTLE_UNITS, UNIT_START_SIZE, autoFill, lineBottleMl, lineFromCellar, newLine, totalMl, type BottleLine, type BottleUnit } from '../../lib/bottling.ts';
import type { PackagingView } from '../../lib/usePackaging.ts';

/** A line set to a bottle's size: mL, or whole fluid ounces for the likes of 12 oz flip-tops. */
function sized(line: BottleLine, ml: number): BottleLine {
  const { size, unit } = lineFromCellar({ id: '', bottleSizeMl: ml, notes: '' }, 0);
  return { ...line, size, unit, container: '' };
}

export interface BottleLinesState {
  /** The lines as shown and saved: with the first count filled in when auto-filling. */
  lines: BottleLine[];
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
  // The first line is made once: its id keys what's picked for it, so it can't change between renders.
  const [start] = useState(() => newLine(volumeMl));
  const [stored, setStored] = useState<BottleLine[] | null>(null);
  const raw = stored ?? [first ? sized(start, first) : start];
  const [picks, setPicks] = useState<Record<string, PackPick>>({});
  const [track, setTrack] = useState<Record<string, boolean>>({});
  const [auto, setAutoOn] = useState(startAuto);
  const lines = auto ? autoFill(raw, volumeMl) : raw;
  const setLines = (next: BottleLine[]) => {
    onChange?.();
    setStored(next);
  };

  const pickFor = (line: BottleLine): PackPick => picks[line.id] ?? (noDefaultPick ? NO_PICK : defaultPick(packs, lineBottleMl(line)));
  const untracked = (line: BottleLine) => {
    const ml = lineBottleMl(line);
    return !!packs && ml != null && !pickFor(line).bottleId && !packs.items.some((i) => i.packaging === 'bottle' && i.bottleSizeMl != null && Math.abs(i.bottleSizeMl - ml) <= 5);
  };
  const dropPick = (id: string) => setPicks((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)));

  return {
    lines,
    packs,
    volumeMl,
    auto,
    // Turning it off keeps the counts as they are, to change from there.
    setAuto: (on) => {
      if (!on) setLines(lines);
      setAutoOn(on);
    },
    pickFor,
    untracked,
    tracked: (line) => !!track[line.id] && untracked(line),
    setTracked: (line, on) => setTrack((all) => ({ ...all, [line.id]: on })),
    update: (id, patch) => {
      // Typing the first size's count: that's the count now, not what the volume fills.
      const typedFirst = 'count' in patch && lines[0]?.id === id && auto;
      if (typedFirst) setAutoOn(false);
      // A size or unit typed in: the bottles follow it, yours that match, or None.
      if ('size' in patch || 'unit' in patch) dropPick(id);
      setLines(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    },
    pickBottles: (line, next) => {
      onChange?.();
      const was = pickFor(line).bottleId;
      setPicks((all) => ({ ...all, [line.id]: next }));
      // Picking bottles sets the size to theirs.
      const item = next.bottleId && next.bottleId !== was ? packs?.items.find((i) => i.id === next.bottleId) : undefined;
      if (item?.bottleSizeMl) setLines(lines.map((l) => (l.id === line.id ? sized(l, item.bottleSizeMl!) : l)));
    },
    // Another size starts at 0, in bottles of yours not used yet if there are any.
    addSize: () => {
      const sizes = lines.map((l) => lineBottleMl(l));
      const unused = packs?.items.find((i) => i.packaging === 'bottle' && i.bottleSizeMl && !sizes.some((ml) => ml != null && Math.abs(ml - i.bottleSizeMl!) <= 5));
      const line: BottleLine = { ...newLine(null), id: newId(), count: '0' };
      setLines([...lines, unused?.bottleSizeMl ? sized(line, unused.bottleSizeMl) : line]);
    },
    removeSize: (id) => setLines(lines.filter((l) => l.id !== id)),
    load: (next, nextPicks) => {
      setStored(next);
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
  return (
    <>
      {lines.map((line, i) => {
        const count = (
          <div className="bottle-line-fields">
            <Field label="Bottles filled">
              <input type="text" inputMode="numeric" value={line.count} onChange={(e) => update(line.id, { count: e.target.value })} />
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
                <input type="checkbox" checked={state.tracked(line)} onChange={(e) => state.setTracked(line, e.target.checked)} />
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
          <input type="checkbox" checked={auto} onChange={(e) => state.setAuto(e.target.checked)} />
          <span>
            Auto-fill the first size
            <span className="field-hint"> Its count makes up what the other sizes leave of the batch. Untick to set every count yourself.</span>
          </span>
        </label>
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
