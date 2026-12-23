// Share a recipe or batch, set up for where it's going: Instagram gets a tall picture and a caption
// with hashtags, Reddit text it formats properly, a chat the picture and the recipe. Where links can be
// tapped, one comes along that adds the recipe to someone's own BrewHive; a recipe file does the same, and
// so does the picture itself. A website or an email gets the card as HTML.
// With BrewHive Cloud Sharing on, a button opens the short link and QR code (CloudLinks.tsx).
// Costs are never shared; notes, a photo, the rating and your name only when turned on.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { downloadFile } from '../db/backup.ts';
import { ingredients, photos as photoStore, saveSettings, useFeature, useQuery, useSettings } from '../db/store.ts';
import type { Photo, PhotoFrame } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { PHOTO_BAND, artSvg, canvasBlob, cardHeight, drawCard, drawPhotoCard, type CardShape, type CardTheme } from '../lib/card.ts';
import { newId } from '../lib/format.ts';
import { htmlCard, htmlPage } from '../lib/htmlCard.ts';
import { LONG_LINK, NAME_MAX, encodeShared, leftOutWords, linkFor, recipeFileName, recipeFileText, withRecipeInside, type ShareChoices, type SharedRecipe } from '../lib/recipeShare.ts';
import { DESTINATIONS, cardFileName, countedLength, destinationOf, fileSlug, stepsOf, textFor, type DestinationId, type ShareFacts } from '../lib/share.ts';
import { linkUrl } from '../lib/cloud.ts';
import { contentsOf, contentsText } from '../lib/shortLink.ts';
import { CloudSheet, type LinkOwner } from './CloudLinks.tsx';
import { Making } from './PhotoSheet.tsx';
import { PhotoImg } from './PhotoImg.tsx';
import { PositionSheet } from './PositionSheet.tsx';
import { Field, Segmented, Sheet, Switch, toast } from './ui.tsx';

interface Props {
  facts: ShareFacts;
  /** The vessel or book as the app draws it. Drawn out of sight and copied onto the card. */
  art: ReactNode;
  /** The photos that can be shared: a batch's, or a recipe's cover and its batches'. Newest first. */
  photos: Photo[];
  /** Its color, for the card on a website or in an email. */
  color: string;
  /** The recipe that goes along, for the choices made here. */
  recipe: (choices: ShareChoices) => SharedRecipe;
  /** The recipe's own share id, if it was shared before. Without one it gets one, given to onShared. */
  shareId?: string;
  /** Someone else's recipe, shared on: its author's name ('' if they gave none) goes with it, not yours. */
  author?: string;
  /** What short links are kept with. */
  owner: LinkOwner;
  /** Offered when a recipe doesn't say how long to age it: opens its form there. */
  onAddAge?: () => void;
  /** Called when something was copied, saved or shared: a recipe marks the version it shared. */
  onShared?: (shareId: string) => void | Promise<void>;
  onClose: () => void;
}

/** Stands for the link in text changed by hand, so it's always the link for the choices as they are now. */
const LINK_SLOT = '\uE000';

/** A picture just replaced may still be on its way to Downloads, so its URL goes a little later. */
const letGo = (url: string | undefined) => void (url && setTimeout(() => URL.revokeObjectURL(url), 30_000));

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

