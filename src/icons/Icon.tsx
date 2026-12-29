// Line icons for the interface, drawn on a 24 px grid. They take the
// current text color, so one set works in light and dark themes.

import type { ReactNode } from 'react';

const carboy = (
  <>
    <rect x="11" y="2" width="2" height="3.5" rx="0.8" />
    <path d="M10 5.5h4" />
    <path d="M10.5 5.5v2.2C7.3 8.5 6 10.3 6 13v5.5A2.5 2.5 0 0 0 8.5 21h7a2.5 2.5 0 0 0 2.5-2.5V13c0-2.7-1.3-4.5-4.5-5.3V5.5" />
    <path d="M6 14h12" />
  </>
);

const PATHS = {
  batches: carboy,
  recipes: (
    <>
      <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v14H7.5A2.5 2.5 0 0 0 5 19.5z" />
      <path d="M5 19.5A2.5 2.5 0 0 0 7.5 22H19v-5" />
      <polygon points="12,6.5 14.6,8 14.6,11 12,12.5 9.4,11 9.4,8" />
    </>
  ),
  cellar: (
    <>
      <path d="M10.5 2.5h3" />
      <path d="M11 2.5v4.2C9.3 7.5 8.5 8.8 8.5 10.5V20a1.5 1.5 0 0 0 1.5 1.5h4a1.5 1.5 0 0 0 1.5-1.5v-9.5c0-1.7-.8-3-2.5-3.8V2.5" />
      <path d="M8.5 12.5h7M8.5 16.5h7" />
      <path d="M3 21.5h5.5M15.5 21.5H21" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h9M18.5 7H20M4 17h1.5M11 17h9" />
      <circle cx="15.75" cy="7" r="2.75" />
      <circle cx="8.25" cy="17" r="2.75" />
    </>
  ),
  more: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  back: <path d="M15 5l-7 7 7 7" />,
  chevron: <path d="M9 5l7 7-7 7" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  // Carbonation: bubbles rising, small to large.
  fizz: (
    <>
      <circle cx="8" cy="17" r="3.5" />
      <circle cx="15.5" cy="10.5" r="2.5" />
      <circle cx="9.5" cy="6" r="1.6" />
      <circle cx="17" cy="3.8" r="1" />
      <circle cx="16.5" cy="18.5" r="1.4" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  grip: <path d="M5 8h14M5 12h14M5 16h14" />,
  trash: (
    <>
      <path d="M4 7h16M9 7V4h6v3" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  // Corks, caps and capsules: a cork.
  cork: (
    <>
      <path d="M8 5h8l-1.2 14H9.2z" />
      <path d="M9.5 9h5M9.8 13h4.4" />
    </>
  ),
  // Shopping list: a basket.
  external: (
    <>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
    </>
  ),
  cart: (
    <>
      <path d="M3 9.5h18l-1.8 9.2a1.5 1.5 0 0 1-1.5 1.3H6.3a1.5 1.5 0 0 1-1.5-1.3z" />
      <path d="M8 9.5l3-5.5M16 9.5l-3-5.5" />
      <path d="M9 13.5v3M12 13.5v3M15 13.5v3" />
    </>
  ),
  print: (
    <>
      <path d="M7 9V3.5h10V9" />
      <rect x="3.5" y="9" width="17" height="8" rx="1.5" />
      <path d="M7 14h10v6.5H7z" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="12" height="12" rx="2" />
      <path d="M15.5 8.5V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v9A1.5 1.5 0 0 0 5 15.5h3.5" />
    </>
  ),
  hide: (
    <>
      <path d="M3 3l18 18" />
      <path d="M10.6 5.1A9.7 9.7 0 0 1 12 5c5 0 8.5 4.5 9.5 7-.4 1-1.2 2.3-2.3 3.5M6.6 6.6C4.6 8 3.1 10 2.5 12c1 2.5 4.5 7 9.5 7 1.9 0 3.6-.6 5-1.6" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </>
  ),
  shelf: (
    <>
      <path d="M3 11h18M3 21h18" />
      <rect x="5" y="4" width="4" height="7" rx="1" />
      <rect x="12" y="6" width="5" height="5" rx="1" />
      <rect x="6" y="15" width="5" height="6" rx="1" />
      <rect x="14" y="14" width="4" height="7" rx="1" />
    </>
  ),
  share: (
    <>
      <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" />
      <path d="M8 11H6.5A1.5 1.5 0 0 0 5 12.5v7A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H16" />
    </>
  ),
  download: <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />,
  upload: <path d="M12 15.5V4.5M7 9l5-5 5 5M5 20h14" />,
  sync: <path d="M4.4 9.5a8 8 0 0 1 15.2 0M20 4.5v5h-5M19.6 14.5a8 8 0 0 1-15.2 0M4 19.5v-5h5" />,
  droplet: <path d="M12 3c-3 4-6 7.5-6 11.5a6 6 0 0 0 12 0C18 10.5 15 7 12 3z" />,
  thermometer: (
    <>
      <path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z" />
      <path d="M12 9v8" />
    </>
  ),
  note: (
    <>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M9 11h7M9 15h7M9 7h3" />
    </>
  ),
  flask: (
    <>
      <path d="M9 3h6" />
      <path d="M10 3v14a2 2 0 0 0 4 0V3" />
      <path d="M10 12h4" />
    </>
  ),
  nutrient: (
    <>
      <path d="M7 3h10" />
      <path d="M7.5 3L7 6v13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V6l-.5-3" />
      <path d="M12 10.5v6M9 13.5h6" />
    </>
  ),
  yeast: (
    <>
      <circle cx="9.5" cy="9.5" r="5" />
      <circle cx="17" cy="15.5" r="3" />
      <circle cx="9" cy="19" r="2" />
    </>
  ),
  rack: (
    <>
      <path d="M8 21V8a4 4 0 0 1 8 0v2" />
      <path d="M16 10c0 4 3 5 3 8v3" />
      <path d="M6.5 21h3" />
    </>
  ),
  glass: (
    <>
      <path d="M7 3h10l-1 7a4 4 0 0 1-8 0z" />
      <path d="M12 14v6M8.5 21h7" />
    </>
  ),
  flag: <path d="M6 21V4M6 5h11l-2.5 4 2.5 4H6" />,
  bell: (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  archive: (
    <>
      <rect x="3" y="4" width="18" height="5" rx="1.5" />
      <path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9" />
      <path d="M10 13h4" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
  calculator: (
    <>
      <rect x="5" y="2.5" width="14" height="19" rx="2.5" />
      <rect x="8" y="5.5" width="8" height="4" rx="1" />
      <path d="M8.5 13.5h.01M12 13.5h.01M15.5 13.5h.01M8.5 17.5h.01M12 17.5h.01M15.5 17.5h.01" />
    </>
  ),
  honey: (
    <>
      <rect x="7" y="3" width="10" height="3" rx="1" />
      <path d="M7.5 6h9c1.5 1 2.5 2.5 2.5 4.5V18a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-7.5C5 8.5 6 7 7.5 6z" />
      <polygon points="12,11 14.2,12.25 14.2,14.75 12,16 9.8,14.75 9.8,12.25" />
    </>
  ),
  gift: (
    <>
      <rect x="4" y="11" width="16" height="9.5" rx="1.5" />
      <path d="M3 7.5h18V11H3zM12 7.5v13" />
      <path d="M12 7.5c-1-4-6-4.5-5.5-1.8.3 1.3 2.5 1.8 5.5 1.8zM12 7.5c1-4 6-4.5 5.5-1.8-.3 1.3-2.5 1.8-5.5 1.8z" />
    </>
  ),
  trophy: (
    <>
      <path d="M8 4h8v5.5a4 4 0 0 1-8 0z" />
      <path d="M8 5.5H4.5c0 3.5 1.2 5 3.7 5M16 5.5h3.5c0 3.5-1.2 5-3.7 5" />
      <path d="M12 13.5V17M9 20.5h6M10 17h4v3.5h-4z" />
    </>
  ),
  chart: <path d="M5 20v-8M12 20V4M19 20v-5" />,
  people: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M16 14.1c2.9.4 5 2.8 5 5.9" />
    </>
  ),
  // Vessels (the carboy is `batches`)
  'vessel-bucket': (
    <>
      <rect x="3.5" y="5.5" width="17" height="2.5" rx="0.8" />
      <path d="M5 8l1.3 11.3A2 2 0 0 0 8.3 21h7.4a2 2 0 0 0 2-1.7L19 8" />
      <path d="M12 5.5V4" />
      <rect x="10.8" y="1.5" width="2.4" height="2.5" rx="0.8" />
      <path d="M6 13h12" />
    </>
  ),
  'vessel-jar': (
    <>
      <rect x="7" y="4.5" width="10" height="3" rx="0.8" />
      <path d="M8 7.5v1C6.2 9 5.5 10 5.5 11.5V19a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-7.5c0-1.5-.7-2.5-2.5-3v-1" />
      <path d="M12 4.5V2.5" />
      <path d="M5.5 14h13" />
    </>
  ),
  'vessel-keg': (
    <>
      <rect x="6" y="2.5" width="12" height="4.5" rx="1.5" />
      <path d="M9.5 4.75h5" />
      <path d="M6.5 7v11h11V7" />
      <rect x="5.5" y="18" width="13" height="3.5" rx="1.2" />
      <path d="M6.5 12.5h11" />
    </>
  ),
  'vessel-barrel': (
    <>
      <path d="M8 3h8c2.2 3.5 2.2 14.5 0 18H8C5.8 17.5 5.8 6.5 8 3z" />
      <path d="M6.6 7h10.8M6.6 17h10.8" />
      <path d="M12 3v18" />
    </>
  ),
  'vessel-tank': (
    <>
      <path d="M6 7h12v7l-4.2 4h-3.6L6 14z" />
      <path d="M5.5 7C8 4.6 16 4.6 18.5 7" />
      <path d="M12 4.6V2.5" />
      <path d="M7 13.2L5 21.5M17 13.2l2 8.3M12 18v3.5" />
    </>
  ),
  // Gear
  'gear-hydrometer': (
    <>
      <path d="M12 2.5v9" />
      <path d="M12 11.5c-2 0-2.8 1.6-2.8 3.5v3a2.8 2.8 0 0 0 5.6 0v-3c0-1.9-.8-3.5-2.8-3.5z" />
      <path d="M10.6 5h2.8M10.6 8h2.8" />
    </>
  ),
  'gear-thermometer': (
    <>
      <path d="M10 14.5V4.5a2 2 0 0 1 4 0v10a3.5 3.5 0 1 1-4 0z" />
      <path d="M12 9v7.5" />
      <path d="M15.5 6H17M15.5 9H17" />
    </>
  ),
  'gear-refractometer': (
    <>
      <rect x="2.5" y="9.5" width="19" height="5" rx="2.5" />
      <path d="M6.5 9.5V8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5" />
      <circle cx="18" cy="12" r="1" />
    </>
  ),
  'gear-ph': (
    <>
      <rect x="7" y="2.5" width="10" height="11" rx="2" />
      <path d="M10 6.5h4" />
      <path d="M10.5 13.5v6a1.5 1.5 0 0 0 3 0v-6" />
      <path d="M10.5 10h3" />
    </>
  ),
  'gear-scale': (
    <>
      <path d="M4 20h16l-1.5-8h-13z" />
      <path d="M7 12V9h10v3" />
      <rect x="9.5" y="15" width="5" height="2.5" rx="0.6" />
      <path d="M8 6h8" />
    </>
  ),
  'gear-siphon': (
    <>
      <path d="M8 21V7a4 4 0 0 1 8 0" />
      <path d="M16 7v4" />
      <path d="M5.5 21h5" />
      <path d="M13.5 11h5v10" />
    </>
  ),
  'gear-tubing': (
    <>
      <path d="M4 18c0-5 4-6 8-6s8-1 8-6" />
      <path d="M4 18v3M20 6V3" />
      <rect x="2.5" y="17" width="3" height="2" rx="0.5" />
    </>
  ),
  'gear-airlock': (
    <>
      <path d="M10 21V14M14 21V14" />
      <path d="M8 14h8" />
      <path d="M9 14V7a3 3 0 0 1 6 0v7" />
      <path d="M12 4V2.5" />
      <path d="M9 9.5h6" />
    </>
  ),
  'gear-funnel': (
    <>
      <path d="M3.5 4.5h17L13.5 13v6.5l-3 1.5V13z" />
      <path d="M6 7.5h12" />
    </>
  ),
  'gear-spoon': (
    <>
      <ellipse cx="12" cy="6.5" rx="3.5" ry="4.5" />
      <path d="M12 11v10.5" />
    </>
  ),
  'gear-capper': (
    <>
      <path d="M4 5.5l8 3 8-3" />
      <path d="M12 8.5V14" />
      <rect x="9.5" y="14" width="5" height="3" rx="0.6" />
      <path d="M9 21h6l-1-4h-4z" />
    </>
  ),
  'gear-corker': (
    <>
      <rect x="9" y="2.5" width="6" height="6" rx="1" />
      <path d="M12 8.5v5" />
      <path d="M7 13.5h10l-1.5 3h-7z" />
      <path d="M10 16.5v5h4v-5" />
    </>
  ),
  'gear-thief': (
    <>
      <path d="M10 2.5h4" />
      <path d="M10.5 2.5V19a1.5 1.5 0 0 0 3 0V2.5" />
      <path d="M10.5 12h3" />
      <path d="M12 20.5v1" />
    </>
  ),
  'gear-spray': (
    <>
      <path d="M8.5 9h7v10.5a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5z" />
      <path d="M9.5 9V6h5v3" />
      <path d="M14.5 6.5H18l1.5 1.5" />
      <path d="M11 3h2v3h-2z" />
      <path d="M8.5 14h7" />
    </>
  ),
  'gear-brush': (
    <>
      <path d="M12 2.5v9" />
      <path d="M9 11.5h6v8a2.5 2.5 0 0 1-2.5 2.5h-1A2.5 2.5 0 0 1 9 19.5z" />
      <path d="M9 14.5h6M9 17.5h6" />
    </>
  ),
  'gear-timer': (
    <>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 13.5V9.5" />
      <path d="M10 2.5h4M12 2.5V6" />
      <path d="M18.5 6.5l1.5-1.5" />
    </>
  ),
  'gear-kettle': (
    <>
      <path d="M4.5 9h15v9.5a2.5 2.5 0 0 1-2.5 2.5H7a2.5 2.5 0 0 1-2.5-2.5z" />
      <path d="M2.5 11h2M19.5 11h2" />
      <path d="M6 9c0-2 2.7-3.5 6-3.5S18 7 18 9" />
      <path d="M12 5.5V4" />
    </>
  ),
  'gear-strainer': (
    <>
      <path d="M3.5 9h13a6.5 6.5 0 0 1-13 0z" />
      <path d="M16.5 9h5" />
      <path d="M7 12l1 1M10 12.5l1 1M13 12l1 1" />
    </>
  ),
  'gear-bottle': (
    <>
      <path d="M10.5 2.5h3" />
      <path d="M11 2.5v4.2C9.3 7.5 8.5 8.8 8.5 10.5V20a1.5 1.5 0 0 0 1.5 1.5h4a1.5 1.5 0 0 0 1.5-1.5v-9.5c0-1.7-.8-3-2.5-3.8V2.5" />
    </>
  ),
  'gear-wrench': (
    <>
      <path d="M14.5 3.5a4.5 4.5 0 0 0-4.2 6.1L3.5 16.4a1.8 1.8 0 0 0 2.6 2.6l6.8-6.8a4.5 4.5 0 0 0 6.1-4.2l-2.8 2.8-2.4-.6-.6-2.4z" />
    </>
  ),
  photos: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4.5 17.5l5-5 3.5 3.5 2.5-2.5 4 4" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.3l1.5-2.2h5.4L16.2 7h2.3A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
      <circle cx="12" cy="12.8" r="3.3" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2.2" />
      <path d="M10.7 18h2.6" />
    </>
  ),
  sparkle: <path d="M12 3l2 6.5L20.5 12 14 14l-2 7-2-7-6.5-2L10 9.5z" />,
  heart: <path d="M12 20.3l-1.3-1.2C6 14.9 3 12.1 3 8.7 3 6 5.1 4 7.7 4c1.5 0 3 .7 4.3 2.1C13.3 4.7 14.8 4 16.3 4 18.9 4 21 6 21 8.7c0 3.4-3 6.2-7.7 10.4z" />,
  star: <path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
