// The cellar bottles' label photo: take or choose one, change it, or take it off. A label photo
// also shows with its batch's photos; taking it off the label keeps it there.

import { photos as photoStore } from '../db/store.ts';
import type { CellarEntry, Photo } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { AddPhotoButton } from './PhotoSheet.tsx';
import { PhotoImg } from './PhotoImg.tsx';
import { Sheet, toast } from './ui.tsx';

export function LabelSheet({ entry, label, onClose }: { entry: CellarEntry; label: Photo | null; onClose: () => void }) {
  return (
    <Sheet title="Label photo" onClose={onClose}>
      {label ? <PhotoImg photo={label} full alt={`The label of ${entry.name}`} className="label-sheet-img" /> : <p className="muted">A photo of the label shows on the bottle in the cellar, in place of its icon.</p>}
      <div className="button-row">
        <AddPhotoButton single verb="Use" className="btn btn-primary" target={{ batchId: entry.batchId, cellarId: entry.id }}>
          <Icon name="camera" size={20} />
          {label ? 'Change photo' : 'Take or choose a photo'}
        </AddPhotoButton>
        {label && (
          <button
            type="button"
            className="btn btn-danger-quiet"
            onClick={async () => {
              // On a batch, it stays one of the batch's photos; otherwise it's gone.
              if (label.batchId) await photoStore.save({ ...label, cellarId: null });
              else await photoStore.remove(label.id);
              toast('Label photo removed');
              onClose();
            }}
          >
            Remove
          </button>
        )}
      </div>
    </Sheet>
  );
}
