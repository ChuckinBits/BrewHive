// Share a recipe or batch, set up for where it's going: Instagram gets a tall picture and a caption
// with hashtags, Reddit text it formats properly, a chat the picture and the recipe. Costs are never
// shared; notes, a photo and the rating only when turned on.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { photos as photoStore, saveSettings, useSettings } from '../db/store.ts';
import type { Photo } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { canvasBlob, drawCard, type CardShape, type CardTheme } from '../lib/card.ts';
import { DESTINATIONS, cardFileName, destinationOf, textFor, type DestinationId, type ShareFacts } from '../lib/share.ts';
import { Segmented, Sheet, Switch, toast } from './ui.tsx';

interface Props {
  facts: ShareFacts;
  /** The vessel or book as the app draws it. Drawn out of sight and copied onto the card. */
  art: ReactNode;
  /** The photo that can go on the card: a recipe's cover or a batch's newest photo. */
  photo: Photo | null;
  /** Offered when a recipe doesn't say how long to age it: opens its form there. */
  onAddAge?: () => void;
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

export function ShareSheet({ facts, art, photo, onAddAge, onClose }: Props) {
  const settings = useSettings();
  const [destId, setDestId] = useState<DestinationId>(() => destinationOf(settings.shareTo).id);
  const dest = destinationOf(destId);
  const [customShape, setCustomShape] = useState<CardShape>('square');
  const shape: CardShape = dest.shape ?? customShape;
  const [theme, setTheme] = useState<CardTheme>('light');
  const [notes, setNotes] = useState(false);
  const [rating, setRating] = useState(false);
  const [withPhoto, setWithPhoto] = useState(false);
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const artRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const options = useMemo(() => ({ notes, rating }), [notes, rating]);
  const text = textFor(dest, facts, options);

  const pick = (id: DestinationId) => {
    setDestId(id);
    void saveSettings({ shareTo: id });
  };
  // The chosen one in view, as it may be far along the row.
  useEffect(() => {
    chipsRef.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [destId]);

  useEffect(() => {
    let live = true;
    let made: string | null = null;
    setCard(null);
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
  const canShareFile = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

  const copyText = async (done: string) => {
    try {
      await navigator.clipboard.writeText(text);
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
  };
  const share = async (withText: boolean) => {
    if (!file) return;
    // Both start in the same tap: the caption is copied while the share menu opens.
    const copying = dest.send === 'image' ? navigator.clipboard?.writeText(text) : null;
    try {
      await navigator.share(withText ? { files: [file], text, title: facts.name } : { files: [file], title: facts.name });
      if (copying) await copying.then(() => toast('Caption copied: paste it with the image'), () => {});
    } catch (e) {
      // Closing the share menu isn't a failure.
      if ((e as Error)?.name !== 'AbortError') toast('It couldn’t be shared. Try Save image.');
    }
  };

  const captionLabel = dest.text === 'caption' ? 'Copy caption' : 'Copy as text';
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
      <p className="field-hint share-about">{dest.about}</p>
      <div className={`share-preview share-preview-${shape}`}>
        {card ? <img src={card.url} alt={`The card image for ${facts.name}`} /> : <span className="muted">{failed ? 'The card couldn’t be drawn here.' : 'Drawing the card…'}</span>}
      </div>
      {onAddAge && (
        <button type="button" className="link-btn share-add-age" onClick={onAddAge}>
          <Icon name="plus" size={16} />
          Add how long to age it
        </button>
      )}
      {dest.send === 'text' && (
        <pre className="share-text" aria-label={`The text for ${dest.label}`}>
          {text}
        </pre>
      )}
      <div className="share-choices">
        {dest.id === 'custom' && <Segmented label="Shape" value={customShape} options={SHAPES} onChange={setCustomShape} />}
        <Segmented label="Colors" value={theme} options={THEMES} onChange={setTheme} />
      </div>
      {facts.notes && <Switch label="Notes" on={notes} onChange={setNotes} />}
      {photo && <Switch label="Photo" hint="In place of the drawing" on={withPhoto} onChange={setWithPhoto} />}
      {facts.rating != null && <Switch label="Your rating" on={rating} onChange={setRating} />}
      <p className="field-hint share-never">Costs are never shared.</p>
      <div className="button-row share-actions">{buttons}</div>
      {dest.send !== 'text' && !canShareFile && card && <p className="field-hint share-no-menu">This browser can’t share pictures to other apps, so save the image and post it from there.</p>}
    </Sheet>
  );
}
