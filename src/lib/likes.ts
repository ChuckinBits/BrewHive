// Likes on public recipes. A device makes a random code for each recipe it likes, and BrewHive Cloud
// counts each code once. The codes are kept in the settings, which sync and are in backups, so your
// other devices know what you liked too.

import type { Like } from '../db/types.ts';
import { PUBLIC_ID } from './shortLink.ts';

export const likeOf = (likes: Like[] | undefined, id: string): Like | undefined => likes?.find((l) => l.id === id);
export const isLiked = (likes: Like[] | undefined, id: string): boolean => {
  const like = likeOf(likes, id);
  return !!like && !like.off;
};

/** The list with this recipe liked, or not. */
export function withLike(likes: Like[] | undefined, { id, code }: Like, on: boolean): Like[] {
  const like: Like = on ? { id, code } : { id, code, off: true };
  return [...(likes ?? []).filter((l) => l.id !== id), like];
}

/** Two devices' lists as one. Where both have a recipe, the first list's is used. */
export function joinLikes(first: Like[] | undefined, second: Like[] | undefined): Like[] {
  const known = new Set((first ?? []).map((l) => l.id));
  return [...(first ?? []), ...(second ?? []).filter((l) => !known.has(l.id))];
}

/** Only what makes sense, from a backup or another device. */
export function cleanLikes(sent: unknown): Like[] {
  if (!Array.isArray(sent)) return [];
  return sent.flatMap((l: unknown) => {
    const { id, code, off } = Object(l) as Record<string, unknown>;
    if (typeof id !== 'string' || !PUBLIC_ID.test(id) || typeof code !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(code)) return [];
    return [off === true ? { id, code, off } : { id, code }];
  });
}
