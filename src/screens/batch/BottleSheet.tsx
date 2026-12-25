// Bottling a batch: how many bottles of which sizes, into the cellar.

import { useEffect, useState } from 'react';
import { batches, cellar, equipment, events, packaging, pours, timelineFor, useQuery, useSettings } from '../../db/store.ts';
import { CARB_LEVELS, PRIMING_SUGARS, type Batch, type BatchEvent, type BatchStatus, type CarbLevel, type Equipment } from '../../db/types.ts';
import { Field, Segmented, Sheet, toast } from '../../components/ui.tsx';
import { carbonationOf, carbonationSummary } from '../../lib/carbonation.ts';
import { Icon } from '../../icons/Icon.tsx';
import { abvEstimate, batchAbv, finalReading, finalGravity, isFermentationComplete } from '../../lib/batch.ts';
import { fmtBottle, nowLocal, parseNum, today } from '../../lib/format.ts';
import { bottlingCellarEntries, bottlingError, bottlingMoment, bottlingNote, lineBottleMl, lineFromCellar, loggedWithBottling, newBottleName, type BottleLine } from '../../lib/bottling.ts';
import { navigate } from '../../lib/router.tsx';
import { FinalReadingFields, NO_FINAL_READING, finalReadingError, saveFinalReading, type FinalReading } from '../../components/FinalReading.tsx';
import { isBottledEntry } from './entries.ts';
import { usePackaging } from '../../lib/usePackaging.ts';
import { BottleLinesFields, useBottleLines } from './BottleLines.tsx';
import { NO_PICK, pickIds, type PackPick } from '../../components/PackFields.tsx';
import { CARB_VOLUMES, primingGrams } from '../../lib/finishing.ts';
import { cToF } from '../../lib/calc.ts';


/** How the bottles are carbonated, for a batch not carbonated yet. */
type BottleCarb = 'still' | 'natural' | 'forced';
const BOTTLE_CARBS: { id: BottleCarb; label: string }[] = [
  { id: 'still', label: 'Still' },
  { id: 'natural', label: 'Natural' },
  { id: 'forced', label: 'Forced' },
];

/** The size a unit starts at when picked. */

interface BottleSheetProps {
  batch: Batch;
  timeline: BatchEvent[];
  /** The Bottled timeline entry it was opened from, if any. */
  entry: BatchEvent | null;
  /** Opens that entry's own sheet, to change its date or remove it. */
  onEditEntry: (entry: BatchEvent) => void;
  onClose: () => void;
}

