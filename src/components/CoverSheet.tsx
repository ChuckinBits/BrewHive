// A recipe's cover photo: pick one from the batches made from it, take or choose a new one, or
// remove it. Picking a batch photo uses the same photo, so it takes no more space. A photo taken
// for the recipe stays when another cover replaces it, to pick again, until it's deleted here.

import { photos as photoStore, recipes } from '../db/store.ts';
import type { Photo, Recipe } from '../db/types.ts';
import { fmtDateShort } from '../lib/format.ts';
import { Icon } from '../icons/Icon.tsx';
import { AddPhotoButton, savePhotos } from './PhotoSheet.tsx';
import { PhotoImg } from './PhotoImg.tsx';
import { ConfirmSheet, Sheet, toast } from './ui.tsx';
import { PositionSheet } from './PositionSheet.tsx';
import { useState } from 'react';

interface Props {
  recipe: Recipe;
  /** Photos to pick from, newest first. */
  choices: Photo[];
  /** Batch names by id, to say where a photo is from. */
  batchNames: Map<string, string>;
  onClose: () => void;
}

export function CoverSheet({ recipe, choices, batchNames, onClose }: Props) {
  const current = choices.find((p) => p.id === recipe.coverPhotoId) ?? null;
  const [positioning, setPositioning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Only a photo taken for this recipe can be deleted here; a batch's photo belongs to its batch.
  const ownPhoto = current && !current.batchId && current.recipeId === recipe.id;
  const setCover = async (photo: Photo | null) => {
    await recipes.save({ ...recipe, coverPhotoId: photo?.id ?? null });
    toast(photo ? 'Cover photo set' : 'Cover photo removed');
    onClose();
  };
  const from = (p: Photo) => (p.batchId ? batchNames.get(p.batchId) : null) ?? (p.recipeId === recipe.id ? 'Taken for this recipe' : null);

  return (
    <Sheet title="Cover photo" onClose={onClose}>
      {choices.length > 0 ? <p className="muted">Photos of {recipe.name} and its batches</p> : <p className="muted">No batch of {recipe.name} has photos yet. Take or choose one.</p>}
      <div className="cover-grid" role="radiogroup" aria-label="Cover photo">
        {choices.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={p.id === current?.id}
            aria-label={[from(p), p.caption, fmtDateShort(p.takenAt)].filter(Boolean).join(', ')}
            className={p.id === current?.id ? 'cover-choice cover-choice-on' : 'cover-choice'}
            onClick={() => void setCover(p)}
          >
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
            const [saved] = await savePhotos(ready, { recipeId: recipe.id });
            if (saved) await setCover(saved);
          }}
        >
          <Icon name="camera" size={22} />
          <span>New photo</span>
        </AddPhotoButton>
      </div>
      {current && (
        <div className="cover-foot">
          <span className="muted">{[from(current), fmtDateShort(current.takenAt)].filter(Boolean).join(' · ')}</span>
          <span className="photo-tools">
            <button type="button" className="btn btn-small" onClick={() => setPositioning(true)}>
              Position
            </button>
            <button type="button" className="btn btn-small btn-danger-quiet" onClick={() => void setCover(null)}>
              Remove cover
            </button>
            {ownPhoto && (
              <button type="button" className="btn btn-small btn-danger-quiet" onClick={() => setDeleting(true)}>
                Delete photo
              </button>
            )}
          </span>
        </div>
      )}
      {positioning && current && <PositionSheet photo={current} shape="round" onClose={() => setPositioning(false)} />}
      {deleting && current && (
        <ConfirmSheet
          title="Delete this photo?"
          message="It was taken for this recipe, so it's in no batch's photos. It will be deleted, and the recipe will have no cover."
          confirmLabel="Delete photo"
          onConfirm={async () => {
            await recipes.save({ ...recipe, coverPhotoId: null });
            await photoStore.remove(current.id);
            toast('Photo deleted');
            setDeleting(false);
            onClose();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </Sheet>
  );
}
