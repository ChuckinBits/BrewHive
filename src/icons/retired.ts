// Drawings no longer in the picker, kept for possible use later. Each is the same shape as a
// flavor in flavors.ts, so one can go back by moving it there.

import type { Flavor } from './flavors.ts';

/** The whole pomegranate, before it was drawn cut open (v0.3.5). */
export const POMEGRANATE_WHOLE: Flavor = {
  "id": "pomegranate",
  "label": "Pomegranate",
  "style": "Melomel",
  "color": "#C2273B",
  "strokeWidth": 2.0,
  "body": "<path d=\"M19 15l1-6 2 3 2-4 2 4 2-3 1 6z\" fill=\"#8E1A2B\"></path><circle cx=\"24\" cy=\"28\" r=\"14\" fill=\"#C2273B\"></circle><path d=\"M14 26a10 10 0 0 1 5-8\" fill=\"none\" stroke=\"#F4A3AC\" stroke-width=\"2.5\"></path>"
};
