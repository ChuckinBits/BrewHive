// Where a stack's icons go. Used by the app's drawings and by the short link server's pages.

/** How many icons a batch, recipe or bottle can show. The first is the main one. */
export const MAX_ICONS = 5;

export interface PlacedIcon {
  id: string;
  x: number;
  y: number;
  size: number;
}

/**
 * The main icon in front, the same size however many there are. With two or three, the 2nd peeks
 * out behind it on the left and the 3rd on the right. With four or five, the others sit in the
 * corners instead: 2nd upper left, 3rd upper right, 4th lower left, 5th lower right.
 * With one icon it's just that icon. They come in the order they're drawn, so the main one is last.
 */
export function placeIcons(icons: string[], size: number, x = 0, y = 0): PlacedIcon[] {
  const [main = '', ...others] = icons.slice(0, MAX_ICONS);
  const cx = x + size / 2;
  const cy = y + size / 2;
  const corners = others.length > 2;
  const small = size * (corners ? 0.52 : 0.62);
  const off = size * 0.373;
  const side = size * 0.42;
  const at = corners
    ? [[-off, -off], [off, -off], [-off, off], [off, off]]
    : [[-side, -size * 0.1], [side, -size * 0.1]];
  return [...others.map((id, i) => ({ id, x: cx + at[i][0] - small / 2, y: cy + at[i][1] - small / 2, size: small })), { id: main, x, y, size }];
}
