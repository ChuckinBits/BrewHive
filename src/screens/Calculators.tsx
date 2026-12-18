// Calculators: quick brewing math. Opened from More they start empty; opened from a batch they start
// with its OG and latest gravity, and a corrected reading can go on its timeline.

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Field, Segmented, Stat, TopBar, toast } from '../components/ui.tsx';
import { batches, events, ingredients, timelineFor, useFeatures, useQuery, useSettings } from '../db/store.ts';
import { CARB_LEVELS, NITROGEN_NEEDS, PRIMING_SUGARS, type Batch, type CarbLevel, type BatchEvent, type IngredientLine, type IngredientStage, type LibraryIngredient, type NitrogenNeed } from '../db/types.ts';
import { DOSE_HOURS, addHours, fermaidOGrams, goFerm, nitrogenNeedOf, sugarBreak, yanTarget, yeastGramsOf } from '../lib/nutrients.ts';
import { goBack } from '../lib/router.tsx';
import { currentCost } from '../components/CostCard.tsx';
import { measuresFor, smallVolumeMeasures, smallWeightMeasures, volumeMeasures, weightMeasures, type Measure } from '../lib/measure.ts';
import { HONEY, SUGARS, fermentableOf, gravityFromSugar, sugarForGravity, sugarToRaise, waterFor, waterToLower, type Fermentable } from '../lib/sugar.ts';
import { joinAmount } from '../lib/stages.ts';
import { Icon, type IconName } from '../icons/Icon.tsx';
import { L_PER_GAL, abv, attenuation, brixToSg, cToF, fToC, hydrometerCorrection, ogForAbv, refractometerFG, sgToBrix } from '../lib/calc.ts';
import { batchAbv, countsAsStabilized, currentGravity, originalGravity } from '../lib/batch.ts';
import { CARB_VOLUMES, SWEETNESS, abvAfterSpirit, primingGrams, residualCO2, spiritToAdd, sweetnessOf } from '../lib/finishing.ts';
import { fmtDateTime, fmtPercent, fmtSG, newId, nowLocal, parseNum } from '../lib/format.ts';

/** A gravity typed as 1.050, or as 1050. */
function parseGravity(text: string): number | null {
  const n = parseNum(text);
  if (n == null) return null;
  const sg = n >= 900 && n < 1300 ? n / 1000 : n;
  return sg >= 0.9 && sg < 1.3 ? sg : null;
}

const gravityText = (sg: number | null | undefined) => (sg == null ? '' : sg.toFixed(3));

/**
 * A result you can tap to see in another unit: pounds, then pounds and ounces, ounces, grams and so
 * on. The unit picked is remembered for that result.
 */
function CycleStat({ id, label, base, measures, highlight = false }: { id: string; label: string; base: number | null; measures: Measure[]; highlight?: boolean }) {
  const key = `brewhive.calc-unit.${id}`;
  const [picked, setPicked] = useState<string | null>(() => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  });
  const usable = base == null ? measures : measuresFor(measures, base);
  const at = Math.max(0, usable.findIndex((m) => m.id === picked));
  const measure = usable[at];
  const value = base == null ? '–' : measure.show(base);
  const next = () => {
    const to = usable[(at + 1) % usable.length].id;
    setPicked(to);
    try {
      localStorage.setItem(key, to);
    } catch {
      // Not remembered, but still changed.
    }
  };
  if (base == null || usable.length < 2) return <Stat label={label} value={value} highlight={highlight} />;
  return (
    <button type="button" className={`stat stat-cycle${highlight ? ' stat-highlight' : ''}`} onClick={next} aria-label={`${label}: ${value}. Tap for another unit.`}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </button>
  );
}

/** Which calculators are open: each is a tile until its title is tapped. */
const OpenCalcs = createContext<{ isOpen: (id: string) => boolean; toggle: (id: string) => void }>({ isOpen: () => true, toggle: () => {} });

/**
 * A calculator as a tile: its title and what it does. Tapping the title opens it, and tapping it again
 * closes it. Closed, it keeps what was typed in it.
 */
function CalcCard({ id, icon, title, summary, detail, children }: { id: string; icon: IconName; title: string; summary: string; detail?: string; children: ReactNode }) {
  const { isOpen, toggle } = useContext(OpenCalcs);
  const open = isOpen(id);
  return (
    <section className={`card calc${open ? ' calc-open' : ''}`} aria-labelledby={`calc-${id}`}>
      <h2 id={`calc-${id}`} className="calc-title">
        <button type="button" className="calc-toggle" aria-expanded={open} aria-controls={`calc-${id}-body`} onClick={() => toggle(id)}>
          <span className="calc-icon" aria-hidden="true">
            <Icon name={icon} size={20} />
          </span>
          <span className="calc-name">
            <span>{title}</span>
            {!open && <span className="calc-summary">{summary}</span>}
          </span>
          <span className="calc-chevron" aria-hidden="true">
            <Icon name="chevron" size={18} />
          </span>
        </button>
      </h2>
      <div id={`calc-${id}-body`} className="calc-body" hidden={!open}>
        {detail && <p className="muted">{detail}</p>}
        {children}
      </div>
    </section>
  );
}

