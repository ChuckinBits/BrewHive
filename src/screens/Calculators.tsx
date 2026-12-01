// Calculators: quick brewing math. Opened from More they start empty; opened from a batch they start
// with its OG and latest gravity, and a corrected reading can go on its timeline.

import { useState } from 'react';
import { Field, Segmented, Stat, TopBar, toast } from '../components/ui.tsx';
import { batches, events, useQuery, useSettings } from '../db/store.ts';
import type { Batch, BatchEvent } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { abv, attenuation, brixToSg, cToF, fToC, hydrometerCorrection, refractometerFG, sgToBrix } from '../lib/calc.ts';
import { currentGravity, originalGravity } from '../lib/batch.ts';
import { fmtPercent, fmtSG, nowLocal, parseNum } from '../lib/format.ts';

/** A gravity typed as 1.050, or as 1050. */
function parseGravity(text: string): number | null {
  const n = parseNum(text);
  if (n == null) return null;
  const sg = n >= 900 && n < 1300 ? n / 1000 : n;
  return sg >= 0.9 && sg < 1.3 ? sg : null;
}

const gravityText = (sg: number | null | undefined) => (sg == null ? '' : sg.toFixed(3));

export function CalculatorsScreen({ batchId }: { batchId?: string }) {
  const data = useQuery(async () => {
    if (!batchId) return { batch: null, events: [] as BatchEvent[] };
    const batch = (await batches.get(batchId)) ?? null;
    const all = batch ? (await events.list()).filter((e) => e.batchId === batch.id && !e.deletedAt) : [];
    return { batch, events: all };
  }, [batchId]);
  if (batchId && !data) return <TopBar title="Calculators" back="/more" />;
  const batch = data?.batch ?? null;
  return (
    <>
      <TopBar title="Calculators" back={batch ? `/batches/${batch.id}` : '/more'} />
      {batch && <p className="muted calc-for">For {batch.name}: its gravity is filled in.</p>}
      <AbvCalculator batch={batch} timeline={data?.events ?? []} />
      <HydrometerCalculator batch={batch} />
      <RefractometerCalculator batch={batch} timeline={data?.events ?? []} />
    </>
  );
}

function AbvCalculator({ batch, timeline }: { batch: Batch | null; timeline: BatchEvent[] }) {
  const [og, setOg] = useState(() => gravityText(batch ? originalGravity(batch, timeline) : null));
  const [fg, setFg] = useState(() => gravityText(batch ? currentGravity(batch, timeline) : null));
  const o = parseGravity(og);
  const f = parseGravity(fg);
  const ok = o != null && f != null;
  return (
    <section className="card calc" aria-labelledby="calc-abv">
      <h2 id="calc-abv">
        <Icon name="glass" size={20} /> ABV
      </h2>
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
    </section>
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
    <section className="card calc" aria-labelledby="calc-hydrometer">
      <h2 id="calc-hydrometer">
        <Icon name="thermometer" size={20} /> Hydrometer temperature
      </h2>
      <p className="muted">A warm sample reads low and a cold one high. This corrects a reading to your hydrometer's calibration temperature.</p>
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
    </section>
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
    <section className="card calc" aria-labelledby="calc-refractometer">
      <h2 id="calc-refractometer">
        <Icon name="droplet" size={20} /> Refractometer
      </h2>
      <p className="muted">Brix to gravity. Once fermentation starts, alcohol makes a refractometer read high, so it needs the Brix you started at too.</p>
      <Field label="Reading (°Brix)">
        <input type="text" inputMode="decimal" placeholder="24" value={brix} onChange={(e) => setBrix(e.target.value)} />
      </Field>
      <label className="check-field">
        <input type="checkbox" checked={started} onChange={(e) => setStarted(e.target.checked)} />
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
    </section>
  );
}
