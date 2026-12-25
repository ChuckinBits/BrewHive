// Share a recipe or batch, in two tabs. Link copies a link that adds it to someone's own BrewHive
// (ShareLink.tsx). Post sets it up for where it's going: Instagram gets a tall picture and a caption with
// hashtags, Reddit text it formats properly, a chat the picture and the recipe, a website or an email the
// card as HTML. What goes along is chosen in one place, What's included.
// With BrewHive Cloud Sharing on, every link is a short one, made as it's copied or shared.
// Costs are never shared; notes, a photo, the rating and your name only when turned on.

import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import { downloadFile } from '../db/backup.ts';
import { ingredients, photos as photoStore, saveSettings, useFeature, useQuery, useSettings } from '../db/store.ts';
import type { Photo, PhotoFrame } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { PHOTO_BAND, artSvg, canvasBlob, cardHeight, drawCard, drawPhotoCard, type CardShape, type CardTheme } from '../lib/card.ts';
import { newId } from '../lib/format.ts';
import { htmlCard, htmlPage } from '../lib/htmlCard.ts';
import { LONG_LINK, NAME_MAX, encodeShared, leftOutWords, linkFor, recipeFileName, recipeFileText, withRecipeInside, type ShareChoices, type SharedRecipe } from '../lib/recipeShare.ts';
import { DESTINATIONS, DESTINATION_GROUPS, cardFileName, countedLength, destinationOf, fileSlug, includedText, latelyWith, placeName, stepsOf, textFor, type DestinationId, type ShareFacts } from '../lib/share.ts';
import { linkUrl } from '../lib/cloud.ts';
import { contentsOf } from '../lib/shortLink.ts';
import { makeAndKeep, problemOf, type LinkOwner } from './CloudLinks.tsx';
import { Making } from './PhotoSheet.tsx';
import { PhotoImg } from './PhotoImg.tsx';
import { PositionSheet } from './PositionSheet.tsx';
import { ShareLink, type Reach } from './ShareLink.tsx';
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

/** Shown in the text where a short link goes, as long as the one that's made when it's copied or shared. */
const PENDING = { encrypted: linkUrl({ secret: '•'.repeat(22) }), public: linkUrl({ secret: '•'.repeat(8), public: true }) };

