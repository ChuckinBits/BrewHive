// A batch's cover photo, on its vessel's label: pick one of its photos, take or choose a new one
// (added to its photos), position it, or remove it (the photo stays among its photos).

import { useState } from 'react';
import { batches } from '../db/store.ts';
import type { Batch, Photo } from '../db/types.ts';
import { fmtDateShort } from '../lib/format.ts';
import { Icon } from '../icons/Icon.tsx';
import { AddPhotoButton, savePhotos } from './PhotoSheet.tsx';
import { PhotoImg } from './PhotoImg.tsx';
import { PositionSheet } from './PositionSheet.tsx';
import { Sheet, toast } from './ui.tsx';

interface Props {
  batch: Batch;
  /** The batch's photos, newest first. */
  choices: Photo[];
  onClose: () => void;
}

export function BatchCoverSheet({ batch, choices, onClose }: Props) {
  const current = choices.find((p) => p.id === batch.coverPhotoId) ?? null;
  const [positioning, setPositioning] = useState(false);
  const setCover = async (photo: Photo | null) => {
    await batches.save({ ...batch, coverPhotoId: photo?.id ?? null });
    toast(photo ? 'Cover photo set' : 'Cover photo removed');
    onClose();
  };
  return (
    <Sheet title="Cover photo" onClose={onClose}>
      {choices.length > 0 ? <p className="muted">Photos of {batch.name}</p> : <p className="muted">{batch.name} has no photos yet. Take or choose one.</p>}
      <div className="cover-grid" role="radiogroup" aria-label="Cover photo">
        {choices.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={p.id === current?.id} aria-label={[p.caption, fmtDateShort(p.takenAt)].filter(Boolean).join(', ') || 'Photo'} className={p.id === current?.id ? 'cover-choice cover-choice-on' : 'cover-choice'} onClick={() => void setCover(p)}>
            <PhotoImg photo={p} alt="" />
            {p.id === current?.id && (
              <span className="cover-check">
                <Icon name="check" size={16} />
              </span>
            )}
          </button>
        ))}
        <AddPhotoButton
          single
          verb="Use"
          className="cover-choice photo-add"
          label="New photo"
          onReady={async (ready) => {
            const [saved] = await savePhotos(ready, { batchId: batch.id });
            if (saved) await setCover(saved);
          }}
        >
          <Icon name="camera" size={22} />
          <span>New photo</span>
        </AddPhotoButton>
      </div>
      {current && (
        <div className="cover-foot">
          <span className="muted">{fmtDateShort(current.takenAt)}</span>
          <span className="photo-tools">
            <button type="button" className="btn btn-small" onClick={() => setPositioning(true)}>
              Position
            </button>
            <button type="button" className="btn btn-small btn-danger-quiet" onClick={() => void setCover(null)}>
              Remove cover
            </button>
          </span>
        </div>
      )}
      {positioning && current && <PositionSheet photo={current} shape="round" onClose={() => setPositioning(false)} />}
    </Sheet>
  );
}
