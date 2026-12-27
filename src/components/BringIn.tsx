// The ways to bring in a brew log you already have: a backup file, another device, or MeadCorner. In a sheet
// on the welcome, and right on an empty Batches page.

import { useRef, useState } from 'react';
import { backupFile, downloadFile } from '../db/backup.ts';
import { Icon, type IconName } from '../icons/Icon.tsx';
import { isDemo } from '../lib/demo.ts';
import { useRestoreFile } from './RestoreSheet.tsx';
import { useSyncState } from './SyncCard.tsx';
import { JoinSheet } from './SyncSheets.tsx';

interface Props {
  onMeadCorner: () => void;
  /** After a backup was restored. */
  onRestored?: () => void;
  /** After this device was linked, once its sheet is closed. */
  onLinked?: () => void;
}

export function BringIn({ onMeadCorner, onRestored, onLinked }: Props) {
  const syncState = useSyncState();
  const syncs = !!syncState && !syncState.removed;
  const [joining, setJoining] = useState(false);
  const linked = useRef(false);
  const saveFirst = () => void (isDemo() ? undefined : backupFile(true).then(downloadFile));
  const restoring = useRestoreFile({ onSaveFirst: saveFirst, onRestored });
  return (
    <div className="bring-in">
      <Way icon="archive" title="Restore a BrewHive backup" hint="From a backup file you saved." onClick={restoring.choose} />
      {!syncs && <Way icon="phone" title="Sync with another device" hint="With a code from that device, or your recovery key." onClick={() => setJoining(true)} />}
      <Way icon="upload" title="Import from MeadCorner" hint="Your whole account, or one batch." onClick={onMeadCorner} />
      {restoring.sheets}
      {joining && (
        <JoinSheet
          onLinked={async () => {
            linked.current = true;
          }}
          onSaveFirst={saveFirst}
          onClose={() => {
            setJoining(false);
            if (linked.current) onLinked?.();
          }}
        />
      )}
    </div>
  );
}

function Way({ icon, title, hint, onClick }: { icon: IconName; title: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" className="bring-row" onClick={onClick}>
      <span className="timeline-icon">
        <Icon name={icon} size={20} />
      </span>
      <span className="more-link-text">
        <strong>{title}</strong>
        <span className="muted">{hint}</span>
      </span>
      <Icon name="chevron" size={18} />
    </button>
  );
}
