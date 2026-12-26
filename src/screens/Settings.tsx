// How BrewHive is set up: what's mostly brewed, Simple or Advanced, units, the theme and photos,
// with the sample data and erasing at the end. Opened from More.

import { Fragment, useState } from 'react';
import { amazonHere } from '../components/AmazonLinks.tsx';
import { BrewsPicker } from '../components/BrewsPicker.tsx';
import { linkOwners, linksStayText } from '../components/CloudLinks.tsx';
import { ClearSampleSheet } from '../components/Lessons.tsx';
import { useSyncState } from '../components/SyncCard.tsx';
import { ConfirmSheet, Segmented, Switch, TopBar, toast } from '../components/ui.tsx';
import { backupSize } from '../db/backup.ts';
import { clearAll } from '../db/idb.ts';
import { anySampleDeleted, hasSampleData, loadSampleData } from '../db/sample.ts';
import { currencyOf, ensureStarterIngredients, rememberTheme, saveSettings, useQuery, useSettings } from '../db/store.ts';
import { PHOTO_QUALITIES } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { useStartingType } from '../lib/brews.ts';
import { CURRENCIES } from '../lib/cost.ts';
import { FEATURES, hasFeature, modeOf, switchFeature, type FeatureId } from '../lib/features.ts';
import { plural } from '../lib/format.ts';
import { formatBytes } from '../lib/photos.ts';
import { stopSync } from '../lib/sync.ts';

