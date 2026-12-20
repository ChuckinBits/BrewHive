// Share a recipe or batch, set up for where it's going: Instagram gets a tall picture and a caption
// with hashtags, Reddit text it formats properly, a chat the picture and the recipe. Costs are never
// shared; notes, a photo and the rating only when turned on.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { photos as photoStore, saveSettings, useSettings } from '../db/store.ts';
import type { Photo, PhotoFrame } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { PHOTO_BAND, canvasBlob, cardHeight, drawCard, drawPhotoCard, type CardShape, type CardTheme } from '../lib/card.ts';
import { DESTINATIONS, cardFileName, destinationOf, stepsOf, textFor, type DestinationId, type ShareFacts } from '../lib/share.ts';
import { Making } from './PhotoSheet.tsx';
import { PhotoImg } from './PhotoImg.tsx';
import { PositionSheet } from './PositionSheet.tsx';
import { Segmented, Sheet, Switch, toast } from './ui.tsx';

interface Props {
  facts: ShareFacts;
  /** The vessel or book as the app draws it. Drawn out of sight and copied onto the card. */
  art: ReactNode;
  /** The photos that can be shared: a batch's, or a recipe's cover and its batches'. Newest first. */
  photos: Photo[];
  /** Offered when a recipe doesn't say how long to age it: opens its form there. */
  onAddAge?: () => void;
  /** Called when something was copied, saved or shared: a recipe marks the version it shared. */
  onShared?: () => void;
  onClose: () => void;
}

const SHAPES: { id: CardShape; label: string }[] = [
  { id: 'square', label: 'Square' },
  { id: 'tall', label: '4:5' },
  { id: 'pin', label: '2:3' },
  { id: 'story', label: '9:16' },
];
const THEMES = [
  { id: 'light' as const, label: 'Light' },
  { id: 'dark' as const, label: 'Dark' },
];

