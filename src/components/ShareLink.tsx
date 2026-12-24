// Share's Link tab: one button that copies a link to the recipe. With BrewHive Cloud Sharing on it's a
// short one, made as it's copied, with a QR code; a long one is only offered when that can't be made.
// With it off, it's the long link, which has the whole recipe inside and needs no server.

import { useEffect, useState, type ReactNode } from 'react';
import type { ShortLink } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { LONG_LINK } from '../lib/recipeShare.ts';
import { navigate } from '../lib/router.tsx';
import { LinkView, PublicRecipesSwitch } from './CloudLinks.tsx';
import { Switch } from './ui.tsx';

interface Props {
  name: string;
  /** "Mead · Melomel · 1 gal · v2" */
  about: string;
  art: ReactNode;
  cloudOn: boolean;
  /** The short link for the choices as they are, if there is one. */
  link: ShortLink | undefined;
  longLink: string;
  isPublic: boolean;
  onPublic: (on: boolean) => void;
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
  /** Makes the short link, to show its QR code or list it. */
  onMake: () => void;
  onSaveFile: () => void;
}

export function ShareLink({ name, about, art, cloudOn, link, longLink, isPublic, onPublic, busy, ready, problem, included, onCopy, onCopyLong, onMake, onSaveFile }: Props) {
  // Listing it, while its public link is being made. Used once, by the link it was chosen for.
  const [listIt, setListIt] = useState(false);
  useEffect(() => {
    if (link) setListIt(false);
  }, [link?.secret]);
  // No link, so it isn't listed: turning the switch on again tries again.
  useEffect(() => {
    if (problem) setListIt(false);
  }, [problem]);
  const list = (on: boolean) => {
    if (busy || !ready || !on) return;
    setListIt(true);
    onMake();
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
        <Switch
          label="Make public"
          hint={isPublic ? 'Not encrypted. Chats show a preview with its icon, name and ABV, and AI assistants can open it.' : 'Encrypted. Only people with the link can read it.'}
          on={isPublic}
          onChange={(on) => {
            if (busy) return;
            onPublic(on);
            setListIt(false);
          }}
        />
      )}
      {cloudOn && isPublic && <PublicRecipesSwitch link={link} wanted={listIt} onWanted={list} />}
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
            The whole recipe is inside this link, so it’s long. For short links and QR codes, turn on{' '}
            <button type="button" className="share-inline-link" onClick={() => navigate('/more')}>
              BrewHive Cloud Sharing
            </button>{' '}
            in More. It’s free.
          </p>
        </>
      ) : link ? (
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
          <button type="button" className="btn btn-primary btn-block" disabled={busy || !ready} onClick={onCopy}>
            {!busy && !problem && <Icon name="copy" size={20} />}
            {busy ? 'Making it…' : problem ? 'Try again' : 'Copy short link'}
          </button>
          {problem ? (
            <button type="button" className="btn btn-block" disabled={busy || !ready} onClick={onCopyLong}>
              <Icon name="copy" size={20} />
              Copy a long link
            </button>
          ) : (
            <div className="cloud-two">
              <button type="button" className="btn" disabled={busy || !ready} onClick={onMake}>
                QR code
              </button>
              {fileBtn}
            </div>
          )}
          <p className="field-hint">{problem ? 'A long link has the whole recipe inside, so it works without BrewHive Cloud.' : isPublic ? 'Nothing is sent until you copy the link, show its QR code or list it.' : 'Nothing is sent until you tap Copy short link or QR code.'}</p>
        </>
      )}
    </div>
  );
}
