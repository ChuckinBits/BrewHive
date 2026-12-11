// Share a recipe or batch: as a card image to post anywhere, or as text to paste. Costs are never
// shared; notes, a photo and the rating only when turned on.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { photos as photoStore } from '../db/store.ts';
import type { Photo } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { canvasBlob, drawCard, type CardShape, type CardTheme } from '../lib/card.ts';
import { cardFileName, shareText, type ShareFacts } from '../lib/share.ts';
import { Segmented, Sheet, Switch, toast } from './ui.tsx';

interface Props {
  facts: ShareFacts;
  /** The vessel or book as the app draws it. Drawn out of sight and copied onto the card. */
  art: ReactNode;
  /** The photo that can go on the card: a recipe's cover or a batch's first photo. */
  photo: Photo | null;
  onClose: () => void;
}

const SHAPES = [
  { id: 'square' as const, label: 'Square' },
  { id: 'tall' as const, label: 'Tall, with steps' },
];
const THEMES = [
  { id: 'light' as const, label: 'Light' },
  { id: 'dark' as const, label: 'Dark' },
];

export function ShareSheet({ facts, art, photo, onClose }: Props) {
  const [shape, setShape] = useState<CardShape>('square');
  const [theme, setTheme] = useState<CardTheme>('light');
  const [notes, setNotes] = useState(false);
  const [rating, setRating] = useState(false);
  const [withPhoto, setWithPhoto] = useState(false);
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const artRef = useRef<HTMLDivElement>(null);
  const options = useMemo(() => ({ notes, rating }), [notes, rating]);
  // A batch has no steps of its own, so its tall card is just taller.
  const shapes = facts.steps.length ? SHAPES : SHAPES.map((s) => (s.id === 'tall' ? { ...s, label: 'Tall' } : s));

  useEffect(() => {
    let live = true;
    let made: string | null = null;
    (async () => {
      const photoBlob = withPhoto && photo ? ((await photoStore.file(photo.id))?.full ?? null) : null;
      const canvas = await drawCard({ facts, options, shape, theme, art: artRef.current?.querySelector('svg') ?? null, photo: photoBlob });
      const blob = await canvasBlob(canvas);
      if (!live) return;
      made = URL.createObjectURL(blob);
      setCard({ blob, url: made });
      setFailed(false);
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [facts, options, shape, theme, withPhoto, photo]);

  const file = card ? new File([card.blob], cardFileName(facts.name), { type: 'image/png' }) : null;
  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

  const share = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: facts.name });
    } catch (e) {
      // Closing the share menu isn't a failure.
      if ((e as Error)?.name !== 'AbortError') toast('The image couldn’t be shared. Try Save image.');
    }
  };
  const save = () => {
    if (!card) return;
    const a = document.createElement('a');
    a.href = card.url;
    a.download = cardFileName(facts.name);
    document.body.append(a);
    a.click();
    a.remove();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText(facts, options));
      toast('Copied as text');
    } catch {
      toast('Copying isn’t allowed here.');
    }
  };

  return (
    <Sheet title={`Share ${facts.name}`} onClose={onClose}>
      <div className="share-art-source" ref={artRef} aria-hidden="true">
        {art}
      </div>
      <div className={`share-preview share-preview-${shape}`}>
        {card ? <img src={card.url} alt={`The ${shape} card image for ${facts.name}`} /> : <span className="muted">{failed ? 'The card couldn’t be drawn here.' : 'Drawing the card…'}</span>}
      </div>
      <div className="share-choices">
        <Segmented label="Shape" value={shape} options={shapes} onChange={setShape} />
        <Segmented label="Colors" value={theme} options={THEMES} onChange={setTheme} />
      </div>
      {facts.notes && <Switch label="Notes" on={notes} onChange={setNotes} />}
      {photo && <Switch label="Photo" hint="In place of the drawing" on={withPhoto} onChange={setWithPhoto} />}
      {facts.rating != null && <Switch label="Your rating" on={rating} onChange={setRating} />}
      <p className="field-hint share-never">Costs are never shared.</p>
      <div className="button-row share-actions">
        {canShare && (
          <button type="button" className="btn btn-primary" onClick={() => void share()}>
            <Icon name="share" size={20} />
            Share image
          </button>
        )}
        <button type="button" className={canShare ? 'btn' : 'btn btn-primary'} disabled={!card} onClick={save}>
          <Icon name="download" size={20} />
          Save image
        </button>
        <button type="button" className="btn" onClick={() => void copy()}>
          <Icon name="copy" size={20} />
          Copy as text
        </button>
      </div>
    </Sheet>
  );
}
