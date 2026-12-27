// The way to everything that isn't a tab: settings, the library, calculators, sharing, sync,
// backups, lessons and what is coming next.

import { ShoppingBadges } from '../components/ShoppingBadges.tsx';
import { amazonHere } from '../components/AmazonLinks.tsx';
import { AMAZON_DISCLOSURE } from '../lib/amazon.ts';
import { useRef, useState } from 'react';
import { BackupTooBigError, LARGE_BACKUP_BYTES, backupFile, backupSize, downloadFile, openBackup } from '../db/backup.ts';
import { BackupRefusedSheet, RestoreSheet, type PickedBackup } from '../components/RestoreSheet.tsx';
import { CollapsibleCard } from '../components/CollapsibleCard.tsx';
import { LessonList } from '../components/Lessons.tsx';
import { saveSettings, useQuery, useSettings } from '../db/store.ts';
import { formatBytes } from '../lib/photos.ts';
import { typeLabel } from '../db/types.ts';
import { useStartingType } from '../lib/brews.ts';
import { SyncCard, useSyncState } from '../components/SyncCard.tsx';
import { AllLinks, linkOwners } from '../components/CloudLinks.tsx';
import { Switch, TopBar, toast } from '../components/ui.tsx';
import { FEATURES, hasFeature, modeOf, type FeatureId } from '../lib/features.ts';
import { lessonsFor } from '../lib/lessons.ts';
import { Icon, type IconName } from '../icons/Icon.tsx';
import { isDemo } from '../lib/demo.ts';
import { plural } from '../lib/format.ts';
import { APP_VERSION, REPO_URL, SITE_URL } from '../lib/version.ts';
import { Link } from '../lib/router.tsx';

const ROADMAP: { icon: IconName; title: string; text: string }[] = [
  { icon: 'upload', title: 'Sync and encrypted backups', text: 'With BrewHive Cloud, or on your own server. Being tested now, as part of v0.4.' },
  { icon: 'phone', title: 'iPhone and Android apps', text: 'BrewHive from the App Store and Google Play. Planned for v0.5.' },
  { icon: 'people', title: 'Community recipes', text: 'Share, rate and tip recipes over Nostr. Planned for v0.6.' },
  { icon: 'sparkle', title: 'AI assistants', text: 'Ask yours about your batches, or have it log for you, through MCP. Planned for later.' },
  { icon: 'flask', title: 'Smart hydrometers', text: 'Gravity readings that log themselves. Planned for later.' },
  { icon: 'download', title: 'More import formats', text: 'BeerXML and others. Planned for later.' },
  { icon: 'print', title: 'Printable labels', text: 'Labels for your bottles. Planned for later.' },
];

/**
 * `sync` is when it was opened to get to Sync and backup, with the code from a QR code if there was one, and
 * `toSharing` when it was to get to BrewHive Cloud Sharing.
 */
