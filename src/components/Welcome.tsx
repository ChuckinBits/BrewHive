// The first visit to an empty BrewHive: what's mostly brewed, Simple or Advanced, and whether to
// be shown around, with the sample batches. Shown once; the choices can be changed in Settings.

import { useRef, useState } from 'react';
import { loadSampleData } from '../db/sample.ts';
import { saveSettings } from '../db/store.ts';
import type { Mode } from '../lib/features.ts';
import { LESSONS } from '../lib/lessons.ts';
import { backupFile, downloadFile } from '../db/backup.ts';
import { isDemo } from '../lib/demo.ts';
import { JoinSheet } from './SyncSheets.tsx';
import { BrewsPicker } from './BrewsPicker.tsx';
import { defaultIcon } from '../lib/suggest.ts';
import { getFlavor } from '../icons/flavorColors.ts';
import type { BeverageType } from '../db/types.ts';
import { Toaster } from './ui.tsx';
import { Carboy } from './Vessels.tsx';

/** `link` is when it was opened to link a device, with the code from a QR code if there was one. */
export function Welcome({ link, onDone }: { link?: { code?: string }; onDone: () => void }) {
  const [joining, setJoining] = useState(!!link?.code);
  const linked = useRef(false);
  const [mode, setMode] = useState<Mode>('simple');
  const [brews, setBrews] = useState<BeverageType>('mead');
  const [tour, setTour] = useState(true);
  const [starting, setStarting] = useState(false);

  const start = async () => {
    setStarting(true);
    if (tour) await loadSampleData();
    await saveSettings({ mode, brews, welcomed: true, lessons: { done: [], active: tour ? { id: LESSONS[0].id, step: 0 } : null } });
    onDone();
  };

  return (
    <main className="app app-no-tabs welcome">
      <div className="welcome-art" aria-hidden="true">
        <Carboy icon={defaultIcon(brews)} color={getFlavor(defaultIcon(brews)).color} size={96} level={0.8} fermenting />
      </div>
      <h1>Welcome to BrewHive</h1>
      <p className="welcome-lead">A log for your meads, ciders, wines and other brews.</p>
      <h2 className="welcome-q">What do you mostly brew?</h2>
      <BrewsPicker value={brews} onChange={setBrews} />
      <p className="field-hint">New batches start as this. You can still brew anything.</p>
      <h2 className="welcome-q">How much do you want to see?</h2>
      <div className="welcome-modes" role="radiogroup" aria-label="Mode">
        <button type="button" role="radio" aria-checked={mode === 'simple'} className={mode === 'simple' ? 'welcome-mode welcome-mode-on' : 'welcome-mode'} onClick={() => setMode('simple')}>
          <strong>Simple</strong>
          <span>New to brewing, or just want a log. Batches, recipes, the cellar, photos and reminders.</span>
        </button>
        <button type="button" role="radio" aria-checked={mode === 'advanced'} className={mode === 'advanced' ? 'welcome-mode welcome-mode-on' : 'welcome-mode'} onClick={() => setMode('advanced')}>
          <strong>Advanced</strong>
          <span>Everything: costs, stock, a shopping list, equipment and nutrient schedules.</span>
        </button>
      </div>
      <p className="field-hint">You can change both any time in Settings, under More.</p>
      <label className="check-field welcome-tour">
        <input name="tour" type="checkbox" checked={tour} onChange={(e) => setTour(e.target.checked)} />
        <span>
          <strong>Show me around</strong>
          <span className="field-hint">Short lessons, using sample batches you can clear when you're done. The first takes about two minutes.</span>
        </span>
      </label>
      <button type="button" className="btn btn-primary btn-block" disabled={starting} onClick={() => void start()}>
        {starting ? 'Getting ready…' : 'Start'}
      </button>
      <button type="button" className="btn btn-block welcome-linked" disabled={starting} onClick={() => setJoining(true)}>
        I already use BrewHive
      </button>
      {joining && (
        <JoinSheet
          code={link?.code}
          onLinked={async () => {
            linked.current = true;
          }}
          onSaveFirst={() => void (isDemo() ? undefined : backupFile(true).then(downloadFile))}
          onClose={() => {
            setJoining(false);
            if (linked.current) onDone();
          }}
        />
      )}
      <Toaster />
    </main>
  );
}