export function ShareSheet({ facts, art, photos, onAddAge, onShared, onClose }: Props) {
  const settings = useSettings();
  const [destId, setDestId] = useState<DestinationId>(() => destinationOf(settings.shareTo).id);
  const dest = destinationOf(destId);
  const [customShape, setCustomShape] = useState<CardShape>('square');
  const shape: CardShape = dest.shape ?? customShape;
  const [theme, setTheme] = useState<CardTheme>('light');
  const [notes, setNotes] = useState(false);
  const [rating, setRating] = useState(false);
  const [steps, setSteps] = useState(true);
  // The picture: the app's drawing (null) or one of the photos, on the card or on its own.
  const [photoId, setPhotoId] = useState<string | null>(null);
  const photo = photos.find((p) => p.id === photoId) ?? null;
  const withPhoto = !!photo;
  const [photoUse, setPhotoUse] = useState<'card' | 'only'>('only');
  const only = withPhoto && photoUse === 'only';
  // Where each photo sits, moved by hand: in the whole picture (for each shape), or in the card's square.
  const [frames, setFrames] = useState<Record<string, PhotoFrame>>({});
  const [moving, setMoving] = useState(false);
  const frameKey = photo ? `${photo.id}:${only ? shape : 'card'}` : '';
  const frame = frames[frameKey] ?? null;
  // The shape it's moved in, at the size it's edited: the whole picture, or the card's square.
  const moveBox = only ? { w: 216, h: Math.round((216 * cardHeight(shape)) / 1080), label: 'picture' } : { w: 240, h: 240, label: 'card’s square' };
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
  const [drawing, setDrawing] = useState(true);
  const [failed, setFailed] = useState(false);
  // The text as changed by hand, for each place it goes. Kept while the sheet is open.
  const [edits, setEdits] = useState<Partial<Record<DestinationId, string>>>({});
  const artRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const options = useMemo(() => ({ notes, rating, steps }), [notes, rating, steps]);
  // How many steps the card has room for: a short caption carries the rest.
  const [shown, setShown] = useState<number | undefined>(undefined);
  const made = textFor(dest, facts, { ...options, stepsShown: shown });
  const edited = edits[destId];
  const text = edited ?? made;

  const pick = (id: DestinationId) => {
    setDestId(id);
    void saveSettings({ shareTo: id });
  };
  // The chosen one in view, as it may be far along the row.
  useEffect(() => {
    chipsRef.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [destId]);

  // Where the rest is, when it doesn't all fit on the card: in the caption or text, if it carries it.
  const carried = text.includes(facts.ingredients.at(-1) ?? '') && stepsOf(facts, options).slice(shown ?? 0).every((st) => text.includes(st));
  const restIn = carried ? (dest.text === 'caption' ? 'in the caption' : 'in the text') : '';
  // Drawn again on each change. The last card stays in view, dimmed, with a spinner over it, until the
  // new one is ready.
  useEffect(() => {
    let live = true;
    setDrawing(true);
    (async () => {
      const photoBlob = withPhoto && photo ? ((await photoStore.file(photo.id))?.full ?? null) : null;
      const { canvas, stepsShown } =
        only && photoBlob
          ? await drawPhotoCard({ facts, options, shape, theme, photo: new Blob([photoBlob], { type: 'image/jpeg' }), frame })
          : await drawCard({ facts, options, shape, theme, art: artRef.current?.querySelector('svg') ?? null, photo: photoBlob, frame, restIn });
      const blob = await canvasBlob(canvas);
      if (!live) return;
      setShown(stepsShown);
      setCard({ blob, url: URL.createObjectURL(blob) });
      setFailed(false);
      setDrawing(false);
    })().catch(() => {
      if (!live) return;
      setFailed(true);
      setDrawing(false);
    });
    return () => {
      live = false;
    };
  }, [facts, options, shape, theme, withPhoto, photo, restIn, only, frame]);
  // Each card's picture is let go once a newer one replaces it, or the sheet closes.
  useEffect(() => () => void (card && URL.revokeObjectURL(card.url)), [card]);

  const file = card ? new File([card.blob], cardFileName(facts.name), { type: 'image/png' }) : null;
  const canShareFile = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

  const copyText = async (done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onShared?.();
      toast(done);
    } catch {
      toast('Copying isn’t allowed here.');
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
    onShared?.();
  };
  const share = async (withText: boolean) => {
    if (!file) return;
    // Both start in the same tap: the caption is copied while the share menu opens.
    const copying = dest.send === 'image' ? navigator.clipboard?.writeText(text) : null;
    try {
      await navigator.share(withText ? { files: [file], text, title: facts.name } : { files: [file], title: facts.name });
      onShared?.();
      if (copying) await copying.then(() => toast('Caption copied: paste it with the image'), () => {});
    } catch (e) {
      // Closing the share menu isn't a failure.
      if ((e as Error)?.name !== 'AbortError') toast('It couldn’t be shared. Try Save image.');
    }
  };

  const captionLabel = dest.text === 'caption' ? 'Copy caption' : 'Copy as text';
  const textLabel = dest.text === 'caption' ? 'Caption' : `Text for ${dest.label.split(' · ')[0]}`;
  const to = dest.id === 'custom' ? '' : ` to ${dest.label.split(' · ')[0]}`;
  const saveBtn = (label = 'Save image', main = false) => (
    <button key="save" type="button" className={main ? 'btn btn-primary' : 'btn'} disabled={!card} onClick={save}>
      <Icon name="download" size={20} />
      {label}
    </button>
  );
  const copyBtn = (label: string, main = false) => (
    <button key="copy" type="button" className={main ? 'btn btn-primary' : 'btn'} onClick={() => void copyText(main ? 'Copied: paste it in' : 'Copied')}>
      <Icon name="copy" size={20} />
      {label}
    </button>
  );
  let buttons: ReactNode[];
  if (dest.send === 'text') {
    buttons = [copyBtn(`Copy for ${dest.label}`, true), saveBtn('Save the image too')];
  } else if (canShareFile) {
    buttons = [
      <button key="share" type="button" className="btn btn-primary" onClick={() => void share(dest.send === 'both')}>
        <Icon name="share" size={20} />
        {dest.send === 'image' ? `Share image${to}` : `Share${to}`}
      </button>,
      saveBtn(),
      copyBtn(captionLabel),
    ];
  } else {
    // No share menu here, as on most computers: save the picture and copy the text.
    buttons = [saveBtn('Save image', true), copyBtn(captionLabel)];
  }

  return (
    <Sheet title={`Share ${facts.name}`} onClose={onClose}>
      <div className="share-art-source" ref={artRef} aria-hidden="true">
        {art}
      </div>
      <div className="share-to" role="radiogroup" aria-label="Share to" ref={chipsRef}>
        {DESTINATIONS.map((d) => (
          <button key={d.id} type="button" role="radio" aria-checked={d.id === destId} className={d.id === destId ? 'share-chip share-chip-on' : 'share-chip'} onClick={() => pick(d.id)}>
            {d.label}
          </button>
        ))}
      </div>
      <p className="field-hint share-about">{only ? dest.about.replace(' with the steps', ' of your photo') : dest.about}</p>
      <div className={`share-preview share-preview-${shape}${drawing && card ? ' share-preview-drawing' : ''}`} aria-busy={drawing}>
        {card && !failed && <img src={card.url} alt={`The card image for ${facts.name}`} />}
        {failed ? (
          <span className="muted">The card couldn’t be drawn here.</span>
        ) : (
          drawing && <Making label="Drawing the card…" ms={withPhoto ? 2500 : 1200} className="share-making" />
        )}
      </div>
      {onAddAge && (
        <button type="button" className="link-btn share-add-age" onClick={onAddAge}>
          <Icon name="plus" size={16} />
          Add how long to age it
        </button>
      )}
      {photos.length > 0 && (
        <div className="share-picture">
          <div className="share-picture-head">Picture</div>
          <div className="share-picture-row" role="radiogroup" aria-label="Picture">
            <button type="button" role="radio" aria-checked={!photo} className={!photo ? 'share-pic share-pic-on' : 'share-pic'} onClick={() => setPhotoId(null)}>
              <span className="share-pic-drawing">{art}</span>
              <span className="share-pic-label">Drawing</span>
            </button>
            {photos.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={p.id === photoId} className={p.id === photoId ? 'share-pic share-pic-on' : 'share-pic'} onClick={() => setPhotoId(p.id)}>
                <PhotoImg photo={p} alt={p.caption || 'Photo'} />
              </button>
            ))}
          </div>
          {photo && (
            <Segmented
              label="Photo"
              value={photoUse}
              options={[
                { id: 'only' as const, label: 'Just the photo' },
                { id: 'card' as const, label: 'On the card' },
              ]}
              onChange={setPhotoUse}
            />
          )}
          {photo && (
            <button type="button" className="btn btn-small share-move" onClick={() => setMoving(true)}>
              Position
            </button>
          )}
          {only && <p className="field-hint share-photo-hint">The recipe goes in the {dest.text === 'caption' ? 'caption' : 'text'} below the photo.</p>}
        </div>
      )}
      <div className="share-text-field">
        <div className="share-text-head">
          <label htmlFor="share-text">{textLabel}</label>
          {edited != null && (
            <button type="button" className="link-button share-reset" onClick={() => setEdits(({ [destId]: _, ...rest }) => rest)}>
              Reset
            </button>
          )}
          {dest.limit != null && dest.limit <= 5000 && (
            <span className={text.length > dest.limit ? 'share-count share-count-over' : 'share-count'}>
              {text.length.toLocaleString()} / {dest.limit.toLocaleString()}
            </span>
          )}
        </div>
        <textarea
          id="share-text"
          className="share-text"
          value={text}
          spellCheck
          onChange={(e) => {
            const value = e.target.value;
            setEdits((all) => ({ ...all, [destId]: value }));
          }}
        />
        {edited != null && edited !== made && <p className="field-hint share-edited">Your edits are kept. Reset to pick up changes from the switches.</p>}
      </div>
      <div className="share-choices">
        {dest.id === 'custom' && <Segmented label="Shape" value={customShape} options={SHAPES} onChange={setCustomShape} />}
        <Segmented label="Colors" value={theme} options={THEMES} onChange={setTheme} />
      </div>
      {facts.steps.length > 0 && !only && <Switch label="Steps" on={steps} onChange={setSteps} />}
      {facts.notes && <Switch label="Notes" on={notes} onChange={setNotes} />}
      {facts.rating != null && <Switch label="Your rating" on={rating} onChange={setRating} />}
      <p className="field-hint share-never">Costs are never shared.</p>
      <div className="button-row share-actions">{buttons}</div>
      {dest.send !== 'text' && !canShareFile && card && <p className="field-hint share-no-menu">This browser can’t share pictures to other apps, so save the image and post it from there.</p>}
      {moving && photo && (
        <PositionSheet photo={photo} shape={moveBox} initial={frame} covered={only ? PHOTO_BAND / cardHeight(shape) : 0} onDone={(f) => setFrames((all) => ({ ...all, [frameKey]: f }))} onClose={() => setMoving(false)} />
      )}
    </Sheet>
  );
}