export function BottleSheet({ batch, timeline, entry, onEditEntry, onClose }: BottleSheetProps) {
  const alreadyBottled = batch.status === 'bottled';
  // An archived batch: logging a bottling from its past. It stays archived, the entry goes on the
  // bottling date, and nothing comes out of your bottles unless picked.
  const archived = batch.status === 'archived';
  // A Bottled entry with no bottles on it yet (marked bottled without the cellar) gets the bottles added now.
  const emptyEntry = entry && !entry.note ? entry : !entry ? [...timeline].reverse().find((e) => isBottledEntry(e) && !e.note && !e.deletedAt) ?? null : null;
  // A Bottled entry with bottles on it: editing that bottling, filled in from the bottles it put in
  // the cellar (and the empties and closures they took).
  const editing = entry && entry.note ? entry : null;
  const stored = useQuery(async () => (editing ? { cellar: await cellar.list(), pours: await pours.list(), packs: await packaging.list() } : null), [editing?.id]);
  const linked = editing && stored ? bottlingCellarEntries(editing, stored.cellar) : [];
  const poured = (cellarId: string) => (stored?.pours ?? []).filter((p) => p.cellarEntryId === cellarId && !p.deletedAt).reduce((sum, p) => sum + p.count, 0);
  const [filledIn, setFilledIn] = useState(false);
  // Bottled straight from fermenting: ask for the final reading too.
  const asksFinal = !editing && !isFermentationComplete(batch) && !finalReading(timeline);
  const [final, setFinal] = useState<FinalReading>(NO_FINAL_READING);
  const volumeMl = batch.volumeL != null ? batch.volumeL * 1000 : null;
  // Bottles and closures each size line takes from what you have: picked, or matched to the size.
  const packs = usePackaging();
  const [error, setError] = useState('');
  const sizes = useBottleLines({ volumeMl, packs, noDefaultPick: archived, startAuto: !editing, onChange: () => setError('') });
  const { lines, pickFor } = sizes;
  // Filling in an entry already on the timeline starts at its day.
  const filling = entry ?? (alreadyBottled || archived ? emptyEntry : null);
  const [bottledDate, setBottledDate] = useState(() => filling?.date.slice(0, 10) ?? today());
  const [bestAfter, setBestAfter] = useState('');
  const [location, setLocation] = useState('');
  // Carbonation: a batch already carbonated keeps it. Otherwise the bottles are still, primed to carbonate
  // in the bottle, or filled from a keg that was force carbonated; those two add a Carbonated entry.
  const carbonated = carbonationOf(timeline);
  const [carb, setCarb] = useState<BottleCarb>('still');
  const [carbLevel, setCarbLevel] = useState<CarbLevel>('sparkling');
  const [primer, setPrimer] = useState(PRIMING_SUGARS[0]);
  const [primerAmount, setPrimerAmount] = useState('');
  useEffect(() => {
    if (!editing || !stored || filledIn || linked.length === 0) return;
    sizes.load(linked.map((c) => lineFromCellar(c, c.count + poured(c.id))), Object.fromEntries(linked.map((c) => [c.id, c.packaging ? { bottleId: c.packaging.bottleId ?? '', closureId: c.packaging.closureIds[0] ?? '', extraIds: c.packaging.closureIds.slice(1) } : NO_PICK])) as Record<string, PackPick>);
    setBottledDate(linked[0].bottledDate);
    setBestAfter(linked[0].bestAfter ?? '');
    setLocation(linked[0].location);
    setFilledIn(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored, editing?.id]);
  // What the bottles are: the batch's carbonation, or the one picked here.
  const bottleCarbonation: CarbLevel | undefined = carbonated ? (carbonated.carbLevel ?? 'sparkling') : carb === 'still' ? undefined : carbLevel;

  /** Logs the carbonation picked here, at bottling. */
  const saveCarbonation = async (date: string) => {
    if (carbonated || carb === 'still') return;
    await events.save({
      batchId: batch.id,
      type: 'carbonate',
      date,
      value: null,
      note: '',
      carbMethod: carb,
      carbLevel,
      ...(carb === 'natural' ? { primer, ...(primerAmount.trim() ? { primerAmount: primerAmount.trim() } : {}) } : {}),
    });
  };

  const created: Equipment[] = [];
  /** A line's pick when saving: for a size ticked to track, new bottles in your supplies, as many as it fills, which it then takes. */
  const pickToSave = async (line: BottleLine, date: string): Promise<PackPick> => {
    const pick = pickFor(line);
    if (!sizes.tracked(line)) return pick;
    const ml = Math.round(lineBottleMl(line)!);
    const item = await equipment.save({
      name: newBottleName(line, ml),
      kind: 'packaging',
      packaging: 'bottle',
      bottleSizeMl: ml,
      needsClosure: true,
      notes: '',
    } as Equipment);
    created.push(item);
    await packaging.save({ equipmentId: item.id, kind: 'added', date, quantity: parseNum(line.count) ?? 0, note: '', cellarEntryId: null, pourId: null });
    return { ...pick, bottleId: item.id };
  };
  /** When it all goes on the timeline: the day bottled. An entry already on that day keeps its time. */
  const when = (existing: BatchEvent | null = null) => {
    const day = bottledDate || today();
    if (existing?.date.slice(0, 10) === day) return existing.date;
    const along = existing ? [existing, ...loggedWithBottling(existing, timeline)] : [];
    const others = timeline.filter((e) => !along.includes(e));
    // A final reading given a time of its own that day comes before the bottles too.
    return bottlingMoment(day, nowLocal(), asksFinal && final.date ? [...others, { date: final.date }] : others);
  };
  /** The stage the bottling moved from: the batch's own, or for an archived batch, its last stage before archiving. */
  const fromStage = (): BatchStatus => (archived ? (batch.statusBeforeArchive && batch.statusBeforeArchive !== 'bottled' ? batch.statusBeforeArchive : 'aging') : batch.status);
  /** An archived batch stays archived; it comes back out as bottled. */
  const markStatus = async () => {
    if (archived) {
      if (batch.statusBeforeArchive !== 'bottled') await batches.save({ ...batch, statusBeforeArchive: 'bottled' });
    } else await batches.save({ ...batch, status: 'bottled' });
  };

  /** What a line takes of your bottles and closures, and what that adds to a bottle. */
  const packagingFor = (line: BottleLine, picked?: PackPick) => {
    const pick = picked ?? (packs ? pickFor(line) : NO_PICK);
    const used = pickIds(pick);
    const parts = used.map((id) => ({ name: [...(packs?.items ?? []), ...created].find((i) => i.id === id)?.name ?? '', each: packs?.ledgers.get(id)?.average ?? null }));
    const priced = parts.filter((p) => p.each != null);
    const cellarPackaging =
      used.length > 0
        ? {
            bottleId: pick.bottleId || null,
            closureIds: [pick.closureId, ...pick.extraIds].filter((id) => id !== ''),
            each: priced.length ? Math.round(priced.reduce((sum, p) => sum + (p.each as number), 0) * 10000) / 10000 : null,
            parts,
          }
        : null;
    return { used, cellarPackaging };
  };

  /** Saves changes to a bottling: each size's bottles in the cellar, what they took, and its entry. */
  const saveEdit = async () => {
    if (!editing) return;
    const problem = sizes.autoError ?? bottlingError(lines);
    if (problem) return setError(problem);
    const date = when(editing);
    const ids: string[] = [];
    for (const line of lines) {
      const was = linked.find((c) => c.id === line.id);
      const filled = parseNum(line.count)!;
      const { used, cellarPackaging } = packagingFor(line, await pickToSave(line, date));
      const fields = {
        bottleSizeMl: Math.round(lineBottleMl(line)!),
        bottledDate: bottledDate || today(),
        bestAfter: bestAfter || null,
        location: location.trim(),
        notes: line.unit === 'other' ? line.container.trim() : '',
        packaging: cellarPackaging,
      };
      // Bottles already poured stay poured: what's left is what was filled less those.
      const kept = was
        ? await cellar.save({ ...was, ...fields, count: Math.max(0, filled - poured(was.id)) })
        : await cellar.save({
            batchId: batch.id,
            name: batch.name,
            style: batch.style,
            count: filled,
            abv: linked[0]?.abv ?? null,
            ...(linked[0]?.abvEstimated ? { abvEstimated: true } : {}),
            ...(linked[0]?.carbonation ? { carbonation: linked[0].carbonation } : {}),
            icon: batch.icon,
            extraIcons: batch.extraIcons ?? [],
            color: batch.color,
            rating: batch.rating,
            ...fields,
          });
      ids.push(kept.id);
      // What it takes of your bottles and closures, as it is now.
      for (const old of (stored?.packs ?? []).filter((e) => e.kind === 'bottled' && e.cellarEntryId === kept.id && !e.deletedAt)) await packaging.remove(old.id);
      for (const id of used) await packaging.save({ equipmentId: id, kind: 'bottled', date, quantity: filled, note: batch.name, cellarEntryId: kept.id, pourId: null });
    }
    // A size taken out of the bottling comes out of the cellar.
    for (const gone of linked.filter((c) => !lines.some((l) => l.id === c.id))) await cellar.remove(gone.id);
    // The carbonation and final reading logged with it stay with it.
    if (date !== editing.date) for (const e of loggedWithBottling(editing, timeline)) await events.save({ ...e, date });
    await events.save({ ...editing, date, note: bottlingNote(lines), cellarEntryIds: ids });
    toast('Bottling updated');
    onClose();
  };

  const save = async () => {
    if (editing && linked.length > 0) return saveEdit();
    const problem = sizes.autoError ?? bottlingError(lines) ?? (asksFinal ? finalReadingError(final) : null);
    if (problem) return setError(problem);
    // Filling in a Bottled entry with no bottles (or whose bottles are gone) updates that entry.
    const into = emptyEntry ?? editing;
    const now = when(into);
    // The final reading goes on the timeline first, so the bottles get the ABV it gives.
    if (asksFinal) await saveFinalReading(batch.id, final, now);
    // The whole timeline: a sub-batch's OG and readings from before the split count too.
    const latest = await timelineFor(batch);
    const abv = batchAbv(batch, latest);
    const saved = [];
    for (const line of lines) {
      const { used, cellarPackaging } = packagingFor(line, await pickToSave(line, now));
      const bottlesSaved = await cellar.save({
          batchId: batch.id,
          name: batch.name,
          style: batch.style,
          bottleSizeMl: Math.round(lineBottleMl(line)!),
          count: parseNum(line.count)!,
          bottledDate: bottledDate || today(),
          bestAfter: bestAfter || null,
          location: location.trim(),
          abv: abv != null ? Number(abv.toFixed(1)) : null,
          abvEstimated: abvEstimate(batch, latest) != null,
          ...(bottleCarbonation ? { carbonation: bottleCarbonation } : {}),
          icon: batch.icon,
          extraIcons: batch.extraIcons ?? [],
          color: batch.color,
          rating: batch.rating,
          notes: line.unit === 'other' ? line.container.trim() : '',
          ...(cellarPackaging ? { packaging: cellarPackaging } : {}),
        });
      saved.push(bottlesSaved);
      // Bottling takes them out of what you have.
      for (const id of used)
        await packaging.save({ equipmentId: id, kind: 'bottled', date: now, quantity: parseNum(line.count)!, note: batch.name, cellarEntryId: bottlesSaved.id, pourId: null });
    }
    if (!alreadyBottled) await markStatus();
    await saveCarbonation(now);
    // A bottling entry records real bottles, so it is never replaced by a later stage tap.
    const cellarEntryIds = saved.map((c) => c.id);
    if (into) await events.save({ ...into, date: now, note: bottlingNote(lines), auto: false, cellarEntryIds });
    else
      await events.save({
        batchId: batch.id,
        type: 'status',
        date: now,
        value: null,
        note: bottlingNote(lines),
        toStatus: 'bottled',
        fromStatus: fromStage(),
        auto: false,
        cellarEntryIds,
      });
    toast('Bottles added to your cellar');
    onClose();
    navigate(saved.length === 1 ? `/cellar/${saved[0].id}` : '/cellar');
  };

  // Bottled, without putting bottles in the cellar (kegged, given away, or counted later).
  const markBottled = async () => {
    const problem = asksFinal ? finalReadingError(final) : null;
    if (problem) return setError(problem);
    const now = when();
    if (asksFinal) await saveFinalReading(batch.id, final, now);
    await markStatus();
    await saveCarbonation(now);
    await events.save({ batchId: batch.id, type: 'status', date: now, value: null, note: '', toStatus: 'bottled', fromStatus: fromStage(), auto: false });
    toast(archived ? 'Bottling logged' : 'Marked as bottled');
    onClose();
  };

  // Editing: the fields wait until they're filled in, so nothing typed is overwritten as they load.
  if (editing && (!stored || (linked.length > 0 && !filledIn)))
    return (
      <Sheet title="Edit bottling" onClose={onClose}>
        <p className="muted">Loading…</p>
      </Sheet>
    );

  return (
    <Sheet title={editing ? 'Edit bottling' : alreadyBottled ? 'Add bottles' : archived ? 'Log bottling' : 'Bottle this batch'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {asksFinal && (
          <>
            <h3 className="stage-divider">Final reading</h3>
            <FinalReadingFields value={final} onChange={(next) => { setError(''); setFinal(next); }} latest={finalGravity(timeline)} abvSoFar={batchAbv(batch, timeline)} at={when(emptyEntry)} />
            <h3 className="stage-divider">Bottles</h3>
          </>
        )}
        <BottleLinesFields state={sizes} trackHint="None of yours are this size. Ticked, it adds them, so the empties can come back after a pour." />
        <div className="form-pair">
          <Field label="Bottled on">
            <input type="date" value={bottledDate} onChange={(e) => setBottledDate(e.target.value)} />
          </Field>
          <Field label="Best after (optional)">
            <input type="date" value={bestAfter} onChange={(e) => setBestAfter(e.target.value)} />
          </Field>
        </div>
        <Field label="Where are they stored? (optional)">
          <input type="text" value={location} placeholder="Basement rack" onChange={(e) => setLocation(e.target.value)} />
        </Field>
        {!editing && <h3 className="stage-divider">Carbonation</h3>}
        {editing ? null : carbonated ? (
          <p className="field-hint">Carbonated: {carbonationSummary(carbonated)}. The bottles will be {(carbonated.carbLevel ?? 'sparkling') === 'petillant' ? 'petillant' : 'sparkling'}.</p>
        ) : (
          <>
            <div className="field">
              <Segmented label="Carbonation" value={carb} options={BOTTLE_CARBS} onChange={setCarb} />
              <span className="field-hint">
                {carb === 'still' ? 'No bubbles.' : carb === 'natural' ? 'Primed with sugar to carbonate in the bottle.' : 'Filled from a keg carbonated with CO₂.'}
              </span>
            </div>
            {carb !== 'still' && (
              <div className="field">
                <span className="field-label">How fizzy</span>
                <Segmented label="How fizzy" value={carbLevel} options={CARB_LEVELS} onChange={setCarbLevel} />
              </div>
            )}
            {carb === 'natural' && (
              <div className="form-pair">
                <Field label="Primed with">
                  <select value={primer} onChange={(e) => setPrimer(e.target.value)}>
                    {PRIMING_SUGARS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Amount (optional)">
                  <input type="text" value={primerAmount} placeholder="3/4 cup" onChange={(e) => setPrimerAmount(e.target.value)} />
                </Field>
              </div>
            )}
            {carb === 'natural' && <PrimingGuide liters={sizes.total / 1000} level={carbLevel} primer={primer} onUse={setPrimerAmount} />}
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          {editing ? 'Save changes' : 'Add to cellar'}
        </button>
        {archived && <p className="field-hint">{batch.name} stays archived. The bottling goes on its timeline on the day bottled.</p>}
        {!alreadyBottled && !editing && (
          <button type="button" className="btn btn-quiet btn-block" onClick={() => void markBottled()}>
            {archived ? 'Log it without adding to the cellar' : 'Mark as bottled without adding to the cellar'}
          </button>
        )}
        {entry && (
          <button type="button" className="btn btn-quiet btn-block" onClick={() => onEditEntry(entry)}>
            <Icon name="edit" size={18} />
            Edit timeline entry
          </button>
        )}
      </form>
    </Sheet>
  );
}

/**
 * How much primer: from the volume bottled, how fizzy, and the warmest the batch has been since
 * fermenting (the CO₂ it still holds). A guide, with Use to put it in the amount.
 */
function PrimingGuide({ liters, level, primer, onUse }: { liters: number; level: CarbLevel; primer: string; onUse: (amount: string) => void }) {
  const settings = useSettings();
  const unit = settings.tempUnit;
  const [temp, setTemp] = useState(unit === 'F' ? '68' : '20');
  const t = parseNum(temp);
  const tempF = t == null ? null : unit === 'F' ? t : cToF(t);
  const grams = tempF == null ? null : primingGrams(liters, CARB_VOLUMES[level], tempF, primer);
  const text = grams == null ? '' : settings.units === 'metric' ? `${Math.round(grams)} g` : `${Math.round(grams)} g (${(grams / 28.3495).toFixed(1)} oz)`;
  return (
    <div className="priming-guide">
      <Field label={`Warmest since fermenting (°${unit})`} hint="Warmer mead holds less CO₂ from fermentation, so takes more primer.">
        <input type="text" inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} />
      </Field>
      {primer === 'Other' ? (
        <p className="field-hint">Pick honey, corn sugar or table sugar for a suggested amount.</p>
      ) : grams != null && liters > 0 ? (
        <div className="bottle-tip" role="note">
          <p>
            About <strong>{text}</strong> of {primer.toLowerCase()} for {fmtBottle(liters * 1000)} at {CARB_VOLUMES[level]} volumes of CO₂ ({level === 'petillant' ? 'petillant' : 'sparkling'}). Dissolve it in a little boiled water and stir it in gently before bottling.
          </p>
          <button type="button" className="btn btn-small" onClick={() => onUse(text)}>
            Use {text}
          </button>
        </div>
      ) : null}
    </div>
  );
}
