// Likes on a public recipe: the button on the recipe, and the heart and number in lists.

import { useState } from 'react';
import { loadSettings, saveSettings, useSettings } from '../db/store.ts';
import { Icon } from '../icons/Icon.tsx';
import { CloudError, sendLike } from '../lib/cloud.ts';
import { plural } from '../lib/format.ts';
import { isLiked, likeOf, withLike } from '../lib/likes.ts';
import { newLikeCode } from '../lib/shortLink.ts';
import { toast } from './ui.tsx';

export function LikeCount({ likes }: { likes: number }) {
  return (
    <span className="like-count" role="img" aria-label={plural(likes, 'like')}>
      <Icon name="heart" size={17} />
      {likes.toLocaleString()}
    </span>
  );
}

/** `likes` is how many there were when the recipe opened. */
export function LikeButton({ id, likes }: { id: string; likes: number }) {
  const liked = isLiked(useSettings().likes, id);
  const [count, setCount] = useState(likes);
  const [busy, setBusy] = useState(false);
  const tap = async () => {
    if (busy) return;
    setBusy(true);
    const on = !liked;
    try {
      const before = (await loadSettings()).likes;
      const like = likeOf(before, id) ?? { id, code: newLikeCode() };
      // Kept before it's sent: with the answer lost, trying again is the same like and not another.
      if (!likeOf(before, id)) await saveSettings({ likes: withLike(before, like, false) });
      setCount(await sendLike(like, on));
      await saveSettings({ likes: withLike((await loadSettings()).likes, like, on) });
    } catch (e) {
      if (!(e instanceof CloudError)) console.error(e);
      toast(e instanceof CloudError ? (e.why === 'offline' ? 'You’re offline. Liking a recipe needs the internet.' : e.why === 'missing' ? 'This recipe isn’t in Public Recipes any more.' : e.message) : 'Something went wrong. Try again.');
    }
    setBusy(false);
  };
  return (
    <button type="button" className={liked ? 'like-btn like-btn-on' : 'like-btn'} aria-pressed={liked} aria-label={`Like, ${plural(count, 'like')}`} aria-busy={busy} onClick={() => void tap()}>
      <Icon name="heart" size={20} />
      {count > 0 ? count.toLocaleString() : 'Like'}
    </button>
  );
}