export function SettingsScreen() {
  const settings = useSettings();
  const starts = useStartingType();
  const features = Object.fromEntries(FEATURES.map((f) => [f.id, hasFeature(settings, f.id)])) as Record<FeatureId, boolean>;
  const [customizing, setCustomizing] = useState(false);
  const [clearingSample, setClearingSample] = useState(false);
  const [erasing, setErasing] = useState(false);
  const sampled = hasSampleData(settings);
  const sampleDeleted = useQuery(anySampleDeleted) ?? false;
  const syncState = useSyncState();
  const syncs = !!syncState && !syncState.removed;
  const size = useQuery(backupSize);
  const links = (useQuery(linkOwners) ?? []).reduce((n, o) => n + o.links.length, 0);
  const withPhotos = (size?.photos ?? 0) > 0;

  return (
    <>
      <TopBar title="Settings" back="/more" />

      <section className="card brews-card" data-tour="brews">
        <h2>What you mostly brew</h2>
        <BrewsPicker value={starts} onChange={(brews) => void saveSettings({ brews })} />
        <p className="field-hint">New batches, recipes and bottles start as this, with its icon. What you've already made stays as it is.</p>
      </section>

      <section className="card mode-card" data-tour="more-mode">
        <h2>Mode</h2>
        <Segmented
          label="Mode"
          value={modeOf(settings)}
          onChange={(mode) => saveSettings({ mode })}
          options={[
            { id: 'simple', label: 'Simple' },
            { id: 'advanced', label: 'Advanced' },
          ]}
        />
        {modeOf(settings) === 'simple' ? (
          <p className="field-hint">Batches, recipes, the cellar, photos and reminders. Switching to Advanced shows everything else; nothing you've entered is lost either way.</p>
        ) : (
          <>
            <p className="field-hint">Everything is on. Switch off what you don't use; it's only hidden, and comes back as it was.</p>
            <button type="button" className="customize-toggle" aria-expanded={customizing} aria-controls="customize-list" onClick={() => setCustomizing(!customizing)}>
              <span>
                <strong>Customize</strong>
                <span className="muted">
                  {' '}
                  · {FEATURES.filter((f) => features[f.id]).length} of {FEATURES.length} on
                </span>
              </span>
              <Icon name="chevron" size={18} />
            </button>
            {customizing && (
              <div className="customize-list" id="customize-list">
                {FEATURES.map((f) => (
                  <Fragment key={f.id}>
                    <Switch label={f.label} hint={f.hint} on={features[f.id]} onChange={(on) => saveSettings(switchFeature(settings, f.id, on))} />
                    {/* Shopping links belong to the shopping list: under it, and gone with it. */}
                    {f.id === 'shopping' && features.shopping && amazonHere() && (
                      <div className="switch-nested">
                        <Switch
                          label="Shopping links"
                          hint="Find what's low, out or on your list on Amazon. Only links are added: BrewHive doesn't track what you tap."
                          on={settings.shoppingLinks !== false}
                          onChange={(on) => void saveSettings({ shoppingLinks: on })}
                        />
                      </div>
                    )}
                  </Fragment>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      <section className="card">
        <h2>Units</h2>
        <div className="settings-row" data-tour="units-volume">
          <span>Volume &amp; weight</span>
          <Segmented
            label="Volume and weight units"
            value={settings.units}
            onChange={(units) => saveSettings({ units })}
            options={[
              { id: 'us', label: 'US' },
              { id: 'metric', label: 'Metric' },
            ]}
          />
        </div>
        <div className="settings-row" data-tour="units-temp">
          <span>Temperature</span>
          <Segmented
            label="Temperature unit"
            value={settings.tempUnit}
            onChange={(tempUnit) => saveSettings({ tempUnit })}
            options={[
              { id: 'F', label: '°F' },
              { id: 'C', label: '°C' },
            ]}
          />
        </div>
        <div className="settings-row" data-tour="units-currency">
          <span>Currency</span>
          <select name="currency" className="settings-select" aria-label="Currency" value={currencyOf(settings)} onChange={(e) => saveSettings({ currency: e.target.value })}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="card">
        <h2>Appearance</h2>
        <div className="settings-row" data-tour="appearance">
          <span>Theme</span>
          <Segmented
            label="Theme"
            value={settings.theme}
            onChange={(theme) => saveSettings({ theme })}
            options={[
              { id: 'system', label: 'Auto' },
              { id: 'light', label: 'Light' },
              { id: 'dark', label: 'Dark' },
            ]}
          />
        </div>
      </section>

      <section className="card">
        <h2>Photos</h2>
        <div className="settings-row">
          <span>New photos start at</span>
          <Segmented
            label="New photos start at"
            value={settings.photoQuality ?? 'standard'}
            onChange={(v) => saveSettings({ photoQuality: v })}
            options={PHOTO_QUALITIES.map((q) => ({ id: q.id, label: q.label }))}
          />
        </div>
        <p className="field-hint">Standard (1600 px) suits most photos; Sharp (2048 px) keeps small print readable; Full keeps every pixel. You can pick for each photo as you add it.</p>
        {withPhotos && size && (
          <p className="field-hint">
            Photos use {formatBytes(size.photoBytes)} on this device ({plural(size.photos, 'photo')}):{' '}
            {PHOTO_QUALITIES.filter((q) => size.byQuality[q.id]).map((q) => `${q.label} ${formatBytes(size.byQuality[q.id])}`).join(' · ')}.
          </p>
        )}
      </section>

      <section className="card" data-tour="sample-data">
        <h2>Sample data and erasing</h2>
        {(!sampled || sampleDeleted) && (
          <button
            type="button"
            className="btn"
            onClick={async () => {
              await loadSampleData();
              toast(sampled ? 'Sample data restored' : 'Sample data added');
            }}
          >
            <Icon name="sparkle" size={20} />
            {sampled ? 'Restore sample data' : 'Add sample data'}
          </button>
        )}
        {sampled && (
          <button type="button" className="btn" onClick={() => setClearingSample(true)}>
            Clear the sample data
          </button>
        )}
        <button type="button" className="btn btn-danger-quiet" onClick={() => setErasing(true)}>
          <Icon name="trash" size={20} />
          Erase everything
        </button>
        {clearingSample && <ClearSampleSheet onClose={() => setClearingSample(false)} />}
      </section>

      {erasing && (
        <ConfirmSheet
          title="Erase everything?"
          message={`${syncs ? 'This device stops syncing first, so your other devices and the synced copy keep everything. ' : ''}Every recipe, batch, bottle, ingredient, piece of equipment and setting on this device will be deleted, and the starter ingredients put back. This cannot be undone, so save a backup first if you might want it back.${linksStayText(links, 'Your')}`}
          confirmLabel="Erase everything"
          onClose={() => setErasing(false)}
          onConfirm={async () => {
            try {
              // So that erasing here can't empty the others.
              await stopSync();
              await clearAll();
              // Like a fresh install, which starts with the starter ingredients.
              await ensureStarterIngredients();
              rememberTheme('system');
              toast('Everything was erased');
            } catch (error) {
              console.error(error);
              toast(error instanceof Error ? `Erasing didn't finish: ${error.message}` : "Erasing didn't finish.");
            }
            setErasing(false);
          }}
        />
      )}
    </>
  );
}
