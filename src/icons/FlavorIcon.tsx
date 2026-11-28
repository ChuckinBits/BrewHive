// The colorful flavor icons (strawberry, hops, maple...) used on recipes,
// batches and bottles. The drawings live in flavors.ts.

import { DEFAULT_FLAVOR, getFlavor } from './flavorColors.ts';

export { DEFAULT_FLAVOR, getFlavor };

interface Props {
  id: string | null | undefined;
  size?: number;
  /** Position and size when the icon is nested inside another SVG. */
  x?: number;
  y?: number;
}

export function FlavorIcon({ id, size = 40, x, y }: Props) {
  const flavor = getFlavor(id);
  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      stroke="#2A1F14"
      strokeWidth={flavor.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: flavor.body }}
    />
  );
}

/** How many icons a batch, recipe or bottle can show. The first is the main one. */
export const MAX_ICONS = 5;

/** A record's icons, main first. */
export function iconsOf(record: { icon: string; extraIcons?: string[] }): string[] {
  return [record.icon, ...(record.extraIcons ?? [])].slice(0, MAX_ICONS);
}

interface StackProps {
  icons: string[];
  size?: number;
  x?: number;
  y?: number;
}

/**
 * The main icon in front, the same size however many there are. With two or three, the 2nd peeks
 * out behind it on the left and the 3rd on the right. With four or five, the others sit in the
 * corners instead: 2nd upper left, 3rd upper right, 4th lower left, 5th lower right.
 * With one icon it's just that icon. For use inside an SVG.
 */
export function FlavorStack({ icons, size = 40, x = 0, y = 0 }: StackProps) {
  const [main, left, right] = icons;
  if (!left) return <FlavorIcon id={main} size={size} x={x} y={y} />;
  const cx = x + size / 2;
  const cy = y + size / 2;
  if (icons.length > 3) {
    const corner = size * 0.52;
    const off = size * 0.373;
    const at = [
      [-off, -off],
      [off, -off],
      [-off, off],
      [off, off],
    ];
    return (
      <g>
        {icons.slice(1, MAX_ICONS).map((id, i) => (
          <FlavorIcon key={i} id={id} size={corner} x={cx + at[i][0] - corner / 2} y={cy + at[i][1] - corner / 2} />
        ))}
        <FlavorIcon id={main} size={size} x={x} y={y} />
      </g>
    );
  }
  // The main icon keeps its full size and place; the others sit behind it and peek out.
  const small = size * 0.62;
  const side = size * 0.42;
  return (
    <g>
      <FlavorIcon id={left} size={small} x={cx - side - small / 2} y={cy - size * 0.1 - small / 2} />
      {right && <FlavorIcon id={right} size={small} x={cx + side - small / 2} y={cy - size * 0.1 - small / 2} />}
      <FlavorIcon id={main} size={size} x={x} y={y} />
    </g>
  );
}

/** FlavorStack on its own, for use in HTML (list rows, the picker). */
export function FlavorIcons({ icons, size = 40 }: { icons: string[]; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" overflow="visible" aria-hidden="true">
      <FlavorStack icons={icons} size={48} />
    </svg>
  );
}