export function MoreScreen({ sync, toSharing }: { sync?: { code?: string }; toSharing?: boolean }) {
  const settings = useSettings();
  const features = Object.fromEntries(FEATURES.map((f) => [f.id, hasFeature(settings, f.id)])) as Record<FeatureId, boolean>;
  const starts = useStartingType();
  const [lessonsOpen, setLessonsOpen] = useState(false);
  const lessons = lessonsFor(features);
  const lessonsDone = lessons.filter((l) => settings.lessons?.done.includes(l.id)).length;
  const syncState = useSyncState();
  const syncs = !!syncState && !syncState.removed;
  const fileInput = useRef<HTMLInputElement>(null);

  const size = useQuery(backupSize);
  const owners = useQuery(linkOwners) ?? [];
  const links = owners.reduce((n, o) => n + o.links.length, 0);
  const withPhotos = (size?.photos ?? 0) > 0;
  const fullSize = size ? size.photoBytes + size.dataBytes : 0;

  const exportBackup = async (photos: boolean) => {
    // Hosted previews cannot save files to the device.
    if (isDemo()) return toast('Backups are switched off in this preview');
    try {
      const file = await backupFile(photos);
      downloadFile(file);
      toast(file.missing ? `Backup saved, without ${plural(file.missing, 'photo')} that ${file.missing === 1 ? 'hasn’t' : 'haven’t'} come to this device yet` : 'Backup saved to your downloads');
    } catch (error) {
      console.error(error);
      toast('The backup could not be saved');
    }
  };

  const [restoring, setRestoring] = useState<PickedBackup | null>(null);
  const [refused, setRefused] = useState<File | null>(null);
  /** Reads the file picked and shows what's in it; nothing is saved until Restore is tapped there. */
  const pickBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      setRestoring({ name: file.name, size: file.size, backup: await openBackup(file) });
    } catch (error) {
      if (error instanceof BackupTooBigError) setRefused(file);
      else toast(error instanceof Error ? error.message : 'The backup could not be read.');
    }
    if (fileInput.current) fileInput.current.value = '';
  };

  return (
    <>
      <TopBar title="More" />

      <Link to="/settings" className="card more-link" data-tour="more-settings">
        <span className="timeline-icon">
          <Icon name="sliders" size={20} />
        </span>
        <span className="more-link-text">
          <strong>Settings</strong>
          <span className="muted">{[modeOf(settings) === 'simple' ? 'Simple' : 'Advanced', starts && typeLabel(starts), settings.units === 'us' ? 'US units' : 'Metric units', { system: 'Auto', light: 'Light', dark: 'Dark' }[settings.theme] + ' theme'].filter(Boolean).join(' · ')}</span>
        </span>
        <Icon name="chevron" size={18} />
      </Link>

      {features.shopping && (
      <Link to="/shopping" className="card more-link">
        <span className="timeline-icon">
          <Icon name="cart" size={20} />
        </span>
        <span className="more-link-text">
          <strong>Shopping list</strong>
          <span className="muted">What batches need, what's running low, and anything else to buy.</span>
        </span>
        <ShoppingBadges />
        <Icon name="chevron" size={18} />
      </Link>
      )}

      <Link to="/ingredients" className="card more-link">
        <span className="timeline-icon">
          <Icon name="honey" size={20} />
        </span>
        <span className="more-link-text">
          <strong>Ingredients</strong>
          <span className="muted">Your ingredient library: categories{features.costs ? ', default units and costs' : ' and default units'}{features.stock ? ', and stock' : ''}.</span>
        </span>
        <Icon name="chevron" size={18} />
      </Link>

      {features.equipment && (
      <Link to="/equipment" className="card more-link">
        <span className="timeline-icon">
          <Icon name="batches" size={20} />
        </span>
        <span className="more-link-text">
          <strong>Equipment</strong>
          <span className="muted">Your vessels, which batch is in each, and the rest of your gear.</span>
        </span>
        <Icon name="chevron" size={18} />
      </Link>
      )}

      <Link to="/reminders" className="card more-link">
        <span className="timeline-icon">
          <Icon name="flag" size={20} />
        </span>
        <span className="more-link-text">
          <strong>Reminders</strong>
          <span className="muted">Readings, racking, tastings and anything else, for a batch or on their own.</span>
        </span>
        <Icon name="chevron" size={18} />
      </Link>

      <Link to="/calculators" className="card more-link">
        <span className="timeline-icon">
          <Icon name="flask" size={20} />
        </span>
        <span className="more-link-text">
          <strong>Calculators</strong>
          <span className="muted">
            {features.calculators
              ? `ABV, honey and sugar, ${features.nutrients ? 'nutrients, ' : ''}backsweetening, sulfite, acid, priming sugar, fortification, hydrometer temperature and refractometer readings.`
              : `ABV, honey and sugar${features.nutrients ? ', nutrients' : ''} and backsweetening.`}
          </span>
        </span>
        <Icon name="chevron" size={18} />
      </Link>

      <Link to="/statistics" className="card more-link">
        <span className="timeline-icon">
          <Icon name="chart" size={20} />
        </span>
        <span className="more-link-text">
          <strong>Statistics</strong>
          <span className="muted">Your brewing in numbers: batches, bottles, yeasts, people and records.</span>
        </span>
        <Icon name="chevron" size={18} />
      </Link>

      <CollapsibleCard id="cloud-sharing" title="BrewHive Cloud Sharing" badge={<span className="muted">Free</span>} summary={[settings.cloudSharing ? 'On' : 'Off', links && plural(links, 'short link')].filter(Boolean).join(' · ')} startsFolded goTo={toSharing} className="cloud-card">
        <Switch
          label={settings.cloudSharing ? 'On' : 'Off'}
          name="BrewHive Cloud Sharing"
          hint={
            settings.cloudSharing
              ? `Links you copy or share are short, with a QR code. Only a recipe you copy or share a link for is sent.${syncs ? '' : ' Everything else stays on this device.'}`
              : links
                ? `Your ${links === 1 ? 'link keeps' : 'links keep'} working, and you can still see or delete ${links === 1 ? 'it' : 'them'} here. Turn on to make new ones.`
                : 'Turn on to make free, encrypted short links and QR codes for your recipes. You can also list a recipe in Public Recipes, and only the ones you choose are listed. Without it on, you can still share with long links, pictures, captions and files.'
          }
          on={settings.cloudSharing === true}
          onChange={(on) => void saveSettings({ cloudSharing: on })}
        />
        <AllLinks owners={owners} canList={settings.cloudSharing === true} />
      </CollapsibleCard>

      <SyncCard scanned={sync?.code} arrived={!!sync} onSaveFirst={() => void exportBackup(true)} />

      <section className="card">
        <h2>Backups</h2>
        <p className="muted">
          {syncs ? 'Your brew log syncs, with its photos. A backup file is a copy you keep yourself, and it works without sync.' : settings.cloudSharing || links
            ? 'Your brew log is stored on this device only, and short links don’t back it up. Save a backup now and then, especially before clearing your browser data.'
            : 'Your brew log is stored on this device only. None of it is sent anywhere. Save a backup now and then, especially before clearing your browser data.'}
        </p>
        <button type="button" className="btn backup-btn" data-tour="backup" onClick={() => exportBackup(true)}>
          <Icon name="download" size={20} />
          Save a backup file
          {withPhotos && <span className="backup-size">about {formatBytes(fullSize)} · {plural(size?.photos ?? 0, 'photo')}</span>}
        </button>
        {withPhotos && fullSize > LARGE_BACKUP_BYTES && (
          <p className="warning" role="note">
            This backup is large and may be slow to restore on a phone. Save one without photos for a quick backup.
          </p>
        )}
        {withPhotos && (
          <button type="button" className="btn backup-btn" onClick={() => exportBackup(false)}>
            <Icon name="download" size={20} />
            Save a backup without photos
            <span className="backup-size">about {formatBytes(size?.dataBytes ?? 0)}</span>
          </button>
        )}
        <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
          <Icon name="upload" size={20} />
          Restore from a backup file
        </button>
        <p className="field-hint">Restoring adds the backup to what's here; it doesn't wipe your batches and recipes. If the same one is in both, the newer copy is kept. You see every change before anything is saved.</p>
        <input name="backup-file" ref={fileInput} type="file" accept="application/json,.json,application/zip,.zip" className="visually-hidden" tabIndex={-1} aria-label="Backup file" onChange={(e) => void pickBackup(e.target.files?.[0])} />
      </section>

      <section className="card" aria-label="Lessons">
        {/* Folded to start: taken once, lessons are rarely needed again. */}
        <button type="button" className="customize-toggle lessons-toggle" aria-expanded={lessonsOpen} aria-controls="lessons-list" onClick={() => setLessonsOpen(!lessonsOpen)}>
          <span>
            <strong>Lessons</strong>
            <span className="muted">
              {' '}
              · {lessonsDone} of {lessons.length} done
            </span>
          </span>
          <Icon name="chevron" size={18} />
        </button>
        {lessonsOpen && (
          <div id="lessons-list">
            <p className="field-hint">Short guided lessons, using sample batches. Take them in any order, as often as you like.</p>
            <LessonList />
          </div>
        )}
      </section>

      <CollapsibleCard id="coming-next" title="Coming next" startsFolded summary={`${ROADMAP.length} things planned`}>
        <ul className="roadmap">
          {ROADMAP.map((item) => (
            <li key={item.title}>
              <span className="timeline-icon">
                <Icon name={item.icon} size={20} />
              </span>
              <span>
                <strong>{item.title}</strong>
                {item.text}
              </span>
            </li>
          ))}
        </ul>
      </CollapsibleCard>

      <a href={`${SITE_URL}/#site`} className="card more-link">
        <span className="timeline-icon">
          <Icon name="info" size={20} />
        </span>
        <span className="more-link-text">
          <strong>About BrewHive</strong>
          <span className="muted">The website: what's new, BrewHive Cloud, and ways to support BrewHive.</span>
        </span>
        <Icon name="external" size={18} />
      </a>

      <footer className="about">
        <strong>BrewHive</strong>
        From first pitch to final pour
        <br />
        Version {APP_VERSION} · <a href={`${SITE_URL}/#site`}>brewhive.app</a> · Open source under the MIT license · <a href={REPO_URL}>Source code</a>
        {amazonHere() && (
          <>
            <br />
            {AMAZON_DISCLOSURE}
          </>
        )}
      </footer>

      {restoring && <RestoreSheet picked={restoring} onSaveFirst={() => exportBackup(true)} onClose={() => setRestoring(null)} />}
      {refused && (
        <BackupRefusedSheet
          file={refused}
          onAnother={() => {
            setRefused(null);
            fileInput.current?.click();
          }}
          onClose={() => setRefused(null)}
        />
      )}
    </>
  );
}