export function CalculatorsScreen({ batchId, show }: { batchId?: string; /** A calculator to scroll to, such as nutrients. */ show?: string }) {
  const features = useFeatures();
  const data = useQuery(async () => {
    if (!batchId) return { batch: null, events: [] as BatchEvent[] };
    const batch = (await batches.get(batchId)) ?? null;
    // A sub-batch's readings from before the split count too.
    const all = batch ? await timelineFor(batch) : [];
    return { batch, events: all };
  }, [batchId]);
  // Each calculator is a tile that opens when its title is tapped; one asked for starts open.
  const [open, setOpen] = useState<Set<string>>(() => new Set(show ? [show] : []));
  const toggle = (id: string) => setOpen((now) => {
    const next = new Set(now);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  // The ABV calculator's honey link: open the honey calculator on a new must of that gravity.
  const [honeyFor, setHoneyFor] = useState<{ og: number; asked: number } | null>(null);
  const openHoney = (og: number) => {
    setHoneyFor((now) => ({ og, asked: (now?.asked ?? 0) + 1 }));
    setOpen((now) => new Set(now).add('honey'));
  };
  useEffect(() => {
    if (honeyFor) document.getElementById('calc-honey')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [honeyFor]);
  // Opened to one calculator: scroll to it once it's there.
  useEffect(() => {
    if (show && data) document.getElementById(`calc-${show}`)?.scrollIntoView({ block: 'start' });
  }, [show, !!data]);
  if (batchId && !data) return <TopBar title="Calculators" back="/more" />;
  const batch = data?.batch ?? null;
  return (
    <>
      <TopBar title="Calculators" back={batch ? `/batches/${batch.id}` : '/more'} />
      {batch && <p className="muted calc-for">For {batch.name}: its gravity is filled in.</p>}
      <OpenCalcs.Provider value={{ isOpen: (id: string) => open.has(id), toggle }}>
        <AbvCalculator batch={batch} timeline={data?.events ?? []} onHoney={openHoney} />
        {features.calculators && <HydrometerCalculator batch={batch} />}
        {features.calculators && <RefractometerCalculator batch={batch} timeline={data?.events ?? []} />}
        <HoneyCalculator batch={batch} timeline={data?.events ?? []} asked={honeyFor} />
        {features.nutrients && <NutrientCalculator batch={batch} timeline={data?.events ?? []} />}
        <BacksweetenCalculator batch={batch} timeline={data?.events ?? []} />
        {features.calculators && <PrimingCalculator batch={batch} />}
        {features.calculators && <FortifyCalculator batch={batch} timeline={data?.events ?? []} />}
      </OpenCalcs.Provider>
    </>
  );
}

type AbvMode = 'gravities' | 'target';

function AbvCalculator({ batch, timeline, onHoney }: { batch: Batch | null; timeline: BatchEvent[]; /** Opens the honey calculator for a must of this gravity. */ onHoney: (og: number) => void }) {
  const batchOg = batch ? originalGravity(batch, timeline) : null;
  const [og, setOg] = useState(() => gravityText(batchOg));
  const [fg, setFg] = useState(() => gravityText(batch ? currentGravity(batch, timeline) : null));
  // A batch aiming for an ABV with no OG yet starts on the target, with its ABV filled in.
  const [mode, setMode] = useState<AbvMode>(() => (batch && batchOg == null && batch.targetMode === 'abv' && batch.targetAbv != null ? 'target' : 'gravities'));
  const [targetAbv, setTargetAbv] = useState(() => (batch?.targetAbv != null ? String(batch.targetAbv) : ''));
  const [expectedFg, setExpectedFg] = useState('');
  const o = parseGravity(og);
  const f = parseGravity(fg);
  const ok = o != null && f != null;

  const wanted = parseNum(targetAbv.replace('%', ''));
  const abvOk = wanted != null && wanted > 0 && wanted <= 25;
  // An empty expected FG means dry (1.000); one that isn't a gravity shows nothing.
  const finish = expectedFg.trim() === '' ? 1 : parseGravity(expectedFg);
  const aim = abvOk && finish != null ? ogForAbv(wanted, finish) : null;
  const finishHint = expectedFg.trim() === '' ? 'Leave empty for dry (1.000).' : finish == null ? 'A gravity such as 1.010.' : `${sweetnessOf(finish)}.`;

  return (
    <CalcCard id="abv" icon="glass" title="ABV" summary="ABV from two gravities, or the OG to aim for from a target ABV.">
      <Segmented
        label="Work out the ABV or the OG"
        value={mode}
        onChange={setMode}
        options={[
          { id: 'gravities', label: 'From two gravities' },
          { id: 'target', label: 'From a target' },
        ]}
      />
      {mode === 'gravities' ? (
        <>
          <div className="form-pair">
            <Field label="Original gravity">
              <input type="text" inputMode="decimal" placeholder="1.100" value={og} onChange={(e) => setOg(e.target.value)} />
            </Field>
            <Field label="Final or current gravity">
              <input type="text" inputMode="decimal" placeholder="1.010" value={fg} onChange={(e) => setFg(e.target.value)} />
            </Field>
          </div>
          <div className="stats stats-3" aria-live="polite">
            <Stat label="ABV" value={ok ? fmtPercent(abv(o, f)) : '–'} highlight />
            <Stat label="Attenuation" value={ok ? fmtPercent(attenuation(o, f), 0) : '–'} />
            <Stat label="OG in Brix" value={o != null ? `${sgToBrix(o).toFixed(1)}°` : '–'} />
          </div>
        </>
      ) : (
        <>
          <p className="muted">The gravity to start at for the strength you want.</p>
          <div className="form-pair">
            <Field label="Target ABV">
              <input type="text" inputMode="decimal" placeholder="14" value={targetAbv} onChange={(e) => setTargetAbv(e.target.value)} />
            </Field>
            <Field label="Expected FG" hint={finishHint}>
              <input type="text" inputMode="decimal" placeholder="1.000" value={expectedFg} onChange={(e) => setExpectedFg(e.target.value)} />
            </Field>
          </div>
          <div className="stats stats-3" aria-live="polite">
            <Stat label="Aim for OG" value={aim != null ? fmtSG(aim) : '–'} highlight />
            <Stat label="In Brix" value={aim != null ? `${sgToBrix(aim).toFixed(1)}°` : '–'} />
            <Stat label="Finishes" value={aim != null && finish != null ? <span className="stat-word">{sweetnessOf(finish)}</span> : '–'} />
          </div>
          {aim != null && (
            <button type="button" className="btn btn-small btn-quiet calc-link" onClick={() => onHoney(aim)}>
              How much honey for {fmtSG(aim)} →
            </button>
          )}
        </>
      )}
    </CalcCard>
  );
}

/** Hydrometers are calibrated at 60 °F (15.6 °C) or 68 °F (20 °C); it's printed on the paper inside. */
const CALIBRATIONS = { '60': 60, '68': 68 } as const;

function HydrometerCalculator({ batch }: { batch: Batch | null }) {
  const settings = useSettings();
  const unit = settings.tempUnit;
  const [reading, setReading] = useState('');
  const [temp, setTemp] = useState('');
  const [calibration, setCalibration] = useState<keyof typeof CALIBRATIONS>('60');
  const r = parseGravity(reading);
  const t = parseNum(temp);
  const sampleF = t == null ? null : unit === 'F' ? t : cToF(t);
  const corrected = r != null && sampleF != null ? hydrometerCorrection(r, sampleF, CALIBRATIONS[calibration]) : null;
  const calLabel = (f: number) => (unit === 'F' ? `${f} °F` : `${Math.round(fToC(f) * 10) / 10} °C`);

  const log = async () => {
    if (!batch || corrected == null) return;
    await events.save({
      batchId: batch.id,
      type: 'gravity',
      date: nowLocal(),
      value: Number(corrected.toFixed(3)),
      note: `Corrected from ${fmtSG(r)} at ${temp.trim()} °${unit} (hydrometer calibrated at ${calLabel(CALIBRATIONS[calibration])})`,
    } as BatchEvent);
    toast(`Gravity reading ${fmtSG(corrected)} added to ${batch.name}`);
  };

  return (
    <CalcCard id="hydrometer" icon="thermometer" title="Hydrometer temperature" summary="Correct a reading taken warm or cold." detail="A warm sample reads low and a cold one high. This corrects a reading to your hydrometer's calibration temperature.">
      <div className="form-pair">
        <Field label="Reading">
          <input type="text" inputMode="decimal" placeholder="1.050" value={reading} onChange={(e) => setReading(e.target.value)} />
        </Field>
        <Field label={`Sample temperature (°${unit})`}>
          <input type="text" inputMode="decimal" placeholder={unit === 'F' ? '80' : '27'} value={temp} onChange={(e) => setTemp(e.target.value)} />
        </Field>
      </div>
      <div className="settings-row">
        <span>Calibrated at</span>
        <Segmented
          label="Hydrometer calibration temperature"
          value={calibration}
          onChange={setCalibration}
          options={[
            { id: '60', label: calLabel(60) },
            { id: '68', label: calLabel(68) },
          ]}
        />
      </div>
      <div className="stats stats-3" aria-live="polite">
        <Stat label="Corrected" value={corrected == null ? '–' : fmtSG(corrected)} highlight />
        <Stat label="Change" value={corrected == null || r == null ? '–' : `${corrected >= r ? '+' : '−'}${Math.abs(Math.round((corrected - r) * 1000))} pts`} />
        <Stat label="Brix" value={corrected == null ? '–' : `${sgToBrix(corrected).toFixed(1)}°`} />
      </div>
      {batch && corrected != null && (
        <button type="button" className="btn btn-block" onClick={() => void log()}>
          <Icon name="plus" size={20} />
          Add {fmtSG(corrected)} as a gravity reading
        </button>
      )}
    </CalcCard>
  );
}

function RefractometerCalculator({ batch, timeline }: { batch: Batch | null; timeline: BatchEvent[] }) {
  const [brix, setBrix] = useState('');
  // A batch past Planned has started fermenting.
  const [started, setStarted] = useState(() => !!batch && batch.status !== 'planned');
  // The original Brix: from the batch's OG when there is one, as it was read before any alcohol.
  const [original, setOriginal] = useState(() => {
    const og = batch ? originalGravity(batch, timeline) : null;
    return og ? sgToBrix(og).toFixed(1) : '';
  });
  const [factor, setFactor] = useState('1.00');
  const b = parseNum(brix);
  const ob = parseNum(original);
  const wcf = parseNum(factor) || 1;
  const sg = b == null ? null : started ? (ob == null ? null : refractometerFG(ob, b, wcf)) : brixToSg(b / wcf);
  const og = started && ob != null ? brixToSg(ob / wcf) : null;

  const log = async () => {
    if (!batch || sg == null) return;
    await events.save({
      batchId: batch.id,
      type: 'gravity',
      date: nowLocal(),
      value: Number(sg.toFixed(3)),
      note: started ? `Refractometer: ${brix.trim()} °Brix now, ${original.trim()} °Brix to start, corrected for alcohol` : `Refractometer: ${brix.trim()} °Brix`,
    } as BatchEvent);
    toast(`Gravity reading ${fmtSG(sg)} added to ${batch.name}`);
  };

  return (
    <CalcCard id="refractometer" icon="droplet" title="Refractometer" summary="Brix to gravity, before and during fermentation." detail="Once fermentation starts, alcohol makes a refractometer read high, so it needs the Brix you started at too.">
      <Field label="Reading (°Brix)">
        <input type="text" inputMode="decimal" placeholder="24" value={brix} onChange={(e) => setBrix(e.target.value)} />
      </Field>
      <label className="check-field">
        <input name="started" type="checkbox" checked={started} onChange={(e) => setStarted(e.target.checked)} />
        <span>Fermentation has started</span>
      </label>
      {started && (
        <Field label="Brix at the start" hint={batch && original ? "From the batch's OG." : undefined}>
          <input type="text" inputMode="decimal" placeholder="24" value={original} onChange={(e) => setOriginal(e.target.value)} />
        </Field>
      )}
      <Field label="Correction factor" hint="1.00 for honey and fruit; beer wort is often 1.04. Check yours against a hydrometer.">
        <input type="text" inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} />
      </Field>
      <div className="stats stats-3" aria-live="polite">
        <Stat label="Gravity" value={sg == null ? '–' : fmtSG(sg)} highlight />
        {started ? (
          <>
            <Stat label="OG" value={og == null ? '–' : fmtSG(og)} />
            <Stat label="ABV" value={og == null || sg == null ? '–' : fmtPercent(abv(og, sg))} />
          </>
        ) : (
          <>
            <Stat label="Points" value={sg == null ? '–' : String(Math.round((sg - 1) * 1000))} />
            <Stat label="Potential ABV" value={sg == null ? '–' : fmtPercent(abv(sg, 1))} />
          </>
        )}
      </div>
      {started && ob != null && ob > 25 && <p className="field-hint">The alcohol correction was made for beer. Past about 25 °Brix, as with many meads, check it with a hydrometer.</p>}
      {batch && sg != null && (
        <button type="button" className="btn btn-block" onClick={() => void log()}>
          <Icon name="plus" size={20} />
          Add {fmtSG(sg)} as a gravity reading
        </button>
      )}
    </CalcCard>
  );
}

const KG_PER_LB = 0.45359237;

/** Adds a line to a batch's ingredients at the stage it's in, priced like one added in the batch form. */
async function addLine(batch: Batch, library: LibraryIngredient[], name: string, ingredientId: string | undefined, quantity: string, unit: string): Promise<void> {
  const line: IngredientLine = { id: newId(), name, quantity, unit, amount: joinAmount(quantity, unit), stage: stageNow(batch), ...(ingredientId ? { ingredientId } : {}) };
  const cost = currentCost(line, library);
  await batches.save({ ...batch, ingredients: [...batch.ingredients, cost ? { ...line, cost } : line] });
  toast(`${joinAmount(quantity, unit)} ${name} added to ${batch.name}'s ingredients`);
}

/** What the honey and sugar calculator can work with: the batch's own, then your library's, then plain ones. */
interface SugarChoice {
  key: string;
  name: string;
  ingredientId?: string;
  sugar: Fermentable;
}

function sugarChoices(batch: Batch | null, library: LibraryIngredient[]): SugarChoice[] {
  const out: SugarChoice[] = [];
  const add = (c: SugarChoice) => !out.some((o) => o.name.toLowerCase() === c.name.toLowerCase()) && out.push(c);
  for (const line of batch?.ingredients ?? []) {
    const item = library.find((i) => i.id === line.ingredientId);
    const sugar = fermentableOf({ name: line.name, category: item?.category ?? '' });
    if (sugar) add({ key: 'line-' + line.id, name: line.name, ingredientId: line.ingredientId, sugar });
  }
  for (const item of library) {
    const sugar = fermentableOf(item);
    if (sugar) add({ key: item.id, name: item.name, ingredientId: item.id, sugar });
  }
  for (const [key, sugar] of Object.entries(SUGARS)) if (!out.some((o) => o.sugar === sugar)) add({ key, name: sugar.label, sugar });
  return out;
}

type HoneyMode = 'make' | 'adjust' | 'amount';

/** The stage an ingredient added now goes in: the batch's own, or Primary before then. */
function stageNow(batch: Batch): IngredientStage {
  return batch.status === 'secondary' || batch.status === 'aging' ? batch.status : 'primary';
}

function HoneyCalculator({ batch, timeline, asked }: { batch: Batch | null; timeline: BatchEvent[]; /** A gravity the ABV calculator asked for. */ asked: { og: number; asked: number } | null }) {
  const settings = useSettings();
  const us = settings.units !== 'metric';
  const volUnit = us ? 'gal' : 'L';
  const wtUnit = us ? 'lb' : 'kg';
  const library = useQuery(() => ingredients.list());
  const choices = sugarChoices(batch, library ?? []);
  const [choiceKey, setChoiceKey] = useState('');
  const choice = choices.find((c) => c.key === choiceKey) ?? choices[0];
  const sugar = choice?.sugar ?? HONEY;
  // A planned batch, or one without readings, is a must to make; one under way is adjusted.
  const now = batch ? currentGravity(batch, timeline) : null;
  const [mode, setMode] = useState<HoneyMode>(() => (batch && batch.status !== 'planned' && now != null ? 'adjust' : 'make'));
  const [volume, setVolume] = useState(() => (batch?.volumeL ? String(Number((us ? batch.volumeL / L_PER_GAL : batch.volumeL).toFixed(2))) : ''));
  const [target, setTarget] = useState(() => gravityText(batch && mode === 'make' ? originalGravity(batch, timeline) : null));
  const [gravityNow, setGravityNow] = useState(() => gravityText(now));
  const [amount, setAmount] = useState('');
  // Asked from the ABV calculator: a new must of that gravity.
  useEffect(() => {
    if (!asked) return;
    setMode('make');
    setTarget(gravityText(asked.og));
  }, [asked]);

  const v = parseNum(volume);
  const gallons = v == null || v <= 0 ? null : us ? v : v / L_PER_GAL;
  const t = parseGravity(target);
  const g = parseGravity(gravityNow);
  const a = parseNum(amount);
  const toWeight = (lb: number) => (us ? lb : lb * KG_PER_LB);
  const toVolume = (gal: number) => (us ? gal : gal * L_PER_GAL);
  const fmtW = (lb: number) => `${Number(toWeight(lb).toFixed(2))} ${wtUnit}`;
  const fmtV = (gal: number) => `${Number(toVolume(gal).toFixed(2))} ${volUnit}`;

  // What to add, when there's something to add.
  let pounds: number | null = null;
  // Each result, and for amounts the units it can be shown in: pounds, kilograms, cups and so on.
  let result: { label: string; value: string; id?: string; base?: number; measures?: Measure[] }[] = [];
  const asWeight = (id: string, lb: number) => ({ id, base: lb * 453.59237, measures: weightMeasures(us, sugar.label) });
  const asVolume = (id: string, gal: number) => ({ id, base: gal * L_PER_GAL, measures: volumeMeasures(us) });
  if (gallons != null && mode === 'make' && t != null) {
    pounds = sugarForGravity(gallons, t, sugar);
    result = [
      { label: choice.name, value: fmtW(pounds), ...asWeight('honey-amount', pounds) },
      { label: 'Water, about', value: fmtV(waterFor(gallons, pounds, sugar)), ...asVolume('honey-volume', waterFor(gallons, pounds, sugar)) },
      { label: 'Potential ABV', value: fmtPercent(abv(t, 1)) },
    ];
  } else if (gallons != null && mode === 'adjust' && t != null && g != null) {
    if (t >= g) {
      const r = sugarToRaise(gallons, g, t, sugar);
      pounds = r.pounds;
      result = [
        { label: `${choice.name} to add`, value: fmtW(r.pounds), ...asWeight('honey-amount', r.pounds) },
        { label: 'Volume after', value: fmtV(r.gallons), ...asVolume('honey-volume', r.gallons) },
        { label: 'Potential ABV', value: fmtPercent(abv(t, 1)) },
      ];
    } else {
      const r = waterToLower(gallons, g, t);
      result = [
        { label: 'Water to add', value: fmtV(r.water), ...asVolume('honey-water', r.water) },
        { label: 'Volume after', value: fmtV(r.gallons), ...asVolume('honey-volume', r.gallons) },
        { label: 'Potential ABV', value: fmtPercent(abv(t, 1)) },
      ];
    }
  } else if (gallons != null && mode === 'amount' && a != null && a > 0) {
    const sg = gravityFromSugar(gallons, us ? a : a / KG_PER_LB, sugar);
    result = [
      { label: 'Gravity', value: fmtSG(sg) },
      { label: 'Brix', value: `${sgToBrix(sg).toFixed(1)}°` },
      { label: 'Potential ABV', value: fmtPercent(abv(sg, 1)) },
    ];
  }

  const addToBatch = async () => {
    if (!batch || pounds == null || pounds <= 0) return;
    await addLine(batch, library ?? [], choice.name, choice.ingredientId, String(Number(toWeight(pounds).toFixed(2))), wtUnit);
  };

  return (
    <CalcCard id="honey" icon="honey" title="Honey and sugar" summary="How much for a gravity, to raise or lower one, or what an amount gives.">
      <Segmented
        label="What to work out"
        value={mode}
        onChange={setMode}
        options={[
          { id: 'make', label: 'New must' },
          { id: 'adjust', label: 'Adjust' },
          { id: 'amount', label: 'From an amount' },
        ]}
      />
      <p className="muted">
        {mode === 'make'
          ? 'How much for a must of this volume and gravity, honey included.'
          : mode === 'adjust'
            ? 'To raise a must to a gravity, how much more; to lower it, how much water.'
            : 'The gravity this much gives a must of this volume.'}
      </p>
      <Field label="Honey or sugar">
        <select value={choice?.key ?? ''} onChange={(e) => setChoiceKey(e.target.value)}>
          {choices.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      {(() => {
        const volumeField = (
          <Field label={`${mode === 'adjust' ? 'Volume now' : 'Volume'} (${volUnit})`}>
            <input type="text" inputMode="decimal" placeholder={us ? '1' : '4'} value={volume} onChange={(e) => setVolume(e.target.value)} />
          </Field>
        );
        const targetField = (
          <Field label="Target gravity">
            <input type="text" inputMode="decimal" placeholder="1.100" value={target} onChange={(e) => setTarget(e.target.value)} />
          </Field>
        );
        if (mode === 'adjust')
          return (
            <>
              {volumeField}
              <div className="form-pair">
                <Field label="Gravity now">
                  <input type="text" inputMode="decimal" placeholder="1.080" value={gravityNow} onChange={(e) => setGravityNow(e.target.value)} />
                </Field>
                {targetField}
              </div>
            </>
          );
        return (
          <div className="form-pair">
            {volumeField}
            {mode === 'amount' ? (
              <Field label={`Amount (${wtUnit})`}>
                <input type="text" inputMode="decimal" placeholder={us ? '3' : '1.4'} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
            ) : (
              targetField
            )}
          </div>
        );
      })()}
      <div className="stats stats-3" aria-live="polite">
        {(result.length ? result : [{ label: mode === 'amount' ? 'Gravity' : 'Amount', value: '–' }, { label: mode === 'make' ? 'Water, about' : 'Volume after', value: '–' }, { label: 'Potential ABV', value: '–' }]).map((r, i) => (
          r.measures && r.base != null && r.id ? (
            <CycleStat key={r.label} id={r.id} label={r.label} base={r.base} measures={r.measures} highlight={i === 0} />
          ) : (
            <Stat key={r.label} label={r.label} value={r.value} highlight={i === 0} />
          )
        ))}
      </div>
      {result.some((r) => r.measures) && <p className="field-hint">Tap an amount to see it in another unit.</p>}
      <p className="field-hint">
        {sugar.label} adds about {us ? `${sugar.ppg} points per pound in a gallon` : `${Math.round((sugar.ppg / KG_PER_LB) * L_PER_GAL)} points per kilogram in a liter`}. Honeys vary, so check with a reading.
      </p>
      {batch && pounds != null && pounds > 0 && (
        <button type="button" className="btn btn-block" onClick={() => void addToBatch()}>
          <Icon name="plus" size={20} />
          Add {fmtW(pounds)} {choice.name} to the ingredients
        </button>
      )}
    </CalcCard>
  );
}

const DOSE_WHEN = ['24 hours after pitching', '48 hours after pitching', '72 hours after pitching'];

/** TOSNA 3.0: Fermaid-O in four doses, and Go-Ferm to rehydrate the yeast. */
function NutrientCalculator({ batch, timeline }: { batch: Batch | null; timeline: BatchEvent[] }) {
  const settings = useSettings();
  const us = settings.units !== 'metric';
  const volUnit = us ? 'gal' : 'L';
  const library = useQuery(() => ingredients.list()) ?? [];
  const [volume, setVolume] = useState(() => (batch?.volumeL ? String(Number((us ? batch.volumeL / L_PER_GAL : batch.volumeL).toFixed(2))) : ''));
  const [og, setOg] = useState(() => gravityText(batch?.nutrientPlan?.og ?? (batch ? originalGravity(batch, timeline) : null)));
  // Until picked: the batch's yeast's, or medium.
  const [needPicked, setNeed] = useState<NitrogenNeed | null>(batch?.nutrientPlan?.need ?? null);
  const need = needPicked ?? nitrogenNeedOf(batch, library);
  const yeast = batch?.ingredients.map((l) => library.find((i) => i.id === l.ingredientId)).find((i) => i?.category === 'yeast');
  const [yeastText, setYeastText] = useState<string | null>(null);
  const yeastG = parseNum(yeastText ?? String(yeastGramsOf(batch, library) ?? 5));
  // When the yeast went in: the plan's, the logged yeast's, or the start date at this time of day.
  const yeastLogged = timeline.find((e) => e.type === 'ingredient' && !e.deletedAt && library.find((i) => i.id === e.ingredientId)?.category === 'yeast');
  const [pitched, setPitched] = useState<string | null>(null);
  const pitchedAt = pitched ?? batch?.nutrientPlan?.pitchedAt ?? yeastLogged?.date ?? (batch ? `${batch.startDate}T${nowLocal().slice(11, 16)}` : '');

  const v = parseNum(volume);
  const gallons = v == null || v <= 0 ? null : us ? v : v / L_PER_GAL;
  const o = parseGravity(og);
  const total = gallons != null && o != null && o > 1 ? fermaidOGrams(o, gallons, need) : null;
  const dose = total == null ? null : Math.round((total / 4) * 10) / 10;
  const rehydrate = yeastG != null && yeastG > 0 ? goFerm(yeastG) : null;
  const fermaid = library.find((i) => /fermaid[\s-]*o\b/i.test(i.name));
  const goFermItem = library.find((i) => /go[\s-]*ferm/i.test(i.name));
  const canPlan = !!batch && batch.status !== 'bottled' && batch.status !== 'archived' && dose != null && dose > 0 && o != null;
  const [withGoFerm, setWithGoFerm] = useState(() => !batch?.nutrientPlan || !!batch.nutrientPlan.goFermLineId);
  const hasGoFerm = !!batch?.ingredients.some((l) => /go[\s-]*ferm/i.test(l.name));

  const addPlan = async () => {
    if (!batch || dose == null || o == null || !pitchedAt) return;
    const old = batch.nutrientPlan;
    const loggedLines = new Set(timeline.filter((e) => e.type === 'ingredient' && !e.deletedAt && e.ingredientLineId).map((e) => e.ingredientLineId));
    // A new schedule replaces the old one's doses that aren't logged yet.
    const kept = batch.ingredients.filter((l) => !old?.lineIds.includes(l.id) || loggedLines.has(l.id));
    const quantity = String(dose);
    const doses: IngredientLine[] = [0, 1, 2, 3].map(() => {
      const line: IngredientLine = { id: newId(), name: fermaid?.name ?? 'Fermaid O', quantity, unit: 'g', amount: joinAmount(quantity, 'g'), stage: 'primary', ...(fermaid ? { ingredientId: fermaid.id } : {}) };
      const cost = currentCost(line, library);
      return cost ? { ...line, cost } : line;
    });
    // Go-Ferm, due at pitching: the batch's own Go-Ferm line if it has one, set to this amount, or a new one.
    let ingredientsNow = kept;
    let goFermLineId: string | null = null;
    if (withGoFerm && rehydrate) {
      const g = String(Math.round(rehydrate.grams * 10) / 10);
      const own = kept.find((l) => l.id === old?.goFermLineId) ?? kept.find((l) => /go[\s-]*ferm/i.test(l.name));
      if (own && loggedLines.has(own.id)) goFermLineId = own.id;
      else if (own) {
        goFermLineId = own.id;
        ingredientsNow = kept.map((l) => (l.id === own.id ? { ...l, quantity: g, unit: 'g', amount: joinAmount(g, 'g') } : l));
      } else {
        const line: IngredientLine = { id: newId(), name: goFermItem?.name ?? 'Go-Ferm', quantity: g, unit: 'g', amount: joinAmount(g, 'g'), stage: 'primary', ...(goFermItem ? { ingredientId: goFermItem.id } : {}) };
        const cost = currentCost(line, library);
        goFermLineId = line.id;
        ingredientsNow = [...kept, cost ? { ...line, cost } : line];
      }
    }
    await batches.save({ ...batch, ingredients: [...ingredientsNow, ...doses], nutrientPlan: { pitchedAt, og: o, need, lineIds: doses.map((d) => d.id), goFermLineId } });
    toast(old ? 'Nutrient schedule updated' : `Nutrient schedule added to ${batch.name}`);
    goBack(`/batches/${batch.id}`);
  };

  return (
    <CalcCard id="nutrients" icon="nutrient" title="Nutrients (TOSNA)" summary="A TOSNA Fermaid-O schedule, with Go-Ferm." detail="Fermaid-O in four equal doses: 24, 48 and 72 hours after pitching, and at the 1/3 sugar break or day 7, whichever comes first.">
      <div className="form-pair">
        <Field label={`Volume (${volUnit})`}>
          <input type="text" inputMode="decimal" placeholder={us ? '1' : '4'} value={volume} onChange={(e) => setVolume(e.target.value)} />
        </Field>
        <Field label="Original gravity">
          <input type="text" inputMode="decimal" placeholder="1.100" value={og} onChange={(e) => setOg(e.target.value)} />
        </Field>
      </div>
      <div className="field">
        <span className="field-label">Yeast's nitrogen need</span>
        <Segmented label="Yeast's nitrogen need" value={need} onChange={setNeed} options={NITROGEN_NEEDS} />
        <span className="field-hint">{needPicked == null && yeast ? `From ${yeast.name} in your ingredients.` : "From the yeast's data sheet; medium if you don't know."}</span>
      </div>
      <div className="stats stats-3" aria-live="polite">
        <Stat label="Fermaid-O" value={total == null ? '–' : `${(Math.round(total * 10) / 10).toFixed(1)} g`} highlight />
        <Stat label="Each dose" value={dose == null ? '–' : `${dose.toFixed(1)} g`} />
        <Stat label="YAN target" value={o == null || o <= 1 ? '–' : `${Math.round(yanTarget(o, need))} ppm`} />
      </div>
      {o != null && o > 1 && (
        <ol className="dose-plan" aria-label="Doses">
          {withGoFerm && rehydrate && (
            <li>
              <strong>Go-Ferm:</strong> at pitching, {(Math.round(rehydrate.grams * 10) / 10).toFixed(1)} g in {Math.round(rehydrate.waterMl)} mL of warm water
              {batch && pitchedAt && <span className="muted"> · {fmtDateTime(pitchedAt)}</span>}
            </li>
          )}
          {DOSE_WHEN.map((when, i) => (
            <li key={when}>
              <strong>Dose {i + 1}:</strong> {when}
              {batch && pitchedAt && <span className="muted"> · {fmtDateTime(addHours(pitchedAt, DOSE_HOURS[i]))}</span>}
            </li>
          ))}
          <li>
            <strong>Dose 4:</strong> at {fmtSG(sugarBreak(o))} or below, or day 7
            {batch && pitchedAt && <span className="muted"> · {fmtDateTime(addHours(pitchedAt, DOSE_HOURS[3]))} at the latest</span>}
          </li>
        </ol>
      )}
      <Field label="Yeast (g)" hint={rehydrate ? `Go-Ferm: ${(Math.round(rehydrate.grams * 10) / 10).toFixed(1)} g in ${Math.round(rehydrate.waterMl)} mL of warm water, to rehydrate the yeast in before pitching. Check the packet for the temperature.` : 'For Go-Ferm: a packet is usually 5 g.'}>
        <input type="text" inputMode="decimal" value={yeastText ?? String(yeastGramsOf(batch, library) ?? 5)} onChange={(e) => setYeastText(e.target.value)} />
      </Field>
      {canPlan && (
        <>
          <Field label="Pitched" hint="The doses count from here.">
            <input type="datetime-local" value={pitchedAt} onChange={(e) => setPitched(e.target.value)} />
          </Field>
          {rehydrate && (
            <label className="check-field">
              <input name="with-go-ferm" type="checkbox" checked={withGoFerm} onChange={(e) => setWithGoFerm(e.target.checked)} />
              <span>{hasGoFerm ? 'Include its Go-Ferm in the schedule, at pitching' : 'Add Go-Ferm to the ingredients and the schedule, at pitching'}</span>
            </label>
          )}
          <button type="button" className="btn btn-primary btn-block" onClick={() => void addPlan()}>
            <Icon name="plus" size={20} />
            {batch!.nutrientPlan ? 'Update the nutrient schedule' : `Add this schedule to ${batch!.name}`}
          </button>
          <p className="field-hint">Each dose goes in the ingredients, and the batch shows when it's due.</p>
        </>
      )}
    </CalcCard>
  );
}

/** Backsweetening: honey or sugar to take a finished batch to a sweetness. */
function BacksweetenCalculator({ batch, timeline }: { batch: Batch | null; timeline: BatchEvent[] }) {
  const settings = useSettings();
  const us = settings.units !== 'metric';
  const volUnit = us ? 'gal' : 'L';
  const wtUnit = us ? 'lb' : 'kg';
  const library = useQuery(() => ingredients.list()) ?? [];
  const choices = sugarChoices(batch, library);
  const [choiceKey, setChoiceKey] = useState('');
  const choice = choices.find((c) => c.key === choiceKey) ?? choices[0];
  const sugar = choice?.sugar ?? HONEY;
  const [volume, setVolume] = useState(() => (batch?.volumeL ? String(Number((us ? batch.volumeL / L_PER_GAL : batch.volumeL).toFixed(2))) : ''));
  const [gravityNow, setGravityNow] = useState(() => gravityText(batch ? currentGravity(batch, timeline) : null));
  const [target, setTarget] = useState(gravityText(SWEETNESS[1].target));
  const v = parseNum(volume);
  const gallons = v == null || v <= 0 ? null : us ? v : v / L_PER_GAL;
  const g = parseGravity(gravityNow);
  const t = parseGravity(target);
  const r = gallons != null && g != null && t != null && t > g ? sugarToRaise(gallons, g, t, sugar) : null;
  // Under a pound, ounces read better; metric stays in kilograms.
  const amount = (lb: number) => (us && lb < 1 ? { quantity: String(Number((lb * 16).toFixed(1))), unit: 'oz' } : { quantity: String(Number((us ? lb : lb * KG_PER_LB).toFixed(2))), unit: wtUnit });
  const preset = SWEETNESS.find((p) => t != null && Math.abs(p.target - t) < 0.0005)?.id ?? '';
  const stabilized = timeline.some(countsAsStabilized);

  return (
    <CalcCard id="backsweeten" icon="honey" title="Backsweetening" summary="Honey or sugar for the sweetness you want." detail="How much honey or sugar takes a finished batch to the sweetness you want.">
      <div className="field">
        <span className="field-label">Sweetness</span>
        <Segmented label="Sweetness" value={preset} onChange={(id) => setTarget(gravityText(SWEETNESS.find((p) => p.id === id)!.target))} options={SWEETNESS.map((p) => ({ id: p.id, label: p.label }))} />
        <span className="field-hint">{SWEETNESS.map((p) => `${p.label}: ${p.range}`).join(' · ')}</span>
      </div>
      <Field label="Honey or sugar">
        <select value={choice?.key ?? ''} onChange={(e) => setChoiceKey(e.target.value)}>
          {choices.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label={`Volume (${volUnit})`}>
        <input type="text" inputMode="decimal" placeholder={us ? '1' : '4'} value={volume} onChange={(e) => setVolume(e.target.value)} />
      </Field>
      <div className="form-pair">
        <Field label="Gravity now">
          <input type="text" inputMode="decimal" placeholder="0.998" value={gravityNow} onChange={(e) => setGravityNow(e.target.value)} />
        </Field>
        <Field label="Target gravity">
          <input type="text" inputMode="decimal" placeholder="1.010" value={target} onChange={(e) => setTarget(e.target.value)} />
        </Field>
      </div>
      <div className="stats stats-3" aria-live="polite">
        <CycleStat id="backsweeten-amount" label={`${choice?.name ?? 'Honey'} to add`} base={r ? r.pounds * 453.59237 : null} measures={us && r && r.pounds < 1 ? [...weightMeasures(us, sugar.label).slice(2), ...weightMeasures(us, sugar.label).slice(0, 2)] : weightMeasures(us, sugar.label)} highlight />
        <CycleStat id="backsweeten-volume" label="Volume after" base={r ? r.gallons * L_PER_GAL : null} measures={volumeMeasures(us)} />
        <Stat label="It'll be" value={t != null ? sweetnessOf(t) : '–'} />
      </div>
      <p className="field-hint">Tap an amount to see it in another unit.</p>
      {g != null && t != null && t <= g && <p className="field-hint">It's already at {fmtSG(g)}: pick a sweeter target.</p>}
      {!stabilized && (
        <p className="warning" role="note">
          {batch ? `${batch.name} isn't stabilized yet.` : 'Stabilize first.'} Without potassium sorbate and metabisulfite (or pasteurizing), the yeast can ferment the new sugar, and bottles can overcarbonate.
        </p>
      )}
      {batch && r && r.pounds > 0 && (
        <button type="button" className="btn btn-block" onClick={() => void addLine(batch, library, choice.name, choice.ingredientId, amount(r.pounds).quantity, amount(r.pounds).unit)}>
          <Icon name="plus" size={20} />
          Add {amount(r.pounds).quantity} {amount(r.pounds).unit} {choice.name} to the ingredients
        </button>
      )}
    </CalcCard>
  );
}

/** Fortifying: how much spirit takes a batch to a stronger ABV. */
function FortifyCalculator({ batch, timeline }: { batch: Batch | null; timeline: BatchEvent[] }) {
  const settings = useSettings();
  const us = settings.units !== 'metric';
  const volUnit = us ? 'gal' : 'L';
  const library = useQuery(() => ingredients.list()) ?? [];
  const [volume, setVolume] = useState(() => (batch?.volumeL ? String(Number((us ? batch.volumeL / L_PER_GAL : batch.volumeL).toFixed(2))) : ''));
  const [abvNow, setAbvNow] = useState(() => {
    const a = batch ? batchAbv(batch, timeline) : null;
    return a == null ? '' : a.toFixed(1);
  });
  const [spirit, setSpirit] = useState('Brandy');
  const [spiritAbv, setSpiritAbv] = useState('40');
  const [target, setTarget] = useState('18');
  const [logAbv, setLogAbv] = useState(true);
  const v = parseNum(volume);
  const liters = v == null || v <= 0 ? null : us ? v * L_PER_GAL : v;
  const a = parseNum(abvNow);
  const s = parseNum(spiritAbv);
  const t = parseNum(target);
  const r = liters != null && a != null && s != null && t != null ? spiritToAdd(liters, a, s, t) : null;
  // US: fluid ounces, with cups once it's a few; metric: milliliters.
  const FL_OZ_ML = 29.5735;
  const amount = (l: number) => (us ? { quantity: String(Math.round((l * 1000) / FL_OZ_ML)), unit: 'fl oz' } : { quantity: String(Math.round(l * 1000)), unit: 'mL' });
  const item = library.find((i) => i.name.toLowerCase() === spirit.trim().toLowerCase());

  const add = async () => {
    if (!batch || !r || t == null) return;
    const { quantity, unit } = amount(r.spirit);
    await addLine(batch, library, spirit.trim() || 'Spirit', item?.id, quantity, unit);
    // The ABV from gravity readings no longer counts the spirit: an estimate does.
    if (logAbv) await events.save({ batchId: batch.id, type: 'estimate', date: nowLocal(), value: Number(t.toFixed(1)), note: `Fortified with ${joinAmount(quantity, unit)} ${spirit.trim() || 'spirit'} at ${s}%` } as BatchEvent);
  };

  return (
    <CalcCard id="fortify" icon="glass" title="Fortification" summary="Spirit for a stronger ABV." detail="How much spirit, like brandy, takes a batch to a stronger ABV.">
      <div className="form-pair">
        <Field label={`Volume (${volUnit})`}>
          <input type="text" inputMode="decimal" placeholder={us ? '1' : '4'} value={volume} onChange={(e) => setVolume(e.target.value)} />
        </Field>
        <Field label="ABV now (%)">
          <input type="text" inputMode="decimal" placeholder="12" value={abvNow} onChange={(e) => setAbvNow(e.target.value)} />
        </Field>
      </div>
      <div className="form-pair">
        <Field label="Spirit">
          <input type="text" value={spirit} onChange={(e) => setSpirit(e.target.value)} />
        </Field>
        <Field label="Its ABV (%)" hint="80 proof is 40%.">
          <input type="text" inputMode="decimal" value={spiritAbv} onChange={(e) => setSpiritAbv(e.target.value)} />
        </Field>
      </div>
      <Field label="Target ABV (%)">
        <input type="text" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
      </Field>
      <div className="stats stats-3" aria-live="polite">
        <CycleStat id="fortify-spirit" label={`${spirit.trim() || 'Spirit'} to add`} base={r ? r.spirit : null} measures={smallVolumeMeasures(us)} highlight />
        <CycleStat id="fortify-volume" label="Volume after" base={r ? r.volume : null} measures={volumeMeasures(us)} />
        <Stat label="ABV after" value={r && liters != null && a != null && s != null ? fmtPercent(abvAfterSpirit(liters, a, r.spirit, s)) : '–'} />
      </div>
      <p className="field-hint">Tap an amount to see it in another unit.</p>
      {a != null && t != null && s != null && !r && (t <= a ? <p className="field-hint">The target is no stronger than it is now.</p> : s <= t ? <p className="field-hint">The spirit needs to be stronger than the target.</p> : null)}
      {batch && r && (
        <>
          <label className="check-field">
            <input name="log-abv" type="checkbox" checked={logAbv} onChange={(e) => setLogAbv(e.target.checked)} />
            <span>
              Log {t}% as its estimated ABV
              <span className="field-hint"> Its readings can't count the spirit, so the batch shows this instead.</span>
            </span>
          </label>
          <button type="button" className="btn btn-block" onClick={() => void add()}>
            <Icon name="plus" size={20} />
            Add {amount(r.spirit).quantity} {amount(r.spirit).unit} {spirit.trim() || 'spirit'} to the ingredients
          </button>
        </>
      )}
    </CalcCard>
  );
}

/** Priming sugar: how much to carbonate in the bottle, also offered while bottling. */
function PrimingCalculator({ batch }: { batch: Batch | null }) {
  const settings = useSettings();
  const us = settings.units !== 'metric';
  const unit = settings.tempUnit;
  const volUnit = us ? 'gal' : 'L';
  const [volume, setVolume] = useState(() => (batch?.volumeL ? String(Number((us ? batch.volumeL / L_PER_GAL : batch.volumeL).toFixed(2))) : ''));
  const [level, setLevel] = useState<CarbLevel>('sparkling');
  const [primer, setPrimer] = useState(PRIMING_SUGARS[0]);
  const [temp, setTemp] = useState(unit === 'F' ? '68' : '20');
  const v = parseNum(volume);
  const liters = v == null || v <= 0 ? null : us ? v * L_PER_GAL : v;
  const t = parseNum(temp);
  const tempF = t == null ? null : unit === 'F' ? t : cToF(t);
  const grams = liters != null && tempF != null ? primingGrams(liters, CARB_VOLUMES[level], tempF, primer) : null;
  const perBottle = grams != null && liters ? (grams / liters) * 0.75 : null;
  return (
    <CalcCard id="priming" icon="fizz" title="Priming sugar" summary="Sugar to carbonate in the bottle." detail="How much honey or sugar to add at bottling for the fizz you want. Bottle this batch suggests it too.">
      <div className="field">
        <span className="field-label">How fizzy</span>
        <Segmented label="How fizzy" value={level} options={CARB_LEVELS} onChange={setLevel} />
        <span className="field-hint">Petillant is about {CARB_VOLUMES.petillant} volumes of CO₂, sparkling about {CARB_VOLUMES.sparkling}. Use bottles made for pressure.</span>
      </div>
      <div className="form-pair">
        <Field label={`Volume (${volUnit})`}>
          <input type="text" inputMode="decimal" placeholder={us ? '1' : '4'} value={volume} onChange={(e) => setVolume(e.target.value)} />
        </Field>
        <Field label="Primed with">
          <select value={primer} onChange={(e) => setPrimer(e.target.value)}>
            {PRIMING_SUGARS.filter((p) => p !== 'Other').map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label={`Warmest since fermenting (°${unit})`} hint="Warmer mead holds less CO₂ from fermentation, so takes more primer.">
        <input type="text" inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} />
      </Field>
      <div className="stats stats-3" aria-live="polite">
        <CycleStat id="priming-amount" label={primer} base={grams} measures={smallWeightMeasures(primer)} highlight />
        <CycleStat id="priming-per" label={us ? 'Per gallon' : 'Per liter'} base={grams != null && liters ? (grams / liters) * (us ? L_PER_GAL : 1) : null} measures={smallWeightMeasures(primer)} />
        <CycleStat id="priming-bottle" label="Per 750 mL bottle" base={perBottle} measures={smallWeightMeasures(primer)} />
      </div>
      <p className="field-hint">Tap an amount to see it in another unit.</p>
      {tempF != null && <p className="field-hint">It already holds about {residualCO2(tempF).toFixed(2)} volumes of CO₂ from fermenting. Dissolve the primer in a little boiled water and stir it in gently before bottling.</p>}
    </CalcCard>
  );
}