export function ShareSheet({ facts, art, photos, color, recipe, shareId, author, owner, onAddAge, onShared: onSharedAs, onClose }: Props) {
  const settings = useSettings();
  const versionsOn = useFeature('versions');
  const [id] = useState(() => shareId ?? newId());
  const onShared = () => onSharedAs?.(id);
  const library = useQuery(() => ingredients.list());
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
  // A website or an email gets the card as HTML. A photo would make that far too big, so it has the drawing.
  const asHtml = dest.send === 'html' || dest.send === 'email';
  const photo = asHtml ? null : (photos.find((p) => p.id === photoId) ?? null);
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
  const by = author ?? (settings.shareBy ? (settings.shareName ?? '').trim() : '');
  // The recipe that goes along, and its link. The link is only used while it's for these very choices,
  // so notes just turned off can't still be in it.
  const [withLink, setWithLink] = useState(true);
  const shared = library ? recipe({ id, by, notes, steps, library }) : null;
  const sharedKey = shared ? JSON.stringify(shared) : '';
  const [linkMade, setLink] = useState({ key: '', code: '' });
  const code = linkMade.key === sharedKey ? linkMade.code : '';
  // With Cloud on, a short link made for these very choices takes the long one's place: the newest, if there's an encrypted and a public one.
  const cloudOn = settings.cloudSharing === true;
  const [cloudOpen, setCloudOpen] = useState(false);
  const [contentsMade, setContents] = useState({ key: '', contents: '' });
  const contents = contentsMade.key === sharedKey ? contentsMade.contents : '';
  const short = cloudOn && contents ? owner.links.find((l) => l.contents === contents) : undefined;
  const link = code && (short ? linkUrl(short) : linkFor(code));
  useEffect(() => {
    if (!sharedKey || !cloudOn) return;
    let live = true;
    void contentsOf(JSON.parse(sharedKey) as SharedRecipe).then(
      (contents) => live && setContents({ key: sharedKey, contents }),
      // No encryption without https: making a link says so.
      () => live && setContents({ key: sharedKey, contents: 'none' }),
    );
    return () => {
      live = false;
    };
  }, [sharedKey, cloudOn]);
  useEffect(() => {
    if (!sharedKey) return;
    let live = true;
    void encodeShared(JSON.parse(sharedKey) as SharedRecipe).then((code) => live && setLink({ key: sharedKey, code }));
    return () => {
      live = false;
    };
  }, [sharedKey]);
  // How many steps the card has room for: a short caption carries the rest.
  const [shown, setShown] = useState<number | undefined>(undefined);
  const linkNow = withLink ? link : '';
  const made = textFor(dest, facts, { ...options, stepsShown: shown, by, link: linkNow || undefined, previews: short?.public });
  const kept = edits[destId];
  // With the link switched off, the line it was on goes too.
  const edited = linkNow ? kept?.replaceAll(LINK_SLOT, linkNow) : kept?.replace(new RegExp(`^.*${LINK_SLOT}.*\n*`, 'gm'), '');
  const text = edited ?? made;
  const tooLong = dest.id === 'discord' && !!linkNow && text.length > dest.limit!;
  const left = leftOutWords(shared?.leftOut);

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
  useEffect(() => () => letGo(card?.url), [card]);

  // The picture that's saved or shared, with the recipe inside unless Recipe link is off.
  const [packed, setPacked] = useState<{ card: typeof card; code: string; blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!card || !withLink || !code) return;
    let live = true;
    void withRecipeInside(card.blob, code).then((blob) => live && setPacked({ card, code, blob, url: URL.createObjectURL(blob) }));
    return () => {
      live = false;
    };
  }, [card, withLink, code]);
  useEffect(() => () => letGo(packed?.url), [packed]);
  // Only once it's for these very choices, so notes just turned off can't still be inside. A card drawn
  // again keeps the last one here for the moment it takes, so its buttons don't switch off under a tap.
  const inside = packed?.code === code ? packed : null;
  const picture = withLink ? inside : card;

  const file = picture ? new File([picture.blob], cardFileName(facts.name), { type: 'image/png' }) : null;
  const canShareFile = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

  // The card as HTML. The drawing is only for websites, as email apps leave it out.
  const [artText, setArtText] = useState('');
  useEffect(() => {
    const svg = artRef.current?.querySelector('svg');
    setArtText(svg && dest.send === 'html' ? artSvg(svg, theme, 62) : '');
  }, [dest.send, theme]);
  const html = asHtml ? htmlCard({ facts, options: { ...options, by, link: linkNow || undefined }, theme, color, art: artText }) : '';
  const copyCard = async () => {
    try {
      // Both ways: the card where it's pasted as one, and the text where only text goes.
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([made], { type: 'text/plain' }) })]);
      onShared();
      toast('Copied: paste it into your email');
    } catch {
      toast('Copying the card isn’t allowed here. Try Copy as text.');
    }
  };
  const saveHtml = () => {
    downloadFile({ blob: new Blob([htmlPage(facts.name, html)], { type: 'text/html' }), name: `${fileSlug(facts.name)}.html` });
    onShared();
  };

  const copyText = async (done: string, value = text) => {
    try {
      await navigator.clipboard.writeText(value);
      onShared();
      toast(done);
    } catch {
      toast('Copying isn’t allowed here.');
    }
  };
  const save = () => {
    if (!picture) return;
    const a = document.createElement('a');
    a.href = picture.url;
    a.download = cardFileName(facts.name);
    document.body.append(a);
    a.click();
    a.remove();
    onShared();
  };
  const share = async (withText: boolean) => {
    if (!file) return;
    // Both start in the same tap: the caption is copied while the share menu opens.
    const copying = dest.send === 'image' ? navigator.clipboard?.writeText(text) : null;
    try {
      await navigator.share(withText ? { files: [file], text, title: facts.name } : { files: [file], title: facts.name });
      onShared();
      if (copying) await copying.then(() => toast('Caption copied: paste it with the image'), () => {});
    } catch (e) {
      // Closing the share menu isn't a failure.
      if ((e as Error)?.name !== 'AbortError') toast('It couldn’t be shared. Try Save image.');
    }
  };

  const saveFile = () => {
    if (!shared) return;
    downloadFile({ blob: new Blob([recipeFileText(shared)], { type: 'application/json' }), name: recipeFileName(fileSlug(facts.name)) });
    onShared();
  };

  const captionLabel = dest.text === 'caption' ? 'Copy caption' : 'Copy as text';
  const textLabel = dest.text === 'caption' ? 'Caption' : `Text for ${dest.label.split(' · ')[0]}`;
  const to = dest.id === 'custom' ? '' : ` to ${dest.label.split(' · ')[0]}`;
  const saveBtn = (label = 'Save image', main = false) => (
    <button key="save" type="button" className={main ? 'btn btn-primary' : 'btn'} disabled={!picture} onClick={save}>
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
  // With the link on, wait for it rather than copy a card without it.
  const waiting = withLink && !link;
  if (dest.send === 'html') {
    buttons = [
      <button key="copy" type="button" className="btn btn-primary" disabled={waiting} onClick={() => void copyText('Copied: paste it into your page', html)}>
        <Icon name="copy" size={20} />
        Copy HTML
      </button>,
      <button key="save" type="button" className="btn" disabled={waiting} onClick={saveHtml}>
        <Icon name="download" size={20} />
        Save as .html
      </button>,
    ];
  } else if (dest.send === 'email') {
    buttons = [
      <button key="card" type="button" className="btn btn-primary" disabled={waiting} onClick={() => void copyCard()}>
        <Icon name="copy" size={20} />
        Copy card for email
      </button>,
      copyBtn('Copy as text'),
      saveBtn(),
    ];
  } else if (dest.send === 'text') {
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
      {asHtml && (
        // A picture of what goes out: its links don't open from here.
        <div className="share-html" role="img" aria-label={`The card for ${facts.name}`} onClickCapture={(e) => e.preventDefault()} dangerouslySetInnerHTML={{ __html: html }} />
      )}
      <div hidden={asHtml} className={`share-preview share-preview-${shape}${drawing && card ? ' share-preview-drawing' : ''}`} aria-busy={drawing}>
        {card && !failed && <img src={(packed?.card === card && packed?.url) || card.url} alt={`The card image for ${facts.name}`} />}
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
      {photos.length > 0 && !asHtml && (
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
      {dest.send === 'html' && (
        <label className="field share-html-code">
          <span className="field-label">HTML</span>
          <textarea name="share-html" value={html} readOnly rows={4} spellCheck={false} onCopy={onShared} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <div className="share-text-field" hidden={asHtml}>
        <div className="share-text-head">
          <label htmlFor="share-text">{textLabel}</label>
          {edited != null && (
            <button type="button" className="link-button share-reset" onClick={() => setEdits(({ [destId]: _, ...rest }) => rest)}>
              Reset
            </button>
          )}
          {dest.limit != null && dest.limit <= 5000 && (
            <span className={countedLength(text, dest.linkCounts) > dest.limit ? 'share-count share-count-over' : 'share-count'}>
              {countedLength(text, dest.linkCounts).toLocaleString()} / {dest.limit.toLocaleString()}
            </span>
          )}
        </div>
        <textarea
          id="share-text"
          className="share-text"
          value={text}
          spellCheck
          onCopy={onShared}
          onChange={(e) => {
            const value = linkNow ? e.target.value.replaceAll(linkNow, LINK_SLOT) : e.target.value;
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
      {dest.noLinks ? (
        <Switch label="Recipe link" hint={`Links can’t be tapped in ${dest.id === 'story' ? 'stories' : `${dest.label} posts`}, so here it only goes inside the image file.`} on={withLink} onChange={setWithLink} />
      ) : (
        <Switch label="Recipe link" hint={`Lets people add this recipe to their own BrewHive.${dest.send === 'html' ? '' : ' The image file has it inside too.'}`} on={withLink} onChange={setWithLink} />
      )}
      {tooLong ? (
        <p className="share-warning" role="note">
          <strong>Too long for a Discord message.</strong> {text.length - linkNow.length <= dest.limit! ? 'Turn the link off' : 'Shorten the text'}, and send the recipe file with it instead.
        </p>
      ) : (
        !dest.noLinks &&
        // In the HTML card the link is behind a button, where nothing cuts it.
        !asHtml &&
        linkNow.length > LONG_LINK && (
          <p className="share-warning" role="note">
            <strong>This is a long link</strong> ({linkNow.length.toLocaleString()} characters). Some apps cut long links short, so sending the recipe file is safer. Save it below.
          </p>
        )
      )}
      {(left || shared?.leftOut) && (
        <p className="share-warning" role="note">
          <strong>Too big to share whole.</strong>{' '}
          {left
            ? `This recipe has ${left.has}, and a shared recipe can have up to ${left.limit}. ${left.gone} won’t reach the people you send it to, by link, file or image.`
            : 'Its very long steps or notes are cut short for the people you send it to, by link, file or image.'}
        </p>
      )}
      {author === undefined ? (
        <>
          <Switch label="Shared by" hint="Your name, with the recipe. Off until you turn it on." on={!!settings.shareBy} onChange={(on) => void saveSettings({ shareBy: on })} />
          {settings.shareBy && <NameInput saved={settings.shareName ?? ''} />}
        </>
      ) : (
        <p className="field-hint share-author">{author ? `This recipe is ${author}’s, so it’s shared under that name.` : 'This recipe was shared with you, and is shared on just as it is.'}</p>
      )}
      <p className="field-hint share-never">Costs are never shared, not in the link or the file either.</p>
      {cloudOn && (
        <button type="button" className="btn btn-block share-cloud" disabled={!shared} onClick={() => setCloudOpen(true)}>
          <Icon name="share" size={20} />
          Share via BrewHive Cloud
        </button>
      )}
      <div className={dest.send === 'email' ? 'button-row share-actions share-actions-email' : 'button-row share-actions'}>{buttons}</div>
      <button type="button" className="btn btn-block share-file" disabled={!shared} onClick={saveFile}>
        <Icon name="download" size={20} />
        Save recipe file
      </button>
      {dest.send !== 'text' && !asHtml && !canShareFile && picture && <p className="field-hint share-no-menu">This browser can’t share pictures to other apps, so save the image and post it from there.</p>}
      {cloudOpen && shared && (
        <CloudSheet
          owner={owner}
          name={facts.name}
          versionLabel={owner.kind === 'recipe' && versionsOn ? `v${shared.version}` : ''}
          about={contentsText({ steps: facts.steps.length ? steps : undefined, notes: facts.notes ? notes : undefined, name: author === undefined ? !!by : undefined })}
          code={code}
          contents={contents}
          version={owner.kind === 'recipe' ? shared.version : undefined}
          onShared={() => onSharedAs?.(id)}
          onClose={() => setCloudOpen(false)}
        />
      )}
      {moving && photo && (
        <PositionSheet photo={photo} shape={moveBox} initial={frame} covered={only ? PHOTO_BAND / cardHeight(shape) : 0} onDone={(f) => setFrames((all) => ({ ...all, [frameKey]: f }))} onClose={() => setMoving(false)} />
      )}
    </Sheet>
  );
}

/** The name for Shared by, kept for next time as it's typed. */
function NameInput({ saved }: { saved: string }) {
  const [name, setName] = useState(saved);
  return (
    <Field label="Your name">
      <input
        type="text"
        name="share-name"
        value={name}
        maxLength={NAME_MAX}
        placeholder="As people know you"
        autoComplete="nickname"
        onChange={(e) => {
          setName(e.target.value);
          void saveSettings({ shareName: e.target.value.trim() });
        }}
      />
    </Field>
  );
}
