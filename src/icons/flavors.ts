// Generated from the BrewHive icon canvas. Each body is the inner markup of a 48x48 SVG.
// The picker shows them in this order: Traditional (plain honey) first, then the rest A to Z.
export interface Flavor {
  id: string;
  label: string;
  /** Mead style this flavor usually implies. Empty for one that says nothing of the style, such as bubbles. */
  style: string;
  /** Default liquid color for carboys, books and bottles. */
  color: string;
  strokeWidth: number;
  body: string;
}

export const FLAVORS: Flavor[] = [
  {
    "id": "traditional",
    "label": "Traditional",
    "style": "Show mead",
    "color": "#E8A33A",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 6C18 15 12 21 12 29a12 12 0 0 0 24 0c0-8-6-14-12-23z\" fill=\"#F2A93B\"></path><path d=\"M18 30a6 6 0 0 0 4 5.5\" fill=\"none\" stroke=\"#FFF4DC\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "apple",
    "label": "Apple",
    "style": "Cyser",
    "color": "#D9B44A",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 15c-3-2-10-2.6-13 2.4C8 22.4 10 32 14 37.2c2.6 3.4 5.4 5.2 10 3.2 4.6 2 7.4.2 10-3.2 4-5.2 6-14.8 3-19.8C34 12.4 27 13 24 15z\" fill=\"#9BC53D\"></path><path d=\"M24 15c0-4 1.4-7 4-9\" fill=\"none\"></path><path d=\"M26 10.4c3-1.6 6-1.2 8 .6-2 2.4-5.2 3-8 1.2\" fill=\"#4CA35A\"></path><path d=\"M14 23a8 8 0 0 1 4-5\" fill=\"none\" stroke=\"#E4F2B8\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "apricot",
    "label": "Apricot",
    "style": "Melomel",
    "color": "#F2A847",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 16c-8-1.5-13 4.5-13 11.5S16.8 40 24 40s13-5.5 13-12.5S32 14.5 24 16z\" fill=\"#F6B03E\"></path><circle cx=\"30.5\" cy=\"30\" r=\"5\" fill=\"#EC7F3A\" stroke=\"none\"></circle><path d=\"M24 17c-2 6-2 14 .5 22\" fill=\"none\" stroke-width=\"1.6\"></path><path d=\"M24 16c-.5-3.5.5-6.5 3-8.5\" fill=\"none\"></path><path d=\"M26 11c3-2.6 7-2.6 9.5-.6-3 2.8-6.6 3-9.5.6z\" fill=\"#4CA35A\"></path><path d=\"M15 27a8 8 0 0 1 3.5-6.5\" fill=\"none\" stroke=\"#FFE2B0\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "blackberry",
    "label": "Blackberry",
    "style": "Melomel",
    "color": "#4A2A5E",
    "strokeWidth": 1.6,
    "body": "<path d=\"M24 15V7\" fill=\"none\" stroke-width=\"2\"></path><path d=\"M24 9c3-3 8-3 11 0-3 3-8 3-11 0z\" fill=\"#4CA35A\"></path><g fill=\"#3B2A55\"><circle cx=\"16\" cy=\"20\" r=\"4.6\"></circle><circle cx=\"24\" cy=\"19\" r=\"4.6\"></circle><circle cx=\"32\" cy=\"20\" r=\"4.6\"></circle><circle cx=\"16\" cy=\"27.5\" r=\"4.6\"></circle><circle cx=\"24\" cy=\"27\" r=\"4.6\"></circle><circle cx=\"32\" cy=\"27.5\" r=\"4.6\"></circle><circle cx=\"19.5\" cy=\"35\" r=\"4.6\"></circle><circle cx=\"28.5\" cy=\"35\" r=\"4.6\"></circle><circle cx=\"24\" cy=\"41\" r=\"3.8\"></circle></g><g fill=\"#B7A3E0\" stroke=\"none\"><circle cx=\"14.6\" cy=\"18.6\" r=\"1.1\"></circle><circle cx=\"22.6\" cy=\"17.6\" r=\"1.1\"></circle><circle cx=\"30.6\" cy=\"26.1\" r=\"1.1\"></circle><circle cx=\"18.1\" cy=\"33.6\" r=\"1.1\"></circle><circle cx=\"22.6\" cy=\"25.6\" r=\"1.1\"></circle></g>"
  },
  {
    "id": "blueberry",
    "label": "Blueberry",
    "style": "Melomel",
    "color": "#5B4B9A",
    "strokeWidth": 2.0,
    "body": "<circle cx=\"24\" cy=\"27\" r=\"15\" fill=\"#4A6FC2\"></circle><path d=\"M19 14l2.5 2.5L24 13l2.5 3.5L29 14l-1 4.5h-8z\" fill=\"#22335E\"></path><path d=\"M14 25a10 10 0 0 1 5-8\" fill=\"none\" stroke=\"#C9D7F5\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "bubbles",
    "label": "Bubbles",
    "style": "",
    "color": "#EFD27A",
    "strokeWidth": 2.0,
    "body": "<circle cx=\"18\" cy=\"31\" r=\"10\" fill=\"#FFFFFF\"></circle><path d=\"M12.5 30a6 6 0 0 1 4.5-5\" fill=\"none\" stroke=\"#C9D6DC\" stroke-width=\"2.2\"></path><circle cx=\"34\" cy=\"22\" r=\"6.5\" fill=\"#FFFFFF\"></circle><path d=\"M30.43 21.35a3.9 3.9 0 0 1 2.93-3.25\" fill=\"none\" stroke=\"#C9D6DC\" stroke-width=\"1.43\"></path><circle cx=\"20\" cy=\"11\" r=\"5\" fill=\"#FFFFFF\"></circle><path d=\"M17.25 10.5a3 3 0 0 1 2.25-2.5\" fill=\"none\" stroke=\"#C9D6DC\" stroke-width=\"1.2\"></path><circle cx=\"36\" cy=\"37\" r=\"4\" fill=\"#FFFFFF\"></circle><path d=\"M33.8 36.6a2.4 2.4 0 0 1 1.8-2\" fill=\"none\" stroke=\"#C9D6DC\" stroke-width=\"1.2\"></path><circle cx=\"33\" cy=\"8\" r=\"2.6\" fill=\"#FFFFFF\"></circle><path d=\"M31.57 7.74a1.56 1.56 0 0 1 1.17-1.3\" fill=\"none\" stroke=\"#C9D6DC\" stroke-width=\"1.2\"></path>"
  },
  {
    "id": "cherry",
    "label": "Cherry",
    "style": "Melomel",
    "color": "#B42335",
    "strokeWidth": 2.0,
    "body": "<path d=\"M15 27c2-9 7-16 14-20M32 27c-1-8-2-14-3-20\" fill=\"none\"></path><path d=\"M29 7c4-3 9-2 12 1-4 2.5-9 2.5-12-1z\" fill=\"#4CA35A\"></path><circle cx=\"15\" cy=\"34\" r=\"8\" fill=\"#B42335\"></circle><circle cx=\"32\" cy=\"34\" r=\"8\" fill=\"#B42335\"></circle><path d=\"M10.5 33a5 5 0 0 1 3-4M27.5 33a5 5 0 0 1 3-4\" fill=\"none\" stroke=\"#F4A3AC\" stroke-width=\"2.2\"></path>"
  },
  {
    "id": "chili",
    "label": "Chili",
    "style": "Capsicumel",
    "color": "#D7462E",
    "strokeWidth": 2.0,
    "body": "<path d=\"M12 14c6 0 10 3 11.5 8.5 1.8 6.5 6.5 11 15 14-1.5 3.5-7 5.5-13.5 3.5C17 37.5 11.5 31 10 23.5c-.8-4-.3-7.3 2-9.5z\" fill=\"#D7262E\"></path><path d=\"M14 13c-1-3 0-6 3-8\" fill=\"none\" stroke=\"#4A6B2E\" stroke-width=\"3\"></path><path d=\"M9.5 16c1-3.5 6-4.5 9.5-2 1 2.5-2 4.5-5.5 4-2 0-3.5-.8-4-2z\" fill=\"#4CA35A\"></path><path d=\"M14.5 21c.5 5 3.5 10 8.5 13\" fill=\"none\" stroke=\"#F7A1A1\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "chocolate",
    "label": "Chocolate",
    "style": "Metheglin",
    "color": "#4E2F1C",
    "strokeWidth": 2.0,
    "body": "<g transform=\"rotate(-12 24 24)\"><rect x=\"10\" y=\"8\" width=\"28\" height=\"32\" rx=\"3\" fill=\"#5C3A21\"></rect><path d=\"M10 18.7h28M10 29.3h28M19.3 8v32M28.6 8v32\" fill=\"none\" stroke=\"#3B2416\" stroke-width=\"1.5\"></path><path d=\"M13 12h3\" fill=\"none\" stroke=\"#9A6A48\" stroke-width=\"1.5\"></path></g>"
  },
  {
    "id": "cinnamon",
    "label": "Cinnamon",
    "style": "Metheglin",
    "color": "#B5672F",
    "strokeWidth": 2.0,
    "body": "<g transform=\"rotate(-35 24 24)\"><rect x=\"7\" y=\"16\" width=\"34\" height=\"7\" rx=\"3.5\" fill=\"#A0522D\"></rect><path d=\"M37.5 16a3.5 3.5 0 0 1 0 7\" fill=\"#6E3518\"></path><rect x=\"7\" y=\"25\" width=\"34\" height=\"7\" rx=\"3.5\" fill=\"#B8693A\"></rect><path d=\"M37.5 25a3.5 3.5 0 0 1 0 7\" fill=\"#7A3E1F\"></path></g>"
  },
  {
    "id": "coffee",
    "label": "Coffee",
    "style": "Metheglin",
    "color": "#5A3A22",
    "strokeWidth": 2.0,
    "body": "<g transform=\"rotate(30 24 24)\"><ellipse cx=\"24\" cy=\"24\" rx=\"12\" ry=\"17\" fill=\"#6F4E37\"></ellipse><path d=\"M24 8c-5 6 5 13 0 32\" fill=\"none\" stroke=\"#2A1F14\" stroke-width=\"2.2\"></path><path d=\"M16 18a9 9 0 0 1 3-6\" fill=\"none\" stroke=\"#B08968\" stroke-width=\"2.2\"></path></g>"
  },
  {
    "id": "cranberry",
    "label": "Cranberry",
    "style": "Melomel",
    "color": "#B81A33",
    "strokeWidth": 2.0,
    "body": "<path d=\"M31 5C28 9 25.5 13 24 18M24 18L17 21M24 18L31 19M24 18v11\" fill=\"none\" stroke=\"#4A6B2E\" stroke-width=\"2\"></path><path d=\"M28.5 9.5c1.5-4.5 5.5-7 10-6.5-1 4.5-5 7.5-10 6.5z\" fill=\"#4CA35A\"></path><circle cx=\"16\" cy=\"28\" r=\"7.5\" fill=\"#A3122B\"></circle><circle cx=\"32\" cy=\"26\" r=\"7.5\" fill=\"#A3122B\"></circle><circle cx=\"24\" cy=\"36\" r=\"7.5\" fill=\"#B81A33\"></circle><path d=\"M12 27a4.5 4.5 0 0 1 3-4M28 25a4.5 4.5 0 0 1 3-4M20 35a4.5 4.5 0 0 1 3-4\" fill=\"none\" stroke=\"#F4A3AC\" stroke-width=\"2\"></path>"
  },
  {
    "id": "elderflower",
    "label": "Elderflower",
    "style": "Metheglin",
    "color": "#EFE3A0",
    "strokeWidth": 1.5,
    "body": "<path d=\"M24 45V30M24 38L10.5 21M24 38l13.5-17M24 33V12\" fill=\"none\"></path><path d=\"M24 43c4-5 9-5 12-3-3 4-8 5.5-12 3z\" fill=\"#4CA35A\"></path><g transform=\"translate(10.5 19) scale(1)\"><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(0)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(72)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(144)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(216)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(288)\" fill=\"#FFF8E6\"></circle><circle r=\"2.1\" fill=\"#F2C230\"></circle></g><g transform=\"translate(37.5 19) scale(1)\"><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(0)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(72)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(144)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(216)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(288)\" fill=\"#FFF8E6\"></circle><circle r=\"2.1\" fill=\"#F2C230\"></circle></g><g transform=\"translate(24 24.5) scale(1)\"><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(0)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(72)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(144)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(216)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(288)\" fill=\"#FFF8E6\"></circle><circle r=\"2.1\" fill=\"#F2C230\"></circle></g><g transform=\"translate(17.3 9.5) scale(1)\"><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(0)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(72)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(144)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(216)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(288)\" fill=\"#FFF8E6\"></circle><circle r=\"2.1\" fill=\"#F2C230\"></circle></g><g transform=\"translate(30.7 9.5) scale(1)\"><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(0)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(72)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(144)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(216)\" fill=\"#FFF8E6\"></circle><circle cx=\"0\" cy=\"-3.9\" r=\"3\" transform=\"rotate(288)\" fill=\"#FFF8E6\"></circle><circle r=\"2.1\" fill=\"#F2C230\"></circle></g>"
  },
  {
    "id": "ginger",
    "label": "Ginger",
    "style": "Metheglin",
    "color": "#E3B76A",
    "strokeWidth": 2.0,
    "body": "<path d=\"M7 30c0-4 4-6 8-5 1-4 5-6 9-4 3-3 8-2 10 2 4 0 7 4 5 7-1 3-5 4-8 3-3 3-8 3-11 0-4 2-10 1-13-3z\" fill=\"#E3B76A\"></path><path d=\"M15 25c1 2 1 4 0 6M24 21c1 2 1 5 0 7M34 23c-1 2-1 4 0 6\" fill=\"none\" stroke=\"#A97B32\" stroke-width=\"1.5\"></path>"
  },
  {
    "id": "grain",
    "label": "Grain",
    "style": "Braggot",
    "color": "#C77A12",
    "strokeWidth": 1.8,
    "body": "<path d=\"M24 45V13\" fill=\"none\"></path><path transform=\"translate(18.3 34) rotate(-38)\" d=\"M0 5.2c-3.6-2.6-3.6-7.4 0-10.4 3.6 3 3.6 7.8 0 10.4z\" fill=\"#E0A93F\"></path><path transform=\"translate(29.7 34) rotate(38)\" d=\"M0 5.2c-3.6-2.6-3.6-7.4 0-10.4 3.6 3 3.6 7.8 0 10.4z\" fill=\"#E0A93F\"></path><path transform=\"translate(18.3 26.5) rotate(-38)\" d=\"M0 5.2c-3.6-2.6-3.6-7.4 0-10.4 3.6 3 3.6 7.8 0 10.4z\" fill=\"#E0A93F\"></path><path transform=\"translate(29.7 26.5) rotate(38)\" d=\"M0 5.2c-3.6-2.6-3.6-7.4 0-10.4 3.6 3 3.6 7.8 0 10.4z\" fill=\"#E0A93F\"></path><path transform=\"translate(18.3 19) rotate(-38)\" d=\"M0 5.2c-3.6-2.6-3.6-7.4 0-10.4 3.6 3 3.6 7.8 0 10.4z\" fill=\"#E0A93F\"></path><path transform=\"translate(29.7 19) rotate(38)\" d=\"M0 5.2c-3.6-2.6-3.6-7.4 0-10.4 3.6 3 3.6 7.8 0 10.4z\" fill=\"#E0A93F\"></path><path transform=\"translate(24 9.5) rotate(0)\" d=\"M0 5.2c-3.6-2.6-3.6-7.4 0-10.4 3.6 3 3.6 7.8 0 10.4z\" fill=\"#E0A93F\"></path><path d=\"M24 4.2V2M15.7 13.1l-2.3-5M32.3 13.1l2.3-5\" fill=\"none\" stroke-width=\"1.6\"></path>"
  },
  {
    "id": "grape",
    "label": "Grape",
    "style": "Pyment",
    "color": "#7B3F8E",
    "strokeWidth": 1.6,
    "body": "<path d=\"M24 13V6\" fill=\"none\" stroke-width=\"2\"></path><path d=\"M24 9c3-4 9-4 12-1-3 4-9 4-12 1z\" fill=\"#4CA35A\"></path><g fill=\"#7B4BA6\"><circle cx=\"15\" cy=\"18\" r=\"5\"></circle><circle cx=\"24\" cy=\"18\" r=\"5\"></circle><circle cx=\"33\" cy=\"18\" r=\"5\"></circle><circle cx=\"19.5\" cy=\"26\" r=\"5\"></circle><circle cx=\"28.5\" cy=\"26\" r=\"5\"></circle><circle cx=\"24\" cy=\"34\" r=\"5\"></circle></g><g fill=\"#D7C2EE\" stroke=\"none\"><circle cx=\"13.5\" cy=\"16.5\" r=\"1.2\"></circle><circle cx=\"22.5\" cy=\"16.5\" r=\"1.2\"></circle><circle cx=\"18\" cy=\"24.5\" r=\"1.2\"></circle><circle cx=\"22.5\" cy=\"32.5\" r=\"1.2\"></circle></g>"
  },
  {
    "id": "guava",
    "label": "Guava",
    "style": "Melomel",
    "color": "#EE8C8E",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 9.5c-6.5 0-10 4.5-12 9-1.6 3.4-4 5.4-4 10.5 0 7.6 7 12.5 16 12.5s16-4.9 16-12.5c0-5.1-2.4-7.1-4-10.5-2-4.5-5.5-9-12-9z\" fill=\"#8CC04A\"></path><path d=\"M24 13.2c-4.8 0-7.6 3.4-9 6.8-1.2 2.6-3 4-3 7.8 0 5.6 5.3 9.4 12 9.4s12-3.8 12-9.4c0-3.8-1.8-5.2-3-7.8-1.4-3.4-4.2-6.8-9-6.8z\" fill=\"#F27C8A\" stroke=\"none\"></path><ellipse cx=\"24\" cy=\"28\" rx=\"5\" ry=\"4.5\" fill=\"#F9B2B8\" stroke=\"none\"></ellipse><g fill=\"#FFE6B0\" stroke=\"none\"><circle cx=\"24.0\" cy=\"21.2\" r=\"1.1\"></circle><circle cx=\"30.2\" cy=\"24.6\" r=\"1.1\"></circle><circle cx=\"30.2\" cy=\"31.4\" r=\"1.1\"></circle><circle cx=\"24.0\" cy=\"34.8\" r=\"1.1\"></circle><circle cx=\"17.8\" cy=\"31.4\" r=\"1.1\"></circle><circle cx=\"17.8\" cy=\"24.6\" r=\"1.1\"></circle></g><path d=\"M24 9.5V6\" fill=\"none\"></path>"
  },
  {
    "id": "hibiscus",
    "label": "Hibiscus",
    "style": "Metheglin",
    "color": "#D8344A",
    "strokeWidth": 2.0,
    "body": "<g fill=\"#E5484D\"><circle cx=\"24\" cy=\"14\" r=\"8.5\"></circle><circle cx=\"33.5\" cy=\"21\" r=\"8.5\"></circle><circle cx=\"30\" cy=\"32.5\" r=\"8.5\"></circle><circle cx=\"18\" cy=\"32.5\" r=\"8.5\"></circle><circle cx=\"14.5\" cy=\"21\" r=\"8.5\"></circle></g><circle cx=\"24\" cy=\"24\" r=\"6\" fill=\"#A3122B\" stroke=\"none\"></circle><path d=\"M24 24l7-8\" fill=\"none\"></path><circle cx=\"31\" cy=\"16\" r=\"1.8\" fill=\"#F2C94C\"></circle>"
  },
  {
    "id": "hops",
    "label": "Hops",
    "style": "Metheglin",
    "color": "#D8C24A",
    "strokeWidth": 2.0,
    "body": "<defs><clipPath id=\"hops-clip\"><path d=\"M24 9c8 4 12 11 12 18s-5 13-12 16c-7-3-12-9-12-16s4-14 12-18z\"></path></clipPath></defs><path d=\"M24 9c0-2 1-4 3-5\" fill=\"none\"></path><path d=\"M26.5 5.5c3-3.5 8.5-3.5 12 0-3.5 3.5-9 3.5-12 0z\" fill=\"#4CA35A\"></path><path d=\"M24 9c8 4 12 11 12 18s-5 13-12 16c-7-3-12-9-12-16s4-14 12-18z\" fill=\"#7FB43F\" stroke=\"none\"></path><g stroke-width=\"1.5\" clip-path=\"url(#hops-clip)\"><path d=\"M18 29.5C18 37.95 22.5 40.55 24 42.5C25.5 40.55 30 37.95 30 29.5Q24 26.5 18 29.5z\" fill=\"#7FB43F\"></path><path d=\"M24 31V39.5\" fill=\"none\" stroke=\"#5E8C2E\" stroke-width=\"1\"></path><path d=\"M12.5 23C12.5 32.1 17 34.9 18.5 37C20 34.9 24.5 32.1 24.5 23Q18.5 20 12.5 23z\" fill=\"#8BC34A\"></path><path d=\"M18.5 24.5V34\" fill=\"none\" stroke=\"#5E8C2E\" stroke-width=\"1\"></path><path d=\"M23.5 23C23.5 32.1 28 34.9 29.5 37C31 34.9 35.5 32.1 35.5 23Q29.5 20 23.5 23z\" fill=\"#8BC34A\"></path><path d=\"M29.5 24.5V34\" fill=\"none\" stroke=\"#5E8C2E\" stroke-width=\"1\"></path><path d=\"M7.5 17C7.5 26.1 12 28.9 13.5 31C15 28.9 19.5 26.1 19.5 17Q13.5 14 7.5 17z\" fill=\"#97CB55\"></path><path d=\"M13.5 18.5V28\" fill=\"none\" stroke=\"#5E8C2E\" stroke-width=\"1\"></path><path d=\"M18 17C18 26.1 22.5 28.9 24 31C25.5 28.9 30 26.1 30 17Q24 14 18 17z\" fill=\"#97CB55\"></path><path d=\"M24 18.5V28\" fill=\"none\" stroke=\"#5E8C2E\" stroke-width=\"1\"></path><path d=\"M28.5 17C28.5 26.1 33 28.9 34.5 31C36 28.9 40.5 26.1 40.5 17Q34.5 14 28.5 17z\" fill=\"#97CB55\"></path><path d=\"M34.5 18.5V28\" fill=\"none\" stroke=\"#5E8C2E\" stroke-width=\"1\"></path><path d=\"M12.5 11.5C12.5 19.95 17 22.55 18.5 24.5C20 22.55 24.5 19.95 24.5 11.5Q18.5 8.5 12.5 11.5z\" fill=\"#A3D262\"></path><path d=\"M18.5 13V21.5\" fill=\"none\" stroke=\"#5E8C2E\" stroke-width=\"1\"></path><path d=\"M23.5 11.5C23.5 19.95 28 22.55 29.5 24.5C31 22.55 35.5 19.95 35.5 11.5Q29.5 8.5 23.5 11.5z\" fill=\"#A3D262\"></path><path d=\"M29.5 13V21.5\" fill=\"none\" stroke=\"#5E8C2E\" stroke-width=\"1\"></path><path d=\"M18 6C18 13.8 22.5 16.2 24 18C25.5 16.2 30 13.8 30 6Q24 3 18 6z\" fill=\"#AFD970\"></path><path d=\"M24 7.5V15\" fill=\"none\" stroke=\"#5E8C2E\" stroke-width=\"1\"></path></g><path d=\"M24 9c8 4 12 11 12 18s-5 13-12 16c-7-3-12-9-12-16s4-14 12-18z\" fill=\"none\"></path>"
  },
  {
    "id": "kiwi",
    "label": "Kiwi",
    "style": "Melomel",
    "color": "#B9CC5E",
    "strokeWidth": 2.0,
    "body": "<ellipse cx=\"24\" cy=\"24\" rx=\"17\" ry=\"15\" fill=\"#8A6A3E\"></ellipse><ellipse cx=\"24\" cy=\"24\" rx=\"14\" ry=\"12\" fill=\"#86C440\" stroke=\"none\"></ellipse><ellipse cx=\"24\" cy=\"24\" rx=\"5\" ry=\"3.6\" fill=\"#EEF3C8\" stroke=\"none\"></ellipse><g fill=\"#2A1F14\" stroke=\"none\"><ellipse cx=\"24\" cy=\"17.6\" rx=\".7\" ry=\"1.2\"></ellipse><ellipse cx=\"31\" cy=\"20.5\" rx=\"1.2\" ry=\".7\" transform=\"rotate(-25 31 20.5)\"></ellipse><ellipse cx=\"31\" cy=\"27.5\" rx=\"1.2\" ry=\".7\" transform=\"rotate(25 31 27.5)\"></ellipse><ellipse cx=\"24\" cy=\"30.4\" rx=\".7\" ry=\"1.2\"></ellipse><ellipse cx=\"17\" cy=\"27.5\" rx=\"1.2\" ry=\".7\" transform=\"rotate(-25 17 27.5)\"></ellipse><ellipse cx=\"17\" cy=\"20.5\" rx=\"1.2\" ry=\".7\" transform=\"rotate(25 17 20.5)\"></ellipse></g>"
  },
  {
    "id": "lavender",
    "label": "Lavender",
    "style": "Metheglin",
    "color": "#B79CE0",
    "strokeWidth": 1.4,
    "body": "<path d=\"M24 44V14\" fill=\"none\" stroke=\"#4E7A3A\" stroke-width=\"2.2\"></path><path d=\"M24 38c-4-1-7-4-8-8 4 1 7 4 8 8zM24 38c4-1 7-4 8-8-4 1-7 4-8 8z\" fill=\"#6FA35A\"></path><g fill=\"#9B7EDE\"><ellipse cx=\"24\" cy=\"8\" rx=\"2.6\" ry=\"4\"></ellipse><ellipse cx=\"20.6\" cy=\"13\" rx=\"2.6\" ry=\"4\" transform=\"rotate(-25 20.6 13)\"></ellipse><ellipse cx=\"27.4\" cy=\"13\" rx=\"2.6\" ry=\"4\" transform=\"rotate(25 27.4 13)\"></ellipse><ellipse cx=\"20.4\" cy=\"19.5\" rx=\"2.6\" ry=\"4\" transform=\"rotate(-25 20.4 19.5)\"></ellipse><ellipse cx=\"27.6\" cy=\"19.5\" rx=\"2.6\" ry=\"4\" transform=\"rotate(25 27.6 19.5)\"></ellipse><ellipse cx=\"20.6\" cy=\"26\" rx=\"2.4\" ry=\"3.6\" transform=\"rotate(-25 20.6 26)\"></ellipse><ellipse cx=\"27.4\" cy=\"26\" rx=\"2.4\" ry=\"3.6\" transform=\"rotate(25 27.4 26)\"></ellipse></g>"
  },
  {
    "id": "lemon",
    "label": "Lemon",
    "style": "Citrus melomel",
    "color": "#EFD45A",
    "strokeWidth": 2.0,
    "body": "<path d=\"M5 24c1-1 2-1.5 3-1.7C10 15 17 12 24 12s14 3 16 10.3c1 .2 2 .7 3 1.7-1 1-2 1.5-3 1.7C38 33 31 36 24 36S10 33 8 25.7c-1-.2-2-.7-3-1.7z\" fill=\"#F5D33B\"></path><path d=\"M14 22a10 10 0 0 1 6-5\" fill=\"none\" stroke=\"#FFF6C4\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "lime",
    "label": "Lime",
    "style": "Melomel",
    "color": "#C7D96E",
    "strokeWidth": 2.0,
    "body": "<path d=\"M6 26c0-8.5 6.5-14.5 15-14.5S36 17.5 36 26s-6.5 14.5-15 14.5S6 34.5 6 26z\" fill=\"#5FAE3C\"></path><path d=\"M36 26c1.2 0 2.2-.6 2.8-1.8\" fill=\"none\"></path><path d=\"M38.6 24.2c-.4-5.6 2-10 6.6-12.4 1.4 5.4-1.2 10.4-6.6 12.4z\" fill=\"#3E8E3A\"></path><path d=\"M12 23a10 10 0 0 1 6-5.5\" fill=\"none\" stroke=\"#CDEB9E\" stroke-width=\"2.5\"></path><g fill=\"#3E8E3A\" stroke=\"none\"><circle cx=\"26\" cy=\"32\" r=\".9\"></circle><circle cx=\"30\" cy=\"28\" r=\".9\"></circle><circle cx=\"20\" cy=\"34\" r=\".9\"></circle></g>"
  },
  {
    "id": "mango",
    "label": "Mango",
    "style": "Melomel",
    "color": "#FFB627",
    "strokeWidth": 2.0,
    "body": "<path d=\"M30 11l-2-4\" fill=\"none\"></path><path d=\"M14 31c-2-10 6-20 16-20 6 0 9 5 8 11-1 9-9 18-18 18-3 0-5-4-6-9z\" fill=\"#FFB627\"></path><path d=\"M30 11c2-4 6-6 10-5-2 4-6 6-10 5z\" fill=\"#4CA35A\"></path><path d=\"M18 30c0-6 4-11 9-13\" fill=\"none\" stroke=\"#FFE3A3\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "maple",
    "label": "Maple",
    "style": "Acerglyn",
    "color": "#C4722B",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 4L26.5 9.5L29 8.5L28 17L33.5 11.5L35 14.5L40.5 13L38.5 19.5L43 21L35 27L39.5 34L31 33.5L25 31.5L25 43H23L23 31.5L17 33.5L8.5 34L13 27L5 21L9.5 19.5L7.5 13L13 14.5L14.5 11.5L20 17L19 8.5L21.5 9.5Z\" fill=\"#D9542B\"></path><path d=\"M24 30V10M24 27L37 17.5M24 27L11 17.5M24 29.5L36 32.5M24 29.5L12 32.5\" fill=\"none\" stroke=\"#FFD2B8\" stroke-width=\"1.3\"></path>"
  },
  {
    "id": "orange",
    "label": "Orange",
    "style": "Citrus melomel",
    "color": "#F59E2B",
    "strokeWidth": 2.0,
    "body": "<circle cx=\"24\" cy=\"24\" r=\"17\" fill=\"#F59E2B\"></circle><circle cx=\"24\" cy=\"24\" r=\"13\" fill=\"#FFC56B\" stroke=\"none\"></circle><path d=\"M24 11.5v25M11.5 24h25M15.2 15.2l17.6 17.6M32.8 15.2L15.2 32.8\" fill=\"none\" stroke=\"#F59E2B\" stroke-width=\"1.6\"></path><circle cx=\"24\" cy=\"24\" r=\"1.8\" fill=\"#FFF4DC\" stroke=\"none\"></circle>"
  },
  {
    "id": "peach",
    "label": "Peach",
    "style": "Melomel",
    "color": "#F2A070",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 15c-9-2-15 5-15 13 0 8 7 14 15 14s15-6 15-14c0-8-6-15-15-13z\" fill=\"#F7A072\"></path><path d=\"M24 16c-3 7-3 15 0 25\" fill=\"none\" stroke-width=\"1.6\"></path><path d=\"M24 15c2-5 7-7 12-6-2 5-7 7-12 6z\" fill=\"#4CA35A\"></path><path d=\"M13 28a9 9 0 0 1 4-8\" fill=\"none\" stroke=\"#FFD9C2\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "pear",
    "label": "Pear",
    "style": "Melomel",
    "color": "#D5D36A",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 10c0-3 1-5 3-6\" fill=\"none\"></path><path d=\"M26 8c3-2 7-2 9 0-3 3-6 3-9 0z\" fill=\"#4CA35A\"></path><path d=\"M24 10c-3 0-4 3-4 7 0 3-6 6-6 14a10 10 0 0 0 20 0c0-8-6-11-6-14 0-4-1-7-4-7z\" fill=\"#C9D94A\"></path><path d=\"M18 31a7 7 0 0 1 3-6\" fill=\"none\" stroke=\"#F0F5C2\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "pineapple",
    "label": "Pineapple",
    "style": "Melomel",
    "color": "#F1CE4E",
    "strokeWidth": 2.0,
    "body": "<path d=\"M17 19l-4-12 7 6 4-9 4 9 7-6-4 12z\" fill=\"#4CA35A\"></path><ellipse cx=\"24\" cy=\"31\" rx=\"10\" ry=\"13\" fill=\"#F5C542\"></ellipse><path d=\"M17 22l14 17M15 29l10 13M23 18l10 13M31 22L17 39M33 29L23 42M25 18L15 31\" fill=\"none\" stroke=\"#B07A12\" stroke-width=\"1.4\"></path>"
  },
  {
    "id": "plum",
    "label": "Plum",
    "style": "Melomel",
    "color": "#7A2E6B",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 13c0-3 1-6 4-8\" fill=\"none\"></path><path d=\"M27 8c3-3 8-3 10 0-3 3-7 3-10 0z\" fill=\"#4CA35A\"></path><circle cx=\"24\" cy=\"28\" r=\"14\" fill=\"#7A2E6B\"></circle><path d=\"M24 14c-3 6-3 18 0 28\" fill=\"none\" stroke-width=\"1.6\"></path><path d=\"M14 26a10 10 0 0 1 5-8\" fill=\"none\" stroke=\"#D5A2CB\" stroke-width=\"2.5\"></path>"
  },
  {
    "id": "pomegranate",
    "label": "Pomegranate",
    "style": "Melomel",
    "color": "#C2273B",
    "strokeWidth": 2.0,
    "body": "<path d=\"M17 16.5l1-11 3.4 4.6 2.6-6.6 2.6 6.6 3.4-4.6 1 11z\" fill=\"#8E1A2B\"></path><circle cx=\"24\" cy=\"30\" r=\"15.5\" fill=\"#C2273B\"></circle><circle cx=\"24\" cy=\"30\" r=\"12.2\" fill=\"#F6D9C4\" stroke-width=\"1.4\"></circle><path d=\"M24 18.400000000000002C22.6 26 25.4 34 24 41.6M12.4 30C20 31.4 28 28.6 35.6 30\" fill=\"none\" stroke=\"#E2B49A\" stroke-width=\"1.3\"></path><g fill=\"#C8102E\" stroke=\"#7A0E1E\" stroke-width=\".6\"><circle cx=\"20.8\" cy=\"26.8\" r=\"1.75\"></circle><circle cx=\"17.4\" cy=\"27.2\" r=\"1.75\"></circle><circle cx=\"21.2\" cy=\"23.4\" r=\"1.75\"></circle><circle cx=\"17.6\" cy=\"23.6\" r=\"1.75\"></circle><circle cx=\"14.6\" cy=\"26.4\" r=\"1.75\"></circle><circle cx=\"20.4\" cy=\"20.6\" r=\"1.75\"></circle><circle cx=\"20.8\" cy=\"33.2\" r=\"1.75\"></circle><circle cx=\"17.4\" cy=\"32.8\" r=\"1.75\"></circle><circle cx=\"21.2\" cy=\"36.6\" r=\"1.75\"></circle><circle cx=\"17.6\" cy=\"36.4\" r=\"1.75\"></circle><circle cx=\"14.6\" cy=\"33.6\" r=\"1.75\"></circle><circle cx=\"20.4\" cy=\"39.4\" r=\"1.75\"></circle><circle cx=\"27.2\" cy=\"26.8\" r=\"1.75\"></circle><circle cx=\"30.6\" cy=\"27.2\" r=\"1.75\"></circle><circle cx=\"26.8\" cy=\"23.4\" r=\"1.75\"></circle><circle cx=\"30.4\" cy=\"23.6\" r=\"1.75\"></circle><circle cx=\"33.4\" cy=\"26.4\" r=\"1.75\"></circle><circle cx=\"27.6\" cy=\"20.6\" r=\"1.75\"></circle><circle cx=\"27.2\" cy=\"33.2\" r=\"1.75\"></circle><circle cx=\"30.6\" cy=\"32.8\" r=\"1.75\"></circle><circle cx=\"26.8\" cy=\"36.6\" r=\"1.75\"></circle><circle cx=\"30.4\" cy=\"36.4\" r=\"1.75\"></circle><circle cx=\"33.4\" cy=\"33.6\" r=\"1.75\"></circle><circle cx=\"27.6\" cy=\"39.4\" r=\"1.75\"></circle></g><g fill=\"#FF9AA8\" stroke=\"none\"><circle cx=\"20.2\" cy=\"26.2\" r=\".55\"></circle><circle cx=\"16.8\" cy=\"26.6\" r=\".55\"></circle><circle cx=\"20.6\" cy=\"22.8\" r=\".55\"></circle><circle cx=\"17.1\" cy=\"23.1\" r=\".55\"></circle><circle cx=\"14.0\" cy=\"25.8\" r=\".55\"></circle><circle cx=\"19.8\" cy=\"20.1\" r=\".55\"></circle><circle cx=\"20.2\" cy=\"32.7\" r=\".55\"></circle><circle cx=\"16.8\" cy=\"32.2\" r=\".55\"></circle><circle cx=\"20.6\" cy=\"36.1\" r=\".55\"></circle><circle cx=\"17.1\" cy=\"35.9\" r=\".55\"></circle><circle cx=\"14.0\" cy=\"33.1\" r=\".55\"></circle><circle cx=\"19.8\" cy=\"38.9\" r=\".55\"></circle><circle cx=\"26.6\" cy=\"26.2\" r=\".55\"></circle><circle cx=\"30.1\" cy=\"26.6\" r=\".55\"></circle><circle cx=\"26.2\" cy=\"22.8\" r=\".55\"></circle><circle cx=\"29.8\" cy=\"23.1\" r=\".55\"></circle><circle cx=\"32.9\" cy=\"25.8\" r=\".55\"></circle><circle cx=\"27.1\" cy=\"20.1\" r=\".55\"></circle><circle cx=\"26.6\" cy=\"32.7\" r=\".55\"></circle><circle cx=\"30.1\" cy=\"32.2\" r=\".55\"></circle><circle cx=\"26.2\" cy=\"36.1\" r=\".55\"></circle><circle cx=\"29.8\" cy=\"35.9\" r=\".55\"></circle><circle cx=\"32.9\" cy=\"33.1\" r=\".55\"></circle><circle cx=\"27.1\" cy=\"38.9\" r=\".55\"></circle></g>"
  },
  {
    "id": "pumpkin",
    "label": "Pumpkin",
    "style": "Spiced melomel",
    "color": "#E07A1F",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 16c0-4 1-7 4-9\" fill=\"none\" stroke=\"#4A6B2E\" stroke-width=\"3\"></path><ellipse cx=\"15\" cy=\"29\" rx=\"9\" ry=\"12\" fill=\"#E07A1F\"></ellipse><ellipse cx=\"33\" cy=\"29\" rx=\"9\" ry=\"12\" fill=\"#E07A1F\"></ellipse><ellipse cx=\"24\" cy=\"29\" rx=\"8\" ry=\"13\" fill=\"#F08A24\"></ellipse><path d=\"M28 9c3-2 6-1 7 1\" fill=\"none\" stroke=\"#4A6B2E\" stroke-width=\"1.6\"></path>"
  },
  {
    "id": "raspberry",
    "label": "Raspberry",
    "style": "Melomel",
    "color": "#D6336C",
    "strokeWidth": 1.6,
    "body": "<path d=\"M15 16c2-3 6-4 9-2 3-2 7-1 9 2-3 1.5-6 1.5-9 .5-3 1-6 1-9-.5z\" fill=\"#4CA35A\"></path><g fill=\"#D6336C\"><circle cx=\"16\" cy=\"21\" r=\"4.6\"></circle><circle cx=\"24\" cy=\"21\" r=\"4.6\"></circle><circle cx=\"32\" cy=\"21\" r=\"4.6\"></circle><circle cx=\"16.5\" cy=\"28.5\" r=\"4.6\"></circle><circle cx=\"24\" cy=\"28.5\" r=\"4.6\"></circle><circle cx=\"31.5\" cy=\"28.5\" r=\"4.6\"></circle><circle cx=\"20\" cy=\"35.5\" r=\"4.6\"></circle><circle cx=\"28\" cy=\"35.5\" r=\"4.6\"></circle><circle cx=\"24\" cy=\"41\" r=\"3.8\"></circle></g><g fill=\"#FFFFFF\" fill-opacity=\"0.75\" stroke=\"none\"><circle cx=\"14.6\" cy=\"19.6\" r=\"1\"></circle><circle cx=\"22.6\" cy=\"27.1\" r=\"1\"></circle><circle cx=\"30.1\" cy=\"27.1\" r=\"1\"></circle><circle cx=\"18.6\" cy=\"34.1\" r=\"1\"></circle></g>"
  },
  {
    "id": "rose",
    "label": "Rose",
    "style": "Rhodomel",
    "color": "#E77FA3",
    "strokeWidth": 2.0,
    "body": "<path d=\"M22 36c-5-1-10 1-13 6 5 1 10-1 13-6zM26 36c5-1 10 1 13 6-5 1-10-1-13-6z\" fill=\"#4CA35A\"></path><g fill=\"#E0457B\"><circle cx=\"24\" cy=\"15\" r=\"8.5\"></circle><circle cx=\"33\" cy=\"21.5\" r=\"8.5\"></circle><circle cx=\"29.5\" cy=\"32\" r=\"8.5\"></circle><circle cx=\"18.5\" cy=\"32\" r=\"8.5\"></circle><circle cx=\"15\" cy=\"21.5\" r=\"8.5\"></circle></g><g fill=\"#C42F66\" stroke-width=\"1.6\"><circle cx=\"26.8\" cy=\"20.5\" r=\"5\"></circle><circle cx=\"28.6\" cy=\"26\" r=\"5\"></circle><circle cx=\"24\" cy=\"29.4\" r=\"5\"></circle><circle cx=\"19.4\" cy=\"26\" r=\"5\"></circle><circle cx=\"21.2\" cy=\"20.5\" r=\"5\"></circle></g><circle cx=\"24\" cy=\"24.5\" r=\"3.6\" fill=\"#8E1E4A\" stroke-width=\"1.6\"></circle><path d=\"M24 22.6a1.9 1.9 0 1 1-1.6 2.9\" fill=\"none\" stroke=\"#F7B5CF\" stroke-width=\"1.3\"></path>"
  },
  {
    "id": "snowflake",
    "label": "Snowflake",
    "style": "",
    "color": "#EFD27A",
    "strokeWidth": 2.0,
    "body": "<g stroke-width=\"5.6\"><g transform=\"rotate(0 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(60 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(120 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(180 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(240 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(300 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g></g><g stroke=\"#A9DDF2\" stroke-width=\"2.4\"><g transform=\"rotate(0 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(60 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(120 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(180 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(240 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g><g transform=\"rotate(300 24 24)\"><path d=\"M24 24V5M24 11.5l-5-4M24 11.5l5-4M24 17.5l-4-3.2M24 17.5l4-3.2\" fill=\"none\"></path></g></g>"
  },
  {
    "id": "spice-mix",
    "label": "Spice mix",
    "style": "Metheglin",
    "color": "#B8733E",
    "strokeWidth": 2.0,
    "body": "<g fill=\"#A0522A\" stroke-width=\"1.6\"><ellipse cx=\"18\" cy=\"10.4\" rx=\"3.6\" ry=\"7.4\" transform=\"rotate(0 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"10.4\" rx=\"3.6\" ry=\"7.4\" transform=\"rotate(45 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"10.4\" rx=\"3.6\" ry=\"7.4\" transform=\"rotate(90 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"10.4\" rx=\"3.6\" ry=\"7.4\" transform=\"rotate(135 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"10.4\" rx=\"3.6\" ry=\"7.4\" transform=\"rotate(180 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"10.4\" rx=\"3.6\" ry=\"7.4\" transform=\"rotate(225 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"10.4\" rx=\"3.6\" ry=\"7.4\" transform=\"rotate(270 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"10.4\" rx=\"3.6\" ry=\"7.4\" transform=\"rotate(315 18 18)\"></ellipse></g><circle cx=\"18\" cy=\"18\" r=\"3.2\" fill=\"#7A3A1C\"></circle><g fill=\"#F2CC92\" stroke=\"none\"><ellipse cx=\"18\" cy=\"9\" rx=\"1.3\" ry=\"2.4\" transform=\"rotate(0 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"9\" rx=\"1.3\" ry=\"2.4\" transform=\"rotate(45 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"9\" rx=\"1.3\" ry=\"2.4\" transform=\"rotate(90 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"9\" rx=\"1.3\" ry=\"2.4\" transform=\"rotate(135 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"9\" rx=\"1.3\" ry=\"2.4\" transform=\"rotate(180 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"9\" rx=\"1.3\" ry=\"2.4\" transform=\"rotate(225 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"9\" rx=\"1.3\" ry=\"2.4\" transform=\"rotate(270 18 18)\"></ellipse><ellipse cx=\"18\" cy=\"9\" rx=\"1.3\" ry=\"2.4\" transform=\"rotate(315 18 18)\"></ellipse></g><path d=\"M38 22L36.2 43a1.8 1.8 0 0 0 3.6 0z\" fill=\"#6B3A22\"></path><path d=\"M38 22c-3.4-.8-5.2-3.2-4.6-6 2.8-.5 4.3.8 4.6 2.6.3-1.8 1.8-3.1 4.6-2.6.6 2.8-1.2 5.2-4.6 6z\" fill=\"#8A4A2A\"></path><circle cx=\"38\" cy=\"13.4\" r=\"2.8\" fill=\"#B5643A\"></circle><g fill=\"#7A4A2C\"><circle cx=\"9.5\" cy=\"38\" r=\"4.6\"></circle><circle cx=\"19.5\" cy=\"40.5\" r=\"4.6\"></circle><circle cx=\"27.5\" cy=\"33.5\" r=\"4.6\"></circle></g><g fill=\"#D9A77A\" stroke=\"none\"><circle cx=\"8\" cy=\"36.5\" r=\"1.3\"></circle><circle cx=\"18\" cy=\"39\" r=\"1.3\"></circle><circle cx=\"26\" cy=\"32\" r=\"1.3\"></circle></g>"
  },
  {
    "id": "strawberry",
    "label": "Strawberry",
    "style": "Melomel",
    "color": "#E5646A",
    "strokeWidth": 2.0,
    "body": "<path d=\"M24 42c-8-2-14-11-14-19 0-4 3-6 7-6 2.5 0 4.5 1 7 1s4.5-1 7-1c4 0 7 2 7 6 0 8-6 17-14 19z\" fill=\"#E5484D\"></path><path d=\"M24 15V8\" fill=\"none\"></path><path d=\"M14 18c2-3 6-4 10-2 4-2 8-1 10 2-3 1.5-6 2-10 1-4 1-7 .5-10-1z\" fill=\"#4CA35A\"></path><g fill=\"#FFE08A\" stroke=\"none\"><ellipse cx=\"18\" cy=\"25\" rx=\"1\" ry=\"1.4\"></ellipse><ellipse cx=\"24\" cy=\"23.5\" rx=\"1\" ry=\"1.4\"></ellipse><ellipse cx=\"30\" cy=\"25\" rx=\"1\" ry=\"1.4\"></ellipse><ellipse cx=\"21\" cy=\"31\" rx=\"1\" ry=\"1.4\"></ellipse><ellipse cx=\"27\" cy=\"31\" rx=\"1\" ry=\"1.4\"></ellipse><ellipse cx=\"24\" cy=\"37\" rx=\"1\" ry=\"1.4\"></ellipse></g>"
  },
  {
    "id": "sugar",
    "label": "Sugar",
    "style": "",
    "color": "#EFD27A",
    "strokeWidth": 1.8,
    "body": "<g transform=\"translate(15 31)\"><path d=\"M0-9l9 4.5v9L0 9l-9-4.5v-9z\" fill=\"#FFFDF6\"></path><path d=\"M0 0l9-4.5v9L0 9z\" fill=\"#E9E2D2\"></path><path d=\"M-9-4.5L0 0l9-4.5M0 0v9\" fill=\"none\"></path></g><g transform=\"translate(33 31)\"><path d=\"M0-9l9 4.5v9L0 9l-9-4.5v-9z\" fill=\"#FFFDF6\"></path><path d=\"M0 0l9-4.5v9L0 9z\" fill=\"#E9E2D2\"></path><path d=\"M-9-4.5L0 0l9-4.5M0 0v9\" fill=\"none\"></path></g><g transform=\"translate(24 17.5)\"><path d=\"M0-9l9 4.5v9L0 9l-9-4.5v-9z\" fill=\"#FFFDF6\"></path><path d=\"M0 0l9-4.5v9L0 9z\" fill=\"#E9E2D2\"></path><path d=\"M-9-4.5L0 0l9-4.5M0 0v9\" fill=\"none\"></path></g>"
  },
  {
    "id": "vanilla",
    "label": "Vanilla",
    "style": "Metheglin",
    "color": "#EAD38F",
    "strokeWidth": 2.0,
    "body": "<path d=\"M12 40C19 28 28 17 40 10\" fill=\"none\" stroke=\"#2A1F14\" stroke-width=\"5\"></path><path d=\"M12 40C19 28 28 17 40 10\" fill=\"none\" stroke=\"#5A3A22\" stroke-width=\"2.5\"></path><path d=\"M18 42C25 32 33 23 42 17\" fill=\"none\" stroke=\"#2A1F14\" stroke-width=\"5\"></path><path d=\"M18 42C25 32 33 23 42 17\" fill=\"none\" stroke=\"#6E4A2C\" stroke-width=\"2.5\"></path><g fill=\"#FFF1C9\" stroke-width=\"1.5\"><circle cx=\"13\" cy=\"9\" r=\"4\"></circle><circle cx=\"19\" cy=\"13\" r=\"4\"></circle><circle cx=\"17\" cy=\"20\" r=\"4\"></circle><circle cx=\"9.5\" cy=\"20\" r=\"4\"></circle><circle cx=\"7.5\" cy=\"13\" r=\"4\"></circle></g><circle cx=\"13\" cy=\"15\" r=\"2.6\" fill=\"#F2C94C\" stroke-width=\"1.5\"></circle>"
  },
  {
    "id": "watermelon",
    "label": "Watermelon",
    "style": "Melomel",
    "color": "#F2707A",
    "strokeWidth": 2.0,
    "body": "<path d=\"M5 16h38a19 19 0 0 1-38 0z\" fill=\"#4CA35A\"></path><path d=\"M9 16h30a15 15 0 0 1-30 0z\" fill=\"#F2545B\" stroke=\"none\"></path><path d=\"M5 16h38\" fill=\"none\"></path><g fill=\"#2A1F14\" stroke=\"none\"><ellipse cx=\"17\" cy=\"19.5\" rx=\"1.1\" ry=\"1.7\"></ellipse><ellipse cx=\"24\" cy=\"22.5\" rx=\"1.1\" ry=\"1.7\"></ellipse><ellipse cx=\"31\" cy=\"19.5\" rx=\"1.1\" ry=\"1.7\"></ellipse><ellipse cx=\"20.5\" cy=\"26.5\" rx=\"1.1\" ry=\"1.7\"></ellipse><ellipse cx=\"27.5\" cy=\"26.5\" rx=\"1.1\" ry=\"1.7\"></ellipse></g>"
  }
];