const canCopyLater = () => typeof ClipboardItem === 'function' && !!navigator.clipboard?.write;
/** Copies text that's still being made. Started in the tap itself, as browsers may refuse to copy later on. */
const copyLater = (parts: Record<string, Promise<string>>) =>
  navigator.clipboard.write([new ClipboardItem(Object.fromEntries(Object.entries(parts).map(([type, value]) => [type, value.then((t) => new Blob([t], { type }))])))]);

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
  const [tab, setTab] = useState<'link' | 'post'>(settings.shareTab ?? 'link');
  const onShared = () => {
    if (tab === 'post') void saveSettings({ shareLately: latelyWith(settings.shareLately, destId) });
    return onSharedAs?.(id);
  };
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
  const options = useMemo(() => ({ notes, rating, steps }), [notes, rating, steps]);
  const by = author ?? (settings.shareBy ? (settings.shareName ?? '').trim() : '');
  // The recipe that goes along, and its link. The link is only used while it's for these very choices,
  // so notes just turned off can't still be in it.
  const [withLink, setWithLink] = useState(true);
  const shared = library ? recipe({ id, by, notes, steps, library }) : null;
  const sharedKey = shared ? JSON.stringify(shared) : '';
  const [linkMade, setLink] = useState({ key: '', code: '' });
  const code = linkMade.key === sharedKey ? linkMade.code : '';
  // The text shows a few lines until it's tapped, then stays open: closing it again would move the buttons
  // out from under the next tap.
  const [textOpen, setTextOpen] = useState(false);
  const [including, setIncluding] = useState(false);
  // With Cloud on, links are short ones, made when they're first copied or shared for these very choices.
  const cloudOn = settings.cloudSharing === true;
  const [contentsMade, setContents] = useState({ key: '', contents: '' });
  const contents = contentsMade.key === sharedKey ? contentsMade.contents : '';
  // Encrypted to start, unless the newest link for these choices isn't.
  const [reach, setReach] = useState<Reach | null>(null);
  const isPublic = reach ? reach !== 'private' : !!owner.links.find((l) => l.contents === contents)?.public;
  const short = cloudOn && contents ? owner.links.find((l) => l.contents === contents && !!l.public === isPublic) : undefined;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // The long link in Post, once a short one couldn't be made and it was asked for.
  const [useLong, setUseLong] = useState(false);
  const longLink = code && linkFor(code);
  const blank = PENDING[isPublic ? 'public' : 'encrypted'];
  const pending = cloudOn && !short && !useLong ? blank : '';
  const link = code && (short ? linkUrl(short) : pending || longLink);
  useEffect(() => setProblem(''), [sharedKey, isPublic, tab]);
  /** The short link, made now if there's none yet. Says what went wrong, and throws, if it can't be. */
  const shortLink = async (): Promise<string> => {
    if (short) return linkUrl(short);
    setBusy(true);
    setProblem('');
    try {
      return linkUrl(await makeAndKeep(owner, { code, contents, version: owner.kind === 'recipe' ? shared?.version : undefined }, isPublic, () => onSharedAs?.(id)));
    } catch (e) {
      setProblem(problemOf(e));
      throw e;
    } finally {
      setBusy(false);
    }
  };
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
  const made = textFor(dest, facts, { ...options, stepsShown: shown, by, link: linkNow || undefined, previews: cloudOn && !useLong && isPublic });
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
  const pickTab = (to: 'link' | 'post') => {
    setTab(to);
    void saveSettings({ shareTab: to });
  };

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
  // The place's text goes without a link where links can't be tapped, so nothing needs making there.
  const toMake = !!pending && !!linkNow && !dest.noLinks;
  /** Copies what `parts` gives for the link, once there's one to copy. Whether it was. */
  const copy = async (parts: (withLink: (t: string) => string) => Record<string, string>, make: boolean, done: string, refused = 'Copying isn’t allowed here.') => {
    if (!make) {
      const now = parts((t) => t);
      try {
        const types = Object.keys(now);
        if (types.length === 1) await navigator.clipboard.writeText(now[types[0]]);
        else await copyLater(Object.fromEntries(types.map((t) => [t, Promise.resolve(now[t])])));
      } catch {
        toast(refused);
        return false;
      }
    } else {
      const making = shortLink().then((url) => parts((t) => t.replaceAll(blank, url)));
      making.catch(() => {});
      let copied = false;
      if (canCopyLater()) {
        copied = await copyLater(Object.fromEntries(Object.keys(parts((t) => t)).map((type) => [type, making.then((m) => m[type])]))).then(
          () => true,
          () => false,
        );
      }
      try {
        const made = await making;
        if (!copied) await navigator.clipboard.writeText(made['text/plain']);
      } catch (e) {
        // A link that couldn't be made has said so already. One that was is there for the next tap.
        if ((e as Error)?.name === 'NotAllowedError') toast('The short link is ready. Tap again to copy it.');
        return false;
      }
    }
    onShared();
    toast(done);
    return true;
  };
  // Both ways: the card where it's pasted as one, and the text where only text goes.
  const copyCard = () => copy((put) => ({ 'text/html': put(html), 'text/plain': put(made) }), toMake, 'Copied: paste it into your email', 'Copying the card isn’t allowed here. Try Copy as text.');
  // Text picked out by hand can't wait for a short link, so it takes the long one.
  const onCopyPicked = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const box = e.currentTarget;
    const picked = box.value.slice(box.selectionStart, box.selectionEnd);
    if (toMake && picked.includes(pending)) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', picked.replaceAll(pending, longLink));
    }
    onShared();
  };
  const saveHtml = async () => {
    const url = toMake ? await shortLink().catch(() => '') : linkNow;
    if (toMake && !url) return;
    const page = toMake ? html.replaceAll(pending, url) : html;
    downloadFile({ blob: new Blob([htmlPage(facts.name, page)], { type: 'text/html' }), name: `${fileSlug(facts.name)}.html` });
    onShared();
  };

  const copyText = (done: string, value = text) => copy((put) => ({ 'text/plain': put(value) }), toMake, done);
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
    const image = dest.send === 'image';
    const making = toMake ? shortLink().then((url) => text.replaceAll(pending, url)) : null;
    making?.catch(() => {});
    // Both start in the same tap: the caption is copied while the share menu opens.
    const copying = !image ? null : !making ? navigator.clipboard?.writeText(text) : canCopyLater() ? copyLater({ 'text/plain': making }) : making.then((t) => navigator.clipboard.writeText(t));
    copying?.catch(() => {});
    let words = text;
    try {
      if (making) words = await making;
    } catch {
      return; // It has said so already.
    }
    try {
      await navigator.share(withText ? { files: [file], text: words, title: facts.name } : { files: [file], title: facts.name });
      onShared();
      if (copying) await copying.then(() => toast('Caption copied: paste it with the image'), () => {});
    } catch (e) {
      const why = (e as Error)?.name;
      // Making the link can take longer than a browser lets a tap count for. It's there for the next one.
      if (making && why === 'NotAllowedError') toast('The short link is ready. Tap Share again.');
      // Closing the share menu isn't a failure.
      else if (why !== 'AbortError') toast('It couldn’t be shared. Try Save image.');
    }
  };

  const saveFile = () => {
    if (!shared) return;
    downloadFile({ blob: new Blob([recipeFileText(shared)], { type: 'application/json' }), name: recipeFileName(fileSlug(facts.name)) });
    onShared();
  };

  const captionLabel = dest.text === 'caption' ? 'Copy caption' : 'Copy as text';
  const textLabel = dest.text === 'caption' ? 'Caption' : `Text for ${placeName(dest)}`;
  const to = dest.id === 'custom' ? '' : ` to ${placeName(dest)}`;
  // With the link on, wait for it rather than copy without it.
  const waiting = busy || (withLink && (!link || (cloudOn && !contents)));
  const saveBtn = (label = 'Save image', main = false) => (
    <button key="save" type="button" className={main ? 'btn btn-primary' : 'btn'} disabled={!picture} onClick={save}>
      <Icon name="download" size={20} />
      {label}
    </button>
  );
  const copyBtn = (label: string, main = false) => (
    <button key="copy" type="button" className={main ? 'btn btn-primary' : 'btn'} disabled={waiting} onClick={() => void copyText(main ? 'Copied: paste it in' : 'Copied')}>
      <Icon name="copy" size={20} />
      {label}
    </button>
  );
  let buttons: ReactNode[];
  if (dest.send === 'html') {
    buttons = [
      <button key="copy" type="button" className="btn btn-primary" disabled={waiting} onClick={() => void copyText('Copied: paste it into your page', html)}>
        <Icon name="copy" size={20} />
        Copy HTML
      </button>,
      <button key="save" type="button" className="btn" disabled={waiting} onClick={() => void saveHtml()}>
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
      <button key="share" type="button" className="btn btn-primary" disabled={waiting} onClick={() => void share(dest.send === 'both')}>
        <Icon name="share" size={20} />
        {dest.send === 'image' ? `Share image${to}` : `Share${to}`}
      </button>,
      copyBtn(captionLabel),
    ];
  } else {
    // No share menu here, as on most computers: save the picture and copy the text.
    buttons = [saveBtn('Save image', true), copyBtn(captionLabel)];
  }

  const inPost = tab === 'post';
  const nameOn = author === undefined ? !!by : undefined;
  // A batch has no steps of its own: they're the ones in the recipe it was brewed from.
  const isBatch = owner.kind === 'batch';
  const goesAlong = { [isBatch ? 'its recipe’s steps' : 'steps']: facts.steps.length ? steps : undefined, notes: facts.notes ? notes : undefined };
  const picked = asHtml ? '' : photo ? (only ? 'Your photo. ' : 'Your photo on the card. ') : 'Drawing. ';
  const summary = inPost
    ? `${picked}${includedText({ ...goesAlong, 'recipe link': withLink, rating: facts.rating != null ? rating : undefined, 'your name': nameOn })}`
    : includedText({ ...goesAlong, 'your name': nameOn });
  const includedRow = (
    <button type="button" className="share-included" disabled={busy} onClick={() => setIncluding(true)}>
      <span>
        What’s included
        <span className="field-hint">{summary}</span>
      </span>
      <strong>Change</strong>
    </button>
  );
  const lately = (settings.shareLately ?? []).map((l) => DESTINATIONS.find((d) => d.id === l)).filter((d) => !!d);
  const optionsFor = (list: typeof DESTINATIONS) =>
    list.map((d) => (
      <option key={d.id} value={d.id}>
        {d.label}
      </option>
    ));

  return (
    <Sheet title={`Share ${facts.name}`} onClose={onClose}>
      <div className="share-art-source" ref={artRef} aria-hidden="true">
        {art}
      </div>
      <div className="share-tabs">
        <Segmented
          label="Share as"
          value={tab}
          options={[
            { id: 'link' as const, label: 'Link' },
            { id: 'post' as const, label: 'Post' },
          ]}
          onChange={(to) => !busy && pickTab(to)}
        />
      </div>
      {!inPost && (
        <ShareLink
          name={facts.name}
          about={[facts.subtitle, owner.kind === 'recipe' && versionsOn && shared ? `v${shared.version}` : ''].filter(Boolean).join(' · ')}
          art={art}
          cloudOn={cloudOn}
          link={short}
          longLink={longLink}
          picked={reach}
          onPick={setReach}
          canList={owner.kind === 'recipe'}
          busy={busy}
          ready={!!code && (!cloudOn || !!contents)}
          problem={problem}
          included={includedRow}
          onCopy={() => void copy((put) => ({ 'text/plain': short ? linkUrl(short) : put(blank) }), !short, 'Link copied')}
          onCopyLong={() => void copy(() => ({ 'text/plain': longLink }), false, 'Link copied')}
          onMake={() => void shortLink().catch(() => {})}
          onSaveFile={saveFile}
        />
      )}
      {inPost && (
        <>
          <label className="field share-place">
            <span className="field-label">Format for</span>
            <select name="share-place" value={destId} onChange={(e) => pick(e.target.value as DestinationId)}>
              {lately.length > 0 && <optgroup label="Used lately">{optionsFor(lately)}</optgroup>}
              {DESTINATION_GROUPS.map((group) => (
                <optgroup key={group} label={group}>
                  {optionsFor(DESTINATIONS.filter((d) => d.group === group && !lately.includes(d)))}
                </optgroup>
              ))}
            </select>
            {dest.about && <span className="field-hint">{dest.about}</span>}
          </label>
          {dest.id === 'custom' && (
            <div className="share-choices">
              <Segmented label="Shape" value={customShape} options={SHAPES} onChange={setCustomShape} />
            </div>
          )}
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
          {/* Light unless picked, whatever theme the app is in, so shared cards look alike. */}
          <div className="share-choices">
            <Segmented label="Colors" value={theme} options={THEMES} onChange={setTheme} />
          </div>
          {onAddAge && (
            <button type="button" className="link-btn share-add-age" onClick={onAddAge}>
              <Icon name="plus" size={16} />
              Add how long to age it
            </button>
          )}
          {dest.send === 'html' && (
            <label className="field share-html-code">
              <span className="field-label">HTML</span>
              <textarea name="share-html" value={html} readOnly rows={3} spellCheck={false} onCopy={onCopyPicked} onFocus={(e) => e.target.select()} />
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
              className={textOpen ? 'share-text share-text-open' : 'share-text'}
              onFocus={() => setTextOpen(true)}
              value={text}
              spellCheck
              onCopy={onCopyPicked}
              onChange={(e) => {
                const value = linkNow ? e.target.value.replaceAll(linkNow, LINK_SLOT) : e.target.value;
                setEdits((all) => ({ ...all, [destId]: value }));
              }}
            />
            {edited != null && edited !== made && <p className="field-hint share-edited">Your edits are kept. Reset to pick up changes from What’s included.</p>}
          </div>
          {includedRow}
          {tooLong ? (
            <p className="share-warning" role="note">
              <strong>Too long for a Discord message.</strong> {text.length - linkNow.length <= dest.limit! ? 'Turn the recipe link off in What’s included' : 'Shorten the text'}, and send the recipe file with it instead. It’s under Link.
            </p>
          ) : (
            !dest.noLinks &&
            // In the HTML card the link is behind a button, where nothing cuts it.
            !asHtml &&
            linkNow.length > LONG_LINK && (
              <p className="share-warning" role="note">
                <strong>This is a long link</strong> ({linkNow.length.toLocaleString()} characters). Some apps cut long links short, so sending the recipe file is safer. It’s under Link.
              </p>
            )
          )}
        </>
      )}
      {(left || shared?.leftOut) && (
        <p className="share-warning" role="note">
          <strong>Too big to share whole.</strong>{' '}
          {left
            ? `This recipe has ${left.has}, and a shared recipe can have up to ${left.limit}. ${left.gone} won’t reach the people you send it to, by link, file or image.`
            : 'Its very long steps or notes are cut short for the people you send it to, by link, file or image.'}
        </p>
      )}
      {inPost && (
        <>
          {problem && toMake && (
            <div className="share-problem">
              <p className="form-error" role="alert">
                {problem}
              </p>
              <button type="button" className="btn btn-block" onClick={() => (setUseLong(true), setProblem(''))}>
                Use the long link instead
              </button>
            </div>
          )}
          <div className={dest.send === 'email' ? 'button-row share-actions share-actions-email' : 'button-row share-actions'}>{buttons}</div>
          {dest.send !== 'text' && !asHtml && canShareFile && (
            <button type="button" className="link-btn share-save" disabled={!picture} onClick={save}>
              Save image
            </button>
          )}
          {toMake && <p className="field-hint share-pending">{busy ? 'Making the short link…' : isPublic ? 'Its short link, with a preview in chats, is made when you copy or share.' : 'Its encrypted short link is made when you copy or share. For one with a preview in chats, use Link.'}</p>}
          {dest.send !== 'text' && !asHtml && !canShareFile && picture && <p className="field-hint share-no-menu">This browser can’t share pictures to other apps, so save the image and post it from there.</p>}
        </>
      )}
      {including && (
        <Sheet title="What’s included" onClose={() => setIncluding(false)}>
          {inPost && photos.length > 0 && !asHtml && (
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
          {facts.steps.length > 0 && !(inPost && only) && <Switch label={isBatch ? 'Steps from its recipe' : 'Steps'} on={steps} onChange={setSteps} />}
          {facts.notes && <Switch label="Notes" on={notes} onChange={setNotes} />}
          {inPost && facts.rating != null && <Switch label="Your rating" on={rating} onChange={setRating} />}
          {inPost && (
            <Switch
              label="Recipe link"
              hint={
                dest.noLinks
                  ? `Links can’t be tapped in ${dest.id === 'story' ? 'stories' : `${dest.label} posts`}, so here it only goes inside the image file.`
                  : `Lets people add this recipe to their own BrewHive.${dest.send === 'html' ? '' : ' The image file has it inside too.'}`
              }
              on={withLink}
              onChange={setWithLink}
            />
          )}
          {author === undefined ? (
            <>
              <Switch label="Your name" hint="Says who shared it. Off until you turn it on." on={!!settings.shareBy} onChange={(on) => void saveSettings({ shareBy: on })} />
              {settings.shareBy && <NameInput saved={settings.shareName ?? ''} />}
            </>
          ) : (
            <p className="field-hint share-author">{author ? `This recipe is ${author}’s, so it’s shared under that name.` : 'This recipe was shared with you, and is shared on just as it is.'}</p>
          )}
          <p className="field-hint share-never">Costs are never shared.</p>
          <button type="button" className="btn btn-primary btn-block share-done" onClick={() => setIncluding(false)}>
            Done
          </button>
        </Sheet>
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
    <Field label="Name to show">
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
