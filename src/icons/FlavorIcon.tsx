// The colorful flavor icons (strawberry, hops, maple...) used on recipes,
// batches and bottles. The drawings live in flavors.ts.

import { DEFAULT_FLAVOR, getFlavor } from './flavorColors.ts';
import { MAX_ICONS, placeIcons } from './stack.ts';

export { DEFAULT_FLAVOR, MAX_ICONS, getFlavor };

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

/** A record's icons, stacked as stack.ts places them. For use inside an SVG. */
export function FlavorStack({ icons, size = 40, x = 0, y = 0 }: StackProps) {
  return (
    <g>
      {placeIcons(icons, size, x, y).map((at, i) => (
        <FlavorIcon key={i} {...at} />
      ))}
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
