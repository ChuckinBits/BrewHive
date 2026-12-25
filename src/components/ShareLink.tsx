// Share's Link tab: one button that copies a link to the recipe. With BrewHive Cloud Sharing on it's a
// short one, made as it's copied, with a QR code; a long one is only offered when that can't be made.
// With it off, it's the long link, which has the whole recipe inside and needs no server.

import { useEffect, useState, type ReactNode } from 'react';
import type { ShortLink } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { LONG_LINK } from '../lib/recipeShare.ts';
import { navigate } from '../lib/router.tsx';
import { HIDDEN, LinkView, ListingProblem, useListing } from './CloudLinks.tsx';

interface Props {
  name: string;
  /** "Mead · Melomel · 1 gal · v2" */
  about: string;
  art: ReactNode;
  cloudOn: boolean;
  /** The short link for the choices as they are, if there is one. */
  link: ShortLink | undefined;
  longLink: string;
  /** Who can see it, once picked here. */
  picked: Reach | null;
  onPick: (to: Reach) => void;
  /** Whether it can go in Public Recipes. */
  canList: boolean;
  /** Being made. */
  busy: boolean;
  /** Whether the recipe is ready to go into a link. */
  ready: boolean;
  /** Why the last one couldn't be made. */
  problem: string;
  /** The What's included row. */
  included: ReactNode;
  /** Copies the link, making a short one first if needed. */
  onCopy: () => void;
  onCopyLong: () => void;
  /** Makes the short link, to show its QR code. */
  onMake: () => void;
  onSaveFile: () => void;
}

/** Who can see it, from fewest to most. */
export type Reach = 'private' | 'preview' | 'public';

const REACHES: { id: Reach; label: string; hint: string }[] = [
  { id: 'private', label: 'Private link', hint: 'Encrypted. Anyone with the link can open it, but chats can’t show a preview.' },
  { id: 'preview', label: 'Link with a preview', hint: 'Not encrypted, so chats can show its icon, name and ABV. Only people with the link can find it.' },
  { id: 'public', label: 'Public recipe', hint: 'Listed in Public Recipes, for anyone to find on brewhive.app and in the app. Chats show a preview too.' },
];

export function ShareLink({ name, about, art, cloudOn, link, longLink, picked, onPick, canList, busy: making, ready, problem, included, onCopy, onCopyLong, onMake, onSaveFile }: Props) {
  // Listing it, while its link is being made. Used once, by the link it was chosen for.
  const [listIt, setListIt] = useState(false);
  const { status, busy: asking, problem: refused, set } = useListing(link?.public ? link : undefined, listIt);
  useEffect(() => {
    if (link || problem) setListIt(false);
  }, [link?.secret, problem]);
  const busy = making || asking;
  const listed = !!status?.listed;
  // One that's listed says so, whatever was picked. While that's being asked, nothing is picked yet.
  const reach: Reach | null = listed ? 'public' : (picked ?? (!link?.public ? 'private' : asking ? null : 'preview'));
  // A batch can't be listed: it may have no steps, and its recipe is the one to list.
  const choices = REACHES.filter((r) => r.id !== 'public' || canList || listed);
  const pick = async (to: Reach) => {
    if (busy || to === reach) return;
    setListIt(false);
    if (listed && !(await set(false))) return;
    onPick(to);
  };
  const toList = reach === 'public' && !listed;
  const list = () => {
    if (link) void set(true);
    else setListIt(true);
    onCopy();
  };
  const fileBtn = (
    <button type="button" className="btn" disabled={!ready} onClick={onSaveFile}>
      <Icon name="download" size={20} />
      Recipe file
    </button>
  );
  return (
    <div className="cloud-sheet">
      <div className="share-what">
        {art}
        <span>
          <strong>{name}</strong>
          <span className="muted">{about}</span>
        </span>
      </div>
      {cloudOn && (
        <div className="share-reach" role="radiogroup" aria-label="Who can see it">
          {choices.map((r) => (
            <button key={r.id} type="button" role="radio" aria-checked={r.id === reach} className={r.id === reach ? 'share-reach-one share-reach-on' : 'share-reach-one'} onClick={() => void pick(r.id)}>
              <span className="share-reach-dot" aria-hidden="true" />
              <span>
                <strong>{r.label}</strong>
                <span className="field-hint">{r.id !== 'public' || !listed ? r.hint : `${status.state === 'hidden' ? HIDDEN : 'It’s in Public Recipes, where anyone can find it'}. Pick another option to take it off.`}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {refused && <ListingProblem problem={refused} />}
      {included}
      {!cloudOn ? (
        <>
          <button type="button" className="btn btn-primary btn-block" disabled={!ready} onClick={onCopyLong}>
            <Icon name="copy" size={20} />
            Copy link
          </button>
          {fileBtn}
          {longLink.length > LONG_LINK && (
            <p className="share-warning" role="note">
              <strong>This is a long link</strong> ({longLink.length.toLocaleString()} characters). Some apps cut long links short, so sending the recipe file is safer.
            </p>
          )}
          <p className="field-hint">
            The whole recipe is inside this link, so it’s long. For {canList ? 'short links, QR codes and listing it in Public Recipes' : 'short links and QR codes'}, turn on{' '}
            <button type="button" className="share-inline-link" onClick={() => navigate('/more?open=sharing')}>
              BrewHive Cloud Sharing
            </button>{' '}
            in More. It’s free.
          </p>
        </>
      ) : link && !toList ? (
        <LinkView link={link} name={name} onCopy={onCopy}>
          {fileBtn}
          <p className="field-hint">Works until you delete it.</p>
        </LinkView>
      ) : (
        <>
          {problem && (
            <p className="form-error" role="alert">
              {problem}
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" disabled={busy || !ready} onClick={toList ? list : onCopy}>
            {!busy && !problem && <Icon name="copy" size={20} />}
            {making ? 'Making it…' : asking && toList ? 'Listing it…' : problem ? 'Try again' : toList ? 'List it and copy the link' : 'Copy short link'}
          </button>
          {problem ? (
            <button type="button" className="btn btn-block" disabled={busy || !ready} onClick={onCopyLong}>
              <Icon name="copy" size={20} />
              Copy a long link
            </button>
          ) : toList ? (
            // Its QR code comes once it's listed.
            fileBtn
          ) : (
            <div className="cloud-two">
              <button type="button" className="btn" disabled={busy || !ready} onClick={onMake}>
                QR code
              </button>
              {fileBtn}
            </div>
          )}
          <p className="field-hint">{problem ? 'A long link has the whole recipe inside, so it works without BrewHive Cloud.' : toList ? (link ? 'It isn’t listed. Its link works.' : 'Nothing is sent or listed until you tap List it.') : 'Nothing is sent until you tap Copy short link or QR code.'}</p>
        </>
      )}
    </div>
  );
}
